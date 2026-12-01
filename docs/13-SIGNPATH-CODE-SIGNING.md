# 🔏 Настройка подписи кода через SignPath Foundation

> **Как я планирую подключить бесплатную подпись кода для CurRate-Go**

> **Текущее состояние (2026-12-01):** заявка в SignPath Foundation пока не одобрена, релизы CurRate-Go **не подписаны**. Шаблон workflow с подписью лежит в [`docs/release-with-signing.yml.template`](release-with-signing.yml.template) и не используется. Проверить, что `CurRate.exe` собран в GitHub Actions из этого репозитория, можно будет через build attestation, начиная с релиза после v2.1.0 (см. [ниже](#-что-уже-настроено-build-attestation)).

---

## 📋 Что такое SignPath Foundation?

[SignPath Foundation](https://signpath.org/) предоставляет **бесплатные сертификаты подписи кода** для Open Source проектов. Подписанные приложения:

- Не вызывают предупреждений Windows SmartScreen
- Показывают информацию о издателе при установке
- Вызывают больше доверия у пользователей

---

## ✅ Требования для получения сертификата

| Требование | Описание |
|------------|----------|
| **OSI License** | Проект должен использовать OSI-одобренную лицензию (MIT, Apache, GPL и др.) |
| **Active Project** | Проект должен активно развиваться |
| **Released** | Должен быть хотя бы один релиз |
| **Public Repo** | Репозиторий должен быть публичным |
| **Code of Conduct** | Код должен соответствовать этическим требованиям |

**CurRate-Go соответствует всем требованиям:**
- ✅ MIT License
- ✅ Активная разработка (последний релиз v2.1.0)
- ✅ Публичный репозиторий на GitHub
- ✅ Раздел о подписи кода есть в README

---

## 📝 Процесс получения сертификата

### Шаг 1: Скачивание формы заявки

Скачайте форму:
```
https://signpath.org/assets/OSSRequestForm-v4.xlsx
```

### Шаг 2: Заполнение формы

| Поле | Значение |
|------|----------|
| Name | CurRate-Go |
| Handle | currate-go |
| Synopsis | Currency converter based on official CBR exchange rates |
| Description | High-performance currency converter written in Go that fetches exchange rates from the official XML API of the Central Bank of Russia. Desktop application built with Wails v2. |
| Homepage | https://github.com/bivlked/CurRate-Go |
| Repository | https://github.com/bivlked/CurRate-Go |
| License | MIT |
| Your Name | Ivan Bondarev |
| Your Email | biv@lesnet.ru |
| Your GitHub | bivlked |

### Шаг 3: Отправка заявки

Отправьте заполненную форму на:
```
oss-support@signpath.org
```

**Тема:** `SignPath Foundation OSS Application - CurRate-Go`

**Пример письма:**
```
Hello SignPath Foundation Team,

I am applying for the free code signing program for my open-source project CurRate-Go.

Project details:
- Name: CurRate-Go
- Repository: https://github.com/bivlked/CurRate-Go
- License: MIT
- Description: High-performance currency converter desktop application
  using Go and Wails framework

The project meets all Code of Conduct requirements:
- OSI-approved license (MIT)
- Active maintenance with recent releases
- Open source with full source code available
- A code signing section is present in README

Please find the completed OSSRequestForm-v4.xlsx attached.

Best regards,
Ivan Bondarev
```

### Шаг 4: Ожидание одобрения

SignPath обычно отвечает в течение **3-7 рабочих дней**.

---

## ⚙️ Настройка после одобрения

### 1. Установка SignPath GitHub App

После одобрения:
1. Войдите в [SignPath Dashboard](https://app.signpath.io/)
2. Перейдите в настройки проекта
3. Установите GitHub App для вашего репозитория

### 2. Добавление секретов в GitHub

Перейдите в **Settings → Secrets and variables → Actions** и добавьте:

| Секрет | Описание |
|--------|----------|
| `SIGNPATH_API_TOKEN` | API токен из SignPath Dashboard |
| `SIGNPATH_ORGANIZATION_ID` | ID организации (UUID) |

### 3. Активация workflow с подписью

Только после одобрения заявки: скопировать шаблон поверх текущего release workflow, сверить с ним шаги (checksums, attestation, release notes) и закоммитить.

```bash
cp docs/release-with-signing.yml.template .github/workflows/release.yml
git diff .github/workflows/release.yml   # проверить, что ничего нужного не потерялось
git add .github/workflows/release.yml
git commit -m "feat: подпись релизов через SignPath"
```

---

## 🔄 Как работает подпись

```
┌─────────────────────────────────────────────────────────────────┐
│                    GitHub Actions Workflow                       │
├─────────────────────────────────────────────────────────────────┤
│                                                                  │
│  1. Build Job (Windows)                                          │
│     ├── Checkout code                                            │
│     ├── Build CurRate.exe                                        │
│     └── Upload unsigned artifact                                 │
│                                                                  │
│  2. Sign Job (Ubuntu)                                            │
│     ├── Download unsigned artifact                               │
│     ├── Submit to SignPath API                                   │
│     │   └── SignPath verifies:                                   │
│     │       - Build origin (GitHub Actions)                      │
│     │       - Source code integrity                              │
│     │       - Artifact hash                                      │
│     ├── Wait for signing completion                              │
│     └── Download signed artifact                                 │
│                                                                  │
│  3. Release Job (Ubuntu)                                         │
│     ├── Download signed artifact                                 │
│     └── Create GitHub Release with signed .exe                   │
│                                                                  │
└─────────────────────────────────────────────────────────────────┘
```

---

## ✅ Что уже настроено: build attestation

Начиная с релиза после v2.1.0, release workflow публикует для `CurRate.exe` подтверждение происхождения сборки (GitHub build provenance attestation). Это не подпись Authenticode и SmartScreen её не учитывает, но она показывает, что файл собран в GitHub Actions из этого репозитория. У v2.1.0 и более ранних релизов аттестации нет, проверка для них не пройдёт. Проверка (нужен GitHub CLI):

```powershell
gh attestation verify CurRate.exe -R bivlked/CurRate-Go
```

Кроме того, в каждом релизе есть `checksums.txt` с SHA256 файла.

---

## 📊 Origin Verification

SignPath использует **Origin Verification** для гарантии того, что:

1. ✅ Артефакт собран из официального репозитория
2. ✅ Сборка выполнена в GitHub Actions (не локально)
3. ✅ Исходный код соответствует тегу релиза
4. ✅ Никакие изменения не внесены между сборкой и подписью

Так подпись получает только то, что собрано из публичного кода.

---

## ⚠️ Важные замечания

### UPX компрессия

**UPX-сжатие несовместимо с подписью кода.** SignPath требует оригинальный PE файл. Если нужна компрессия, она должна применяться **после** подписи, но это может сломать подпись.

**Решение:** когда подпись заработает, от UPX откажусь. Сейчас release workflow сжимает exe через UPX.

### Время подписи

Процесс подписи занимает **1-5 минут**. Workflow учитывает это с помощью `wait-for-completion: true`.

---

## 🔗 Полезные ссылки

- [SignPath Foundation](https://signpath.org/)
- [SignPath Documentation](https://docs.signpath.io/)
- [GitHub Action](https://github.com/SignPath/github-action-submit-signing-request)
- [Code of Conduct](https://signpath.org/terms)

---

## 📅 Статус

| Этап | Статус |
|------|--------|
| Раздел о подписи в README | ✅ Есть |
| Build attestation в релизах | ✅ Настроена, со следующего релиза после v2.1.0 |
| Одобрение SignPath | ⏳ Пока нет |
| Настройка GitHub | ⏳ После одобрения |
| Первый подписанный релиз | ⏳ После одобрения |

---

*Документ создан: 2026-01-11, обновлён: 2026-12-01*
