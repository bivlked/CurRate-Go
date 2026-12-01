<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/logo-dark.png">
  <img src="docs/images/logo.png" alt="Логотип CurRate-Go: бобёр с монетой и надпись «КурВа!» (КУРсы ВАлют)" width="260">
</picture>

# CurRate-Go

**Конвертер долларов и евро в рубли по официальному курсу ЦБ РФ на любую дату.**
Один портативный exe для Windows 10 и 11, без установки и без регистрации.

[![Release](https://img.shields.io/github/v/release/bivlked/CurRate-Go?label=%D0%B2%D0%B5%D1%80%D1%81%D0%B8%D1%8F)](https://github.com/bivlked/CurRate-Go/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/bivlked/CurRate-Go/total?label=%D1%81%D0%BA%D0%B0%D1%87%D0%B8%D0%B2%D0%B0%D0%BD%D0%B8%D0%B9)](https://github.com/bivlked/CurRate-Go/releases)
[![Windows 10 | 11](https://img.shields.io/badge/Windows-10%20%7C%2011-0078D4)](#коротко)
[![Tests](https://github.com/bivlked/CurRate-Go/actions/workflows/test.yml/badge.svg)](https://github.com/bivlked/CurRate-Go/actions/workflows/test.yml)
[![Build](https://github.com/bivlked/CurRate-Go/actions/workflows/build.yml/badge.svg)](https://github.com/bivlked/CurRate-Go/actions/workflows/build.yml)
[![Go](https://img.shields.io/github/go-mod/go-version/bivlked/CurRate-Go)](go.mod)
[![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)

### [⬇ Скачать CurRate.exe](https://github.com/bivlked/CurRate-Go/releases/latest/download/CurRate.exe)

<sub>около 4 МБ · Windows 10 (22H2) и 11 · <a href="https://github.com/bivlked/CurRate-Go/releases/latest">все файлы релиза</a> · <a href="README.en.md">English</a></sub>

</div>

<p align="center">
  <img src="docs/images/app-result.png" alt="CurRate-Go: 1500 долларов в рублях по курсу ЦБ РФ на 01.12.2026 и сравнение с курсом на референсную дату" width="300">
</p>

## Зачем это

Я часто пересчитываю суммы в долларах и евро в рубли по курсу ЦБ на конкретную дату: для актов, счетов, отчётов. Открывать сайт ЦБ, искать курс и считать на калькуляторе надоело, поэтому сделал маленькую программу. Выбираешь дату, вводишь сумму, получаешь строку, которую можно сразу вставить в документ:

```
123 553,80 руб. ($1 500,00 по курсу 82,3692)
```

## Коротко

| | |
|---|---|
| Что делает | Пересчитывает USD и EUR в рубли по официальному курсу ЦБ РФ на выбранную дату |
| Откуда курс | Официальный XML-сервис Банка России, `cbr.ru` |
| Какие даты | Доллар с 01.07.1992, евро с 01.01.1999, по сегодняшний день |
| Точность | До копейки, десятичная арифметика без ошибок округления |
| Система | Windows 10 (22H2) и 11, нужен WebView2 и интернет |
| Установка | Не нужна, один exe около 4 МБ |
| Цена | Бесплатно, открытый код под лицензией MIT |
| Язык интерфейса | Русский |

## Возможности

- **Курс ЦБ РФ на любую дату**, за которую Банк России публиковал курс. Курс виден сразу при выборе даты, ещё до расчёта.
- **Выходные и праздники.** ЦБ не устанавливает курс на эти дни: курс, установленный в пятницу, датирован субботой и действует по понедельник. Программа берёт курс так, как его отдаёт ЦБ, и пишет его настоящую дату: «Курс фактически за 13.01.2024 (запрошено 14.01.2024)».
- **Референсная дата.** Вторая дата для сравнения: насколько курс выше или ниже в рублях и процентах и на сколько рублей изменилась сама сумма. Удобно для курсовых разниц.
- **Точный расчёт до копейки.** Деньги считаются десятичной арифметикой, без ошибок округления float.
- **Копирование одной кнопкой** в формате для документов.
- **Календарь** с выходными, ввод даты с клавиатуры без точек, привычные форматы суммы: `1 500,50`, `1,500.50`, `1.500,50`.
- **Быстро.** Полученные курсы программа держит в памяти до 24 часов, повторный расчёт на ту же дату обычно мгновенный. При сбое сети делает до трёх попыток.
- **Портативность.** Один exe без установщика, настроек и записей в реестр.

## Как пользоваться

1. Скачайте [CurRate.exe](https://github.com/bivlked/CurRate-Go/releases/latest/download/CurRate.exe) и запустите.
2. Выберите валюту (USD или EUR) и дату: в календаре или с клавиатуры.
3. Введите сумму и нажмите Enter или «Конвертировать».
4. Нажмите «Копировать», чтобы забрать результат в буфер обмена.

Подробно, со скриншотами и примерами, - в [руководстве пользователя](docs/user-guide.md).

## Частые вопросы

<details>
<summary><b>Windows пишет «Windows защитила ваш компьютер». Это опасно?</b></summary>

Нет. Так SmartScreen реагирует на любую программу без платной цифровой подписи. Нажмите «Подробнее», затем «Выполнить в любом случае». Исходный код открыт, а exe собирается из него в GitHub Actions, см. раздел [«Проверка файла»](#проверка-файла).
</details>

<details>
<summary><b>Почему курс за другую дату?</b></summary>

ЦБ устанавливает курс только на рабочие дни. Курс, установленный в пятницу, датирован субботой и действует в субботу, воскресенье и понедельник. В праздники действует последний установленный курс. Программа так и пишет: «Курс фактически за ...».
</details>

<details>
<summary><b>Почему курс не такой, как в банке?</b></summary>

Официальный курс ЦБ - не курс покупки или продажи в банке, банки ставят свои. Курс ЦБ нужен в бухгалтерии, налогах и договорах, где написано «по курсу ЦБ РФ на дату».
</details>

<details>
<summary><b>Нужен ли интернет?</b></summary>

Да, курс берётся с сайта ЦБ РФ. Уже полученные курсы программа помнит до закрытия, но не дольше 24 часов.
</details>

<details>
<summary><b>Нужно ли что-то устанавливать?</b></summary>

Нужен Microsoft Edge WebView2 Runtime. В Windows 11 и в обновлённой Windows 10 он уже есть. Если его нет, программа предложит скачать его с сайта Microsoft.
</details>

<details>
<summary><b>Что отправляет кнопка «Послать звезду!»?</b></summary>

Только по нажатию и только мне в Telegram: версию программы, случайный ID и время. ID создаётся при первой отправке и лежит в `%APPDATA%\CurRate\user.json`, по нему я вижу, что звёзды от разных людей. Больше программа никуда ничего не отправляет, кроме запросов курса к ЦБ.
</details>

Остальные вопросы - в [руководстве пользователя](docs/user-guide.md#частые-вопросы).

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

Go получает и разбирает XML ЦБ, кэширует курсы и считает суммы. Интерфейс написан на чистом HTML, CSS и JavaScript без фреймворков и npm-зависимостей, окно даёт [Wails v2](https://v2.wails.io/).

```bash
git clone https://github.com/bivlked/CurRate-Go.git
cd CurRate-Go
go install github.com/wailsapp/wails/v2/cmd/wails@v2.17.1   # та же версия, что в go.mod
wails dev                                                   # запуск с горячей перезагрузкой
go test -p 4 ./...                                          # тесты Go
node --test tests/frontend/*.test.js                        # тесты интерфейса
wails build -clean                                          # сборка build/bin/CurRate.exe
```

- [Руководство разработчика](docs/development.md): окружение, сборка, CI, выпуск релиза
- [Как устроена программа](docs/architecture.md): пакеты, схемы, курс на выходные, кэш, округление
- [API между Go и JavaScript](docs/api.md) и [тестирование](docs/testing.md)
- [CONTRIBUTING.md](CONTRIBUTING.md): как предложить изменение
- [CHANGELOG.md](CHANGELOG.md): история версий

Все документы собраны в [оглавлении `docs/`](docs/README.md).

## Безопасность

Об уязвимости лучше сообщить приватно, через [Security advisories](https://github.com/bivlked/CurRate-Go/security/advisories/new), а не в открытом issue. Подробности в [SECURITY.md](SECURITY.md).

## Политика подписи кода

Сейчас `CurRate.exe` не подписан. Я планирую подключить бесплатную подпись от [SignPath Foundation](https://signpath.org/) для open source проектов. Когда она заработает:

- подписываются только релизы, собранные в GitHub Actions из этого репозитория;
- подпись ставится автоматически в процессе сборки, вручную файлы не подписываются;
- релиз подтверждает автор проекта, [@bivlked](https://github.com/bivlked).

Подробности - в [docs/code-signing.md](docs/code-signing.md).

Программа не собирает данные о пользователе. Единственное исключение - кнопка «Послать звезду!», см. [частые вопросы](#частые-вопросы).

## Автор и лицензия

Иван Бондарев ([@bivlked](https://github.com/bivlked)). Код распространяется по лицензии [MIT](LICENSE).

Это Go-версия моей программы [CurRate на Python](https://github.com/bivlked/CurRate). Курсы предоставляет [Банк России](https://www.cbr.ru/development/sxml/), интерфейс работает на [Wails](https://v2.wails.io/).

Если программа пригодилась, поставьте звезду репозиторию или нажмите «Послать звезду!» в окне «О программе».
