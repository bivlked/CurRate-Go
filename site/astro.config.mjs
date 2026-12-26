// @ts-check
import { defineConfig, fontProviders } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import offline from './scripts/sw-build.mjs';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { isAbsolute, join, normalize, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Разбор ввода на странице пересчёта - тот же код, что в программе (frontend/scripts/utils.js).
// Там это обычный скрипт с глобальными функциями, сюда он попадает модулем с явным экспортом.
const APP_UTILS = fileURLToPath(new URL('../frontend/scripts/utils.js', import.meta.url));
const APP_UTILS_EXPORTS = ['parseAmount', 'formatDateInput', 'isValidDateChar', 'isValidDateFormat'];
const appUtils = {
  name: 'curva-app-utils',
  /** @param {string} code @param {string} id */
  transform(code, id) {
    if (normalize(id.split('?')[0]) === normalize(APP_UTILS)) return `${code}
export { ${APP_UTILS_EXPORTS.join(', ')} };
`;
  },
};

// Архив курсов в astro dev: CURVA_RATES_DIR - папка, где лежит v1/ (вывод cmd/ratesgen -out).
// На сайте /rates/ отдаёт nginx из папки, которую обновляет генератор; в dist архив не попадает.
const RATES_DIR = process.env.CURVA_RATES_DIR;
/** @type {import('vite').Connect.NextHandleFunction} */
const serveRates = (req, res, next) => {
  const url = (req.url ?? '').split('?')[0];
  if (!RATES_DIR || !url.startsWith('/rates/')) return next();
  const root = resolve(RATES_DIR);
  const file = resolve(join(root, decodeURIComponent(url.slice('/rates/'.length))));
  const rel = relative(root, file);
  if (!rel || rel.startsWith('..') || isAbsolute(rel) || !existsSync(file) || !statSync(file).isFile()) return next();
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  createReadStream(file).pipe(res);
};
const ratesDev = {
  name: 'curva-rates-dev',
  /** @param {import('vite').ViteDevServer} server */
  configureServer(server) {
    server.middlewares.use(serveRates);
  },
};

// Шрифты из пакетов @fontsource: файлы лежат на нашем сервере, внешних запросов нет.
// Диапазоны latin/cyrillic - как у Google Fonts; браузер качает только нужное подмножество.
/** @template T @typedef {[T, ...T[]]} NonEmpty */
/** @type {Record<string, NonEmpty<string>>} */
const SUBSETS = {
  latin: ['U+0000-00FF', 'U+0131', 'U+0152-0153', 'U+02BB-02BC', 'U+02C6', 'U+02DA', 'U+02DC', 'U+0304', 'U+0308', 'U+0329', 'U+2000-206F', 'U+20AC', 'U+2122', 'U+2191', 'U+2193', 'U+2212', 'U+2215', 'U+FEFF', 'U+FFFD'],
  cyrillic: ['U+0301', 'U+0400-045F', 'U+0490-0491', 'U+04B0-04B1', 'U+2116'],
};

/** @param {string} name @param {string} pkg @param {number[]} weights @param {`--${string}`} cssVariable @param {string} generic */
const fontsource = (name, pkg, weights, cssVariable, generic) => {
  const variants = weights.flatMap((weight) =>
    Object.entries(SUBSETS).map(([subset, unicodeRange]) => ({
      weight,
      style: /** @type {const} */ ('normal'),
      display: /** @type {const} */ ('swap'),
      unicodeRange,
      /** @type {NonEmpty<string>} */
      src: [`./node_modules/@fontsource/${pkg}/files/${pkg}-${subset}-${weight}-normal.woff2`],
    })),
  );
  return {
    provider: fontProviders.local(),
    name,
    cssVariable,
    fallbacks: [generic],
    options: { variants: /** @type {NonEmpty<(typeof variants)[0]>} */ (variants) },
  };
};

export default defineConfig({
  site: 'https://curva.info',
  trailingSlash: 'always',
  // CSS всего 2,5 КБ в gzip: встроенный в html он не задерживает первую отрисовку отдельным запросом.
  build: { inlineStylesheets: 'always' },
  vite: { plugins: [appUtils, ratesDev], server: { fs: { allow: ['.', '../frontend/scripts'] } } },
  fonts: [
    fontsource('Unbounded', 'unbounded', [800], '--font-display', 'system-ui'),
    {
      // Переменный Manrope: один файл на диапазон вместо четырёх начертаний.
      provider: fontProviders.local(),
      name: 'Manrope',
      cssVariable: '--font-body',
      fallbacks: ['system-ui'],
      options: {
        variants: /** @type {const} */ (['latin', 'cyrillic']).map((subset) => ({
          weight: '200 800',
          style: /** @type {const} */ ('normal'),
          display: /** @type {const} */ ('swap'),
          unicodeRange: SUBSETS[subset],
          /** @type {NonEmpty<string>} */
          src: [`./node_modules/@fontsource-variable/manrope/files/manrope-${subset}-wght-normal.woff2`],
        })),
      },
    },
  ],
  i18n: { locales: ['ru', 'en'], defaultLocale: 'ru', routing: { prefixDefaultLocale: false } },
  integrations: [
    offline(),
    sitemap({
      filter: (p) => !p.endsWith('/404/'),
      i18n: { defaultLocale: 'ru', locales: { ru: 'ru', en: 'en' } },
      // Страница пересчёта по-английски живёт по другому адресу (/en/rates/, а не /en/kurs/),
      // поэтому пару языков для неё задаём сами: автоматика i18n её не находит.
      serialize(item) {
        const pair = ['https://curva.info/kurs/', 'https://curva.info/en/rates/'];
        if (pair.includes(item.url)) {
          item.links = [
            { lang: 'ru', url: pair[0] },
            { lang: 'en', url: pair[1] },
          ];
        }
        return item;
      },
    }),
  ],
});
