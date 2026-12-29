const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const component = fs.readFileSync(path.join(__dirname, '../../site/src/components/Consent.astro'), 'utf8');
const code = component.match(/<script define:vars=[^>]+>([\s\S]*?)<\/script>/)[1];

function open(storage, { calculator = false, blocked = false, pilot = false } = {}) {
  const box = new EventTarget();
  const window = new EventTarget();
  const document = new EventTarget();
  const tags = [];
  let reloads = 0;
  document.documentElement = { dataset: { statsReady: 'yes' } };
  document.getElementById = id => id === 'consent' ? box : calculator ? {} : null;
  document.createElement = () => ({});
  document.getElementsByTagName = () => [{ parentNode: { insertBefore(tag) { tags.push(tag); } } }];
  document.cookie = '';
  const location = new URL(calculator ? 'https://example.test/kurs/' : 'https://example.test/');
  location.reload = () => reloads++;
  const localStorage = {
    getItem(key) { if (blocked) throw new Error('denied'); return storage.get(key) ?? null; },
    setItem(key, value) { if (blocked) throw new Error('denied'); storage.set(key, value); },
    removeItem(key) { storage.delete(key); },
  };
  vm.runInNewContext(code, { window, document, location, localStorage, URL, COUNTER: 123, PILOT: pilot, CAMPAIGNS: [] });
  function click(target, selector, consent) {
    const event = new Event('click');
    Object.defineProperty(event, 'target', { value: { closest: s => s === selector ? { dataset: { consent } } : null } });
    target.dispatchEvent(event);
  }
  return {
    tags, box, reloads: () => reloads,
    choose: value => click(box, '[data-consent]', value),
    revoke: () => click(document, '[data-consent-revoke]'),
    change: key => window.dispatchEvent(Object.assign(new Event('storage'), { key })),
  };
}

test('согласие на сравнение не включает главную, отказ не отменяет её прежний выбор', () => {
  const storage = new Map();
  const kurs = { calculator: true, pilot: true };
  open(storage, kurs).choose('yes');
  assert.equal(open(storage, kurs).tags.length, 1);
  assert.equal(open(storage, { pilot: true }).tags.length, 0);
  open(storage).choose('yes');
  assert.equal(open(storage, kurs).tags.length, 1);
  open(storage, kurs).choose('no');
  assert.equal(open(storage).tags.length, 1);
  assert.equal(open(storage, kurs).tags.length, 0);
  open(storage, kurs).choose('yes');
  open(storage, { pilot: true }).revoke();
  assert.equal(open(storage).tags.length, 0);
  assert.equal(open(storage, kurs).tags.length, 0);
});

test('отзыв из вкладки с прежней политикой выключает и калькулятор', () => {
  for (const home of [false, true]) {
    const storage = new Map();
    const kurs = { calculator: true, pilot: true };
    if (home) open(storage).choose('yes');
    const tab = open(storage, kurs);
    tab.choose('yes');
    assert.equal(tab.tags.length, 1);
    // Предыдущая версия удаляла общий выбор и все ключи Метрики.
    for (const key of [...storage.keys()]) {
      if (key === 'curva-consent' || key.startsWith('_ym')) {
        storage.delete(key);
        tab.change(key);
      }
    }
    assert.equal(tab.reloads(), 1);
    assert.equal(open(storage, kurs).tags.length, 0);
    open(storage).choose('yes');
    assert.equal(open(storage, kurs).tags.length, 0);
  }
});

test('новое согласие не запускает счётчик старой вкладки с расчётом', () => {
  const storage = new Map();
  const calc = open(storage, { calculator: true });
  calc.choose('yes');
  assert.notEqual(storage.get('curva-consent'), 'yes');
  assert.equal(calc.tags.length, 0);
  assert.equal(open(storage).tags.length, 1);
  assert.equal(open(storage, { calculator: true }).tags.length, 0);
});

test('прежний отказ и недоступное хранилище не дают разрешения', () => {
  const refused = open(new Map([['curva-consent', 'no']]));
  assert.equal(refused.box.hidden, true);
  assert.equal(refused.tags.length, 0);
  const blocked = open(new Map(), { blocked: true });
  blocked.choose('yes');
  assert.equal(blocked.tags.length, 0);
});

test('отзыв согласия в соседней вкладке останавливает измерение', () => {
  const storage = new Map();
  const home = open(storage);
  home.choose('yes');
  assert.equal(home.tags.length, 1);
  const keys = [...storage.keys()];
  open(storage).revoke();
  for (const key of keys) home.change(key);
  assert.equal(home.reloads(), 1);
  assert.equal(open(storage).tags.length, 0);
});
