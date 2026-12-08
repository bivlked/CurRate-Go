// Тесты site/src/scripts/web-backend.js - источника курсов страницы пересчёта.
// Архив подменяется: fetch отдаёт файлы из памяти и считает запросы.
// Запуск: node --test tests/frontend/
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const load = () => import(pathToFileURL(path.join(__dirname, '..', '..', 'site', 'src', 'scripts', 'web-backend.js')).href);

const files = {
  'meta.json': {
    version: 1,
    checked: '2025-01-15T12:00:00+03:00',
    currencies: [
      { code: 'USD', first: '2024-12-27', last: '2025-01-10', years: [2024, 2025] },
      { code: 'CNY', first: '2025-01-10', last: '2025-01-10', years: [2025] },
    ],
  },
  'USD/2024.json': { code: 'USD', year: 2024, r: [['2024-12-27', 101.6797], ['2024-12-28', 101.6797]] },
  'USD/2025.json': { code: 'USD', year: 2025, r: [['2025-01-10', 102.2911]] },
  'CNY/2025.json': { code: 'CNY', year: 2025, r: [['2025-01-10', 136.934, 10]] },
};

function fakeFetch({ failMeta = 0 } = {}) {
  const calls = [];
  let metaFails = failMeta;
  const fn = async (url) => {
    calls.push(url);
    const name = url.replace('/rates/v1/', '');
    if (name === 'meta.json' && metaFails > 0) {
      metaFails--;
      throw new TypeError('Failed to fetch');
    }
    if (!(name in files)) return { ok: false, status: 404, json: async () => ({}) };
    return { ok: true, status: 200, json: async () => structuredClone(files[name]) };
  };
  return { fn, calls };
}

test('курс на праздник берётся из прошлого года, как XML_daily', async () => {
  const { createWebBackend } = await load();
  const f = fakeFetch();
  const b = createWebBackend('/rates/v1/', f.fn);
  const r = await b.GetRate('USD', '05.01.2025');
  assert.deepEqual(r, { success: true, rate: 101.6797, nominal: 1, nominalRate: 101.6797, actualDate: '28.12.2024', error: '' });
  assert.deepEqual(f.calls.sort(), ['/rates/v1/USD/2024.json', '/rates/v1/USD/2025.json', '/rates/v1/meta.json']);
});

test('Convert отдаёт ответ формы ConvertResponse и сравнение с другой датой', async () => {
  const { createWebBackend } = await load();
  const b = createWebBackend('/rates/v1/', fakeFetch().fn);
  const r = await b.Convert({ amount: 1000, currency: 'USD', date: '10.01.2025', refDate: '30.12.2024' });
  assert.equal(r.success, true);
  assert.equal(r.result, '102 291,10 руб. ($1 000,00 по курсу 102,2911)');
  assert.equal(r.actualDate, '10.01.2025');
  assert.equal(r.hasReference, true);
  assert.equal(r.refActualDate, '28.12.2024');
  assert.equal(r.refAmountRUB, 101679.7);
  assert.equal(r.refDiffRUB, 611.4);
});

test('номинал учитывается: курс юаня за одну единицу', async () => {
  const { createWebBackend } = await load();
  const b = createWebBackend('/rates/v1/', fakeFetch().fn);
  const r = await b.GetRate('CNY', '10.01.2025');
  assert.equal(r.rate, 13.6934);
});

test('год вне архива не запрашивается, ответ - как у программы', async () => {
  const { createWebBackend } = await load();
  const f = fakeFetch();
  const b = createWebBackend('/rates/v1/', f.fn);
  const r = await b.GetRate('CNY', '10.01.2024');
  assert.equal(r.success, false);
  assert.equal(r.error, 'ЦБ РФ не публиковал курс этой валюты на выбранную дату');
  assert.ok(!f.calls.includes('/rates/v1/CNY/2023.json'));
});

test('файлы архива запрашиваются один раз', async () => {
  const { createWebBackend } = await load();
  const f = fakeFetch();
  const b = createWebBackend('/rates/v1/', f.fn);
  await Promise.all([b.GetRate('USD', '10.01.2025'), b.GetRate('USD', '09.01.2025'), b.Convert({ amount: 1, currency: 'USD', date: '10.01.2025' })]);
  assert.equal(f.calls.length, 3);
});

test('сбой сети не запоминается: повтор снова идёт в сеть', async () => {
  const { createWebBackend } = await load();
  const f = fakeFetch({ failMeta: 1 });
  const b = createWebBackend('/rates/v1/', f.fn);
  await assert.rejects(b.GetRate('USD', '10.01.2025'));
  const r = await b.GetRate('USD', '10.01.2025');
  assert.equal(r.success, true);
});

test('неверная дата и будущее - тексты программы', async () => {
  const { createWebBackend } = await load();
  const b = createWebBackend('/rates/v1/', fakeFetch().fn);
  assert.equal((await b.GetRate('USD', '31.02.2025')).error, 'Неверный формат даты: 31.02.2025. Используйте формат ДД.ММ.ГГГГ');
  assert.equal((await b.GetRate('USD', '01.01.2999')).error, 'Дата не может быть позже завтрашней');
});

test('todayIso - дата по местным часам', async () => {
  const { todayIso } = await load();
  assert.equal(todayIso(new Date(2025, 0, 5, 23, 59)), '2025-01-05');
});

test('moscowIso - дата по Москве при любых местных часах', async () => {
  const { moscowIso } = await load();
  assert.equal(moscowIso(new Date('2025-01-05T20:59:00Z')), '2025-01-05');
  assert.equal(moscowIso(new Date('2025-01-05T21:00:00Z')), '2025-01-06');
  assert.equal(moscowIso(new Date('2025-01-06T08:00:00+14:00')), '2025-01-05');
});

test('долго открытая вкладка перечитывает meta.json, новый архив - и годовые файлы', async () => {
  const { createWebBackend, META_TTL_MS } = await load();
  const f = fakeFetch();
  let t = 0;
  const b = createWebBackend('/rates/v1/', f.fn, () => t);
  await b.GetRate('USD', '10.01.2025');
  t += META_TTL_MS - 1;
  await b.GetRate('USD', '10.01.2025');
  assert.equal(f.calls.filter((c) => c.endsWith('meta.json')).length, 1, 'до истечения срока meta.json из памяти');

  t += 2;
  await b.GetRate('USD', '10.01.2025');
  assert.equal(f.calls.filter((c) => c.endsWith('meta.json')).length, 2);
  assert.equal(f.calls.filter((c) => c.endsWith('USD/2025.json')).length, 1, 'архив тот же - год не перечитывается');

  files['meta.json'].checked = '2025-01-15T18:00:00+03:00';
  t += META_TTL_MS + 1;
  await b.GetRate('USD', '10.01.2025');
  assert.equal(f.calls.filter((c) => c.endsWith('USD/2025.json')).length, 2, 'архив обновился - год перечитан');
});
