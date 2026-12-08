// Тесты site/src/scripts/rates-core.js - пересчёта для веб-версии на curva.info.
// Главное - совпадение с программой до копейки: примеры в fixtures/money.json
// генерирует Go (internal/converter/jsparity_test.go) тем же кодом, что считает в программе.
// Запуск: node --test tests/frontend/
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const root = path.join(__dirname, '..', '..');
const load = () => import(pathToFileURL(path.join(root, 'site', 'src', 'scripts', 'rates-core.js')).href);
const fixture = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'money.json'), 'utf8'));

test('пересчёт совпадает с Go на всех примерах', async () => {
  const core = await load();
  assert.ok(fixture.convert.length >= 2000);
  for (const c of fixture.convert) {
    const where = `сумма ${c.a}, курс ${c.v}/${c.n}`;
    assert.equal(core.unitRate(c.v, c.n), c.r, `курс за единицу: ${where}`);
    assert.equal(core.roundCents(c.a), c.c, `округление суммы: ${where}`);
    if (c.err) continue;
    assert.equal(core.multiplyKopecks(c.c, c.r), c.rub, `рубли: ${where}`);
    assert.equal(core.formatResult(c.c, c.r, 'USD', c.rub), c.f, `строка: ${where}`);
  }
});

test('ошибки суммы совпадают с Go', async () => {
  const core = await load();
  const records = [['2025-01-10', 1]];
  for (const c of fixture.convert) {
    const resp = core.convert({ amount: c.a, currency: 'USD', date: '10.01.2025' }, () => records.map(([d]) => [d, c.v, c.n]), '2025-01-10');
    const want = c.err === 'too_small' ? core.MESSAGES.amountTooSmall : c.err === 'too_large' ? core.MESSAGES.amountTooLarge : '';
    assert.equal(resp.error, want, `сумма ${c.a}, курс ${c.v}/${c.n}`);
    if (!c.err) assert.equal(resp.targetAmountRUB, c.rub);
  }
});

test('разность до копейки совпадает с Go', async () => {
  const core = await load();
  for (const [a, b, d] of fixture.subtract) {
    assert.equal(core.subtractKopecks(a, b), d, `${a} - ${b}`);
  }
  assert.equal(core.subtractKopecks(80538.1, 79901.2), 636.9);
});

// Реальные записи ЦБ (доллар): 29.12.2024, 10.01.2025, 11.01.2025 (суббота), 14.01.2025
const usd = [
  ['2024-12-29', 101.6797],
  ['2025-01-10', 102.2911],
  ['2025-01-11', 101.9146],
  ['2025-01-14', 102.7081],
];
const cny = [['2006-05-11', 33.7674, 10]];
const recordsFor = (code) => ({ USD: usd, CNY: cny })[code] ?? null;

test('курс на дату: выходные и праздники берут последний установленный', async () => {
  const core = await load();
  const cases = [
    ['2025-01-01', '2024-12-29'],
    ['2025-01-09', '2024-12-29'],
    ['2025-01-12', '2025-01-11'],
    ['2025-01-13', '2025-01-11'],
    ['2025-01-14', '2025-01-14'],
  ];
  for (const [iso, want] of cases) assert.equal(core.findRate(usd, iso).date, want, iso);
  assert.equal(core.findRate(usd, '2024-12-28'), null);
  assert.equal(core.findRate(cny, '2006-05-11').rate, 3.37674);
});

test('convert: ответ того же вида, что App.Convert', async () => {
  const core = await load();
  const resp = core.convert({ amount: 1500, currency: 'USD', date: '12.01.2025', refDate: '10.01.2025' }, recordsFor, '2025-01-20');
  assert.deepEqual(resp, {
    success: true,
    result: '152 871,90 руб. ($1 500,00 по курсу 101,9146)',
    error: '',
    sourceAmount: 1500,
    targetAmountRUB: 152871.9,
    rate: 101.9146,
    currency: 'USD',
    currencySymbol: '$',
    nominal: 1,
    nominalRate: 101.9146,
    requestedDate: '12.01.2025',
    actualDate: '11.01.2025',
    hasReference: true,
    refRate: 102.2911,
    refAmountRUB: 153436.65,
    refDiffRUB: -564.75,
    refRequestedDate: '10.01.2025',
    refActualDate: '10.01.2025',
    refError: '',
  });
});

test('convert и getRate: ошибки как в программе', async () => {
  const core = await load();
  const today = '2025-01-20';
  const err = (req) => core.convert({ amount: 100, currency: 'USD', date: '14.01.2025', ...req }, recordsFor, today).error;
  assert.equal(err({ date: '22.01.2025' }), 'Дата не может быть позже завтрашней');
  assert.equal(err({ date: '30.06.1992' }), 'ЦБ РФ не публиковал курсы на выбранную дату');
  assert.equal(err({ date: '01.07.1992' }), 'ЦБ РФ не публиковал курс этой валюты на выбранную дату');
  assert.equal(err({ date: '31.02.2025' }), 'Неверный формат даты: 31.02.2025. Используйте формат ДД.ММ.ГГГГ');
  assert.equal(err({ date: '1.01.2025' }), 'Неверный формат даты: 1.01.2025. Используйте формат ДД.ММ.ГГГГ');
  assert.equal(err({ currency: 'RUB' }), 'Неподдерживаемая валюта: RUB');
  assert.equal(err({ currency: 'usd' }), 'Неподдерживаемая валюта: usd');
  assert.equal(err({ currency: 'GBP' }), 'ЦБ РФ не публиковал курс этой валюты на выбранную дату'); // нет в архиве
  assert.equal(err({ currency: 'EUR' }), 'ЦБ РФ не публиковал курс этой валюты на выбранную дату');
  assert.equal(err({ amount: 0 }), 'Сумма должна быть положительным числом');
  assert.equal(err({ amount: Number.NaN }), 'Сумма должна быть положительным числом');
  assert.equal(err({ amount: 0.004 }), 'Сумма должна быть не меньше 0,01');
  assert.equal(err({ amount: 1e13 }), 'Сумма слишком велика');
  assert.equal(err({ amount: 1e11 }), 'Сумма слишком велика'); // рубли больше 1e13

  const ref = core.convert({ amount: 100, currency: 'USD', date: '14.01.2025', refDate: '2025-01-10' }, recordsFor, today);
  assert.equal(ref.success, true);
  assert.equal(ref.hasReference, false);
  assert.equal(ref.refError, 'Неверный формат референсной даты: 2025-01-10');
  const refFuture = core.convert({ amount: 100, currency: 'USD', date: '14.01.2025', refDate: '25.01.2025' }, recordsFor, today);
  assert.equal(refFuture.refError, 'Дата не может быть позже завтрашней');

  assert.deepEqual(core.getRate('USD', '13.01.2025', recordsFor, today), { success: true, rate: 101.9146, nominal: 1, nominalRate: 101.9146, actualDate: '11.01.2025', error: '' });
  assert.equal(core.getRate('CNY', '10.05.2006', recordsFor, today).error, 'ЦБ РФ не публиковал курс этой валюты на выбранную дату');
  assert.equal(core.getRate('USD', '22.01.2025', recordsFor, today).error, 'Дата не может быть позже завтрашней');
});

test('addDays: через месяц, год и 29 февраля', async () => {
  const core = await load();
  assert.equal(core.addDays('2025-01-31', 1), '2025-02-01');
  assert.equal(core.addDays('2024-12-31', 1), '2025-01-01');
  assert.equal(core.addDays('2024-03-01', -1), '2024-02-29');
});

test('ratePending: как в программе, будние дни по Москве', async () => {
  const core = await load();
  // [запрошено, последний курс, сегодня по Москве, ждём ли курс]
  const cases = [
    ['2025-01-14', '2025-01-11', '2025-01-13', true], // понедельник: курс на вторник ещё будет
    ['2025-01-13', '2025-01-11', '2025-01-12', false], // воскресенье: на понедельник действует субботний
    ['2025-01-11', '2025-01-10', '2025-01-10', true], // пятница: курс на субботу ещё будет
    ['2025-01-12', '2025-01-11', '2025-01-11', false], // суббота: на воскресенье действует субботний
    ['2025-01-13', '2025-01-11', '2025-01-13', false], // запрошено сегодня: ждать нечего
    ['2025-01-15', '2025-01-15', '2025-01-14', false], // курс на завтра уже есть
  ];
  for (const [iso, actual, from, want] of cases) assert.equal(core.ratePending(iso, actual, from), want, `${iso} ${actual} ${from}`);
});

test('курс на завтра: есть в архиве - пересчёт, нет - своё сообщение', async () => {
  const core = await load();
  const pending = 'ЦБ РФ ещё не установил курс на завтра или он ещё не попал в архив сайта. Обычно курс появляется во второй половине рабочего дня';
  // Вторник 14.01: курса на среду в архиве ещё нет
  assert.equal(core.getRate('USD', '15.01.2025', recordsFor, '2025-01-14').error, pending);
  assert.equal(core.convert({ amount: 100, currency: 'USD', date: '15.01.2025' }, recordsFor, '2025-01-14').error, pending);
  const ref = core.convert({ amount: 100, currency: 'USD', date: '14.01.2025', refDate: '15.01.2025' }, recordsFor, '2025-01-14');
  assert.equal(ref.success, true);
  assert.equal(ref.refError, pending);
  // Курс на среду вышел
  const withNext = () => [...usd, ['2025-01-15', 101.6]];
  assert.deepEqual(core.getRate('USD', '15.01.2025', withNext, '2025-01-14'), { success: true, rate: 101.6, nominal: 1, nominalRate: 101.6, actualDate: '15.01.2025', error: '' });
  // Воскресенье 12.01: на понедельник действует субботний курс, это не «ещё не установлен»
  assert.equal(core.getRate('USD', '13.01.2025', recordsFor, '2025-01-12').actualDate, '11.01.2025');
  // Восточнее Москвы уже суббота, в Москве ещё пятница и курс на субботу не вышел:
  // по местному дню (суббота) ждать было бы нечего, по московскому - курс ещё будет
  const toFriday = () => usd.slice(0, 2);
  assert.equal(core.getRate('USD', '12.01.2025', toFriday, '2025-01-11', '2025-01-10').error, pending);
  assert.equal(core.getRate('USD', '12.01.2025', toFriday, '2025-01-11').actualDate, '10.01.2025');
});

test('decOf: кратчайшая запись числа, включая экспоненту', async () => {
  const core = await load();
  assert.deepEqual(core.decOf(80.7225), { n: 807225n, s: 4 });
  assert.deepEqual(core.decOf(1e-7), { n: 1n, s: 7 });
  assert.deepEqual(core.decOf(1.5e21), { n: 1500000000000000000000n, s: 0 });
  assert.deepEqual(core.decOf(-636.9), { n: -6369n, s: 1 });
  assert.throws(() => core.decOf(Infinity));
});

test('yearsFor: свой год и предыдущий', async () => {
  const core = await load();
  assert.deepEqual(core.yearsFor('2025-01-05'), [2024, 2025]);
});

// Реальные курсы ЦБ на 09.12.2026: тенге за 100, иранский риал за 1 000 000, фунт за 1
test('валюты, которых нет в программе: курс за номинал ЦБ и код в строке результата', async () => {
  const core = await load();
  const recs = { KZT: [['2026-12-09', 18.2733, 100]], IRR: [['2026-12-09', 42.1054, 1000000]], GBP: [['2026-12-09', 105.4321]] };
  const rf = (c) => recs[c] ?? null;
  const kzt = core.convert({ amount: 10000, currency: 'KZT', date: '09.12.2026' }, rf, '2026-12-09');
  assert.equal(kzt.result, '1 827,33 руб. (10 000,00 KZT по курсу 18,2733 за 100 KZT)');
  assert.equal(kzt.rate, 0.182733);
  assert.equal(kzt.currencySymbol, '');
  assert.equal(kzt.nominal, 100);
  assert.equal(kzt.nominalRate, 18.2733);
  const irr = core.convert({ amount: 5000000, currency: 'IRR', date: '09.12.2026' }, rf, '2026-12-09');
  assert.equal(irr.result, '210,53 руб. (5 000 000,00 IRR по курсу 42,1054 за 1 000 000 IRR)');
  assert.equal(irr.rate, 0.0000421054);
  const gbp = core.convert({ amount: 1, currency: 'GBP', date: '09.12.2026' }, rf, '2026-12-09');
  assert.equal(gbp.result, '105,43 руб. (1,00 GBP по курсу 105,4321)');
  assert.deepEqual(core.getRate('IRR', '10.12.2026', rf, '2026-12-10'), {
    success: true, rate: 0.0000421054, nominal: 1000000, nominalRate: 42.1054, actualDate: '09.12.2026', error: '',
  });
  assert.equal(core.isCurrencyCode('KZT'), true);
  assert.equal(core.isCurrencyCode('RUB'), false);
  assert.equal(core.isCurrencyCode('kzt'), false);
});
