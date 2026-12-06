# Подпись кода

**Сейчас `CurRate.exe` не подписан.** Поэтому при первом запуске Windows SmartScreen показывает «Windows защитила ваш компьютер». Я подал заявку на бесплатную подпись в [SignPath Foundation](https://signpath.org/) для open source проектов, она пока не одобрена.

## Как проверить файл уже сейчас

**SHA256.** В каждом релизе рядом с exe лежит `checksums.txt`. Сравните хэш скачанного файла с ним:

```powershell
(Get-FileHash .\CurRate.exe -Algorithm SHA256).Hash
```

**Аттестация сборки.** Начиная с v2.2.0, к exe прилагается аттестация GitHub (build provenance). Она подтверждает, что файл собран в GitHub Actions из этого репозитория по конкретному коммиту. Это не подпись Authenticode, и SmartScreen её не учитывает, но подделать её без доступа к репозиторию нельзя. Проверка через [GitHub CLI](https://cli.github.com/):

```powershell
gh attestation verify CurRate.exe -R bivlked/CurRate-Go
```

У v2.1.0 и более ранних релизов аттестации нет, для них проверка не пройдёт.

## Политика подписи

Когда подпись заработает:

- подписываются только релизы, собранные в GitHub Actions из этого репозитория;
- подпись ставится автоматически в процессе сборки, вручную файлы не подписываются;
- релиз подтверждает автор проекта, [@bivlked](https://github.com/bivlked).

## Как будет устроен релиз с подписью

```mermaid
flowchart LR
    Tag["тег vX.Y.Z"] --> Build["build<br/>Windows<br/>wails build, без UPX"]
    Build -- "неподписанный exe" --> Sign["sign<br/>SignPath проверяет<br/>происхождение и подписывает"]
    Sign -- "подписанный exe" --> Release["release<br/>SHA256, аттестация,<br/>релиз на GitHub"]
```

SignPath подписывает только артефакт, собранный в GitHub Actions этого репозитория из кода тега (origin verification). Готовый workflow лежит в [`release-with-signing.yml.template`](release-with-signing.yml.template). От нынешнего `release.yml` он отличается в двух местах:

- **Установщик собирается из подписанного exe и подписывается сам.** Сейчас `release.yml` собирает `CurRate-Setup.exe` из неподписанного exe, в шаблоне этого шага ещё нет: перед включением подписи его надо добавить и подписать оба файла. UPX уже убран из обоих workflow, сжатие после подписи ломало бы её.
- **SHA256 и аттестация считаются по подписанному файлу.** Подпись меняет exe, и хэш неподписанной сборки пользователю бесполезен.

Тексты релиза берутся из того же `.github/release-notes/release-notes-vX.Y.Z.md`, токены Telegram - из тех же секретов.

## Что сделать после одобрения

1. В [SignPath](https://app.signpath.io/) установить GitHub App для репозитория и создать проект `currate-go` с политикой `release-signing` и конфигурацией артефакта `exe`. Эти имена прописаны в шаблоне.
2. Добавить секреты репозитория в Settings → Secrets and variables → Actions: `SIGNPATH_API_TOKEN` и `SIGNPATH_ORGANIZATION_ID`.
3. Заменить workflow шаблоном и сверить разницу:

   ```bash
   cp docs/release-with-signing.yml.template .github/workflows/release.yml
   git diff .github/workflows/release.yml
   ```

4. Выпустить релиз и проверить подпись в свойствах файла (вкладка «Цифровые подписи») и командой `Get-AuthenticodeSignature .\CurRate.exe`.
5. Обновить README, этот документ и раздел про SmartScreen в [руководстве пользователя](user-guide.md).

## Статус

| Шаг | Статус |
|-----|--------|
| Раздел о подписи в README | есть |
| SHA256 в релизах | есть |
| Аттестация сборки | настроена, с v2.2.0 |
| Заявка в SignPath Foundation | подана, не одобрена |
| Workflow с подписью | готов как шаблон |
| Первый подписанный релиз | после одобрения |
