// Тесты site/scripts/sw-build.mjs - сборки dist/sw.js: какие страницы и файлы /_astro/
// попадают в список и когда меняется версия. Папка dist подменяется временной.
// Запуск: node --test tests/frontend/
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const load = () => import(pathToFileURL(path.join(__dirname, '..', '..', 'site', 'scripts', 'sw-build.mjs')).href);

const APP = (extra = '') => `<html><head><link rel="manifest" href="/manifest.webmanifest">
<link rel="preload" href="/_astro/fonts/a.woff2" as="font" crossorigin>
<style>@font-face{src:url(/_astro/fonts/a.woff2) format("woff2")}</style></head>
<body><img src="/_astro/logo.1.webp" srcset="/_astro/logo.1.webp 1x, /_astro/logo.2.webp 2x">
<script type="module" src="/_astro/app.js"></script>${extra}</body></html>`;

const made = [];
after(() => made.forEach((d) => fs.rmSync(d, { recursive: true, force: true })));

function dist(pages = { 'kurs/index.html': APP(), 'en/rates/index.html': APP(), 'index.html': '<img src="/_astro/shot.webp">' }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sw-build-'));
  made.push(dir);
  const put = (rel, body) => {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), body);
  };
  for (const [rel, body] of Object.entries(pages)) put(rel, body);
  for (const f of ['fonts/a.woff2', 'logo.1.webp', 'logo.2.webp', 'app.js', 'shot.webp']) put(`_astro/${f}`, `file ${f}`);
  put('favicon.ico', 'ico');
  return { dir, put };
}

test('astroRefs: ссылки из атрибутов, srcset и встроенного CSS, без повторов', async () => {
  const { astroRefs } = await load();
  assert.deepEqual(astroRefs(APP()), ['/_astro/app.js', '/_astro/fonts/a.woff2', '/_astro/logo.1.webp', '/_astro/logo.2.webp']);
});

test('pagePath: путь страницы из пути файла, разделители Windows тоже', async () => {
  const { pagePath } = await load();
  assert.equal(pagePath('index.html'), '/');
  assert.equal(pagePath(['kurs', 'dollar', 'index.html'].join(path.sep)), '/kurs/dollar/');
});

test('buildSw: в списке только страницы с манифестом и их файлы, sw.js = шапка + заготовка', async () => {
  const { buildSw } = await load();
  const d = dist();
  const { version, pages, precache } = await buildSw(d.dir);
  assert.deepEqual(pages, ['/en/rates/', '/kurs/']);
  assert.ok(!precache.includes('/_astro/shot.webp'), 'картинки главной не сохраняются');
  assert.deepEqual(precache, ['/en/rates/', '/kurs/', '/_astro/app.js', '/_astro/fonts/a.woff2', '/_astro/logo.1.webp', '/_astro/logo.2.webp', '/favicon.ico']);
  assert.match(version, /^[0-9a-f]{12}$/);
  const sw = fs.readFileSync(path.join(d.dir, 'sw.js'), 'utf8');
  assert.ok(sw.startsWith(`const VERSION = "${version}";\nconst PRECACHE = [`));
  assert.ok(sw.includes("self.addEventListener('install'"));
});

test('buildSw: версия меняется от содержимого страниц и файлов, а не от посторонних', async () => {
  const { buildSw } = await load();
  const d = dist();
  const v1 = (await buildSw(d.dir)).version;
  assert.equal((await buildSw(d.dir)).version, v1, 'та же сборка - та же версия');
  d.put('_astro/shot.webp', 'changed');
  assert.equal((await buildSw(d.dir)).version, v1);
  d.put('_astro/app.js', 'changed');
  const v2 = (await buildSw(d.dir)).version;
  assert.notEqual(v2, v1);
  d.put('kurs/index.html', APP('<p>new text</p>'));
  assert.notEqual((await buildSw(d.dir)).version, v2);
});

test('buildSw: нет страниц пересчёта или файла из ссылок - сборка падает', async () => {
  const { buildSw } = await load();
  await assert.rejects(buildSw(dist({ 'kurs/index.html': APP() }).dir), /нет страниц пересчёта/);
  const d = dist();
  d.put('kurs/index.html', APP('<script src="/_astro/missing.js"></script>'));
  await assert.rejects(buildSw(d.dir), /ENOENT/);
});
