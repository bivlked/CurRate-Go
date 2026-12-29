const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function openPage(suffix, { fail = false, referrer = '' } = {}) {
  const document = new EventTarget();
  document.documentElement = { dataset: {} };
  document.referrer = referrer;
  const window = new EventTarget();
  const location = new URL('https://example.test/kurs/' + suffix);
  const history = {
    state: { keep: true },
    replaceState(state, _, href) {
      if (fail) throw new Error('blocked');
      assert.equal(state, this.state);
      location.href = new URL(href, location).href;
    },
  };
  const script = fs.readFileSync(path.join(__dirname, '../../site/src/scripts/calculation-link.js'), 'utf8');
  vm.runInNewContext(script, { document, window, history, location, URL, URLSearchParams, Event });
  return {
    document,
    window,
    location,
    allowed: () => document.documentElement.dataset.statsReady === 'yes',
    read() {
      const detail = {};
      document.dispatchEvent(new CustomEvent('curva:read', { detail }));
      return detail;
    },
    navigate(hash, popstate = false) {
      location.hash = hash;
      const newURL = location.href;
      if (popstate) window.dispatchEvent(new Event('popstate'));
      window.dispatchEvent(Object.assign(new Event('hashchange'), { newURL }));
    },
  };
}

test('при переходе в открытой вкладке следующие обработчики не получают данные ссылки', () => {
  const p = openPage('');
  const seen = [];
  p.window.addEventListener('popstate', () => seen.push(p.location.href), true);
  p.window.addEventListener('hashchange', (event) => seen.push(event.newURL), true);
  p.document.addEventListener('curva:read', (event) => seen.push(JSON.stringify(event.detail)));
  p.navigate('#v=1&cur=EUR&sum=123&date=06.01.2025', true);
  assert.equal(p.read().sum, '123');
  assert.ok(!seen.some((value) => value.includes('123')));
  p.navigate('#faq');
  assert.ok(seen.some((value) => value.endsWith('#faq')));
});

const flush = () => new Promise((resolve) => setImmediate(resolve));

async function calculator(suffix, { share, failCopy = false, ...options } = {}) {
  const page = openPage(suffix, options);
  const core = await import('../../site/src/scripts/rates-core.js');
  const writes = [];
  const navigator = {
    share,
    clipboard: { async writeText(text) {
      if (failCopy) throw new Error('denied');
      writes.push(text);
    } },
  };
  const read = (file) => fs.readFileSync(path.join(__dirname, '../..', file), 'utf8');
  const elements = new Map();
  const radio = { value: 'EUR', addEventListener() {} };
  const root = {
    dataset: { lang: 'ru', cur: 'EUR' },
    querySelectorAll: (s) => s === 'input[name="cur"]' ? [radio] : [],
    querySelector(s) {
      if (!elements.has(s)) elements.set(s, Object.assign(new EventTarget(), {
        value: '', querySelector: this.querySelector, querySelectorAll: this.querySelectorAll,
        showModal() { this.open = true; }, close() { this.open = false; },
        classList: { add() {}, remove() {}, toggle() {} }, setAttribute() {},
      }));
      return elements.get(s);
    },
  };
  const requests = [];
  const rate = { success: true, rate: 1, actualDate: '06.01.2025' };
  const backend = {
    GetRate: async (_, date) => ({ ...rate, actualDate: date }),
    meta: async () => ({ checked: '2025-01-06T00:00:00Z', currencies: [] }),
    Convert: async (req) => {
      requests.push({ ...req });
      return core.convert(req, () => [['2025-01-05', 150, 100]], '2025-01-07');
    },
  };
  const context = vm.createContext({
    ...core,
    ...await import('../../site/src/scripts/currencies.js'),
    document: page.document, location: page.location, CustomEvent, navigator, URL, URLSearchParams,
    clearTimeout, setTimeout: () => 0,
    todayIso: () => '2025-01-07', createWebBackend: () => backend, createCalendar: () => ({ set() {} }),
    console: { warn: (_, error) => { throw error; } },
  });
  vm.runInContext(read('frontend/scripts/utils.js'), context);
  const source = read('site/src/scripts/kurs.js').replace(/^import .*$/gm, '').replace('export function initKurs', 'function initKurs');
  vm.runInContext(source, context);
  context.initKurs(root);
  await flush();
  const click = (id) => {
    const button = elements.get('#k-' + id);
    assert.ok(button, id);
    if (!button.disabled && !button.hidden) button.dispatchEvent(new Event('click'));
  };
  return { page, elements, requests, writes, click };
}

test('калькулятор получает сумму и обе даты из уже очищенной ссылки и не пишет их при вводе', async () => {
  const { page, elements, requests } = await calculator('?cur=eur&sum=1.234&date=06.01.2025&ref=05.01.2025');
  assert.deepEqual(requests, [{ amount: 1.234, currency: 'EUR', date: '06.01.2025', refDate: '05.01.2025' }]);
  assert.equal(elements.get('#k-ref-box').open, true);
  const input = elements.get('#k-sum');
  input.value = '42';
  input.dispatchEvent(new Event('input'));
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(requests[1].amount, 42);
  assert.equal(elements.get('#k-actions').hidden, false);
  assert.equal(page.location.search, '');
});

test('ссылка только по команде, с суммой до копеек и запрошенными датами при одном фактическом курсе', async () => {
  const { page, elements, writes, click } = await calculator('?cur=eur&sum=1.005&date=06.01.2025&ref=05.01.2025&utm_source=demo#calc');
  const address = page.location.href;
  click('share');
  assert.equal(elements.get('#k-share-dlg').open, true);
  assert.deepEqual(writes, []);
  click('link-copy');
  await flush();
  assert.deepEqual(writes, ['https://example.test/kurs/#v=1&cur=EUR&sum=1.01&date=06.01.2025&ref=05.01.2025']);
  assert.equal(page.location.href, address);
  const recipient = await calculator(new URL(writes[0]).hash);
  assert.equal(recipient.elements.get('#k-rub').textContent, elements.get('#k-rub').textContent);
  assert.equal(recipient.elements.get('#k-ref').value, '05.01.2025');
  assert.equal(recipient.page.location.hash, '');
});

test('при пересчёте, неполной и недоступной дате сравнения ссылку получить нельзя', async () => {
  const { elements, click, writes } = await calculator('?sum=123');
  const ref = elements.get('#k-ref');
  for (const value of ['01.0', '04.01.2025', '32.01.2025']) {
    ref.value = value;
    ref.dispatchEvent(new Event('input'));
    assert.equal(elements.get('#k-share').disabled, true);
    await flush();
    assert.equal(elements.get('#k-share').disabled, true);
    click('share');
    assert.ok(!elements.get('#k-share-dlg').open);
  }
  assert.deepEqual(writes, []);
});

test('исправление поля без события не копирует прошлый текст или ссылку', async () => {
  const original = await calculator('?sum=10');
  original.elements.get('#k-sum').value = '20';
  original.click('copy');
  await flush();
  assert.deepEqual(original.writes, []);
  const { elements, click, writes } = await calculator('?sum=10');
  click('share');
  elements.get('#k-sum').value = '20';
  click('link-copy');
  await flush();
  assert.deepEqual(writes, []);
});

test('системное меню не получает заголовок страницы с другой валютой', async () => {
  const payloads = [];
  const { page, click } = await calculator('?cur=EUR&sum=25', { share: async (data) => payloads.push(data) });
  page.document.title = 'Курс доллара';
  click('share');
  click('link-send');
  await flush();
  assert.equal(payloads.length, 1);
  assert.deepEqual(Object.keys(payloads[0]), ['url']);
  assert.match(payloads[0].url, /cur=EUR/);
});

test('отмена системного меню не пишет в буфер, дата по умолчанию фиксируется', async () => {
  const sent = [];
  const share = async ({ url }) => { sent.push(url); throw new DOMException('cancel', 'AbortError'); };
  const { click, writes, elements } = await calculator('?sum=100', { share });
  click('share');
  click('link-send');
  await flush();
  assert.deepEqual(sent, ['https://example.test/kurs/#v=1&cur=EUR&sum=100&date=07.01.2025']);
  assert.deepEqual(writes, []);
  assert.ok(!elements.get('#k-status').textContent);
});

test('повторное нажатие во время отправки и запрет браузера не создают лишних копий', async () => {
  let rejectShare;
  let attempts = 0;
  const share = () => new Promise((_, reject) => { attempts++; rejectShare = reject; });
  const { click, elements, writes } = await calculator('?sum=20', { share, failCopy: true });
  click('share');
  click('link-send');
  click('link-send');
  click('link-copy');
  assert.equal(attempts, 1);
  rejectShare(new DOMException('denied', 'NotAllowedError'));
  await flush();
  assert.match(elements.get('#k-link-error').textContent, /меню/);
  click('link-copy');
  await flush();
  assert.match(elements.get('#k-link-error').textContent, /скопировать/);
  assert.equal(elements.get('#k-share-dlg').open, true);
  assert.deepEqual(writes, []);
});

test('после сбоя очистки адреса пересчёт работает, а создание ссылок выключено', async () => {
  const { elements } = await calculator('?sum=100', { fail: true });
  assert.equal(elements.get('#k-actions').hidden, false);
  assert.equal(elements.get('#k-share').hidden, true);
  const open = await calculator('', { fail: true });
  open.page.navigate('#v=1&cur=EUR&sum=50&date=06.01.2025');
  await flush();
  assert.equal(open.elements.get('#k-actions').hidden, false);
  assert.equal(open.elements.get('#k-share').hidden, true);
});

test('старая ссылка сохраняет якорь и метку, поля получает только форма и только один раз', () => {
  const p = openPage('?cur=kzt&sum=1.234&date=06.01.2025&ref=05.01.2025&utm_source=demo#calc');
  assert.equal(p.location.href, 'https://example.test/kurs/?utm_source=demo#calc');
  assert.deepEqual(p.read(), { cur: 'KZT', sum: '1.234', date: '06.01.2025', ref: '05.01.2025' });
  assert.deepEqual(p.read(), {});
  assert.equal(p.allowed(), false);
});

test('v1 заменяет старые поля целиком, не смешивает две суммы или даты', () => {
  const p = openPage('?sum=200&ref=04.01.2025#v=1&cur=EUR&sum=100&date=06.01.2025');
  assert.deepEqual(p.read(), { cur: 'EUR', sum: '100', date: '06.01.2025' });
  assert.equal(p.location.href, 'https://example.test/kurs/');
  assert.equal(p.allowed(), false);
});

test('сомнительные ссылки очищаются без автоматического расчёта', () => {
  for (const suffix of ['?sum=-1', '?sum=1e309', '?sum=0x10', '?sum=5&sum=6', '?%73um=bad',
    '?sum=1&date=bad', '#v=2&sum=100', '#sum=100', '?sum=2#v=1&v=1&sum=7', '#v=1&sum=7&cur=USD']) {
    const p = openPage(suffix);
    assert.equal(p.location.href, 'https://example.test/kurs/', suffix);
    assert.deepEqual(p.read(), {}, suffix);
    assert.equal(p.allowed(), false, suffix);
  }
});

test('очистка запрещена или предыдущая страница содержала сумму', () => {
  const p = openPage('?sum=100', { fail: true });
  assert.equal(p.allowed(), false);
  assert.deepEqual(p.read(), { sum: '100' });
  assert.equal(openPage('', { referrer: 'https://example.test/kurs/?sum=100' }).allowed(), false);
});

const campaign = 'utm_source=trial_a&utm_medium=demo&utm_campaign=synthetic';

function metrics(suffix, { fail, referrer, choice = 'yes-kurs-v1', pilot = true, delay = false, blocked = false } = {}) {
  const page = openPage(suffix, { fail, referrer });
  const { document, window, location } = page;
  const component = fs.readFileSync(path.join(__dirname, '../../site/src/components/Consent.astro'), 'utf8');
  const script = component.match(/<script define:vars=[^>]+>([\s\S]+?)<\/script>/)[1];
  const calls = [];
  const tags = [];
  let reloads = 0;
  const box = new EventTarget();
  document.getElementById = (id) => id === 'consent' ? box : id === 'calc' ? {} : null;
  document.createElement = () => ({});
  document.getElementsByTagName = () => [{ parentNode: { insertBefore(tag) {
    tags.push(tag);
    if (!delay) tag.onload?.();
  } } }];
  window.ym = (_, ...args) => calls.push(args);
  location.reload = () => { reloads++; };
  const history = { replaceState: (_, __, url) => { location.href = new URL(url, location).href; } };
  vm.runInNewContext(script, {
    document, window, COUNTER: 0, PILOT: pilot, CAMPAIGNS: [campaign], URL, history, location,
    localStorage: { getItem() { if (blocked) throw new Error('blocked'); return choice; } }, Event,
  });
  return {
    ...page, tags, calls, box, reloads: () => reloads,
    change(value) { choice = value; window.dispatchEvent(Object.assign(new Event('storage'), { key: null })); },
    goal(detail) { return !document.dispatchEvent(new CustomEvent('curva:goal', { detail, cancelable: true })); },
  };
}

test('сохранённое согласие само по себе не запускает счётчик на странице расчёта', () => {
  for (const [suffix, fail, loads] of [['', false, 1], ['?cur=EUR', false, 0], ['?cur=EUR', true, 0],
    ['?sum=12', false, 0], ['?ref=05.01.2025', false, 0], ['#v=1&cur=USD&sum=12&date=06.01.2025', false, 0]]) {
    const m = metrics(suffix, { fail });
    assert.equal(m.goal('compare-manual-v1'), Boolean(loads), suffix);
    assert.equal(m.tags.length, loads, suffix);
    assert.deepEqual(m.calls.map(([name]) => name), loads ? ['init', 'hit', 'reachGoal'] : [], suffix);
    m.change(null);
    assert.equal(m.reloads(), loads, suffix);
    assert.equal(m.goal('compare-manual-v1'), false);
    assert.equal(m.calls.length, 4 * loads);
  }
});

test('только согласованная метка в одном ручном просмотре, цель без полей', () => {
  const m = metrics('?' + campaign + '#calc');
  assert.equal(m.location.search, '');
  assert.equal(m.calls[0][1].defer, true);
  for (const key of ['clickmap', 'trackLinks', 'accurateTrackBounce', 'webvisor']) assert.equal(m.calls[0][1][key], false);
  assert.equal(m.calls[1][1], 'https://example.test/kurs/?' + campaign);
  assert.equal(m.calls[1][2].referer, '');
  m.window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }));
  assert.equal(m.goal('sum=42'), false);
  assert.equal(m.goal('compare-manual-v1'), true);
  assert.deepEqual(m.calls.slice(2), [['reachGoal', 'compare-manual-v1']]);
});

test('неизвестные метки, дубли, произвольные якоря и рискованный источник блокируют счётчик', () => {
  for (const suffix of ['?utm_source=', '?utm_source=unknown', '?' + campaign + '&utm_source=trial_a',
    '?' + campaign + '&extra=42', '#other=42', '?cur=73129']) assert.equal(metrics(suffix).tags.length, 0, suffix);
  assert.equal(metrics('', { referrer: 'https://example.test/path?unknown=42' }).tags.length, 0);
  assert.equal(metrics('', { pilot: false }).tags.length, 0);
});

test('позднее согласие в другой вкладке теряет источник, отзыв до загрузки отменяет просмотр', () => {
  const m = metrics('?' + campaign, { choice: null });
  assert.equal(m.tags.length, 0);
  assert.equal(m.goal('copy-web'), false);
  m.change('yes-kurs-v1');
  assert.equal(m.calls[1]?.[1], 'https://example.test/kurs/');
  const slow = metrics('', { delay: true });
  assert.equal(slow.goal('compare-manual-v1'), true);
  slow.change(null);
  slow.tags[0].onload?.();
  assert.deepEqual(slow.calls, []);
});

test('валюта без суммы, обычный якорь и переход по фрагменту в той же вкладке', () => {
  const p = openPage('?cur=kzt#faq');
  assert.equal(p.allowed(), false);
  assert.equal(p.location.hash, '#faq');
  assert.deepEqual(p.read(), { cur: 'KZT' });
  p.navigate('#v=1&cur=USD&sum=100&date=06.01.2025');
  assert.equal(p.location.hash, '');
  assert.deepEqual(p.read(), { cur: 'USD', sum: '100', date: '06.01.2025' });
  assert.equal(p.allowed(), false);
  p.navigate('#calc');
  assert.equal(p.location.hash, '#calc');
  p.navigate('#ref');
  assert.equal(p.location.hash, '#ref');
  assert.equal(p.allowed(), false);
});

function watchGoals(page) {
  const events = [];
  page.document.documentElement.dataset.statsSession = '1';
  page.document.addEventListener('curva:goal', (e) => {
    events.push(e.detail);
    e.preventDefault();
  });
  return events;
}

function edit(elements, field, value) {
  const input = elements.get('#k-' + field);
  input.value = value;
  const event = new Event('input');
  Object.defineProperty(event, 'isTrusted', { value: true });
  input.dispatchEvent(event);
}

test('ручной расчёт и сравнение по запрошенным датам учитываются независимо, по разу', async () => {
  const { page, elements } = await calculator('');
  const goals = watchGoals(page);
  edit(elements, 'sum', '42');
  await flush();
  assert.deepEqual(goals, ['calc-web', 'calc-manual-v1']);
  edit(elements, 'ref', '07.01.2025');
  await flush();
  edit(elements, 'ref', '04.01.2025');
  await flush();
  assert.equal(goals.length, 2);
  edit(elements, 'ref', '06.01.2025');
  await flush();
  edit(elements, 'sum', '43');
  await flush();
  assert.deepEqual(goals, ['calc-web', 'calc-manual-v1', 'compare-manual-v1']);
});

test('сравнение без суммы учитывается при раскрытии результата и только с прежним согласием', async () => {
  for (const revoked of [false, true]) {
    const { page, elements } = await calculator('');
    const goals = watchGoals(page);
    const box = elements.get('#k-ref-box');
    box.open = false;
    edit(elements, 'ref', '06.01.2025');
    await flush();
    assert.deepEqual(goals, []);
    if (revoked) page.document.documentElement.dataset.statsSession = '2';
    box.open = true;
    box.dispatchEvent(new Event('toggle'));
    box.dispatchEvent(new Event('toggle'));
    assert.deepEqual(goals, revoked ? [] : ['compare-manual-v1']);
  }
});

test('видимое ручное сравнение курсов без суммы учитывается один раз', async () => {
  const { page, elements } = await calculator('');
  elements.get('#k-ref-box').open = true;
  const goals = watchGoals(page);
  edit(elements, 'ref', '07.01.2025');
  await flush();
  assert.deepEqual(goals, []);
  edit(elements, 'ref', '06.01.2025');
  await flush();
  assert.deepEqual(goals, ['compare-manual-v1']);
  edit(elements, 'sum', '42');
  await flush();
  assert.deepEqual(goals, ['compare-manual-v1', 'calc-web', 'calc-manual-v1']);
});

test('устаревший расчёт и смена согласия до ответа не дают ручных целей', async () => {
  const { page, elements } = await calculator('');
  const goals = watchGoals(page);
  edit(elements, 'sum', '42');
  edit(elements, 'sum', '');
  await flush();
  edit(elements, 'sum', '43');
  page.document.documentElement.dataset.statsSession = '2';
  await flush();
  assert.deepEqual(goals, []);
  edit(elements, 'sum', '44');
  await flush();
  assert.deepEqual(goals, ['calc-web', 'calc-manual-v1']);
});

test('подтверждения буфера и системного меню учитываются отдельно, без содержимого', async () => {
  const { page, elements, click } = await calculator('', { share: async () => {} });
  const goals = watchGoals(page);
  edit(elements, 'sum', '42');
  await flush();
  click('copy');
  await flush();
  click('share');
  click('link-copy');
  await flush();
  click('share');
  click('link-send');
  await flush();
  assert.deepEqual(goals.slice(2), ['copy-success-v1', 'copy-success-v1', 'share-handoff-v1']);
});

test('ошибка буфера, отмена и устаревший результат не дают целей успеха', async () => {
  const share = async () => { throw new DOMException('cancel', 'AbortError'); };
  const { page, elements, click } = await calculator('', { share, failCopy: true });
  const goals = watchGoals(page);
  edit(elements, 'sum', '42');
  await flush();
  click('copy');
  click('share');
  click('link-send');
  await flush();
  click('link-copy');
  await flush();
  elements.get('#k-sum').value = '43';
  click('copy');
  await flush();
  assert.deepEqual(goals, ['calc-web', 'calc-manual-v1']);
});

test('медленный счётчик получает раннее действие после просмотра, блокировка очищает очередь', () => {
  const m = metrics('', { delay: true });
  assert.equal(m.goal('compare-manual-v1'), true);
  assert.equal(m.goal('unknown'), false);
  assert.deepEqual(m.calls, []);
  m.tags[0].onload();
  assert.deepEqual(m.calls.map(([name, value]) => name === 'reachGoal' ? value : name), ['init', 'hit', 'compare-manual-v1']);
  const denied = metrics('', { delay: true });
  denied.tags[0].onerror();
  assert.equal(denied.goal('compare-manual-v1'), false);
  assert.deepEqual(denied.calls, []);
});

test('фоновый пересчёт во время записи ссылки отменяет подтверждение старой копии', async () => {
  const { page, elements, click } = await calculator('');
  const goals = watchGoals(page);
  edit(elements, 'sum', '42');
  await flush();
  click('share');
  click('link-copy');
  page.document.visibilityState = 'visible';
  page.document.dispatchEvent(new Event('visibilitychange'));
  await flush();
  assert.deepEqual(goals, ['calc-web', 'calc-manual-v1']);
});

test('при запрете хранилища отказ действует до ухода со страницы', () => {
  const m = metrics('', { blocked: true });
  m.box.closest = () => ({ dataset: { consent: 'no' } });
  m.box.dispatchEvent(new Event('click'));
  m.document.visibilityState = 'visible';
  m.document.dispatchEvent(new Event('visibilitychange'));
  assert.equal(m.box.hidden, true);
  assert.deepEqual(m.tags, []);
});
