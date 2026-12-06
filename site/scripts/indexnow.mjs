// Сообщает поисковикам (Яндекс, Bing и другим участникам IndexNow) об адресах сайта.
// Запуск из site после выкладки: node scripts/indexnow.mjs [адрес ...]
// Без аргументов берёт все адреса из dist/sitemap-0.xml.
import { readFileSync, readdirSync } from 'node:fs';

const HOST = 'curva.info';
const keyFile = readdirSync('public').find((f) => /^[0-9a-f]{32}\.txt$/.test(f));
if (!keyFile) throw new Error('В public нет файла ключа IndexNow');
const key = keyFile.slice(0, -4);

const urls = process.argv.length > 2
  ? process.argv.slice(2)
  : [...readFileSync('dist/sitemap-0.xml', 'utf8').matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
if (!urls.length) throw new Error('Нет адресов: передайте их аргументами или соберите сайт');

const res = await fetch('https://api.indexnow.org/indexnow', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json; charset=utf-8' },
  body: JSON.stringify({ host: HOST, key, keyLocation: `https://${HOST}/${keyFile}`, urlList: urls }),
});
console.log(res.status, res.statusText, urls.join(' '));
// 200 и 202 - приняли; 403 - ключ на сайте не найден или не совпадает; 422 - адрес не с этого сайта.
if (res.status !== 200 && res.status !== 202) process.exit(1);
