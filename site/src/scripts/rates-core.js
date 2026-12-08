// Пересчёт по курсу ЦБ в браузере - тот же расчёт, что в программе (internal/converter, internal/app).
// Деньги считаются десятично на BigInt: сумма и курс берутся по их кратчайшей записи
// (как decimalRat в Go), произведение округляется до копеек, половина - от нуля.
// Совпадение с Go до копейки проверяет tests/frontend/rates-core.test.js на примерах,
// которые генерирует internal/converter/jsparity_test.go.
// Модуль без зависимостей и без обращений к сети: курсы ему передаёт вызывающий код.

/** Сумма и результат от этого порога теряют копейки во float64 (maxExactKopecks в Go). */
export const MAX_EXACT = 1e13;

/** С этой даты ЦБ устанавливает официальный курс; раньше XML_daily отвечает «Error in parameters». */
export const FIRST_RATE_DATE = '1992-07-01';

export const SYMBOLS = { USD: '$', EUR: '€', CNY: '¥', RUB: '₽' };

/** Код валюты ЦБ (три латинские буквы, не рубль); есть ли курс - решает архив. */
export function isCurrencyCode(c) {
  return typeof c === 'string' && /^[A-Z]{3}$/.test(c) && c !== 'RUB';
}

/** Тексты ошибок - как translateError в internal/app/app.go. */
export const MESSAGES = {
  invalidAmount: 'Сумма должна быть положительным числом',
  amountTooSmall: 'Сумма должна быть не меньше 0,01',
  amountTooLarge: 'Сумма слишком велика',
  dateInFuture: 'Дата не может быть позже завтрашней',
  // В программе: «ЦБ РФ ещё не установил курс на завтра...». Сайт берёт курс из архива,
  // который обновляется несколько раз в день, поэтому курс мог выйти, но ещё не попасть в архив.
  ratePending: 'ЦБ РФ ещё не установил курс на завтра или он ещё не попал в архив сайта. Обычно курс появляется во второй половине рабочего дня',
  noRates: 'ЦБ РФ не публиковал курсы на выбранную дату',
  rateNotFound: 'ЦБ РФ не публиковал курс этой валюты на выбранную дату',
  unsupported: (c) => `Неподдерживаемая валюта: ${c}`,
  badDate: (d) => `Неверный формат даты: ${d}. Используйте формат ДД.ММ.ГГГГ`,
  badRefDate: (d) => `Неверный формат референсной даты: ${d}`,
};

// --- Десятичные числа: { n: BigInt, s: число знаков после запятой }, значение n / 10^s ---

/** Точное десятичное значение числа по его кратчайшей записи: 80.7225 -> 807225 / 10^4. */
export function decOf(x) {
  if (!Number.isFinite(x)) throw new RangeError(`не конечное число: ${x}`);
  let str = String(x);
  let neg = false;
  if (str[0] === '-') {
    neg = true;
    str = str.slice(1);
  }
  const [mant, expStr] = str.split('e');
  const [ip, fp = ''] = mant.split('.');
  let n = BigInt(ip + fp);
  let s = fp.length - (expStr ? Number(expStr) : 0);
  if (s < 0) {
    n *= 10n ** BigInt(-s);
    s = 0;
  }
  return { n: neg ? -n : n, s };
}

function decMul(a, b) {
  return { n: a.n * b.n, s: a.s + b.s };
}

function decSub(a, b) {
  const s = Math.max(a.s, b.s);
  return { n: a.n * 10n ** BigInt(s - a.s) - b.n * 10n ** BigInt(s - b.s), s };
}

/** Округление до places знаков, половина - от нуля (big.Rat.FloatString в Go). Результат в единицах 10^-places. */
function roundUnits(d, places) {
  const shift = d.s - places;
  if (shift <= 0) return d.n * 10n ** BigInt(-shift);
  const div = 10n ** BigInt(shift);
  const neg = d.n < 0n;
  const abs = neg ? -d.n : d.n;
  let q = abs / div;
  if ((abs % div) * 2n >= div) q += 1n;
  return neg ? -q : q;
}

/** Десятичная строка из целых единиц 10^-places: (12345n, 2) -> "123.45". */
function unitsToString(u, places) {
  const neg = u < 0n;
  const digits = (neg ? -u : u).toString().padStart(places + 1, '0');
  const ip = digits.slice(0, digits.length - places);
  const fp = digits.slice(digits.length - places);
  return (neg ? '-' : '') + (places ? `${ip}.${fp}` : ip);
}

/** Ближайший double к значению, округлённому до копеек (roundKopecks в Go). */
function kopecksToNumber(d) {
  return Number(unitsToString(roundUnits(d, 2), 2));
}

/** Сумма, округлённая до сотых: 1234.567 -> 1234.57 (roundCents). */
export function roundCents(amount) {
  return kopecksToNumber(decOf(amount));
}

/** Точное произведение суммы и курса, округлённое до копеек (multiplyKopecks). */
export function multiplyKopecks(amount, rate) {
  return kopecksToNumber(decMul(decOf(amount), decOf(rate)));
}

/** Разность двух сумм в рублях до копейки (SubtractKopecks). */
export function subtractKopecks(a, b) {
  return kopecksToNumber(decSub(decOf(a), decOf(b)));
}

/** Курс за одну единицу: Value / Nominal десятично, ближайший double (unitRate / divideNominal). */
export function unitRate(value, nominal = 1) {
  if (nominal <= 1) return value;
  const d = decOf(value);
  const p = Math.log10(nominal);
  if (Number.isInteger(p)) return Number(unitsToString(d.n, d.s + p));
  // Номинал не степень 10 (у ЦБ не встречается): 40 лишних знаков хватает для верного округления
  const extra = 40;
  const q = (d.n * 10n ** BigInt(extra)) / BigInt(nominal);
  return Number(unitsToString(q, d.s + extra));
}

function groupThousands(intPart) {
  return intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}

/** "1 000,50": два знака, разделитель тысяч - пробел (formatNumber). */
export function formatNumber(num) {
  const [ip, fp] = unitsToString(roundUnits(decOf(num), 2), 2).split('.');
  return `${groupThousands(ip)},${fp}`;
}

/** Курс: не меньше 4 знаков и дальше все значащие, до 8: "80,7220", "4,31075" (formatRate). */
export function formatRate(rate) {
  const [ip, fp] = unitsToString(roundUnits(decOf(rate), 8), 8).split('.');
  return `${ip},${fp.replace(/0+$/, '').padEnd(4, '0')}`;
}

/**
 * "80 722,00 руб. ($1 000,00 по курсу 80,7220)" (FormatResult). Валюты, которых нет в программе,
 * пишутся кодом после суммы, а курс - за номинал ЦБ, как в его таблице:
 * "1 827,33 руб. (10 000,00 KZT по курсу 18,2733 за 100 KZT)".
 */
export function formatResult(amount, rate, currency, rub, nominal = 1, value = rate) {
  if (currency in SYMBOLS) return `${formatNumber(rub)} руб. (${SYMBOLS[currency]}${formatNumber(amount)} по курсу ${formatRate(rate)})`;
  const per = nominal > 1 ? `${formatRate(value)} за ${groupThousands(String(nominal))} ${currency}` : formatRate(rate);
  return `${formatNumber(rub)} руб. (${formatNumber(amount)} ${currency} по курсу ${per})`;
}

// --- Даты и курсы ---

/** "ДД.ММ.ГГГГ" -> "ГГГГ-ММ-ДД" или null, строго как time.Parse("02.01.2006"). */
export function parseRuDate(s) {
  const m = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(s ?? '');
  if (!m) return null;
  const [, dd, mm, yyyy] = m;
  const d = new Date(Date.UTC(Number(yyyy), Number(mm) - 1, Number(dd)));
  if (d.getUTCFullYear() !== Number(yyyy) || d.getUTCMonth() !== Number(mm) - 1 || d.getUTCDate() !== Number(dd)) return null;
  return `${yyyy}-${mm}-${dd}`;
}

export function isoToRu(iso) {
  const [y, m, d] = iso.split('-');
  return `${d}.${m}.${y}`;
}

/**
 * Курс, действующий на дату iso: последняя запись архива с датой не позже iso.
 * records - записи архива [дата, курс] или [дата, курс, номинал] по возрастанию даты.
 */
export function findRate(records, iso) {
  let lo = 0;
  let hi = records.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (records[mid][0] <= iso) lo = mid + 1;
    else hi = mid;
  }
  if (lo === 0) return null;
  const [date, value, nominal = 1] = records[lo - 1];
  return { date, rate: unitRate(value, nominal), value, nominal };
}

/** День iso, сдвинутый на n дней: "2025-01-31", 1 -> "2025-02-01". */
export function addDays(iso, n) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/**
 * Как ratePending в internal/converter: курс на iso ещё может выйти, хотя последний курс
 * установлен за более раннюю дату actual. ЦБ ставит курс в будний день W на день W+1
 * (в пятницу - на субботу, он действует по понедельник). Курс ещё будет, если начиная с дня
 * from (сегодня по Москве) и раньше iso есть будний день W, чей курс (W+1) новее actual.
 */
export function ratePending(iso, actual, from) {
  for (let w = from; w < iso; w = addDays(w, 1)) {
    const wd = new Date(`${w}T00:00:00Z`).getUTCDay();
    if (wd !== 0 && wd !== 6 && addDays(w, 1) > actual) return true;
  }
  return false;
}

/**
 * Курс на дату или текст ошибки: порядок проверок как в Converter.GetRate.
 * Дата - не позже завтрашней по часам пользователя, готовность курса - по Москве.
 */
function rateOn(records, iso, today, mskToday) {
  if (iso > addDays(today, 1)) return { error: MESSAGES.dateInFuture };
  const found = records ? findRate(records, iso) : null;
  if (!found) return { error: iso < FIRST_RATE_DATE ? MESSAGES.noRates : MESSAGES.rateNotFound };
  if (found.date < iso && ratePending(iso, found.date, mskToday)) return { error: MESSAGES.ratePending };
  return found;
}

/** Пересчёт суммы на дату: проверки и округления как в Converter.Convert. */
function convertOn(amount, records, iso, today, mskToday) {
  if (typeof amount !== 'number' || !Number.isFinite(amount) || amount <= 0) return { error: MESSAGES.invalidAmount };
  const cents = roundCents(amount);
  if (cents <= 0) return { error: MESSAGES.amountTooSmall };
  if (cents >= MAX_EXACT) return { error: MESSAGES.amountTooLarge };
  const r = rateOn(records, iso, today, mskToday);
  if (r.error) return r;
  const rub = multiplyKopecks(cents, r.rate);
  if (rub >= MAX_EXACT) return { error: MESSAGES.amountTooLarge };
  return { amount: cents, rate: r.rate, rub, date: r.date, value: r.value, nominal: r.nominal };
}

/**
 * Ответ того же вида, что App.Convert в программе (ConvertResponse), плюс курс за номинал ЦБ:
 * nominal и nominalRate (у программы номинал всегда 1 или курс за единицу).
 * req: { amount, currency, date: "ДД.ММ.ГГГГ", refDate? }; recordsFor(code) - записи архива
 * валюты (или null, если валюты нет); today - сегодняшняя дата "ГГГГ-ММ-ДД" по часам пользователя,
 * mskToday - она же по Москве (по умолчанию today).
 */
export function convert(req, recordsFor, today, mskToday = today) {
  const currency = req.currency;
  if (!isCurrencyCode(currency)) return { success: false, error: MESSAGES.unsupported(currency) };
  const iso = parseRuDate(req.date);
  if (!iso) return { success: false, error: MESSAGES.badDate(req.date) };
  const records = recordsFor(currency);
  const main = convertOn(req.amount, records, iso, today, mskToday);
  if (main.error) return { success: false, error: main.error };
  const resp = {
    success: true,
    result: formatResult(main.amount, main.rate, currency, main.rub, main.nominal, main.value),
    error: '',
    sourceAmount: main.amount,
    targetAmountRUB: main.rub,
    rate: main.rate,
    currency,
    currencySymbol: SYMBOLS[currency] ?? '',
    nominal: main.nominal,
    nominalRate: main.value,
    requestedDate: req.date,
    actualDate: isoToRu(main.date),
    hasReference: false,
    refRate: 0,
    refAmountRUB: 0,
    refDiffRUB: 0,
    refRequestedDate: '',
    refActualDate: '',
    refError: '',
  };
  if (req.refDate) {
    resp.refRequestedDate = req.refDate;
    const refIso = parseRuDate(req.refDate);
    if (!refIso) {
      resp.refError = MESSAGES.badRefDate(req.refDate);
      return resp;
    }
    const ref = convertOn(req.amount, records, refIso, today, mskToday);
    if (ref.error) {
      resp.refError = ref.error;
      return resp;
    }
    resp.hasReference = true;
    resp.refRate = ref.rate;
    resp.refAmountRUB = ref.rub;
    resp.refDiffRUB = subtractKopecks(main.rub, ref.rub);
    resp.refActualDate = isoToRu(ref.date);
  }
  return resp;
}

/** Ответ того же вида, что App.GetRate (RateResponse), плюс курс за номинал ЦБ (nominal, nominalRate). */
export function getRate(currency, date, recordsFor, today, mskToday = today) {
  if (!isCurrencyCode(currency)) return { success: false, rate: 0, actualDate: '', error: MESSAGES.unsupported(currency) };
  const iso = parseRuDate(date);
  if (!iso) return { success: false, rate: 0, actualDate: '', error: MESSAGES.badDate(date) };
  const r = rateOn(recordsFor(currency), iso, today, mskToday);
  if (r.error) return { success: false, rate: 0, actualDate: '', error: r.error };
  return { success: true, rate: r.rate, nominal: r.nominal, nominalRate: r.value, actualDate: isoToRu(r.date), error: '' };
}

/**
 * Годы архива, нужные для даты: свой год и предыдущий (курс на 1-9 января
 * обычно установлен в конце прошлого года).
 */
export function yearsFor(iso) {
  const y = Number(iso.slice(0, 4));
  return [y - 1, y];
}
