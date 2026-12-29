// Страница пересчёта /kurs/ и /en/rates/. Разбор суммы и маска даты - код программы
// (frontend/scripts/utils.js), расчёт - rates-core.js через web-backend.js, ответы той же
// формы, что у программы. Пересчёт идёт сразу при вводе, без кнопки.
import { parseAmount, formatDateInput, isValidDateChar, isValidDateFormat } from '../../../frontend/scripts/utils.js';
import { FIRST_RATE_DATE, MESSAGES, addDays, formatNumber, isoToRu, parseRuDate, ratePending, SYMBOLS } from './rates-core.js';
import { createWebBackend, todayIso } from './web-backend.js';
import { createCalendar } from './calendar.js';
import { CURRENCIES, SIGNS } from './currencies.js';

/** Код -> [код, название, name, «за 100 тенге»] */
const CUR = new Map(CURRENCIES.map((c) => [c[0], c]));

/** Номинал ЦБ: 10 000 по-русски, 10,000 по-английски; пробелы неразрывные, число не рвётся переносом. */
const nomText = (n, lang) => n.toLocaleString(lang === 'en' ? 'en-US' : 'ru-RU').replace(/\s/g, '\u00a0');

/** Архив старше этого считается устаревшим: генератор запускается несколько раз в день. */
const STALE_MS = 36 * 3600 * 1000;

const EN_ERRORS = {
  [MESSAGES.invalidAmount]: 'The amount must be a positive number',
  [MESSAGES.amountTooSmall]: 'The amount must be at least 0.01',
  [MESSAGES.amountTooLarge]: 'The amount is too large',
  [MESSAGES.dateInFuture]: 'The date cannot be later than tomorrow',
  [MESSAGES.ratePending]:
    'The Bank of Russia has not set tomorrow’s rate yet, or it has not reached this site’s archive. It usually appears in the second half of the working day',
  [MESSAGES.noRates]: 'The Bank of Russia set no rates for this date',
  [MESSAGES.rateNotFound]: 'The Bank of Russia set no rate for this currency on this date',
};

const enNum = (n, d) => n.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });

/**
 * Курс: 4 знака, как у ЦБ, но без потери знаков курса за единицу при номинале 10 и 100
 * (старые курсы юаня за 10 юаней: 33,7674 / 10 = 3,37674).
 */
const rateText = (r, locale) => r.toLocaleString(locale, { minimumFractionDigits: 4, maximumFractionDigits: 6, useGrouping: false });

/**
 * Сравнение курсов точно до 1e-8: compareRates программы считает в 0,000001 ₽ (её трём валютам
 * хватает), а здесь валюты любые, курс за единицу при номинале 100 и больше бывает длиннее.
 */
function compareExact(rate, refRate) {
  const u = Math.round(rate * 1e8);
  const r = Math.round(refRate * 1e8);
  if (!(u > 0 && r > 0)) return null;
  const d = u - r;
  return { direction: d > 0 ? 'up' : d < 0 ? 'down' : 'equal', diff: Math.abs(d) / 1e8, percent: (Math.abs(d) / r) * 100 };
}

const TEXT = {
  ru: {
    num: (n) => formatNumber(n),
    rate: (r) => rateText(r, 'ru-RU'),
    rub: (n) => `${formatNumber(n)} ₽`,
    /** «за 100 тенге» после курса, если ЦБ даёт курс не за одну единицу */
    per: (n, code) => (n > 1 ? ` за\u00a0${nomText(n, 'ru')} ${CUR.get(code)?.[3] ?? code}` : ''),
    err: (e) => e,
    rateOn: (d, r) => `Курс ЦБ на ${d}: ${r}`,
    rateFrom: (actual, d, r) => `Курс ЦБ за ${actual}: ${r} (на ${d} курс не устанавливался)`,
    rateNotYet: (actual, d, r) => `Последний курс в архиве - за ${actual}: ${r}. Курс на ${d} ещё не загружен`,
    monthly: (d) => `. До ${d} ЦБ устанавливал курс этой валюты раз в месяц`,
    meta: (amt, rate, actual, req) =>
      `${amt} по курсу ${rate} · ${actual === req ? `курс за ${actual}` : `курс фактически за ${actual} (запрошено ${req})`}`,
    metaNotYet: (amt, rate, actual, req) => `${amt} по курсу ${rate} · последний курс в архиве, за ${actual}: курс на ${req} ещё не загружен`,
    rateCmp: (dir, diff, pct, ref) =>
      dir === 'equal' ? `Курс такой же, как на ${ref}` : `Курс ${dir === 'up' ? 'выше' : 'ниже'}, чем на ${ref}, на ${diff} (${pct})`,
    pct: (p) => (p > 0 && p < 0.005 ? 'менее 0,01%' : `${formatNumber(p)}%`),
    sumCmp: (diff, more, refSum, ref) =>
      diff === 0
        ? `Столько же, сколько по курсу на ${ref}`
        : `На ${formatNumber(Math.abs(diff))} ₽ ${more ? 'больше' : 'меньше'}, чем по курсу на ${ref} (${refSum})`,
    copyLine: (r) => r.result,
    badSum: 'Введите сумму числом, например 1 500 или 1500,50',
    badDate: 'Неверная дата. Формат ДД.ММ.ГГГГ',
    loading: 'Загружаю курсы…',
    offline: 'Не удалось загрузить курсы. Проверьте подключение к интернету.',
    copied: 'Строка результата скопирована',
    copyFail: 'Не удалось скопировать',
    linkCopied: 'Ссылка скопирована',
    shareFail: 'Не удалось открыть меню отправки. Попробуйте скопировать ссылку.',
    staleResult: 'Данные изменились. Проверьте новый расчёт.',
    updated: (d) => `Архив курсов обновлён ${d}.`,
    stale: (d) => `Архив курсов обновлялся ${d}: курсы за последние дни могут отсутствовать.`,
  },
  en: {
    num: (n) => enNum(n, 2),
    rate: (r) => rateText(r, 'en-US'),
    rub: (n) => `${enNum(n, 2)} ₽`,
    per: (n, code) => (n > 1 ? ` per\u00a0${nomText(n, 'en')} ${code}` : ''),
    err: (e) => EN_ERRORS[e] ?? 'Could not convert this amount',
    rateOn: (d, r) => `Bank of Russia rate for ${d}: ${r}`,
    rateFrom: (actual, d, r) => `Rate set for ${actual}: ${r} (no rate was set for ${d})`,
    rateNotYet: (actual, d, r) => `The latest rate in the archive is for ${actual}: ${r}. The rate for ${d} is not loaded yet`,
    monthly: (d) => `. Until ${d} the Bank of Russia set this rate once a month`,
    meta: (amt, rate, actual, req) =>
      `${amt} at ${rate} · ${actual === req ? `rate for ${actual}` : `rate set for ${actual} (you asked for ${req})`}`,
    metaNotYet: (amt, rate, actual, req) => `${amt} at ${rate} · the latest rate in the archive, for ${actual}: the rate for ${req} is not loaded yet`,
    rateCmp: (dir, diff, pct, ref) =>
      dir === 'equal' ? `Same rate as on ${ref}` : `The rate is ${diff} ${dir === 'up' ? 'higher' : 'lower'} than on ${ref} (${pct})`,
    pct: (p) => (p > 0 && p < 0.005 ? 'under 0.01%' : `${enNum(p, 2)}%`),
    sumCmp: (diff, more, refSum, ref) =>
      diff === 0
        ? `The same as at the rate for ${ref}`
        : `${enNum(Math.abs(diff), 2)} ₽ ${more ? 'more' : 'less'} than at the rate for ${ref} (${refSum})`,
    copyLine: (r) =>
      r.currencySymbol
        ? `${enNum(r.targetAmountRUB, 2)} RUB (${r.currencySymbol}${enNum(r.sourceAmount, 2)} at ${rateText(r.rate, 'en-US')})`
        : `${enNum(r.targetAmountRUB, 2)} RUB (${enNum(r.sourceAmount, 2)} ${r.currency} at ${r.nominal > 1 ? `${rateText(r.nominalRate, 'en-US')} per ${nomText(r.nominal, 'en')} ${r.currency}` : rateText(r.rate, 'en-US')})`,
    badSum: 'Type the amount as a number, for example 1500 or 1,500.50',
    badDate: 'Invalid date. Use DD.MM.YYYY',
    loading: 'Loading rates…',
    offline: 'Could not load the rates. Check your internet connection.',
    copied: 'Result copied',
    copyFail: 'Could not copy',
    linkCopied: 'Link copied',
    shareFail: 'Could not open the share menu. Try copying the link.',
    staleResult: 'The inputs changed. Check the new result.',
    updated: (d) => `Rates archive updated ${d}.`,
    stale: (d) => `The rates archive was last updated ${d}, so the latest days may be missing.`,
  },
};

const $ = (root, sel) => root.querySelector(sel);

/** Последний день, который можно выбрать: завтра, как в программе (курс на завтра ЦБ ставит днём раньше). */
const lastDay = () => addDays(todayIso(), 1);

/** Маска даты ДД.ММ.ГГГГ как в программе: фильтр цифр по позиции, автоточки, разбор вставки. */
function bindDateMask(input, onChange) {
  input.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.key.length !== 1) return;
    const start = input.selectionStart ?? 0;
    if (!isValidDateChar(input.value, e.key, start, input.selectionEnd ?? start)) e.preventDefault();
  });
  // Вставку не перехватываем (браузер и менеджеры паролей этого не любят): вставленный текст
  // приводится к ДД.ММ.ГГГГ здесь же. ISO-дату из буфера (2025-01-10) переставляем.
  input.addEventListener('input', (e) => {
    const iso = /^\s*(\d{4})-(\d{2})-(\d{2})\s*$/.exec(input.value);
    if (iso) input.value = `${iso[3]}.${iso[2]}.${iso[1]}`;
    else formatDateInput(input);
    onChange(e);
  });
  input.addEventListener('focus', () => input.select());
}

/** Значок календаря: прозрачное поле type=date поверх значка открывает системный выбор даты. */
function bindPicker(picker, input, onChange) {
  if (!picker) return;
  const sync = () => {
    const iso = parseRuDate(input.value);
    picker.value = iso ?? '';
    picker.max = lastDay();
  };
  picker.addEventListener('focus', sync);
  picker.addEventListener('click', () => {
    sync();
    try {
      picker.showPicker?.();
    } catch {
      // старый браузер: остаётся обычное поле даты
    }
  });
  picker.addEventListener('change', (e) => {
    if (!picker.value) return;
    input.value = isoToRu(picker.value);
    onChange(e);
  });
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

// В ссылку идут округлённая исходная сумма и даты запроса, даже если на выходных курс за другой день.
function calculationLink(result) {
  const url = new URL(location.origin);
  url.pathname = location.pathname;
  const fields = new URLSearchParams({
    v: '1',
    cur: result.currency,
    sum: String(result.sourceAmount),
    date: result.requestedDate,
  });
  if (result.hasReference) fields.set('ref', result.refRequestedDate);
  url.hash = fields.toString();
  return url.href;
}

export function initKurs(root) {
  const lang = root.dataset.lang === 'en' ? 'en' : 'ru';
  const t = TEXT[lang];
  const backend = createWebBackend(root.dataset.base || '/rates/v1/');
  const defaultCur = CUR.has(root.dataset.cur) ? root.dataset.cur : 'USD'; // страница валюты задаёт свою

  const el = {
    curs: root.querySelectorAll('input[name="cur"]'),
    more: $(root, '#k-more'),
    curX: $(root, '#k-cur-x'),
    dlg: $(root, '#k-cur-dlg'),
    q: $(root, '#k-cur-q'),
    list: $(root, '#k-cur-list'),
    none: $(root, '#k-cur-none'),
    sum: $(root, '#k-sum'),
    suffix: $(root, '#k-suffix'),
    sumErr: $(root, '#k-sum-err'),
    date: $(root, '#k-date'),
    datePick: $(root, '#k-date-pick'),
    rate: $(root, '#k-rate'),
    refBox: $(root, '#k-ref-box'),
    ref: $(root, '#k-ref'),
    refPick: $(root, '#k-ref-pick'),
    refRate: $(root, '#k-ref-rate'),
    rateCmp: $(root, '#k-rate-cmp'),
    result: $(root, '#k-result'),
    rub: $(root, '#k-rub'),
    meta: $(root, '#k-meta'),
    sumCmp: $(root, '#k-sum-cmp'),
    error: $(root, '#k-error'),
    actions: $(root, '#k-actions'),
    copy: $(root, '#k-copy'),
    share: $(root, '#k-share'),
    shareDlg: $(root, '#k-share-dlg'),
    linkCopy: $(root, '#k-link-copy'),
    linkSend: $(root, '#k-link-send'),
    linkError: $(root, '#k-link-error'),
    status: $(root, '#k-status'),
    retry: $(root, '#k-retry'),
    updated: $(root, '#k-updated'),
  };

  let last = null; // последний успешный ConvertResponse
  let submitted = null;
  const counted = new Set();
  const session = () => document.documentElement.dataset.statsSession;
  function goal(name, started, once = false) {
    if (!started || started !== session() || counted.has(name)) return;
    const event = new CustomEvent('curva:goal', { detail: name, cancelable: true });
    if (!document.dispatchEvent(event) && once) counted.add(name);
  }
  let seq = 0; // номер расчёта: ответы на устаревший ввод отбрасываются
  let statusTimer = 0;
  let checkedIso = ''; // дата (МСК) последней проверки архива: курсы на более поздние даты могли ещё не попасть в него

  // Валюта из списка встаёт четвёртой кнопкой рядом с USD, EUR и CNY и остаётся там,
  // пока не выбрана другая из списка: к ней можно вернуться одним нажатием
  const currency = () => [...el.curs].find((c) => c.checked)?.value || 'USD';
  function setCurrency(code) {
    let radio = [...el.curs].find((c) => c.value === code);
    if (!radio) {
      radio = el.curX.querySelector('input');
      radio.value = code;
      // Знак <b> есть в разметке: у созданного из кода элемента не было бы класса
      // scoped-стилей Astro, и правило для узкого экрана на него не действовало бы
      const span = el.curX.querySelector('span');
      span.firstChild.nodeValue = `${code} `;
      span.querySelector('b').textContent = SIGNS[code] ?? '';
      el.curX.hidden = false;
      el.curX.parentElement.classList.add('four');
    }
    radio.checked = true;
  }

  /** Список валют: поиск по коду и названию, стрелки и Enter, выбор закрывает окно. */
  const items = [...el.list.querySelectorAll('button')];
  const visible = () => items.filter((b) => !b.parentElement.hidden);
  function filter() {
    const q = el.q.value.trim().toLowerCase().replaceAll('ё', 'е');
    for (const b of items) b.parentElement.hidden = q !== '' && !b.dataset.q.includes(q);
    el.none.hidden = visible().length > 0;
  }
  function openList() {
    el.q.value = '';
    filter();
    for (const b of items) b.setAttribute('aria-current', String(b.dataset.code === currency()));
    el.dlg.showModal();
    el.q.focus();
  }
  function pick(code, event) {
    el.dlg.close();
    setCurrency(code);
    recalc(event);
  }
  el.more.addEventListener('click', openList);
  el.q.addEventListener('input', filter);
  el.q.addEventListener('keydown', (e) => {
    const v = visible();
    if (e.key === 'Enter' && v.length) {
      e.preventDefault();
      pick(v[0].dataset.code, e);
    } else if (e.key === 'ArrowDown' && v.length) {
      e.preventDefault();
      v[0].focus();
    }
  });
  el.list.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-code]');
    if (b) pick(b.dataset.code, e);
  });
  el.list.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const v = visible();
    const i = v.indexOf(document.activeElement);
    if (e.key === 'ArrowUp' && i <= 0) el.q.focus();
    else v[Math.min(v.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1))]?.focus();
  });
  el.dlg.querySelector('[data-close]').addEventListener('click', () => el.dlg.close());
  // Нажатие мимо окна (по затемнению) закрывает его
  el.dlg.addEventListener('click', (e) => e.target === el.dlg && el.dlg.close());

  // Календарь: выбор дня ставит дату курса или дату сравнения - по переключателю над сеткой
  const calTarget = () => root.querySelector('input[name="cal-target"]:checked')?.value ?? 'main';
  const calendar = createCalendar($(root, '#k-cal'), {
    lang,
    min: FIRST_RATE_DATE,
    today: todayIso,
    max: lastDay,
    onPick(day, event) {
      const input = calTarget() === 'ref' ? el.ref : el.date;
      if (input === el.ref) el.refBox.open = true;
      input.value = isoToRu(day);
      recalc(event);
    },
  });
  // Выбрали «дату сравнения» - раскрываем её поле, чтобы было видно, куда встанет дата
  for (const r of root.querySelectorAll('input[name="cal-target"]')) r.addEventListener('change', () => r.value === 'ref' && (el.refBox.open = true));
  const validDate = (input) => {
    const v = input.value.trim();
    return isValidDateFormat(v) && parseRuDate(v) <= lastDay() ? v : null;
  };

  function say(text, keep = false) {
    clearTimeout(statusTimer);
    el.status.textContent = text;
    if (!keep && text) statusTimer = setTimeout(() => (el.status.textContent = ''), 3000);
  }

  function showError(text) {
    el.error.textContent = text;
    el.error.hidden = !text;
  }

  function setResult(resp) {
    el.copy.disabled = false;
    el.result.classList.remove('pending');
    last = resp;
    el.result.classList.toggle('empty', !resp);
    el.actions.hidden = !resp;
    if (!resp) {
      el.rub.textContent = '-';
      el.meta.textContent = '';
      el.sumCmp.hidden = true;
      return;
    }
    el.rub.textContent = t.rub(resp.targetAmountRUB);
    const amt = resp.currencySymbol ? `${resp.currencySymbol}${t.num(resp.sourceAmount)}` : `${t.num(resp.sourceAmount)} ${resp.currency}`;
    el.meta.textContent = (notYet(resp.actualDate, resp.requestedDate) ? t.metaNotYet : t.meta)(
      amt,
      price(resp, resp.currency),
      resp.actualDate,
      resp.requestedDate,
    );
    const showRef = resp.hasReference && resp.refRequestedDate !== resp.requestedDate;
    el.sumCmp.hidden = !showRef;
    if (showRef) {
      el.sumCmp.className = `cmp ${resp.refDiffRUB === 0 ? 'eq' : resp.refDiffRUB > 0 ? 'up' : 'down'}`;
      el.sumCmp.textContent = t.sumCmp(resp.refDiffRUB, resp.refDiffRUB > 0, t.rub(resp.refAmountRUB), resp.refRequestedDate);
    }
  }

  /**
   * Курс взят за более раннюю дату, а после проверки архива ЦБ мог установить курс на запрошенную:
   * то же правило ratePending, что у программы, только отсчёт от дня проверки архива, а не от сегодня.
   */
  const notYet = (actual, date) => actual !== date && checkedIso !== '' && ratePending(parseRuDate(date), parseRuDate(actual), checkedIso);

  /**
   * Курс для показа: за номинал ЦБ, как в его таблице («18,2733 ₽ за 100 тенге»). Три валюты
   * программы - за единицу, как в программе (старые курсы юаня за 10 юаней - за 1 юань).
   */
  const nominalOf = (r, code) => (code in SYMBOLS ? 1 : r.nominal ?? 1);
  function price(r, code) {
    const n = nominalOf(r, code);
    return `${t.rate(n > 1 ? r.nominalRate : r.rate)} ₽${t.per(n, code)}`;
  }

  /** dailyFrom - с какого дня курс валюты ежедневный (meta.json), если раньше в архиве ежемесячные курсы. */
  function rateLine(r, date, code, dailyFrom) {
    if (!r.success) return t.err(r.error);
    const value = price(r, code);
    const monthly = dailyFrom && parseRuDate(r.actualDate) < dailyFrom ? t.monthly(isoToRu(dailyFrom)) : '';
    if (r.actualDate === date) return t.rateOn(date, value) + monthly;
    return (notYet(r.actualDate, date) ? t.rateNotYet : t.rateFrom)(r.actualDate, date, value) + monthly;
  }

  const fields = () => [currency(), el.sum.value.trim(), el.date.value.trim(), el.ref.value.trim()];
  let previous = [];
  let revision = 0;
  let pendingComparison;
  function countVisibleComparison() {
    if (!pendingComparison || !el.refBox.open || el.rateCmp.hidden) return;
    goal('compare-manual-v1', pendingComparison, true);
    pendingComparison = undefined;
  }
  el.refBox.addEventListener('toggle', countVisibleComparison);
  async function recalc(event) {
    pendingComparison = undefined;
    const id = ++seq;
    const started = session();
    const input = fields();
    const changed = input.some((value, i) => value !== previous[i]);
    if (changed) revision++;
    previous = input;
    // Пока идёт расчёт, нельзя копировать или отправлять прежний результат.
    if (el.shareDlg.open) el.shareDlg.close();
    el.share.hidden = document.documentElement.dataset.linkReader !== 'v1' || !el.shareDlg.showModal;
    el.copy.disabled = el.share.disabled = true;
    submitted = null;
    el.result.classList.add('pending');
    el.suffix.textContent = SIGNS[currency()] ?? currency();
    const cur = currency();
    const date = validDate(el.date);
    const refRaw = el.ref.value.trim();
    const ref = validDate(el.ref);

    // Сумма: пусто - просто нет результата, ошибка - подсказка под полем
    const raw = el.sum.value.trim();
    const amount = raw ? parseAmount(raw) : null;
    const sumBad = raw !== '' && amount === null;
    el.sum.setAttribute('aria-invalid', String(sumBad));
    el.sumErr.hidden = !sumBad;

    // Дописанная, но недопустимая дата: будущая - своим текстом, как в программе
    const dateProblem = (input, ok) => {
      const v = input.value.trim();
      if (ok || v.length !== 10) return '';
      return isValidDateFormat(v) ? t.err(MESSAGES.dateInFuture) : t.badDate;
    };
    const dateBad = dateProblem(el.date, date);
    el.date.setAttribute('aria-invalid', String(Boolean(dateBad)));
    const refBad = dateProblem(el.ref, ref);
    el.ref.setAttribute('aria-invalid', String(Boolean(refBad)));
    calendar.set({ main: date ? parseRuDate(date) : '', ref: ref ? parseRuDate(ref) : '' });

    try {
      const [main, refR] = await Promise.all([
        date ? backend.GetRate(cur, date) : null,
        ref ? backend.GetRate(cur, ref) : null,
      ]);
      if (id !== seq) return;
      const m = await backend.meta();
      checkedIso = m.checked.slice(0, 10); // RFC 3339 по Москве: первые 10 знаков - дата МСК
      if (id !== seq) return;
      const dailyFrom = m.currencies.find((c) => c.code === cur)?.daily_from;
      el.retry.hidden = true;
      el.rate.textContent = main ? rateLine(main, date, cur, dailyFrom) : dateBad;
      el.refRate.textContent = refR ? rateLine(refR, ref, cur, dailyFrom) : refBad;
      el.rate.classList.toggle('bad', Boolean(dateBad) || main?.success === false);
      el.refRate.classList.toggle('bad', Boolean(refBad) || refR?.success === false);

      // Разница курсов - за тот же номинал, что у курса на основную дату
      const n = main?.success ? nominalOf(main, cur) : 1;
      const cmp = main?.success && refR?.success ? compareExact(main.rate * n, refR.rate * n) : null;
      el.rateCmp.hidden = !cmp || ref === date;
      if (cmp) {
        el.rateCmp.className = `cmp ${cmp.direction === 'equal' ? 'eq' : cmp.direction}`;
        el.rateCmp.textContent = t.rateCmp(cmp.direction, `${t.rate(cmp.diff)} ₽${t.per(n, cur)}`, t.pct(cmp.percent), ref);
      }

      if (!amount || !date || !main?.success) {
        // Причина (нет курса на дату, неверная дата) уже видна под полем даты
        setResult(null);
        showError('');
        // Разница курсов видна и без суммы. Не учитываем ошибочный ввод.
        if (!raw && cmp && date !== ref && event?.isTrusted && changed &&
            fields().every((value, i) => value === input[i])) {
          pendingComparison = started;
          countVisibleComparison();
        }
        return;
      }
      const resp = await backend.Convert({ amount, currency: cur, date, refDate: ref ?? '' });
      if (id !== seq) return;
      if (!resp.success) {
        setResult(null);
        showError(t.err(resp.error));
        return;
      }
      showError('');
      setResult(resp);
      submitted = { raw, cur, date, refRaw };
      el.share.disabled = Boolean(refRaw && !resp.hasReference);
      if (fields().some((value, i) => value !== input[i])) return;
      goal('calc-web', started, true);
      // Автозагрузка, повтор после ошибки и возврат в окно не считаются ручным вводом.
      if (event?.isTrusted && changed && (!refRaw || (refR?.success && resp.hasReference))) {
        goal('calc-manual-v1', started, true);
        if (ref && date !== ref) goal('compare-manual-v1', started, true);
      }
    } catch (e) {
      if (id !== seq) return;
      console.warn('rates:', e);
      setResult(null);
      el.rate.textContent = '';
      el.refRate.textContent = '';
      el.rateCmp.hidden = true;
      showError(t.offline);
      el.retry.hidden = false;
    }
  }

  async function showUpdated() {
    try {
      const m = await backend.meta();
      const at = new Date(m.checked);
      const p = (n) => String(n).padStart(2, '0');
      const when = `${p(at.getDate())}.${p(at.getMonth() + 1)}.${at.getFullYear()} ${p(at.getHours())}:${p(at.getMinutes())}`;
      const stale = Date.now() - at.getTime() > STALE_MS;
      el.updated.textContent = stale ? t.stale(when) : t.updated(when);
      el.updated.classList.toggle('stale', stale);
    } catch {
      // ошибку загрузки покажет recalc
    }
  }

  function fillFromLink() {
    const fields = {};
    document.dispatchEvent(new CustomEvent('curva:read', { detail: fields }));
    const { cur, sum, date, ref } = fields;
    const valid = (!cur || CUR.has(cur)) && (!date || isValidDateFormat(date)) && (!ref || isValidDateFormat(ref));
    setCurrency(valid && cur ? cur : defaultCur);
    el.date.value = valid && date ? date : isoToRu(todayIso());
    el.ref.value = valid && ref ? ref : '';
    el.refBox.open = Boolean(el.ref.value);
    // Три цифры после точки могут означать тысячи для parseAmount. В ссылке точка всегда десятичная.
    const value = valid && sum ? sum.replace(/\.(\d{3})$/, '.$10') : '';
    el.sum.value = lang === 'en' ? value : value.replace('.', ',');
  }

  fillFromLink();
  document.addEventListener('curva:link', () => {
    fillFromLink();
    recalc();
  });

  for (const c of el.curs) c.addEventListener('change', recalc);
  el.sum.addEventListener('input', recalc);
  bindDateMask(el.date, recalc);
  bindDateMask(el.ref, recalc);
  bindPicker(el.datePick, el.date, recalc);
  bindPicker(el.refPick, el.ref, recalc);
  root.querySelector('form')?.addEventListener('submit', (e) => e.preventDefault());
  el.retry.addEventListener('click', () => {
    showError('');
    recalc();
    showUpdated();
  });

  // Автозаполнение может изменить поле без события input.
  function currentResult() {
    if (!last || !submitted) return false;
    if (el.sum.value.trim() === submitted.raw && currency() === submitted.cur &&
        el.date.value.trim() === submitted.date && el.ref.value.trim() === submitted.refRaw) return true;
    say(t.staleResult);
    recalc();
    return false;
  }
  el.copy.addEventListener('click', async () => {
    if (el.copy.disabled || !currentResult()) return;
    const started = session();
    const id = seq;
    const copied = await copyText(t.copyLine(last));
    if (id !== seq || !currentResult()) return;
    if (copied) goal('copy-success-v1', started);
    say(copied ? t.copied : t.copyFail);
  });

  el.linkSend.hidden = typeof navigator.share !== 'function';
  let sending = false;
  const readyToShare = () => !el.share.hidden && !el.share.disabled && !sending && currentResult();
  el.share.addEventListener('click', () => {
    if (!readyToShare()) return;
    say('');
    el.linkError.textContent = '';
    el.shareDlg.showModal();
  });
  $(root, '#k-share-close').addEventListener('click', () => el.shareDlg.close());

  async function shareLink(native) {
    if (!el.shareDlg.open || !readyToShare()) return;
    const url = calculationLink(last);
    const id = seq;
    const started = session();
    const version = revision;
    sending = true;
    el.linkError.textContent = '';
    try {
      if (native) {
        await navigator.share({ url });
      } else {
        await navigator.clipboard.writeText(url);
      }
      // Возврат из системного меню может сам запустить пересчёт тех же полей.
      if (version !== revision || fields().some((value, i) => value !== previous[i])) return;
      if (!native && (id !== seq || !currentResult())) return;
      goal(native ? 'share-handoff-v1' : 'copy-success-v1', started);
      if (id !== seq) return;
      el.shareDlg.close();
      if (!native) say(t.linkCopied);
    } catch (error) {
      if (id !== seq || (native && error?.name === 'AbortError')) return;
      el.linkError.textContent = native ? t.shareFail : t.copyFail;
    } finally {
      sending = false;
    }
  }
  el.linkCopy.addEventListener('click', () => shareLink(false));
  el.linkSend.addEventListener('click', () => shareLink(true));

  el.rate.textContent = t.loading;
  showUpdated();
  recalc();
  // Вкладку или приложение на телефоне открыли снова через часы: архив мог обновиться, а сохранённые курсы - устареть
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    showUpdated();
    recalc();
  });
}
