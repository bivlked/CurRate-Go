// Тесты site/src/scripts/calendar.js - вычислений календаря страницы пересчёта.
// Запуск: node --test tests/frontend/
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const load = () => import(pathToFileURL(path.join(__dirname, '..', '..', 'site', 'src', 'scripts', 'calendar.js')).href);

test('сетка месяца начинается с понедельника', async () => {
  const { monthGrid } = await load();
  // 1 января 2025 - среда: две пустые клетки, 31-е - пятница
  const jan = monthGrid(2025, 0);
  assert.deepEqual(jan[0], [null, null, 1, 2, 3, 4, 5]);
  assert.deepEqual(jan.at(-1), [27, 28, 29, 30, 31, null, null]);
  // Февраль 2021 начинается в понедельник и занимает ровно 4 недели
  assert.equal(monthGrid(2021, 1).length, 4);
  assert.deepEqual(monthGrid(2021, 1)[0], [1, 2, 3, 4, 5, 6, 7]);
  // Високосный февраль
  assert.equal(monthGrid(2024, 1).flat().filter(Boolean).length, 29);
  // Воскресенье 1-го: шесть пустых клеток (декабрь 2024)
  assert.deepEqual(monthGrid(2024, 11)[0], [null, null, null, null, null, null, 1]);
});

test('сдвиг по дням через месяц, год и переход на летнее время', async () => {
  const { shiftDays } = await load();
  assert.equal(shiftDays('2024-12-31', 1), '2025-01-01');
  assert.equal(shiftDays('2025-03-01', -1), '2025-02-28');
  assert.equal(shiftDays('2024-03-01', -1), '2024-02-29');
  assert.equal(shiftDays('2010-03-28', 1), '2010-03-29'); // в России в этот день переводили часы
  assert.equal(shiftDays('2025-01-09', 7), '2025-01-16');
});

test('сдвиг по месяцам не выходит за конец месяца', async () => {
  const { shiftMonths } = await load();
  assert.equal(shiftMonths('2025-01-31', 1), '2025-02-28');
  assert.equal(shiftMonths('2024-01-31', 1), '2024-02-29');
  assert.equal(shiftMonths('2025-03-31', -1), '2025-02-28');
  assert.equal(shiftMonths('2025-01-15', -1), '2024-12-15');
  assert.equal(shiftMonths('2024-02-29', 12), '2025-02-28');
  assert.equal(shiftMonths('2025-12-10', 1), '2026-01-10');
});
