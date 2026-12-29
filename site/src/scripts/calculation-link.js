// Base.astro вставляет этот скрипт в head до загрузки ресурсов и счётчика.
(() => {
  const keys = ['cur', 'sum', 'date', 'ref'];
  const root = document.documentElement;
  const hasPrivateFields = (params) => ['sum', 'date', 'ref'].some((key) => params.has(key));
  // Даже после replaceState исходный адрес может остаться в Navigation Timing.
  let allowStats = !document.referrer || !hasPrivateFields(new URL(document.referrer).searchParams);
  let clean = true;
  let pending;

  function parse(params) {
    const fields = {};
    for (const key of keys) {
      const values = params.getAll(key);
      if (values.length > 1) return {};
      if (values.length) fields[key] = values[0];
    }
    if ('cur' in fields) {
      if (!/^[a-z]{3}$/i.test(fields.cur)) return {};
      fields.cur = fields.cur.toUpperCase();
    }
    if ('sum' in fields) {
      const amount = Number(fields.sum);
      if (!/^\d+(?:\.\d+)?$/.test(fields.sum) || !Number.isFinite(amount) || amount <= 0) return {};
    }
    for (const key of ['date', 'ref']) {
      if (key in fields && !/^\d{2}\.\d{2}\.\d{4}$/.test(fields[key])) return {};
    }
    return fields;
  }

  function calculationFragment(url) {
    if (!url.hash.includes('=')) return null;
    const fragment = new URLSearchParams(url.hash.slice(1));
    return fragment.has('v') || keys.some((key) => fragment.has(key)) ? fragment : null;
  }

  function readLink() {
    const url = new URL(location.href);
    const query = url.searchParams;
    const fragment = calculationFragment(url);
    if (!fragment && !keys.some((key) => query.has(key))) return false;
    // Даже одиночный код валюты после очистки адреса остаётся частью исходной ссылки.
    allowStats = false;
    if (fragment) {
      // Во фрагменте дата обязательна, иначе завтра по той же ссылке получится другой результат.
      const v1 = fragment.getAll('v').length === 1 && fragment.get('v') === '1';
      pending = v1 && fragment.has('date') && fragment.has('cur') && fragment.has('sum') ? parse(fragment) : {};
      url.hash = '';
    } else {
      pending = parse(query);
    }
    for (const key of keys) query.delete(key);
    try {
      history.replaceState(history.state, '', url.href);
      clean = location.href === url.href;
    } catch {
      clean = false;
    }
    return true;
  }

  document.addEventListener('curva:read', (event) => {
    event.stopImmediatePropagation();
    if (pending) Object.assign(event.detail, pending);
    pending = undefined;
  }, true);
  readLink();
  if (clean && allowStats) root.dataset.statsReady = 'yes';
  // Без работающего обработчика входных ссылок не предлагаем создавать новые.
  if (clean) root.dataset.linkReader = 'v1';

  // При смене фрагмента popstate может прийти первым. Даже после очистки
  // адреса следующее событие hashchange содержит исходную ссылку в newURL.
  let leaving = false;
  function onNavigation(event) {
    // Не заполняем поля из новой ссылки в документе, который уже загрузил тег.
    if (leaving || (root.dataset.statsScript && calculationFragment(new URL(location.href)))) {
      event.stopImmediatePropagation();
      if (leaving) return;
      leaving = true;
      delete root.dataset.statsReady;
      document.dispatchEvent(new Event('curva:stop'));
      location.reload();
      return;
    }
    if (event.newURL && calculationFragment(new URL(event.newURL))) event.stopImmediatePropagation();
    if (!readLink()) return;
    event.stopImmediatePropagation();
    delete root.dataset.statsReady;
    if (!clean) delete root.dataset.linkReader;
    document.dispatchEvent(new Event('curva:link'));
  }
  window.addEventListener('popstate', onNavigation, true);
  window.addEventListener('hashchange', onNavigation, true);
})();
