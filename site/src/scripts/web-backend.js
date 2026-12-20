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
   * Предыдущий год нужен только до первого курса в году, например в январские праздники.
   * Нет валюты в архиве - null (rates-core ответит «курс не публиковался» или «не поддерживается»).
   */
  async function recordsFor(code, isos) {
    const m = await meta();
    const cur = m.currencies.find((c) => c.code === code);
    if (!cur) return null;
    const parts = new Map();
    const lastYear = Number(cur.last.slice(0, 4));
    async function load(y) {
      if (!cur.years.includes(y) || parts.has(y)) return;
      let records = await year(code, y);
      // Если файл последнего года отстал от meta.json, перечитываем его мимо кэша.
      // Иначе вместо свежего курса можно было бы показать прежний.
      if (y === lastYear && behind(records, isos, cur.last)) {
        records = await year(code, y, true);
        if (behind(records, isos, cur.last)) throw new Error(`${code}: в сохранённом архиве нет курсов после ${lastDate(records)}`);
      }
      parts.set(y, records);
    }

    const dates = isos
      .filter((iso) => !cur.first || iso >= cur.first)
      .map((iso) => {
        const [prev, y] = yearsFor(iso);
        return { iso, prev, y };
      });
    await Promise.all([...new Set(dates.map((d) => d.y))].map(load));
    const early = dates.filter(({ iso, y }) => !parts.get(y)?.some(([date]) => date <= iso));
    await Promise.all([...new Set(early.map((d) => d.prev))].map(load));
    return [...parts.keys()].sort((a, b) => a - b).flatMap((y) => parts.get(y));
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
