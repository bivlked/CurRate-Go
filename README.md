<div align="center">

<img src="docs/images/logo.png" alt="Логотип CurRate-Go: бобёр с монетой и надпись «КУРсы ВАлют»" width="260">

# CurRate-Go

**Конвертер долларов и евро в рубли по официальному курсу ЦБ РФ на любую дату.**
Один портативный exe для Windows 10 и 11, без установки и без регистрации.

[![Release](https://img.shields.io/github/v/release/bivlked/CurRate-Go?label=%D0%B2%D0%B5%D1%80%D1%81%D0%B8%D1%8F)](https://github.com/bivlked/CurRate-Go/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/bivlked/CurRate-Go/total?label=%D1%81%D0%BA%D0%B0%D1%87%D0%B8%D0%B2%D0%B0%D0%BD%D0%B8%D0%B9)](https://github.com/bivlked/CurRate-Go/releases)
[![Tests](https://github.com/bivlked/CurRate-Go/actions/workflows/test.yml/badge.svg)](https://github.com/bivlked/CurRate-Go/actions/workflows/test.yml)
[![Build](https://github.com/bivlked/CurRate-Go/actions/workflows/build.yml/badge.svg)](https://github.com/bivlked/CurRate-Go/actions/workflows/build.yml)
[![Go Report Card](https://goreportcard.com/badge/github.com/bivlked/CurRate-Go)](https://goreportcard.com/report/github.com/bivlked/CurRate-Go)
[![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)

### [⬇ Скачать CurRate.exe](https://github.com/bivlked/CurRate-Go/releases/latest/download/CurRate.exe)

<sub>около 4 МБ · Windows 10 (22H2) и 11 · <a href="https://github.com/bivlked/CurRate-Go/releases/latest">все файлы релиза</a></sub>

</div>

<p align="center">
  <img src="docs/images/screenshot-start.png" alt="CurRate-Go при запуске: курс доллара ЦБ РФ на сегодня, календарь и логотип" width="300">
  &nbsp;&nbsp;
  <img src="docs/images/screenshot-result.png" alt="CurRate-Go: 1500 долларов в рублях по курсу ЦБ РФ и сравнение с курсом на референсную дату" width="300">
</p>

## Зачем это

Я часто пересчитываю суммы в долларах и евро в рубли по курсу ЦБ на конкретную дату: для актов, счетов, отчётов. Открывать сайт ЦБ, искать курс и считать на калькуляторе надоело, поэтому сделал маленькую программу. Выбираешь дату, вводишь сумму, получаешь строку, которую можно сразу вставить в документ:

```
123 553,80 руб. ($1 500,00 по курсу 82,3692)
```

## Возможности

- **Курс ЦБ РФ на любую дату**, за которую Банк России публиковал курс: доллар с начала 1990-х, евро с 1999 года. Данные берутся из официального XML API ЦБ.
- **Выходные и праздники.** ЦБ не устанавливает курс на эти дни, поэтому программа берёт курс последнего рабочего дня и пишет, за какую дату он на самом деле.
- **Референсная дата.** Вторая дата для сравнения: программа покажет, насколько курс выше или ниже, в рублях и процентах, и на сколько рублей изменилась сама сумма.
- **Точный расчёт до копейки.** Деньги считаются десятичной арифметикой, без ошибок округления float.
- **Копирование одной кнопкой** в формате для документов.
- **Календарь** с выходными, ввод даты с клавиатуры, кнопка «Сегодня».
- **Работает быстро.** Однажды полученный курс хранится в памяти 24 часа, повторный расчёт мгновенный. При сбое сети программа повторяет запрос до трёх раз.
- **Портативность.** Один exe без установщика, настроек и записей в реестр.

## Как пользоваться

1. Скачайте [CurRate.exe](https://github.com/bivlked/CurRate-Go/releases/latest/download/CurRate.exe) и запустите.
2. Выберите валюту (USD или EUR) и дату: в календаре или с клавиатуры в формате ДД.ММ.ГГГГ.
3. Введите сумму и нажмите Enter или «Конвертировать».
4. Нажмите «Копировать», чтобы забрать результат в буфер обмена.

Подробное описание каждого элемента окна есть в [руководстве пользователя](docs/09-WAILS-GUI-РУКОВОДСТВО-ПОЛЬЗОВАТЕЛЯ.md).

## Частые вопросы

<details>
<summary><b>Windows пишет «Windows защитила ваш компьютер». Это опасно?</b></summary>

Нет. Так SmartScreen реагирует на любую программу без платной цифровой подписи. Нажмите «Подробнее», затем «Выполнить в любом случае». Исходный код открыт, а exe собирается из него в GitHub Actions, см. раздел [«Проверка файла»](#проверка-файла).
</details>

<details>
<summary><b>Нужен ли интернет?</b></summary>

Да, курс каждый раз берётся с сайта ЦБ РФ. Уже полученные курсы программа помнит до закрытия, но не дольше 24 часов.
</details>

<details>
<summary><b>Почему курс за другую дату?</b></summary>

ЦБ устанавливает курс только на рабочие дни. Для субботы, воскресенья и праздников действует курс последнего рабочего дня, и программа так и пишет: «Курс фактически за ...».
</details>

<details>
<summary><b>Нужно ли что-то устанавливать?</b></summary>

Нужен Microsoft Edge WebView2 Runtime. В Windows 11 и в обновлённой Windows 10 он уже есть. Если его нет, программа предложит скачать его с сайта Microsoft.
</details>

<details>
<summary><b>Что отправляет кнопка «Послать звезду!»?</b></summary>

Только по нажатию и только мне в Telegram: версию программы, случайный ID и время. ID создаётся при первой отправке и лежит в `%APPDATA%\CurRate\user.json`, по нему я вижу, что звёзды от разных людей. Больше программа никуда ничего не отправляет, кроме запросов курса к ЦБ.
</details>

## Проверка файла

Рядом с exe в каждом релизе лежит `checksums.txt` с SHA256. Проверить в PowerShell:

```powershell
(Get-FileHash .\CurRate.exe -Algorithm SHA256).Hash
```

Начиная с релиза после v2.1.0, к exe прилагается аттестация сборки GitHub. Она подтверждает, что файл собран в GitHub Actions из этого репозитория. Проверка через [GitHub CLI](https://cli.github.com/):

```powershell
gh attestation verify CurRate.exe -R bivlked/CurRate-Go
```

## Для разработчиков

Нужны Go 1.27 и Wails CLI той же версии, что библиотека в `go.mod` (сейчас v2.17.1):

```bash
git clone https://github.com/bivlked/CurRate-Go.git
cd CurRate-Go
go install github.com/wailsapp/wails/v2/cmd/wails@v2.17.1

wails dev                            # запуск с горячей перезагрузкой
go test -race ./...                  # тесты Go
node --test tests/frontend/*.test.js # тесты интерфейса
wails build -clean                   # сборка build/bin/CurRate.exe
```

Устроено просто: Go получает и разбирает XML ЦБ, кэширует курсы и считает суммы, а интерфейс написан на чистом HTML, CSS и JavaScript без фреймворков и npm-зависимостей.

| Пакет | Что делает |
|-------|------------|
| `internal/parser` | HTTP-клиент к API ЦБ, разбор XML в windows-1251, повторы при сбоях |
| `internal/converter` | Расчёт сумм с точным округлением до копейки, форматирование результата |
| `internal/cache` | LRU-кэш курсов с TTL 24 часа |
| `internal/app` | Методы, которые вызывает интерфейс, и понятные тексты ошибок |
| `internal/window` | Подгонка высоты окна под рабочую область монитора |
| `internal/telegram` | Кнопка «Послать звезду!» |
| `frontend/` | Интерфейс: календарь, поля, строка сравнения |

Документация:

- [Руководство разработчика](docs/10-WAILS-GUI-РУКОВОДСТВО-РАЗРАБОТЧИКА.md): окружение, сборка, отладка
- [API между Go и JavaScript](docs/11-WAILS-GUI-API-ДОКУМЕНТАЦИЯ.md)
- [Архитектура](docs/ARCHITECTURE.md) и [тестирование](docs/TESTING.md)
- [CONTRIBUTING.md](CONTRIBUTING.md): как предложить изменение
- [CHANGELOG.md](CHANGELOG.md): история версий

Остальные документы, включая исходное техническое задание и планы 2025 года, лежат в [`docs/`](docs/).

## Безопасность

Об уязвимости лучше сообщить приватно, через [Security advisories](https://github.com/bivlked/CurRate-Go/security/advisories/new), а не в открытом issue. Подробности в [SECURITY.md](SECURITY.md).

## Политика подписи кода

Сейчас `CurRate.exe` не подписан. Я планирую подключить бесплатную подпись от [SignPath Foundation](https://signpath.org/) для open source проектов. Когда она заработает, здесь будет написано:

- подписываются только релизы, собранные в GitHub Actions из этого репозитория;
- подпись ставится автоматически в процессе сборки, вручную файлы не подписываются;
- релиз подтверждает автор проекта, [@bivlked](https://github.com/bivlked).

Программа не собирает данные о пользователе. Единственное исключение - кнопка «Послать звезду!», см. [частые вопросы](#частые-вопросы).

## Автор и лицензия

Иван Бондарев ([@bivlked](https://github.com/bivlked)). Код распространяется по лицензии [MIT](LICENSE).

Это Go-версия моей программы [CurRate на Python](https://github.com/bivlked/CurRate). Курсы предоставляет [Банк России](https://www.cbr.ru/development/sxml/), интерфейс работает на [Wails](https://wails.io/).

Если программа пригодилась, поставьте звезду репозиторию или нажмите «Послать звезду!» в окне «О программе».

---

<details>
<summary><b>In English</b></summary>

**CurRate-Go** is a free portable Windows desktop app that converts US dollars and euros to Russian rubles at the official exchange rate of the Central Bank of Russia (CBR) for any date. It fetches rates from the CBR XML API, handles weekends and holidays, compares the rate with a reference date and copies a ready-to-paste result line. Built with Go and Wails v2, single exe, about 4 MB, Windows 10 and 11.

[Download CurRate.exe](https://github.com/bivlked/CurRate-Go/releases/latest/download/CurRate.exe)

</details>
