# 🎉 v1.0.0 - Первый стабильный релиз CurRate-Go

> **Конвертер валют на основе официальных курсов ЦБ РФ**  
> Go реализация проекта [CurRate](https://github.com/bivlked/CurRate) с современной архитектурой, XML API и desktop UI

---

## ✨ Ключевые особенности

### 🚀 Высокая производительность
- **~5-10 мс на запрос** (в 10 раз быстрее HTML парсинга)
- LRU кэш с TTL для минимизации запросов к API
- Оптимизированная production сборка (~10 MB)

### 🔒 Надежность
- **Официальный XML API ЦБ РФ** вместо HTML scraping
- Retry логика с exponential backoff (1s, 2s, 4s)
- **96% покрытие тестами** (превышает требование 90%)

### 🎨 Современный UI
- **Desktop приложение на Wails v2.11.0**
- Карточный дизайн Windows 11
- Визуальный календарь с выделением выходных красным цветом
- Live preview курса при изменении даты
- Копирование результата в буфер обмена одним кликом

### 📚 Полная документация
- 12 детальных технических документов
- Руководства для пользователей и разработчиков
- API документация и архитектурные диаграммы

---

## 📦 Что нового в v1.0.0

### Backend
- ✅ Полностью функциональный backend с ~96% покрытием тестами
- ✅ Модели данных (Currency, ExchangeRate, ConversionResult, RateData)
- ✅ HTTP клиент с retry логикой (exponential backoff: 1s, 2s, 4s)
- ✅ XML парсер для официального API ЦБ РФ
- ✅ LRU кэш с TTL для минимизации запросов
- ✅ Конвертер валют с валидацией и форматированием

### Desktop GUI
- ✅ Современный desktop GUI на Wails v2.11.0
- ✅ Интуитивный интерфейс с карточным дизайном Windows 11
- ✅ Визуальный календарь с выделением выходных красным цветом
- ✅ Ручной ввод даты (формат ДД.ММ.ГГГГ)
- ✅ Выбор валюты (USD/EUR) через радиокнопки
- ✅ Live preview курса при изменении даты
- ✅ Копирование результата в буфер обмена
- ✅ Строка состояния для отображения ошибок

### Production сборка
- ✅ Оптимизированная production сборка (~10 MB)
- ✅ Автоматизированный скрипт сборки `build.bat` с режимами:
  - `dev` - development сборка (без оптимизации)
  - `prod` - production сборка (оптимизированная)
  - `prod-upx` - production сборка с UPX сжатием (опционально)

### CI/CD и документация
- ✅ Полная документация и CI/CD pipeline
- ✅ GitHub Actions workflows (build, test, lint, release)
- ✅ Автоматическое тестирование и проверка кода
- ✅ Автоматический релиз при создании тега

---

## 🛠️ Технические детали

- **Go:** 1.25.5
- **Wails:** v2.11.0
- **Покрытие тестами:** 96%
- **API:** XML API ЦБ РФ
- **Платформа:** Windows 10 (22H2+) / Windows 11
- **Размер exe:** ~10 MB

---

## 📥 Установка

### Для пользователей

1. Скачайте `CurRate.exe` из раздела [Assets](#) ниже
2. Запустите файл (установка не требуется)
3. Готово! Приложение готово к использованию

### Для разработчиков

```bash
# Клонировать репозиторий
git clone https://github.com/bivlked/CurRate-Go.git
cd CurRate-Go

# Установить зависимости
go mod download

# Запустить в режиме разработки
wails dev

# Собрать production версию
wails build
```

**Или используйте автоматизированный скрипт:**
```bash
# Development build
build.bat dev

# Production build
build.bat prod

# Production build с UPX сжатием
build.bat prod-upx
```

---

## 📚 Документация

- **[README.md](https://github.com/bivlked/CurRate-Go/blob/main/README.md)** - Обзор проекта и быстрый старт
- **[Архитектура](https://github.com/bivlked/CurRate-Go/blob/main/docs/ARCHITECTURE.md)** - Архитектура системы
- **[Производительность](https://github.com/bivlked/CurRate-Go/blob/main/docs/PERFORMANCE.md)** - Benchmarks и оптимизации
- **[Тестирование](https://github.com/bivlked/CurRate-Go/blob/main/docs/TESTING.md)** - Покрытие тестами
- **[Roadmap](https://github.com/bivlked/CurRate-Go/blob/main/docs/ROADMAP.md)** - Планы развития
- **[Руководство пользователя](https://github.com/bivlked/CurRate-Go/blob/main/docs/09-WAILS-GUI-РУКОВОДСТВО-ПОЛЬЗОВАТЕЛЯ.md)** - Как использовать приложение
- **[Руководство разработчика](https://github.com/bivlked/CurRate-Go/blob/main/docs/10-WAILS-GUI-РУКОВОДСТВО-РАЗРАБОТЧИКА.md)** - Как разрабатывать и собирать

---

## 🔗 Связанные проекты

- **[CurRate (Python)](https://github.com/bivlked/CurRate)** - Оригинальная версия на Python
- **[ЦБ РФ API](https://www.cbr.ru/scripts/XML_daily.asp)** - Официальный API курсов валют

---

## 📝 Полная история изменений

См. [CHANGELOG.md](https://github.com/bivlked/CurRate-Go/blob/main/CHANGELOG.md) для детальной истории изменений.

---

**Сделано с ❤️ используя Go**

*Если вам нравится проект, поставьте ⭐ на GitHub!*

