// Проверка статической сборки. Запуск из site после npm run build.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const read = (file) => readFileSync(join('dist', file), 'utf8');
const origin = 'https://curva.info';
const pairs = [['/', '/en/'], ['/kurs/', '/en/rates/']];
const errors = [];
const check = (condition, where, label) => {
  if (!condition) errors.push(`${where} - ${label}`);
};
const attr = (tag, key) => tag?.match(new RegExp(`\\s${key}="([^"]*)"`))?.[1];
const links = (text) => [...text.matchAll(/<(?:xhtml:)?link\b[^>]*>/g)].map(([tag]) => tag);
const locales = (text) => links(text).filter((tag) => attr(tag, 'hreflang'))
  .map((tag) => attr(tag, 'hreflang') + '=' + attr(tag, 'href')).sort().join(' ');
const expected = new Set(pairs.flat());
const urls = new Set();
const titles = new Set();
const descriptions = new Set();
const sitemap = read('sitemap-0.xml');
check(read('robots.txt').includes('Sitemap: ' + origin + '/sitemap-index.xml'), 'robots.txt', 'адрес карты');
check(read('sitemap-index.xml').includes('<loc>' + origin + '/sitemap-0.xml</loc>'), 'sitemap-index.xml', 'адрес карты');
for (const [entry] of sitemap.matchAll(/<url>.*?<\/url>/gs)) {
  const url = entry.match(/<loc>(.*?)<\/loc>/)?.[1];
  if (!url?.startsWith(origin + '/') || !url.endsWith('/') || /[?#]/.test(url)) {
    errors.push('Некорректный адрес в карте');
    continue;
  }
  const route = new URL(url).pathname;
  check(!urls.has(route) && route !== '/404/', route, 'повтор или служебный адрес');
  urls.add(route);
  const html = read(route + 'index.html');
  const head = html.split('</head>')[0];
  const lang = route.startsWith('/en/') ? 'en' : 'ru';
  const canonical = links(head).filter((tag) => attr(tag, 'rel') === 'canonical');
  check(canonical.length === 1 && attr(canonical[0], 'href') === url, route, 'canonical');
  check(!/name="robots"[^>]*noindex/i.test(head), route, 'noindex');
  check(html.includes('<html lang="' + lang + '"'), route, 'язык');
  const title = head.match(/<title>(.+?)<\/title>/)?.[1];
  const description = head.match(/<meta name="description" content="([^"]+)"/)?.[1];
  check(title && !titles.has(title), route, 'заголовок отсутствует или повторяется');
  check(description && !descriptions.has(description), route, 'описание отсутствует или повторяется');
  titles.add(title);
  descriptions.add(description);
  check((html.match(/<h1\b/g) || []).length === 1, route, 'нужен один h1');
  const pair = pairs.find((items) => items.includes(route));
  const langs = pair ? 'en=' + origin + pair[1] + ' ru=' + origin + pair[0] : '';
  check(locales(entry) === langs, route, 'языки в карте');
  check(locales(head) === (pair ? langs + ' x-default=' + origin + pair[0] : ''), route, 'языки в head');
  const schema = [...head.matchAll(/<script type="application\/ld\+json">(.+?)<\/script>/gs)].flatMap((m) => JSON.parse(m[1]));
  const app = schema.find((item) => item['@type']?.endsWith('Application'));
  if (route === '/' || route === '/en/') {
    check(app?.['@type'] === 'SoftwareApplication' && app.inLanguage === 'ru', route, 'язык программы');
    if (lang === 'en') check(['USD', 'EUR', 'CNY'].every((code) => title?.includes(code)), route, 'валюты Windows в title');
  }
  if (html.includes('id="calc"')) {
    check(app?.['@type'] === 'WebApplication' && app.inLanguage === lang && app.url === url, route, 'веб-приложение');
    const offer = html.match(/<section class="app"[^>]*>(.*?)<\/section>/s)?.[1];
    check(['USD', 'EUR', 'CNY'].every((word) => offer?.includes(word)), route, 'валюты рядом с загрузками');
    for (const file of ['CurRate-Setup.exe', 'CurRate.exe']) {
      check(offer?.includes(`href="/download/${file}"`), route, `нет ссылки на ${file}`);
    }
  }
}
for (const route of expected) check(urls.has(route), route, 'нет в карте');
check(/name="robots"[^>]*noindex/i.test(read('404.html')), '404.html', 'нет noindex');
if (errors.length) {
  console.error(errors.join('\n'));
  process.exitCode = 1;
} else {
  console.log(`Проверено страниц: ${urls.size}. Языковых пар: ${pairs.length}.`);
}
