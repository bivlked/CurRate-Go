package converter

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/bivlked/currate-go/internal/models"
)

// RateProvider - интерфейс для получения курсов валют
// Позволяет использовать моки для тестирования
//
// Контракт: при err == nil возвращаемый *RateData не должен быть nil.
type RateProvider interface {
	// FetchRates получает курсы валют на указанную дату
	// Возвращает RateData с картой курсов или ошибку
	FetchRates(ctx context.Context, date time.Time) (*models.RateData, error)
}

// FetchRatesFunc адаптирует функцию к интерфейсу RateProvider (аналог http.HandlerFunc)
type FetchRatesFunc func(ctx context.Context, date time.Time) (*models.RateData, error)

// FetchRates реализует интерфейс RateProvider
func (f FetchRatesFunc) FetchRates(ctx context.Context, date time.Time) (*models.RateData, error) {
	return f(ctx, date)
}

// CacheStorage - интерфейс для кэширования курсов
// Позволяет использовать моки для тестирования
type CacheStorage interface {
	// Get получает курс из кэша
	// Возвращает (rate, actualDate, found), где actualDate - фактическая дата курса из XML
	Get(currency models.Currency, date time.Time) (float64, time.Time, bool)

	// Set сохраняет курс в кэш
	// requestedDate - запрошенная дата (используется как ключ кэша)
	// actualDate - фактическая дата курса из XML (сохраняется в Entry)
	Set(currency models.Currency, requestedDate time.Time, rate float64, actualDate time.Time)
}

// Ошибки конвертера
var (
	ErrNilRateProvider = errors.New("источник курсов не задан")
	// ErrFetchRates оборачивает любую ошибку получения курсов от provider
	ErrFetchRates = errors.New("не удалось получить курсы")
	// ErrRateNotFound - в ответе нет курса запрошенной валюты (например, EUR до 1999 года)
	ErrRateNotFound = errors.New("курс валюты не найден")
)

// Converter - конвертер валют с кэшированием
type Converter struct {
	provider RateProvider
	cache    CacheStorage
}

// NewConverter создает новый конвертер валют
// provider - источник курсов валют (обычно parser.FetchRates через FetchRatesFunc)
// cache - хранилище кэша (обычно cache.LRUCache)
//
// Пример использования:
//
//	cacheInstance := cache.NewLRUCache(100, 24*time.Hour)
//	conv := converter.NewConverter(converter.FetchRatesFunc(parser.FetchRates), cacheInstance)
func NewConverter(provider RateProvider, cache CacheStorage) *Converter {
	if cache == nil {
		cache = noopCache{}
	}

	return &Converter{
		provider: provider,
		cache:    cache,
	}
}

// Convert конвертирует сумму в указанной валюте в рубли на заданную дату
// ctx - контекст для отмены сетевых запросов
// amount - сумма для конвертации
// currency - валюта (USD, EUR)
// date - дата курса
//
// # Возвращает ConversionResult с отформатированным результатом или ошибку
//
// Алгоритм:
// 1. Валидация входных данных
// 2. Проверка кэша
// 3. Если нет в кэше - получение курса через provider
// 4. Конвертация и форматирование
//
// Пример использования:
//
//	date := time.Date(2025, 12, 20, 0, 0, 0, 0, time.UTC)
//	result, err := converter.Convert(ctx, 1000, models.USD, date)
//	if err != nil {
//	    return err
//	}
//	fmt.Println(result.FormattedStr)
//	// Вывод: "80 722,00 руб. ($1 000,00 по курсу 80,7220)"
func (c *Converter) Convert(ctx context.Context, amount float64, currency models.Currency, date time.Time) (*models.ConversionResult, error) {
	normalizedDate := normalizeDate(date)

	// Валидация входных данных
	if err := ValidateAmount(amount); err != nil {
		return nil, err
	}

	// Считаем по сумме, округлённой до сотых: её же показывает строка
	// результата, и пересчёт на калькуляторе сходится до копейки
	amount = roundCents(amount)
	if amount <= 0 {
		return nil, ErrAmountTooSmall
	}
	if amount >= maxExactKopecks {
		return nil, ErrAmountTooLarge
	}

	if err := currency.Validate(); err != nil {
		return nil, err
	}

	if err := ValidateDate(normalizedDate); err != nil {
		return nil, err
	}

	// Получаем курс через внутренний метод (использует кэш и provider)
	// Для RUB он возвращает rate=1 и actualDate=normalizedDate, поэтому
	// отдельная ветка не нужна - общий путь даёт идентичный результат
	rate, actualDate, err := c.getRateInternal(ctx, currency, normalizedDate)
	if err != nil {
		return nil, err
	}

	// Конвертация: точное произведение, округлённое до копеек
	resultRUB := multiplyKopecks(amount, rate)
	if resultRUB >= maxExactKopecks {
		return nil, ErrAmountTooLarge
	}

	// Форматирование
	formatted := FormatResult(amount, rate, currency, resultRUB)

	return &models.ConversionResult{
		SourceCurrency: currency,
		TargetCurrency: models.RUB,
		SourceAmount:   amount,
		TargetAmount:   resultRUB,
		Rate:           rate,
		Date:           actualDate, // Используем фактическую дату из XML
		FormattedStr:   formatted,
	}, nil
}

// getRateInternal получает курс валюты на указанную дату без форматирования
// Возвращает (rate, actualDate, error), где actualDate - фактическая дата из XML
// Это внутренний метод, который используется как в Convert, так и в GetRate
// для избежания дублирования кода
func (c *Converter) getRateInternal(ctx context.Context, currency models.Currency, normalizedDate time.Time) (float64, time.Time, error) {
	// Для RUB всегда возвращаем 1.0 (provider не нужен)
	if currency == models.RUB {
		return 1.0, normalizedDate, nil
	}

	if c.provider == nil {
		return 0, time.Time{}, ErrNilRateProvider
	}

	// Получение курса (сначала проверяем кэш по запрошенной дате)
	// Ключ кэша - запрошенная дата, но в Entry хранится фактическая дата
	rate, actualDate, found := c.cache.Get(currency, normalizedDate)
	if !found {
		// Курса нет в кэше - получаем через provider
		rateData, err := c.provider.FetchRates(ctx, normalizedDate)
		if err != nil {
			return 0, time.Time{}, fmt.Errorf("%w: %w", ErrFetchRates, err)
		}
		if rateData == nil {
			return 0, time.Time{}, errors.New("rate provider returned nil data")
		}

		// Используем фактическую дату из XML
		actualDate = normalizeDate(rateData.Date)

		// В ответе ЦБ курсы всех валют сразу: кладём в кэш каждую, чтобы
		// переключение USD/EUR на ту же дату обходилось без нового запроса.
		// Каждый курс сохраняется дважды:
		// 1) по запрошенной дате - для повторных запросов на неё;
		// 2) по фактической дате - запрос на воскресенье вернёт курс от
		//    субботы, и запрос на субботу найдёт его в кэше
		found := false
		for cur, exchangeRate := range rateData.Rates {
			unitRate := exchangeRate.Rate
			if exchangeRate.Nominal > 1 {
				// Десятично, а не во float64: 70.0025/10 во float64 даёт
				// 7.000249999999999, и точное умножение потом теряет копейку
				unitRate = divideNominal(unitRate, exchangeRate.Nominal)
			}
			c.cache.Set(cur, normalizedDate, unitRate, actualDate)
			if !actualDate.Equal(normalizedDate) {
				c.cache.Set(cur, actualDate, unitRate, actualDate)
			}
			if cur == currency {
				rate, found = unitRate, true
			}
		}
		if !found {
			return 0, time.Time{}, fmt.Errorf("%w: %s", ErrRateNotFound, currency)
		}

		return rate, actualDate, nil
	}

	// Курс найден в кэше - возвращаем с фактической датой из кэша
	return rate, actualDate, nil
}

// GetRate получает курс валюты на указанную дату без форматирования
// Используется для live preview в GUI, где не нужна полная конвертация
// Возвращает курс и фактическую дату курса из ответа ЦБ без создания ConversionResult
func (c *Converter) GetRate(ctx context.Context, currency models.Currency, date time.Time) (float64, time.Time, error) {
	normalizedDate := normalizeDate(date)

	// Валидация входных данных
	if err := currency.Validate(); err != nil {
		return 0, time.Time{}, err
	}

	if err := ValidateDate(normalizedDate); err != nil {
		return 0, time.Time{}, err
	}

	// Фактическая дата нужна превью: на выходные ЦБ отдаёт последний
	// установленный курс со своей датой (обычно субботней)
	return c.getRateInternal(ctx, currency, normalizedDate)
}

type noopCache struct{}

func (noopCache) Get(currency models.Currency, date time.Time) (float64, time.Time, bool) {
	return 0, time.Time{}, false
}

func (noopCache) Set(currency models.Currency, requestedDate time.Time, rate float64, actualDate time.Time) {
}
