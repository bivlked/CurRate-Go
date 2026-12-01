# Руководство для контрибьюторов

Спасибо за интерес к CurRate-Go! Проект я веду один, и здесь собрано то, что нужно знать перед первым pull request.

---

## 📋 Содержание

1. [Введение](#введение)
2. [Настройка окружения](#настройка-окружения)
3. [Стандарты кода](#стандарты-кода)
4. [Процесс создания Pull Request](#процесс-создания-pull-request)
5. [Требования к коммитам](#требования-к-коммитам)
6. [Процесс ревью кода](#процесс-ревью-кода)
7. [Тестирование](#тестирование)
8. [Обновление документации](#обновление-документации)
9. [Полезные ссылки](#полезные-ссылки)

---

## Введение

CurRate-Go - это конвертер валют на Go с desktop GUI на Wails v2. Проект использует официальный XML API Центрального Банка России для получения актуальных курсов валют.

### Что можно улучшить

- 🐛 Исправление багов
- ✨ Добавление новой функциональности
- 📝 Улучшение документации
- 🧪 Улучшение тестового покрытия
- 🎨 Улучшение UI/UX
- ⚡ Оптимизация производительности

---

## Настройка окружения

### Требования

- **Go 1.27** - [Скачать](https://go.dev/dl/)
- **Git 2.30+** - [Скачать](https://git-scm.com/)
- **Windows 10 (22H2+) / Windows 11** - для тестирования GUI
- **Node.js 18+** - для тестов frontend
- **Wails CLI v2.17.1** - для сборки и `wails dev` - [Установка](https://wails.io/docs/gettingstarted/installation)
- **gcc (MinGW-w64)** - только для `go test -race`: race-детектору нужен cgo

### Установка

1. **Клонировать репозиторий:**
   ```bash
   git clone https://github.com/bivlked/CurRate-Go.git
   cd CurRate-Go
   ```

2. **Установить зависимости:**
   ```bash
   go mod download
   ```

3. **Проверить установку:**
   ```bash
   go version
   # Ожидается: go version go1.27
   
   go test ./...
   # Все тесты должны пройти успешно
   ```

4. **Установить Wails CLI той же версии, что в `go.mod`:**
   ```bash
   go install github.com/wailsapp/wails/v2/cmd/wails@v2.17.1
   ```
   Другая версия CLI при `wails dev` и `wails build` перепишет версию библиотеки в `go.mod`.

---

## Стандарты кода

### Go

- **Форматирование:** Используйте `go fmt` перед коммитом
- **Линтинг:** Код должен проходить `golangci-lint` без ошибок
- **Именование:** Следуйте [Go naming conventions](https://go.dev/doc/effective_go#names)
- **Комментарии:** Doc-комментарии на русском языке (проектное соглашение)
- **Документация:** Экспортируемые функции должны иметь doc comments

**Пример:**
```go
// Convert конвертирует сумму в указанной валюте в рубли на заданную дату.
// amount - сумма для конвертации (> 0)
// currency - валюта (USD, EUR)
// date - дата курса
func Convert(amount float64, currency models.Currency, date time.Time) (*models.ConversionResult, error) {
    // ...
}
```

### JavaScript (Frontend)

- **Vanilla JS:** без фреймворков (React, Vue и т.п.)
- **Стиль:** Следуйте существующему стилю кода
- **Комментарии:** Комментарии на русском языке (для UI логики)
- **Форматирование:** Используйте единообразное форматирование

**Пример:**
```javascript
/**
 * Обновляет live preview курса валюты
 * @param {string} currency - Код валюты (USD, EUR)
 * @param {string} date - Дата в формате DD.MM.YYYY
 */
async function updateRatePreview(currency, date) {
    // ...
}
```

---

## Процесс создания Pull Request

### Шаг 1: Создать ветку

```bash
git checkout -b feature/your-feature-name
# или
git checkout -b fix/your-bug-fix
```

**Соглашения по именованию веток:**
- `feature/` - новая функциональность
- `fix/` - исправление бага
- `docs/` - изменения в документации
- `refactor/` - рефакторинг кода
- `test/` - добавление/изменение тестов

### Шаг 2: Внести изменения

- Внесите необходимые изменения в код
- Следуйте стандартам кода (см. выше)
- Обновите документацию, если нужно

### Шаг 3: Запустить тесты

```bash
# Go-тесты с race-детектором (нужен gcc, cgo)
go test -race ./...

# Тесты frontend
node --test tests/frontend/*.test.js

# Покрытие
go test -coverprofile=coverage.out ./...
go tool cover -html=coverage.out
```

**Требование:** изменение не должно снижать покрытие пакета, который оно затрагивает. Новый код - с тестами.

### Шаг 4: Проверить линтером

```bash
golangci-lint run
```

**Примечание:** Линтер также запускается автоматически в CI/CD при создании PR. Проект использует golangci-lint v2 (`version: "2"` в `.golangci.yml`).

### Шаг 5: Обновить документацию

- Обновите `CHANGELOG.md`, если изменения значимые
- Обновите соответствующую документацию в `docs/`
- Проверьте, что все ссылки работают

### Шаг 6: Создать Pull Request

1. Закоммитьте изменения (см. [Требования к коммитам](#требования-к-коммитам))
2. Отправьте ветку на GitHub:
   ```bash
   git push origin feature/your-feature-name
   ```
3. Создайте Pull Request на GitHub
4. Заполните шаблон PR

### Чеклист перед PR:

- [ ] Код отформатирован (`go fmt`)
- [ ] Тесты проходят (`go test -race ./...`, `node --test tests/frontend/*.test.js`)
- [ ] Покрытие затронутых пакетов не снизилось
- [ ] Линтер не находит ошибок
- [ ] Документация обновлена
- [ ] Коммиты следуют [conventional commits](#требования-к-коммитам)
- [ ] CHANGELOG.md обновлен (если нужно)

---

## Требования к коммитам

Я использую [Conventional Commits](https://www.conventionalcommits.org/). Описание коммита можно писать по-русски.

### Формат коммита

```
<type>(<scope>): <description>

[optional body]

[optional footer]
```

### Типы коммитов

- `feat:` - новая функциональность
- `fix:` - исправление бага
- `docs:` - изменения в документации
- `test:` - добавление/изменение тестов
- `refactor:` - рефакторинг кода (без изменения функциональности)
- `chore:` - обновление зависимостей, конфигурации, задач сборки
- `style:` - форматирование кода (не влияет на функциональность)
- `perf:` - улучшение производительности

### Scope (опционально)

Указывает область изменений:
- `gui` - изменения в GUI
- `parser` - изменения в парсере
- `converter` - изменения в конвертере
- `cache` - изменения в кэше
- `docs` - изменения в документации

### Примеры

```bash
feat(gui): добавить live preview курса валюты
fix(parser): исправить обработку windows-1251 в XML
docs: обновить README с актуальной информацией
test(converter): добавить тесты для edge cases
refactor(cache): оптимизировать LRU кэш
chore: обновить зависимости Go
```

---

## Процесс ревью кода

### Для автора PR

- Будьте готовы к обсуждению и изменениям
- Отвечайте на комментарии ревьюера
- Вносите исправления в том же PR (не создавайте новый)
- Обновляйте PR, когда вносите изменения

### Для ревьюера

- Проверяйте код на корректность и соответствие стандартам
- Проверяйте, что тесты покрывают изменения
- Проверяйте, что документация обновлена
- Будьте конструктивны и вежливы в комментариях

### Критерии одобрения

- ✅ Код соответствует стандартам проекта
- ✅ Тесты проходят, покрытие затронутых пакетов не снизилось
- ✅ Линтер не находит ошибок
- ✅ Документация обновлена
- ✅ Коммиты следуют conventional commits
- ✅ Нет конфликтов с основной веткой

После одобрения я мержу PR сам. Ветка `main` защищена: нужны зелёные проверки CI `build`, `test` и `lint`.

---

## Тестирование

### Запуск тестов

```bash
# Все тесты
go test ./...

# С race-детектором, как в CI (нужен gcc, cgo)
go test -race ./...

# Тесты с подробным выводом
go test -v ./...

# Тесты с покрытием
go test -coverprofile=coverage.out ./...
go tool cover -html=coverage.out

# Тесты frontend (Node.js 18+)
node --test tests/frontend/*.test.js
```

### Требования к тестам

- **Покрытие:** не снижать покрытие пакета
- **Стиль:** Table-driven tests для множественных случаев
- **Именование:** `Test<FunctionName>_<Scenario>`
- **Изоляция:** Тесты должны быть независимыми

**Пример:**
```go
func TestConvert_Success(t *testing.T) {
    // ...
}

func TestConvert_InvalidCurrency(t *testing.T) {
    // ...
}
```

### Интеграционные тесты

Для тестов, требующих реального API, используйте build tag:

```go
//go:build integration

func TestFetchRates_RealAPI(t *testing.T) {
    // ...
}
```

Запуск (ходит в настоящий API ЦБ РФ):
```bash
go test -tags integration ./internal/parser/
```

---

## Обновление документации

### Когда обновлять

- При добавлении новой функциональности
- При изменении API
- При изменении процесса разработки
- При исправлении ошибок в документации

### Что обновлять

- **README.md** - если изменения значимые
- **CHANGELOG.md** - для всех значимых изменений
- **docs/** - соответствующая документация
- **Комментарии в коде** - для экспортируемых функций

### Стандарты документации

- Язык: русский (для пользовательской документации)
- Комментарии в коде: русский (проектное соглашение)
- Форматирование: Markdown
- Примеры: актуальные и проверенные

---

## Локальное тестирование GitHub Actions workflows

Для локального тестирования GitHub Actions workflows можно использовать инструмент [act](https://github.com/nektos/act).

### Установка act

**Вариант 1: Через Go (рекомендуется)**
```bash
go install github.com/nektos/act@latest
```

**Вариант 2: Прямой download**
Скачайте последнюю версию с [GitHub Releases](https://github.com/nektos/act/releases) и добавьте в PATH.

**Требования:**
- Docker Desktop (для Windows) или Docker Engine
- Git

### Использование

**Список всех workflows:**
```bash
act -l
```

**Тестирование конкретного workflow:**
```bash
# Тестирование lint workflow
act -W .github/workflows/lint.yml push

# Тестирование test workflow (только ubuntu-часть матрицы)
act -W .github/workflows/test.yml push
```

**Тестирование с конкретным event:**
```bash
act push                  # Тестирование push event
act pull_request          # Тестирование PR event
```

### Ограничения

⚠️ **Важно:** `act` работает в Linux контейнерах, поэтому:

1. **Windows workflows не будут работать полностью:**
   - `build.yml` использует `windows-latest` - не будет работать в act
   - `test.yml` гоняет матрицу ubuntu + windows - windows-часть в act не запустится
   - `release.yml` использует `windows-latest` - не будет работать в act

2. **Linux workflows работают частично:**
   - `lint.yml` использует `ubuntu-latest` - **будет работать** в act
   - Но некоторые GitHub Actions могут работать по-другому локально

3. **Рекомендации:**
   - Используйте `act` для проверки синтаксиса и базовой логики workflows
   - Для полного тестирования Windows workflows используйте GitHub Actions на GitHub
   - Для проверки синтаксиса YAML подойдёт `yamllint` или `actionlint`

### Примеры

**Проверка lint workflow:**
```bash
# Список jobs в lint workflow
act -l -W .github/workflows/lint.yml

# Запуск lint workflow
act -W .github/workflows/lint.yml push
```

**Проверка всех workflows (только Linux-совместимые):**
```bash
# Только lint.yml будет работать полностью
act -W .github/workflows/lint.yml push
```

### Дополнительная информация

- [Документация act](https://github.com/nektos/act#readme)
- [Примеры использования](https://github.com/nektos/act#example-commands)

---

## Полезные ссылки

### Документация проекта

- [Руководство разработчика](docs/10-WAILS-GUI-РУКОВОДСТВО-РАЗРАБОТЧИКА.md) - подробное руководство по разработке
- [API документация](docs/11-WAILS-GUI-API-ДОКУМЕНТАЦИЯ.md) - справочник по API
- [Архитектура](docs/12-WAILS-GUI-АРХИТЕКТУРА.md) - архитектурная документация
- [Тестирование](docs/TESTING.md) - как устроены тесты и покрытие
- [Техническое задание](docs/archive/01-ТЕХНИЧЕСКОЕ-ЗАДАНИЕ.md) - исходные требования (архив, декабрь 2025)

### Внешние ресурсы

- [Go Documentation](https://go.dev/doc/)
- [Wails Documentation](https://wails.io/docs/)
- [Conventional Commits](https://www.conventionalcommits.org/)
- [GitHub Flow](https://guides.github.com/introduction/flow/)

---

## Вопросы?

Если есть вопросы, создайте [Issue](https://github.com/bivlked/CurRate-Go/issues), я отвечу там.

Спасибо за ваш вклад в CurRate-Go! 🎉

