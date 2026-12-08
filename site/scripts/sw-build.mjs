// Сборка service worker (интеграция Astro, шаг astro:build:done). Страницы, где подключён
// манифест приложения (страницы пересчёта), и их файлы /_astro/ попадают в список PRECACHE;
// VERSION - хэш их содержимого и заготовки site/src/sw.js. Результат - dist/sw.js.
import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const TEMPLATE = fileURLToPath(new URL('../src/sw.js', import.meta.url));
/** Файлы вне /_astro/, которые страница пересчёта грузит сама: без них без сети в консоли ошибка. */
const EXTRA = ['/favicon.ico'];

/** Файлы /_astro/, на которые ссылается страница: в атрибутах, srcset и встроенном CSS. */
export function astroRefs(html) {
  return [...new Set(html.match(/\/_astro\/[^"'()\s>,]+/g) ?? [])].sort();
}

/** Страница приложения - та, где подключён манифест (KursPage.astro). */
export const isAppPage = (html) => /<link rel="manifest"/.test(html);

/** "kurs/dollar/index.html" -> "/kurs/dollar/" (разделители Windows тоже). */
export const pagePath = (rel) => `/${rel.split(sep).join('/').replace(/index\.html$/, '')}`;

const sha = (data) => createHash('sha256').update(data).digest('hex');

/**
 * Пишет dir/sw.js. Возвращает { version, pages, precache }.
 * Ошибка, если страниц приложения нет или файл из ссылок не найден: такую сборку не выкладывать.
 */
export async function buildSw(dir, template = TEMPLATE) {
  const files = (await readdir(dir, { recursive: true })).filter((f) => f.endsWith('index.html'));
  const pages = [];
  const assets = new Set();
  for (const f of files.sort()) {
    const html = await readFile(join(dir, f), 'utf8');
    if (!isAppPage(html)) continue;
    pages.push(pagePath(f));
    astroRefs(html).forEach((a) => assets.add(a));
  }
  if (!pages.includes('/kurs/') || !pages.includes('/en/rates/')) {
    throw new Error(`sw: нет страниц пересчёта с манифестом (найдено: ${pages.join(', ') || 'ничего'})`);
  }
  const precache = [...pages, ...[...assets].sort(), ...EXTRA];
  const code = await readFile(template, 'utf8');
  const hash = createHash('sha256').update(code);
  for (const p of precache) {
    const file = join(dir, ...p.split('/').filter(Boolean), p.endsWith('/') ? 'index.html' : '');
    hash.update(`${p}\0${sha(await readFile(file))}\n`);
  }
  const version = hash.digest('hex').slice(0, 12);
  const head = `const VERSION = ${JSON.stringify(version)};\nconst PRECACHE = ${JSON.stringify(precache, null, 1)};\n\n`;
  await writeFile(join(dir, 'sw.js'), head + code);
  return { version, pages, precache };
}

/** @returns {import('astro').AstroIntegration} */
export default function offline() {
  return {
    name: 'curva-offline',
    hooks: {
      'astro:build:done': async ({ dir, logger }) => {
        const { version, pages, precache } = await buildSw(fileURLToPath(dir));
        logger.info(`sw.js ${version}: страниц ${pages.length}, файлов ${precache.length}`);
      },
    },
  };
}
