// Тесты site/src/sw.js - service worker страниц пересчёта. Заготовка выполняется в vm
// с поддельными self, caches и fetch; сеть и кэш - в памяти.
// Запуск: node --test tests/frontend/
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ORIGIN = 'https://curva.info';
const TEMPLATE = fs.readFileSync(path.join(__dirname, '..', '..', 'site', 'src', 'sw.js'), 'utf8');
const Y = new Date().getFullYear();
const abs = (u) => new URL(typeof u === 'string' ? u : u.url, ORIGIN).href;

function res(body, { status = 200, type = 'basic', contentType = 'application/json', date } = {}) {
  const headers = { 'content-type': contentType, ...(date ? { date } : {}) };
  const r = new Response(status === 204 || status === 304 ? null : body, { status, headers });
  Object.defineProperty(r, 'type', { value: type });
  return r;
}

function fakeCaches() {
  const store = new Map(); // имя -> Map(адрес -> Response)
  const open = async (name) => {
    if (!store.has(name)) store.set(name, new Map());
    const m = store.get(name);
    return {
      match: async (key) => m.get(abs(key))?.clone(),
      keys: async () => [...m.keys()].map((url) => ({ url })),
      put: async (key, r) => {
        if (net.quota) throw new DOMException('quota', 'QuotaExceededError');
        m.set(abs(key), r);
      },
      addAll: async (list) => {
        for (const u of list) {
          const r = await net.fetch(u);
          if (!r.ok) throw new TypeError(`addAll: ${u} ${r.status}`);
          m.set(abs(u), r);
        }
      },
    };
  };
  return {
    store,
    api: {
      open,
      keys: async () => [...store.keys()],
      delete: async (name) => store.delete(name),
    },
  };
}

// Сеть: адрес -> тело или функция; offline - все запросы падают; hang - запросы не отвечают
const net = {
  files: {},
  offline: false,
  hang: false,
  calls: [],
  async fetch(req, init) {
    const url = abs(req);
    net.calls.push({ url, cache: init?.cache ?? req.cache });
    if (net.hang) return new Promise(() => {});
    if (net.offline) throw new TypeError('Failed to fetch');
    const f = net.files[url.split('?')[0]]; // сервер, как nginx, параметры адреса не смотрит
    if (f === undefined) return res('not found', { status: 404, contentType: 'text/html' });
    return typeof f === 'function' ? f() : res(f, { contentType: url.endsWith('/') ? 'text/html' : 'application/json' });
  },
};

const META = (checked) => JSON.stringify({
  checked,
  currencies: ['USD', 'EUR', 'CNY', 'KZT'].map((code) => ({ code, last: `${Y}-01-10`, years: [Y - 2, Y - 1, Y] })),
});

function load({ precache = ['/kurs/', '/en/rates/', '/_astro/app.js', '/favicon.ico'] } = {}) {
  net.files = {
    [`${ORIGIN}/kurs/`]: '<p>kurs</p>',
    [`${ORIGIN}/en/rates/`]: '<p>rates</p>',
    [`${ORIGIN}/_astro/app.js`]: 'js',
    [`${ORIGIN}/favicon.ico`]: 'ico',
    [`${ORIGIN}/rates/v1/meta.json`]: META('c1'),
  };
  for (const code of ['USD', 'EUR', 'CNY', 'KZT']) {
    for (const y of [Y - 2, Y - 1, Y]) net.files[`${ORIGIN}/rates/v1/${code}/${y}.json`] = `{"code":"${code}","year":${y}}`;
  }
  net.offline = false;
  net.hang = false;
  net.quota = false;
  net.calls = [];
  const c = fakeCaches();
  const handlers = {};
  const ctx = vm.createContext({
    self: { location: { origin: ORIGIN }, addEventListener: (t, fn) => (handlers[t] = fn) },
    caches: c.api,
    fetch: (r, i) => net.fetch(r, i),
    URL,
    Response,
    console,
    // TIMEOUT_MS в тестах не ждём: таймер срабатывает сразу после текущих микрозадач
    setTimeout: (fn, _ms, ...a) => setTimeout(fn, 5, ...a),
    clearTimeout,
  });
  vm.runInContext(`const VERSION = "t1";\nconst PRECACHE = ${JSON.stringify(precache)};\n${TEMPLATE}`, ctx);

  async function lifecycle(type) {
    const waits = [];
    handlers[type]({ waitUntil: (p) => waits.push(p) });
    await Promise.all(waits);
  }
  /** Запрос через fetch-обработчик: { handled, response, error } после всех waitUntil. */
  async function request(url, { mode = 'cors', method = 'GET', headers = {}, cache = 'default' } = {}) {
    let responded = null;
    const waits = [];
    const req = { url: abs(url), mode, method, cache, headers: new Headers(headers) };
    handlers.fetch({ request: req, respondWith: (p) => (responded = p), waitUntil: (p) => waits.push(p) });
    if (!responded) return { handled: false };
    let response = null;
    let error = null;
    try {
      response = await responded;
    } catch (e) {
      error = e;
    }
    await Promise.all(waits);
    return { handled: true, response, error, text: response ? await response.text() : null };
  }
  const cached = (name) => [...(c.store.get(name)?.keys() ?? [])].sort();
  return { lifecycle, request, cached, store: c.store, api: c.api };
}

test('install: страницы и файлы сборки в curva-<версия>, курсы USD/EUR/CNY за два года и meta.json', async () => {
  const sw = load();
  await sw.lifecycle('install');
  assert.deepEqual(sw.cached('curva-t1'), [`${ORIGIN}/_astro/app.js`, `${ORIGIN}/en/rates/`, `${ORIGIN}/favicon.ico`, `${ORIGIN}/kurs/`]);
  const rates = sw.cached('curva-rates-v1');
  for (const code of ['USD', 'EUR', 'CNY']) {
    for (const y of [Y - 1, Y]) assert.ok(rates.includes(`${ORIGIN}/rates/v1/${code}/${y}.json`), `${code}/${y}`);
    assert.ok(!rates.includes(`${ORIGIN}/rates/v1/${code}/${Y - 2}.json`));
  }
  assert.ok(!rates.some((u) => u.includes('/KZT/')), 'прочие валюты - только по запросу');
  assert.ok(rates.includes(`${ORIGIN}/rates/v1/meta.json`));
  // Годовые файлы - мимо кэша браузера: из него они могли прийти старше meta.json
  assert.ok(net.calls.filter((c) => /\/(USD|EUR|CNY)\//.test(c.url)).every((c) => c.cache === 'no-cache'));
});

test('install: без курсов (архив недоступен) страницы всё равно сохраняются', async () => {
  const sw = load();
  delete net.files[`${ORIGIN}/rates/v1/meta.json`];
  await sw.lifecycle('install');
  assert.equal(sw.cached('curva-t1').length, 4);
  assert.deepEqual(sw.cached('curva-rates-v1'), []);
});

test('install: страница из списка не отдаётся - установка не проходит', async () => {
  const sw = load({ precache: ['/kurs/', '/nope/'] });
  await assert.rejects(sw.lifecycle('install'));
});

test('activate: удаляет только прежние сборки curva-, кэш курсов и чужие кэши остаются', async () => {
  const sw = load();
  for (const name of ['curva-old1', 'curva-rates-v1', 'other-app']) await sw.api.open(name);
  await sw.lifecycle('install');
  await sw.lifecycle('activate');
  assert.deepEqual([...sw.store.keys()].sort(), ['curva-rates-v1', 'curva-t1', 'other-app']);
});

test('переход на страницу: с сетью - свежая страница, в кэш она не пишется', async () => {
  const sw = load();
  await sw.lifecycle('install');
  net.files[`${ORIGIN}/kurs/`] = '<p>kurs new</p>';
  const r = await sw.request('/kurs/?sum=10&cur=EUR', { mode: 'navigate' });
  assert.equal(r.text, '<p>kurs new</p>');
  const again = await (await sw.api.open('curva-t1')).match('/kurs/');
  assert.equal(await again.text(), '<p>kurs</p>', 'страница сборки не подменяется ответом сети');
});

test('переход на страницу без сети: копия сборки по адресу без параметров; чужая страница - ошибка', async () => {
  const sw = load();
  await sw.lifecycle('install');
  net.offline = true;
  assert.equal((await sw.request('/kurs/?sum=10&cur=EUR', { mode: 'navigate' })).text, '<p>kurs</p>');
  assert.equal((await sw.request('/en/rates/', { mode: 'navigate' })).text, '<p>rates</p>');
  const other = await sw.request('/privacy/', { mode: 'navigate' });
  assert.ok(other.error, 'страницы вне набора без сети не открываются');
});

test('переход на страницу: сервер отвечает 502 - копия; 404 и переадресация - как есть', async () => {
  const sw = load();
  await sw.lifecycle('install');
  net.files[`${ORIGIN}/kurs/`] = () => res('bad gateway', { status: 502, contentType: 'text/html' });
  assert.equal((await sw.request('/kurs/', { mode: 'navigate' })).text, '<p>kurs</p>');
  assert.equal((await sw.request('/nope/', { mode: 'navigate' })).response.status, 404);
  // Переход идёт с redirect: 'manual': 301 приходит как opaqueredirect со статусом 0
  net.files[`${ORIGIN}/kurs`] = () => ({ type: 'opaqueredirect', status: 0, ok: false, text: async () => '' });
  const redirect = await sw.request('/kurs', { mode: 'navigate' });
  assert.equal(redirect.response.type, 'opaqueredirect');
});

test('сеть молчит: по таймауту отдаётся копия; копии нет - ждём сеть', async () => {
  const sw = load();
  await sw.lifecycle('install');
  net.hang = true;
  assert.equal((await sw.request('/kurs/', { mode: 'navigate' })).text, '<p>kurs</p>');
  const pending = sw.request('/rates/v1/KZT/2020.json');
  const winner = await Promise.race([pending, new Promise((r) => setTimeout(r, 50, 'waiting'))]);
  assert.equal(winner, 'waiting');
});

test('курсы: с сетью сохраняются, без сети берутся из кэша, 404 не сохраняется', async () => {
  const sw = load();
  const url = `/rates/v1/KZT/${Y}.json`;
  assert.equal((await sw.request(url)).text, `{"code":"KZT","year":${Y}}`);
  assert.ok(sw.cached('curva-rates-v1').includes(`${ORIGIN}${url}`));
  net.offline = true;
  assert.equal((await sw.request(url)).text, `{"code":"KZT","year":${Y}}`);
  net.offline = false;
  const missing = await sw.request('/rates/v1/KZT/1990.json');
  assert.equal(missing.response.status, 404);
  assert.ok(!sw.cached('curva-rates-v1').includes(`${ORIGIN}/rates/v1/KZT/1990.json`));
});

test('новый meta.json обновляет сохранённые курсы USD/EUR/CNY один раз на значение checked', async () => {
  const sw = load();
  await sw.lifecycle('install');
  net.calls = [];
  await sw.request('/rates/v1/meta.json'); // тот же checked - курсы не перекачиваются
  assert.equal(net.calls.length, 1);
  net.files[`${ORIGIN}/rates/v1/meta.json`] = META('c2');
  net.files[`${ORIGIN}/rates/v1/USD/${Y}.json`] = '{"code":"USD","new":true}';
  await sw.request('/rates/v1/meta.json');
  assert.equal(net.calls.length, 2 + 6);
  net.offline = true;
  assert.equal((await sw.request(`/rates/v1/USD/${Y}.json`)).text, '{"code":"USD","new":true}');
});

test('/_astro/ и прочие файлы набора: без сети из набора сборки; чего нет в наборе - из сети', async () => {
  const sw = load();
  await sw.lifecycle('install');
  net.offline = true;
  assert.equal((await sw.request('/_astro/app.js')).text, 'js');
  assert.equal((await sw.request('/favicon.ico')).text, 'ico');
  net.offline = false;
  net.files[`${ORIGIN}/_astro/other.webp`] = 'img';
  assert.equal((await sw.request('/_astro/other.webp')).text, 'img');
  assert.ok(!sw.cached('curva-t1').includes(`${ORIGIN}/_astro/other.webp`));
});

test('SW не трогает чужие адреса, не-GET, Range, файлы программы и прочее', async () => {
  const sw = load();
  assert.equal((await sw.request('https://mc.yandex.ru/watch/1')).handled, false);
  assert.equal((await sw.request('/rates/v1/meta.json', { method: 'POST' })).handled, false);
  assert.equal((await sw.request('/rates/v1/meta.json', { headers: { range: 'bytes=0-1' } })).handled, false);
  assert.equal((await sw.request('/download/CurRate-Setup.exe', { mode: 'navigate' })).handled, false);
  assert.equal((await sw.request('/robots.txt')).handled, false);
});

test('новый meta.json перекачивает и сохранённые файлы прошлого года других валют (стык лет)', async () => {
  const sw = load();
  await sw.lifecycle('install');
  await sw.request(`/rates/v1/KZT/${Y - 1}.json`); // считали по тенге за прошлый год - файл сохранён
  net.files[`${ORIGIN}/rates/v1/KZT/${Y - 1}.json`] = '{"code":"KZT","full":true}'; // год дописан до 31.12
  net.files[`${ORIGIN}/rates/v1/meta.json`] = META('c2');
  await sw.request('/rates/v1/meta.json');
  net.offline = true;
  assert.equal((await sw.request(`/rates/v1/KZT/${Y - 1}.json`)).text, '{"code":"KZT","full":true}');
  assert.ok(!sw.cached('curva-rates-v1').includes(`${ORIGIN}/rates/v1/KZT/${Y - 2}.json`), 'старые годы не трогаются');
});

test('сбой части прогрева: метка не ставится, тот же meta.json пробует снова', async () => {
  const sw = load();
  net.files[`${ORIGIN}/rates/v1/EUR/${Y}.json`] = () => res('unavailable', { status: 503 });
  await sw.lifecycle('install');
  assert.ok(!sw.cached('curva-rates-v1').includes(`${ORIGIN}/rates/v1/warmed`));
  net.files[`${ORIGIN}/rates/v1/EUR/${Y}.json`] = '{"code":"EUR","back":true}';
  await sw.request('/rates/v1/meta.json');
  assert.ok(sw.cached('curva-rates-v1').includes(`${ORIGIN}/rates/v1/warmed`));
  net.offline = true;
  assert.equal((await sw.request(`/rates/v1/EUR/${Y}.json`)).text, '{"code":"EUR","back":true}');
});

test('кэш не принимает запись (нет места): страница всё равно получает свежий ответ сети', async () => {
  const sw = load();
  net.quota = true;
  const r = await sw.request(`/rates/v1/KZT/${Y}.json`);
  assert.equal(r.text, `{"code":"KZT","year":${Y}}`);
});

// timeout: без ограничения установки тест не упал бы, а повис
test('установка не ждёт зависший архив курсов: страницы сохранены, SW встаёт', { timeout: 2000 }, async () => {
  const sw = load();
  net.files[`${ORIGIN}/rates/v1/meta.json`] = () => new Promise(() => {});
  await sw.lifecycle('install');
  assert.equal(sw.cached('curva-t1').length, 4);
});

test('копия файла прошлого года, скачанная до его конца, без сети не отдаётся; скачанная после - отдаётся', async () => {
  const sw = load();
  const url = (code) => `${ORIGIN}/rates/v1/${code}/${Y - 1}.json`;
  net.files[url('KZT')] = () => res('{"saved":"december"}', { date: new Date(Date.UTC(Y - 1, 11, 20, 9)).toUTCString() });
  net.files[url('TRY')] = () => res('{"saved":"january"}', { date: new Date(Date.UTC(Y, 0, 5, 9)).toUTCString() });
  net.files[`${ORIGIN}/rates/v1/KZT/${Y}.json`] = () => res('{"this":"year"}', { date: new Date().toUTCString() });
  for (const u of [url('KZT'), url('TRY'), `${ORIGIN}/rates/v1/KZT/${Y}.json`]) await sw.request(u);
  net.offline = true;
  assert.ok((await sw.request(url('KZT'))).error, 'декабрьская копия прошлого года неполна в конце');
  assert.equal((await sw.request(url('TRY'))).text, '{"saved":"january"}');
  assert.equal((await sw.request(`/rates/v1/KZT/${Y}.json`)).text, '{"this":"year"}', 'файл текущего года проверяет страница');
});
