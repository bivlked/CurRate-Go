# Руководство разработчика

Как собрать CurRate-Go из исходников, проверить изменения и выпустить релиз. Как устроена программа, описано в [architecture.md](architecture.md), методы для интерфейса - в [api.md](api.md).

## Что нужно

| Инструмент | Версия | Зачем |
|------------|--------|-------|
| Windows | 10 (22H2) или 11 | Сборка и запуск exe |
| [Go](https://go.dev/dl/) | 1.27 | Компилятор, версия задана в `go.mod` |
| [Wails CLI](https://v2.wails.io/docs/gettingstarted/installation) | та же, что `wailsapp/wails/v2` в `go.mod`, сейчас v2.17.1 | Сборка и запуск в режиме разработки |
| WebView2 Runtime | любая актуальная | Окно программы, в Windows 11 уже есть |
| [Node.js](https://nodejs.org/) | 20 или новее | Тесты интерфейса, npm не нужен |
| [golangci-lint](https://golangci-lint.run/) | v2.15, как в CI | Линтер |
| gcc (MinGW-w64) | необязательно | Только для `go test -race` на Windows |
| [Inno Setup 6](https://jrsoftware.org/isinfo.php) | необязательно | Сборка установщика, как в релизе |

Установка Wails CLI той же версии, что библиотека:

```bash
go install github.com/wailsapp/wails/v2/cmd/wails@v2.17.1
wails doctor
```

## Первый запуск

```bash
git clone https://github.com/bivlked/CurRate-Go.git
cd CurRate-Go
go mod download
wails dev
```

`wails dev` открывает окно программы и перезапускает её при изменении Go-кода. Правки в `frontend/` подхватываются без перезапуска. Пока работает `wails dev`, интерфейс доступен и в браузере по адресу из вывода команды: удобно смотреть DOM и консоль.

## Что где лежит

```
main_gui.go              точка входа: окно, зависимости, запуск Wails
cmd/ratesgen/            архив курсов ЦБ для веб-версии на curva.info (см. ниже)
internal/
  app/                   методы для интерфейса и тексты ошибок
  converter/             расчёт, проверки ввода, строка результата
  cache/                 LRU-кэш курсов
  parser/                HTTP-клиент к ЦБ и разбор XML
  models/                валюты и структуры данных
  telegram/              кнопка «Послать звезду!»
  window/                высота окна под экран, пункт меню окна (WinAPI)
frontend/
  index.html             разметка окна
  styles/                CSS
  scripts/               utils.js, calendar.js, status-bar.js, main.js
  images/                логотип для стартового экрана и окна «О программе»
  wailsjs/               обёртки Wails, генерируются сборкой
tests/frontend/          тесты интерфейса и веб-пересчёта на node:test
build/                   значок exe, монета с рублём (appicon.png, windows/icon.ico), свойства exe (windows/info.json); сюда же кладётся сборка
.github/
  workflows/             CI и релиз
  release-notes/         тексты релизов
docs/                    документация
```

### Архив курсов для веб-версии

`cmd/ratesgen` собирает статический архив официальных курсов ЦБ для пересчёта прямо на сайте: `v1/<валюта>/<год>.json`, `v1/latest.json` (последние 14 записей), `v1/meta.json` (валюты, годы, время проверки). Всю историю валюты ЦБ отдаёт одним запросом `XML_dynamic.asp`; курс на дату - последняя запись с датой не позже неё, так же отвечает `XML_daily.asp` на выходные и праздники.

```bash
go run ./cmd/ratesgen -out ./rates                 # обновить архив
go run ./cmd/ratesgen -out ./rates -verify 300     # и сверить 300 случайных дат с XML_daily.asp
```

Валюты: доллар с 01.07.1992, евро с 01.01.1999, юань с 11.05.2006 (раньше ЦБ ставил курс юаня раз в месяц, в ежедневных курсах его не было). Файлы пишутся атомарно и только изменившиеся. Если в ответе ЦБ записей меньше, чем в архиве, генератор останавливается и архив не трогает.

Пересчёт в браузере - `site/src/scripts/rates-core.js`: те же округления и тексты ошибок, что в программе. Самая поздняя дата - завтрашняя, «курс ещё не вышел» решает `ratePending` по тому же правилу, что в программе, день по Москве даёт `moscowIso` из `web-backend.js`. Только текст этой ошибки свой: курс мог выйти у ЦБ, но ещё не попасть в архив сайта. Совпадение до копейки проверяют примеры из `tests/frontend/fixtures/money.json`, их генерирует Go (см. [testing.md](testing.md)).

Страница пересчёта - `/kurs/` и `/en/rates/` (`site/src/components/Converter.astro`, `KursPage.astro`). `site/src/scripts/web-backend.js` даёт методы `Convert` и `GetRate` с ответами той же формы, что у программы, и подгружает из `/rates/v1/` только нужные годы. Страницы под частые запросы `/kurs/dollar/`, `/kurs/euro/`, `/kurs/yuan/` и `/kurs/nalogi/` (только по-русски) - тот же шаблон `KursPage.astro` с текстами из `site/src/data/pages.ts` и своей валютой по умолчанию. Календарь страницы (`site/src/scripts/calendar.js`) повторяет календарь программы: выходные выделены, дата курса залита, дата сравнения обведена; какую дату ставит выбор дня, решает переключатель над сеткой. Разбор суммы и маска даты берутся из `frontend/scripts/utils.js` программы: при сборке сайта к нему дописывается `export` (настройка Vite в `site/astro.config.mjs`).

Локально с архивом (в `dist` архив не попадает, на сайте `/rates/` отдаёт веб-сервер):

```bash
go run ./cmd/ratesgen -out ../rates-local
cd site && CURVA_RATES_DIR=../../rates-local npx astro dev
```

## Сборка

```bash
wails build -clean
```

Результат: `build/bin/CurRate.exe`, около 12 МБ. Exe не сжимается: UPX у программ без подписи даёт ложные срабатывания антивирусов. Для Windows есть скрипт с режимами:

```bat
build.bat dev        :: отладочная сборка (wails build -debug), DevTools по F12
build.bat prod       :: обычная сборка с -ldflags "-s -w"
```

Версия берётся из исходников, в скрипт её передавать не нужно.

### Сборка с кнопкой звезды

Токен бота Telegram и ID чата вшиваются при сборке через `-ldflags -X`. Без них программа работает, но кнопка «Послать звезду!» отвечает, что функция доступна только в релизной сборке.

```powershell
$env:TELEGRAM_BOT_TOKEN = "..."
$env:TELEGRAM_CHAT_ID = "..."
.\build-with-telegram.ps1          # сборка
.\build-with-telegram.ps1 -Dev     # wails dev с токенами
```

Скрипт передаёт Wails такие флаги:

```
-ldflags "-s -w -X 'github.com/bivlked/currate-go/internal/telegram.botToken=<токен>' -X 'github.com/bivlked/currate-go/internal/telegram.chatID=<id>'"
```

Две ловушки:

- Путь в `-X` должен совпадать с `module` в `go.mod` буква в букву, в нижнем регистре: `github.com/bivlked/currate-go`. С `CurRate-Go` Go молча пропустит флаг, и сборка выйдет без звезды. Тест `TestLdflagsPathsMatchModule` сверяет путь в скрипте, в `release.yml`, в шаблоне подписи и в этом документе.
- `wails build` печатает переданные `ldflags` в вывод, то есть и токен. Скрипт маскирует его звёздочками. Если собираете с токеном руками, вывод сборки никуда не публикуйте.

Скрипт берёт токены из переменных окружения или из параметров `-BotToken` и `-ChatID`. Переменные надёжнее: параметр остаётся в истории PowerShell. В файлы и коммиты токены не кладут. В релизном workflow они приходят из секретов репозитория `TELEGRAM_BOT_TOKEN` и `TELEGRAM_CHAT_ID`.

### Что сборка меняет в рабочей копии

- `wails build` и `wails dev` перегенерируют `frontend/wailsjs/`. Если изменились методы `App`, изменения в обёртках надо закоммитить. Руками эти файлы не правят.
- Wails CLI переписывает версию `github.com/wailsapp/wails/v2` в `go.mod` под свою. Если CLI и библиотека разных версий, после сборки верните `go.mod` и `go.sum`: `git checkout go.mod go.sum`. Лучше держать их одной версии.

### Обновление Go

В `go.mod` указаны `go 1.27.0` и `godebug x509sslcertoverrideplatform=0`. При переходе на новую версию Go сравните `go list -f "{{.DefaultGODEBUG}}" .` до и после и прочитайте раздел новой версии в `$(go env GOROOT)/doc/godebug.md`: новая директива `go` может молча поменять поведение по умолчанию. На патч-релизы Go ничего менять не нужно. Какой Go собрал конкретный exe, покажет `go version -m build/bin/CurRate.exe`.

## Проверки перед PR

```bash
go vet ./...
go test -p 4 ./...                                  # тесты Go
go test -p 4 -race ./...                            # с детектором гонок, нужен gcc
node --test tests/frontend/*.test.js                # тесты интерфейса
golangci-lint run                                   # линтер
python scripts/check-docs.py                        # ссылки, якоря и тире в документах
go test -tags integration ./internal/parser/        # с живым API ЦБ, если менялся parser
```

Подробно о тестах, покрытии и интеграционных проверках - в [testing.md](testing.md).

## CI

Все workflow лежат в `.github/workflows/`. Ветка `main` защищена: для мержа нужны зелёные `build`, `test (ubuntu-latest, -race)`, `test (windows-latest)` и `lint`.

| Workflow | Когда | Что делает |
|----------|-------|------------|
| `test.yml` | push в main, PR | `go test -p 4` с покрытием на Ubuntu (с `-race`) и Windows, тесты интерфейса с отчётом покрытия на Ubuntu |
| `build.yml` | push в main, PR | `wails build -clean` и установщик на Windows, оба файла выкладываются артефактом на 7 дней |
| `lint.yml` | push в main, PR | golangci-lint v2.15 |
| `security.yml` | push в main, PR, по воскресеньям | CodeQL для Go и JavaScript, govulncheck (закреплённой версии, по коду сборки для Windows) |
| `docs.yml` | push в main, PR | `scripts/check-docs.py`: относительные ссылки и якоря во всех `.md`, тире вместо дефиса. На PR ещё `scripts/check-markers.sh`: служебные метки и трейлеры соавторов в коммитах, добавленных строках, заголовке и описании PR |
| `links.yml` | по понедельникам, вручную, PR с правкой самой проверки | Внешние ссылки в `.md` корня, `docs/` и `.github/` через [lychee](https://lychee.cli.rs/), настройки в `lychee.toml`. Архив `docs/archive/` и тексты прошлых релизов не проверяются |
| `release.yml` | тег `v*` | Сверка тега с версией, проверка, что тег в `main` с зелёным CI, сборка exe и установщика, checksums, аттестация, релиз |

Dependabot раз в неделю предлагает обновления Go-модулей и actions, `golang.org/x/*` и actions приходят группами. PR Dependabot по `go.mod` часто конфликтуют друг с другом: после мержа одного напишите в остальных `@dependabot rebase` и дождитесь CI. Алерты по `labstack/echo/v4` касаются dev-сервера Wails, в exe этот пакет не попадает (`go list -deps . | grep labstack` пусто), а исправления есть только в echo v5.

## Выпуск релиза

1. **Версия в трёх местах:** `AppVersion` в `internal/app/app.go`, строка «Версия X.Y.Z» в окне «О программе» в `frontend/index.html`, `productVersion` в `wails.json`. Тест `TestAppVersionMatchesWailsJSONAndAbout` падает, если они разошлись. Автоматически версия не меняется: её поднимают руками до тега.
2. **CHANGELOG.md:** перенести `[Unreleased]` в новый раздел с датой, добавить ссылку сравнения внизу.
3. **Тексты релиза:** `.github/release-notes/release-notes-vX.Y.Z.md`. Ссылки в нём только абсолютные: на странице релиза относительные не работают.
4. **Форма ошибки:** добавить новую версию в список в `.github/ISSUE_TEMPLATE/bug_report.yml`.
5. PR, зелёный CI, мерж в `main`.
6. Тег на коммит в `main`:

   ```bash
   git tag -a vX.Y.Z -m "vX.Y.Z"
   git push origin vX.Y.Z
   ```

Первым делом `release.yml` сверяет тег с версией в трёх местах: если тег `v2.2.0`, а в коде осталось 2.1.0, релиз останавливается до сборки, и в логе видно, какой файл забыт. Тогда поднимите версию, смержите, удалите тег (`git push --delete origin vX.Y.Z`, `git tag -d vX.Y.Z`) и поставьте его заново на новый коммит.

Вторая проверка: коммит тега должен быть в `main`, и на нём должны пройти обязательные проверки CI (`build`, `test (ubuntu-latest, -race)`, `test (windows-latest)`, `lint`). Если тег поставлен сразу после мержа и CI ещё идёт, `release.yml` ждёт его до 20 минут. Тег на коммите вне `main` или с упавшей проверкой останавливает релиз до сборки.

Дальше `release.yml` собирает exe с токенами из секретов и установщик из него, пишет `checksums.txt` с SHA256 обоих файлов, публикует аттестацию сборки для обоих и создаёт релиз с `CurRate-Setup.exe`, `CurRate.exe` и `checksums.txt` командой `gh release create`. Если файла с текстом релиза нет, в описание попадает ссылка на CHANGELOG. Действия в `release.yml` закреплены по SHA коммита (в комментарии номер версии), их обновляет Dependabot.

После релиза проверьте страницу релиза и аттестацию:

```powershell
gh release download vX.Y.Z -R bivlked/CurRate-Go -p CurRate.exe
gh attestation verify CurRate.exe -R bivlked/CurRate-Go
```

## Отладка

- **Интерфейс:** `wails dev` и браузер по адресу из вывода либо `build.bat dev` и F12 в окне программы.
- **Go:** сообщения `runtime.LogWarningf` видны в выводе `wails dev`. В релизной сборке Wails пишет только ошибки, и пользователь их не видит.
- **Ответ ЦБ на конкретную дату:** откройте `https://www.cbr.ru/scripts/XML_daily.asp?date_req=14/01/2024` в браузере. На дату без курсов ЦБ отвечает `<ValCurs>Error in parameters</ValCurs>`.
- **Подгонка окна:** если окно не уменьшилось на низком экране, в выводе `wails dev` будет строка «подгонка окна под экран пропущена» с причиной.

## Связанные документы

- [Как устроен CurRate-Go](architecture.md)
- [API между Go и JavaScript](api.md)
- [Тестирование](testing.md)
- [Подпись кода](code-signing.md)
- [Как предложить изменение](../CONTRIBUTING.md)
