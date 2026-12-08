<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/logo-dark.png">
  <img src="docs/images/logo.png" alt="CurRate-Go logo: a beaver holding a gold coin and the lettering «КурВа!» (short for «КУРсы ВАлют», exchange rates)" width="260">
</picture>

# Курсы валют (CurRate)

**Official Central Bank of Russia exchange rates for any date, and US dollars, euros and Chinese yuan converted to Russian rubles at that rate.**
The app is called «Курсы валют» (Kursy valyut, "exchange rates"), «КурВа!» for short. Free, for Windows 10 and 11: a two-click installer that needs no admin rights, or a single exe with no install. No sign-up.

[![Release](https://img.shields.io/github/v/release/bivlked/CurRate-Go)](https://github.com/bivlked/CurRate-Go/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/bivlked/CurRate-Go/total)](https://github.com/bivlked/CurRate-Go/releases)
[![Windows 10 | 11](https://img.shields.io/badge/Windows-10%20%7C%2011-0078D4)](#at-a-glance)
[![Tests](https://github.com/bivlked/CurRate-Go/actions/workflows/test.yml/badge.svg)](https://github.com/bivlked/CurRate-Go/actions/workflows/test.yml)
[![Build](https://github.com/bivlked/CurRate-Go/actions/workflows/build.yml/badge.svg)](https://github.com/bivlked/CurRate-Go/actions/workflows/build.yml)
[![Go](https://img.shields.io/github/go-mod/go-version/bivlked/CurRate-Go)](go.mod)
[![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)

### [⬇ Download the installer](https://github.com/bivlked/CurRate-Go/releases/latest/download/CurRate-Setup.exe)

<sub>or <a href="https://github.com/bivlked/CurRate-Go/releases/latest/download/CurRate.exe">CurRate.exe with no install</a> · Windows 10 (22H2) and 11 · <a href="https://github.com/bivlked/CurRate-Go/releases/latest">all release files</a> · <a href="README.md">Русский</a></sub>

<sub>Website: <a href="https://curva.info/en/">curva.info</a> · no install: <a href="https://curva.info/en/rates/">Bank of Russia rate converter online</a> (USD, EUR, CNY)</sub>

</div>

<p align="center">
  <img src="docs/images/app-result-eur.png" alt="CurRate-Go: 2,500 euros in rubles at the Bank of Russia rate for 03.12.2026, rate above the 01.12.2026 reference" width="280">
  &nbsp;&nbsp;
  <img src="docs/images/app-result-weekend.png" alt="CurRate-Go: 1,500 US dollars for Sunday 29.11.2026 at the Bank of Russia rate set for Saturday 28.11.2026, rate below the 07.09.2026 reference" width="280">
</p>
<p align="center"><sub>Left, a regular day: euros, the rate is above the reference date. Right, a Sunday: the Bank of Russia set no rate, so the app takes the last one and says so.</sub></p>

## Why

I often need to convert dollar and euro amounts to rubles at the Bank of Russia (CBR) rate for a specific date: for invoices, service acceptance acts and reports. Looking up the rate on the CBR website and doing the math by hand got old, so I wrote a small app. Pick a date, type the amount, and you get a line ready to paste into a document:

```
123 553,80 руб. ($1 500,00 по курсу 82,3692)
```

**Note:** the app interface and the result line are in Russian. The line reads "123,553.80 rub. ($1,500.00 at the rate of 82.3692)".

## At a glance

| | |
|---|---|
| What it does | Converts USD, EUR and CNY to RUB at the official Central Bank of Russia rate for a chosen date |
| Rate source | The official CBR XML service at `cbr.ru` |
| Dates | USD from 1 July 1992, EUR from 1 January 1999, CNY from 11 May 2006; up to tomorrow once the CBR has set the rate |
| Accuracy | Exact to the kopeck, decimal arithmetic with no float rounding errors |
| System | Windows 10 (22H2) and 11, needs WebView2 and an internet connection |
| Install | Installer with no admin rights and a desktop icon, or a single exe with no install |
| Price | Free and open source, MIT license |
| Interface language | Russian |

## Features

- **CBR rate for any date** the Bank of Russia published one, and for tomorrow as soon as the CBR sets it. The rate shows up as soon as you pick a date.
- **Weekends and holidays.** The CBR sets no rate for these days. The rate set on Friday is dated Saturday and applies through Monday. The app uses the rate exactly as the CBR returns it and tells you its real date.
- **Reference date.** A second date to compare against: how much the rate went up or down, in rubles and percent, and how much the converted amount changed. Handy for exchange differences in accounting.
- **Exact to the kopeck.** Money is calculated with decimal arithmetic.
- **One-click copy** of the result line for documents, or just the number for Excel.
- **Calendar** with weekends highlighted: a click sets the rate date, a double click sets the reference date. It works from the keyboard and with Windows Narrator, and jumps a year in one click. The «Сегодня» (Today) button next to the rate date takes the calendar back to the current month.
- **Keyboard input:** dates without dots (pasting `2024-01-14` works too), common amount formats `1 500,50`, `1,500.50`, `1.500,50`.
- **Fast.** Fetched rates stay in memory for up to 24 hours, so a repeat on the same date is usually instant. On a network error the app makes up to three attempts.
- **Two ways to run it.** The installer sets it up for you only, with no admin rights, and adds icons. The standalone exe needs no install, handy to send to a colleague.

## How to use

1. Download [CurRate.exe](https://github.com/bivlked/CurRate-Go/releases/latest/download/CurRate.exe) and run it.
2. Choose the currency (USD, EUR or CNY) and the date: in the calendar or by typing `DD.MM.YYYY`.
3. Type the amount and press Enter or «Конвертировать» (Convert).
4. Press «Копировать» (Copy) to put the result line on the clipboard.

The full user guide with screenshots is [in Russian](docs/user-guide.md).

## FAQ

### Windows says "Windows protected your PC". Is it safe?

SmartScreen shows this for unsigned programs it has not seen often, and `CurRate.exe` is not signed yet. If you downloaded the file from this page, click "More info", then "Run anyway". The source is open and the exe is built from it in GitHub Actions. To check that you have the same file, see [Verify the file](#verify-the-file).

### Why is the rate for a different date?

The CBR sets rates only on business days. The rate set on Friday is dated Saturday and applies on Saturday, Sunday and Monday. On holidays the last set rate applies. The app shows the actual date of the rate it used.

### Why does the rate differ from my bank's rate?

The official CBR rate is not a buy or sell rate. Banks set their own. The CBR rate is used in accounting, taxes and contracts that say "at the Bank of Russia rate on the date".

### Does it work offline?

No. Rates come from the CBR website. Rates already fetched are kept until you close the app, for 24 hours at most.

### Does the app send anything about me?

No. The app goes online only for CBR rates, to `www.cbr.ru`. If Windows is set up with a proxy script (PAC) or proxy auto-detection, Windows itself loads that script from your network so the app knows which proxy to use. The «Поставить звезду на GitHub» (Star on GitHub) button in the About window only opens the repository page in your browser.

Up to and including v2.5.0, the About window had a «Послать звезду!» (Send a star) button that sent me a Telegram message. I removed it, so now the app talks only to the Bank of Russia. The app no longer uses the `%APPDATA%\CurRate\user.json` file it created, you can delete it.

## Verify the file

Each release has a `checksums.txt` with the SHA256 of the exe. Check it in PowerShell:

```powershell
(Get-FileHash .\CurRate.exe -Algorithm SHA256).Hash
```

Starting with v2.2.0, the exe comes with a GitHub build provenance attestation. It proves the file was built in GitHub Actions from this repository. Verify with the [GitHub CLI](https://cli.github.com/):

```powershell
gh attestation verify CurRate.exe -R bivlked/CurRate-Go
```

The exe is not code-signed yet. I have applied to [SignPath Foundation](https://signpath.org/) for free open source code signing. Once it works, only releases built in GitHub Actions from this repository will be signed, automatically during the build, and each release is approved by the author, [@bivlked](https://github.com/bivlked). Details (in Russian): [docs/code-signing.md](docs/code-signing.md).

## For developers

Go fetches and parses the CBR XML, caches the rates and does the math. The interface is plain HTML, CSS and JavaScript with no frameworks and no npm dependencies, and [Wails v2](https://v2.wails.io/) provides the window.

```bash
git clone https://github.com/bivlked/CurRate-Go.git
cd CurRate-Go
go install github.com/wailsapp/wails/v2/cmd/wails@v2.17.1   # same version as in go.mod
wails dev                                                   # run with hot reload
go test -p 4 ./...                                          # Go tests
node --test tests/frontend/*.test.js                        # interface tests
wails build -clean                                          # build build/bin/CurRate.exe
```

Developer docs are in Russian: [development](docs/development.md), [architecture](docs/architecture.md), [Go to JavaScript API](docs/api.md), [testing](docs/testing.md). Issues and pull requests in English are welcome, see [CONTRIBUTING.md](CONTRIBUTING.md).

## Security

Please report vulnerabilities privately through [Security advisories](https://github.com/bivlked/CurRate-Go/security/advisories/new), not in a public issue. See [SECURITY.md](SECURITY.md).

## Author and license

Ivan Bondarev ([@bivlked](https://github.com/bivlked)). MIT [license](LICENSE).

This is the Go version of my [CurRate in Python](https://github.com/bivlked/CurRate). Exchange rates are provided by the [Bank of Russia](https://www.cbr.ru/development/sxml/), the window runs on [Wails](https://v2.wails.io/).

If the app is useful to you, star the repository, here or with the «Поставить звезду на GitHub» button in the About window (F1).
