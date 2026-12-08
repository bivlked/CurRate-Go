// Service worker страниц пересчёта: страницы и курсы открываются без сети.
// Это заготовка: сборка (site/scripts/sw-build.mjs) ставит перед ней VERSION и PRECACHE
// и пишет dist/sw.js. Правила - site/DESIGN.md, раздел «Без интернета».
/* global VERSION, PRECACHE */

const PAGES = `curva-${VERSION}`; // страницы и файлы /_astro/ этой сборки сайта
const RATES = 'curva-rates-v1'; // архив курсов: общий для всех сборок, переживает обновления
const TIMEOUT_MS = 4000; // столько ждём сеть, прежде чем отдать сохранённую копию
const WARM_WAIT_MS = 10000; // столько установка ждёт курсы: страницы уже сохранены, курсы докачаются позже
const WARM = ['USD', 'EUR', 'CNY']; // курсы этих валют за текущий и прошлый год сохраняются сразу
const META = new URL('/rates/v1/meta.json', self.location.origin).href;
const WARMED = new URL('/rates/v1/warmed', self.location.origin).href; // метка: для какого meta.checked сохранены WARM

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      await (await caches.open(PAGES)).addAll(PRECACHE);
      // Курсы - по возможности и не дольше WARM_WAIT_MS: без них страницы всё равно сохранены
      const rates = fetch(META)
        .then((res) => (res.ok ? store(RATES, META, res).then((r) => warm(r.clone())) : null))
        .catch(() => {});
      await Promise.race([rates, new Promise((resolve) => setTimeout(resolve, WARM_WAIT_MS))]);
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k.startsWith('curva-') && k !== PAGES && k !== RATES).map((k) => caches.delete(k))),
    ),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || req.headers.has('range')) return;
  const url = new URL(req.url);
  // Чужие адреса (Метрика) и файлы программы SW не трогает
  if (url.origin !== self.location.origin || url.pathname.startsWith('/download/')) return;

  if (req.mode === 'navigate') {
    // Страницы - только из набора этой сборки: сохранённая на ходу страница могла бы ссылаться
    // на файлы /_astro/ новой сборки, которых в кэше нет. ?sum=...&cur=... - та же страница.
    event.respondWith(networkFirst(fetch(req), PAGES, url.origin + url.pathname));
  } else if (url.pathname.startsWith('/rates/v1/')) {
    // Новый meta.json - архив обновился: обновляем и сохранённые курсы WARM, чтобы без сети
    // они не отстали от meta.json (страница такой разрыв замечает и считать отказывается)
    let warming = null;
    const net = fetch(req).then(async (res) => {
      if (!res.ok || res.type !== 'basic') return res;
      await store(RATES, url.href, res);
      if (url.href === META) warming = warm(res.clone());
      return res;
    });
    event.waitUntil(net.then(() => warming).catch(() => {}));
    event.respondWith(networkFirst(net, RATES, url.href, complete));
  } else if (url.pathname.startsWith('/_astro/') || PRECACHE.includes(url.pathname)) {
    // Файлы с хэшем в имени не меняются, остальные из набора меняются вместе со сборкой: копия набора верна
    event.respondWith(caches.open(PAGES).then((c) => c.match(url.href)).then((hit) => hit ?? fetch(req)));
  }
});

/** Сохраняет копию ответа; не вышло (нет места) - ответ сети всё равно отдаётся странице. */
async function store(cacheName, key, res) {
  try {
    await (await caches.open(cacheName)).put(key, res.clone());
  } catch (e) {
    console.warn('sw: не сохранено', key, e);
  }
  return res;
}

/**
 * Свежий ответ сети (и переадресация, и 404 - тоже ответ), а если сети нет, сервер ответил 5xx
 * или молчит дольше TIMEOUT_MS - копия из кэша cacheName. Копии нет - ждём сеть до конца.
 */
async function networkFirst(net, cacheName, key, usable = () => true) {
  const saved = () =>
    caches
      .open(cacheName)
      .then((c) => c.match(key))
      .then((hit) => (hit && usable(key, hit) ? hit : undefined));
  net.catch(() => {}); // сеть может отказать уже после того, как отдана копия
  let timer;
  const slow = new Promise((resolve) => {
    timer = setTimeout(resolve, TIMEOUT_MS, null);
  });
  try {
    const res = await Promise.race([net, slow]);
    if (res && res.status < 500) return res;
    return (await saved()) ?? res ?? net;
  } catch (e) {
    const hit = await saved();
    if (hit) return hit;
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

const mskYear = (ms) => new Date(ms + 3 * 3600 * 1000).getUTCFullYear();

/**
 * Годится ли сохранённая копия годового файла. Файл года Y, скачанный до конца года Y (заголовок Date),
 * после Нового года неполон в конце: декабрьских курсов после дня скачивания в нём нет, а страница
 * проверяет полноту только у файла последнего года. Такую копию не отдаём - страница напишет, что
 * курсов нет, а не покажет прежний курс. warm() перекачивает такие файлы при первой же связи.
 */
function complete(url, res) {
  const y = Number(url.match(/\/(\d{4})\.json$/)?.[1]);
  const got = Date.parse(res.headers.get('date') ?? '');
  if (!y || Number.isNaN(got)) return true;
  return mskYear(got) > y || mskYear(Date.now()) <= y;
}

/**
 * Под новый meta.json из res: курсы WARM за текущий и прошлый год и все уже сохранённые файлы этих лет
 * (валюты, по которым считали) - мимо кэша браузера, чтобы без сети они не отстали от meta.json.
 * Файл прошлого года дописывается до 31 декабря: сохранённый в декабре в январе уже неполный.
 * Метка WARMED ставится, только когда сохранено всё; для того же meta.checked второй раз не качаем.
 */
async function warm(res) {
  const meta = await res.json();
  const cache = await caches.open(RATES);
  const done = await cache.match(WARMED);
  if (done && (await done.text()) === meta.checked) return;
  const y = new Date().getFullYear();
  const recent = (u) => Number(u.match(/\/(\d{4})\.json$/)?.[1]) >= y - 1;
  const files = new Set(
    meta.currencies
      .filter((c) => WARM.includes(c.code))
      .flatMap((c) => [y - 1, y].filter((x) => c.years.includes(x)).map((x) => new URL(`/rates/v1/${c.code}/${x}.json`, META).href)),
  );
  for (const req of await cache.keys()) if (recent(req.url)) files.add(req.url);
  await Promise.all(
    [...files].map(async (f) => {
      const r = await fetch(f, { cache: 'no-cache' });
      if (!r.ok) throw new Error(`${f}: HTTP ${r.status}`);
      await cache.put(f, r);
    }),
  );
  await cache.put(WARMED, new Response(meta.checked));
}
