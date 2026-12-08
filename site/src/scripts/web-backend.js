// Источник курсов для страницы пересчёта: те же методы и та же форма ответа, что у App
// в программе (Convert -> ConvertResponse, GetRate -> RateResponse), только курсы берутся
// не у ЦБ, а из статического архива /rates/v1/, который собирает cmd/ratesgen.
import { convert, getRate, parseRuDate, yearsFor } from './rates-core.js';

/** Сегодняшняя дата по часам пользователя: так же «будущее» определяет программа. */
export function todayIso(now = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
}

/** Сегодняшняя дата по Москве (UTC+3, без перехода на летнее время): по ней ЦБ устанавливает курс. */
export function moscowIso(now = new Date()) {
  return new Date(now.getTime() + 3 * 3600 * 1000).toISOString().slice(0, 10);
}

/**
 * @param {string} base - адрес архива, например "/rates/v1/"
 * @param {typeof fetch} fetchImpl
 */
/** Через сколько вкладка заново спрашивает meta.json: архив обновляется несколько раз в день. */
export const META_TTL_MS = 30 * 60 * 1000;

export function createWebBackend(base = '/rates/v1/', fetchImpl = (...a) => fetch(...a), now = () => Date.now()) {
  let metaPromise = null;
  let metaAt = 0;
  let checked = '';
  const years = new Map(); // "USD/2025" -> Promise<записи>

  async function getJSON(path, reload = false) {
    const res = await (reload ? fetchImpl(base + path, { cache: 'no-cache' }) : fetchImpl(base + path));
    if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
    return res.json();
  }

  /**
   * meta.json: какие валюты и годы есть в архиве и когда его проверяли. Сбой не запоминается.
   * Во вкладке, открытой долго, meta.json перечитывается; архив обновился - годовые файлы тоже.
   */
  function meta() {
    if (!metaPromise || now() - metaAt > META_TTL_MS) {
      metaAt = now();
      metaPromise = getJSON('meta.json').then(
        (m) => {
          if (checked && m.checked !== checked) years.clear();
          checked = m.checked;
          return m;
        },
        (e) => {
          metaPromise = null;
          throw e;
        },
      );
    }
    return metaPromise;
  }

  function year(code, y, reload = false) {
    const key = `${code}/${y}`;
    if (reload || !years.has(key)) {
      const p = getJSON(`${code}/${y}.json`, reload).then((f) => f.r);
      p.catch(() => years.delete(key));
      years.set(key, p);
    }
    return years.get(key);
  }

  /**
   * Записи архива, достаточные для дат isos: по каждой дате свой и предыдущий год.
   * Нет валюты в архиве - null (rates-core ответит «курс не публиковался» или «не поддерживается»).
   */
  async function recordsFor(code, isos) {
    const m = await meta();
    const cur = m.currencies.find((c) => c.code === code);
    if (!cur) return null;
    const want = [...new Set(isos.flatMap((iso) => yearsFor(iso)).filter((y) => cur.years.includes(y)))].sort((a, b) => a - b);
    let parts = await Promise.all(want.map((y) => year(code, y)));
    // Файл последнего года растёт каждый день. Если он старше meta.json (копия, сохранённая для
    // работы без сети, или кэш браузера), курсов после его последней даты в нём нет, хотя архив
    // их знает, и страница показала бы прежний курс как действующий. Перечитываем мимо кэша,
    // не вышло - ошибка. Файлы прошлых лет не растут; у ежемесячных курсов они и кончаются не 31.12.
    const i = want.indexOf(Number(cur.last.slice(0, 4)));
    const stale = () => i >= 0 && behind(parts[i], isos, cur.last);
    if (stale()) {
      parts = await Promise.all(want.map((y, k) => (k === i ? year(code, y, true) : year(code, y))));
      if (stale()) throw new Error(`${code}: в сохранённом архиве нет курсов после ${lastDate(parts[i])}`);
    }
    return parts.flat();
  }

  const lastDate = (records) => records.reduce((d, r) => (r[0] > d ? r[0] : d), '');
  /** Последняя дата в файле раньше последней в архиве (last из meta.json), а нужна дата позже неё. */
  const behind = (records, isos, last) => {
    const end = lastDate(records);
    return end < last && isos.some((iso) => iso > end);
  };

  const isoOf = (date) => parseRuDate(date) ?? '0000-00-00';

  return {
    meta,
    /** Как App.Convert: { amount, currency, date: "ДД.ММ.ГГГГ", refDate? }. */
    async Convert(req) {
      const isos = [isoOf(req.date)];
      if (req.refDate) isos.push(isoOf(req.refDate));
      const records = await recordsFor(req.currency, isos);
      return convert(req, () => records, todayIso(), moscowIso());
    },
    /** Как App.GetRate(currency, "ДД.ММ.ГГГГ"). */
    async GetRate(currency, date) {
      const records = await recordsFor(currency, [isoOf(date)]);
      return getRate(currency, date, () => records, todayIso(), moscowIso());
    },
  };
}
