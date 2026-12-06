// Картинка превью для соцсетей и мессенджеров (Open Graph, 1200x630).
// Запуск из папки site: node scripts/og.mjs  ->  public/og.jpg и public/og-en.jpg
// Нужен Playwright из глобального @playwright/cli и установленный Chrome.
// Шаблон и тексты - scripts/og.html.
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';

const SITE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const { chromium } = require(
  path.join(execSync('npm root -g').toString().trim(), '@playwright/cli/node_modules/playwright'),
);

const IMAGES = [
  { lang: 'ru', out: 'public/og.jpg' },
  { lang: 'en', out: 'public/og-en.jpg' },
];

const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
for (const { lang, out } of IMAGES) {
  const url = pathToFileURL(path.join(SITE, 'scripts', 'og.html'));
  url.search = `lang=${lang}`;
  await page.goto(url.href);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForFunction(() => [...document.images].every((i) => i.complete && i.naturalWidth));
  await page.screenshot({ path: path.join(SITE, out), type: 'jpeg', quality: 88 });
  console.log(out);
}
await browser.close();
