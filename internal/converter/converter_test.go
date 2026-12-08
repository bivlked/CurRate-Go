package converter

import (
	"context"
	"errors"
	"math"
	"math/big"
	"math/rand/v2"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/bivlked/currate-go/internal/models"
)

// Моки для тестирования

// MockRateProvider - мок для RateProvider
type MockRateProvider struct {
	rateData  *models.RateData
	err       error
	callCount int
}

func (m *MockRateProvider) FetchRates(_ context.Context, date time.Time) (*models.RateData, error) {
	m.callCount++
	if m.err != nil {
		return nil, m.err
	}
	return m.rateData, nil
}

// MockCacheStorage - мок для CacheStorage
type MockCacheStorage struct {
	data map[string]struct {
		rate       float64
		actualDate time.Time
	}
}

func NewMockCache() *MockCacheStorage {
	return &MockCacheStorage{
		data: make(map[string]struct {
			rate       float64
			actualDate time.Time
		}),
	}
}

func (m *MockCacheStorage) Get(currency models.Currency, date time.Time) (float64, time.Time, bool) {
	key := string(currency) + ":" + date.Format("2006-01-02")
	entry, exists := m.data[key]
	if !exists {
		return 0, time.Time{}, false
	}
	return entry.rate, entry.actualDate, true
}

func (m *MockCacheStorage) Set(currency models.Currency, requestedDate time.Time, rate float64, actualDate time.Time) {
	key := string(currency) + ":" + requestedDate.Format("2006-01-02")
	m.data[key] = struct {
		rate       float64
		actualDate time.Time
	}{
		rate:       rate,
		actualDate: actualDate,
	}
}

// Фактическая дата курса из XML: на выходные ЦБ отдаёт курс прошлого рабочего дня

// TestConverter_Convert_UsesActualDateFromXML проверяет, что Convert использует фактическую дату из XML
func TestConverter_Convert_UsesActualDateFromXML(t *testing.T) {
	// Запрошенная дата - понедельник
	requestedDate := time.Date(2024, 1, 15, 12, 0, 0, 0, time.UTC) // Понедельник

	// Фактическая дата из XML - предыдущий рабочий день (пятница)
	actualDateFromXML := time.Date(2024, 1, 12, 0, 0, 0, 0, time.UTC) // Пятница

	mockProvider := &MockRateProvider{
		rateData: &models.RateData{
			Date: actualDateFromXML, // Фактическая дата из XML (предыдущий рабочий день)
			Rates: map[models.Currency]models.ExchangeRate{
				models.USD: {
					Currency: models.USD,
					Rate:     80.0,
					Nominal:  1,
					Date:     actualDateFromXML,
				},
			},
		},
	}

	cache := NewMockCache()
	converter := NewConverter(mockProvider, cache)

	result, err := converter.Convert(context.Background(), 100, models.USD, requestedDate)
	if err != nil {
		t.Fatalf("Convert() error = %v, want nil", err)
	}

	if result == nil {
		t.Fatal("Convert() returned nil result")
	}

	// Проверяем, что используется фактическая дата из XML, а не запрошенная
	if !result.Date.Equal(actualDateFromXML) {
		t.Errorf("Convert() result.Date = %v, want %v (actual date from XML)", result.Date, actualDateFromXML)
	}

	if result.Date.Equal(requestedDate) {
		t.Errorf("Convert() result.Date should not equal requestedDate %v, but got %v", requestedDate, result.Date)
	}
}

// TestConverter_Convert_UsesActualDateFromCache проверяет, что Convert использует фактическую дату из кэша
func TestConverter_Convert_UsesActualDateFromCache(t *testing.T) {
	requestedDate := time.Date(2024, 1, 15, 12, 0, 0, 0, time.UTC)
	actualDateFromXML := time.Date(2024, 1, 12, 0, 0, 0, 0, time.UTC)

	mockProvider := &MockRateProvider{
		rateData: &models.RateData{
			Date: actualDateFromXML,
			Rates: map[models.Currency]models.ExchangeRate{
				models.USD: {
					Currency: models.USD,
					Rate:     80.0,
					Nominal:  1,
					Date:     actualDateFromXML,
				},
			},
		},
	}

	cache := NewMockCache()
	converter := NewConverter(mockProvider, cache)

	// Первый вызов - получаем из provider и кэшируем
	result1, err := converter.Convert(context.Background(), 100, models.USD, requestedDate)
	if err != nil {
		t.Fatalf("First Convert() error = %v, want nil", err)
	}

	if !result1.Date.Equal(actualDateFromXML) {
		t.Errorf("First Convert() result.Date = %v, want %v", result1.Date, actualDateFromXML)
	}

	// Второй вызов - должен использовать кэш с фактической датой
	result2, err := converter.Convert(context.Background(), 200, models.USD, requestedDate)
	if err != nil {
		t.Fatalf("Second Convert() error = %v, want nil", err)
	}

	// Проверяем, что используется фактическая дата из кэша
	if !result2.Date.Equal(actualDateFromXML) {
		t.Errorf("Second Convert() result.Date = %v, want %v (from cache)", result2.Date, actualDateFromXML)
	}

	// Проверяем, что provider был вызван только один раз (второй раз использован кэш)
	if mockProvider.callCount != 1 {
		t.Errorf("MockRateProvider.FetchRates() callCount = %d, want 1 (second call should use cache)", mockProvider.callCount)
	}
}

// TestConverter_GetRateInternal_UsesActualDate проверяет, что getRateInternal возвращает фактическую дату
// GetRate на выходной возвращает фактическую дату курса (пятницу), а курс
// кладётся в кэш и под запрошенной, и под фактической датой: следующий запрос
// на пятницу обходится без похода к ЦБ
func TestConverter_GetRate_ActualDateCachedUnderBothDates(t *testing.T) {
	sunday := time.Date(2024, 1, 14, 0, 0, 0, 0, time.UTC)
	friday := time.Date(2024, 1, 12, 0, 0, 0, 0, time.UTC)
	rateData := models.NewRateData(friday)
	rateData.AddRate(models.ExchangeRate{Currency: models.USD, Rate: 80, Nominal: 1, Date: friday})
	provider := &MockRateProvider{rateData: rateData}
	converter := NewConverter(provider, NewMockCache())

	rate, actual, err := converter.GetRate(context.Background(), models.USD, sunday)
	if err != nil {
		t.Fatalf("GetRate(воскресенье) error = %v", err)
	}
	if rate != 80 || !actual.Equal(friday) {
		t.Errorf("GetRate(воскресенье) = %v, %v, want 80, %v", rate, actual, friday)
	}

	_, actual, err = converter.GetRate(context.Background(), models.USD, friday)
	if err != nil || !actual.Equal(friday) {
		t.Fatalf("GetRate(пятница) = %v, %v", actual, err)
	}
	if provider.callCount != 1 {
		t.Errorf("запросов к ЦБ = %d, want 1: курс пятницы должен прийти из кэша", provider.callCount)
	}
}

// Тесты для validator.go

func TestValidateAmount(t *testing.T) {
	tests := []struct {
		name    string
		amount  float64
		wantErr bool
	}{
		{
			name:    "Положительная сумма",
			amount:  1000.0,
			wantErr: false,
		},
		{
			name:    "Маленькая положительная сумма",
			amount:  0.01,
			wantErr: false,
		},
		{
			name:    "Большая сумма",
			amount:  1000000.0,
			wantErr: false,
		},
		{
			name:    "Ноль - ошибка",
			amount:  0.0,
			wantErr: true,
		},
		{
			name:    "Отрицательная сумма - ошибка",
			amount:  -100.0,
			wantErr: true,
		},
		{
			name:    "Очень маленькая отрицательная - ошибка",
			amount:  -0.01,
			wantErr: true,
		},
		{
			name:    "NaN - ошибка",
			amount:  math.NaN(),
			wantErr: true,
		},
		{
			name:    "Положительная бесконечность - ошибка",
			amount:  math.Inf(1),
			wantErr: true,
		},
		{
			name:    "Отрицательная бесконечность - ошибка",
			amount:  math.Inf(-1),
			wantErr: true,
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			err := ValidateAmount(tt.amount)
			if (err != nil) != tt.wantErr {
				t.Errorf("ValidateAmount() error = %v, wantErr %v", err, tt.wantErr)
			}

			if tt.wantErr && !errors.Is(err, ErrInvalidAmount) {
				t.Errorf("ValidateAmount() ожидалась ошибка ErrInvalidAmount, получена %v", err)
			}
		})
	}
}

func TestValidateDate(t *testing.T) {
	now := time.Now()

	tests := []struct {
		name    string
		date    time.Time
		wantErr bool
	}{
		{
			name:    "Прошлая дата",
			date:    now.AddDate(0, 0, -10),
			wantErr: false,
		},
		{
			name:    "Дата год назад",
			date:    now.AddDate(-1, 0, 0),
			wantErr: false,
		},
		{
			name:    "Текущая дата (приблизительно)",
			date:    now,
			wantErr: false,
		},
		{
			name:    "Дата в будущем - ошибка",
			date:    now.AddDate(0, 0, 2), // +2: тест не ломается, если между ним и проверкой наступит полночь
			wantErr: true,
		},
		{
			name:    "Дата через год - ошибка",
			date:    now.AddDate(1, 0, 0),
			wantErr: true,
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			err := ValidateDate(tt.date)
			if (err != nil) != tt.wantErr {
				t.Errorf("ValidateDate() error = %v, wantErr %v", err, tt.wantErr)
			}

			if tt.wantErr && !errors.Is(err, ErrDateInFuture) {
				t.Errorf("ValidateDate() ожидалась ошибка ErrDateInFuture, получена %v", err)
			}
		})
	}
}

// Сценарий: в Москве ещё сегодня, а дата пришла как завтрашняя полночь в UTC+14.
// В ЦБ уйдёт запрос на завтра (buildURL берёт календарную дату), поэтому
// валидация обязана её отвергнуть, а не сравнивать момент времени в Москве
func TestValidateDate_CivilDateInOtherZone(t *testing.T) {
	originalLocal := time.Local
	time.Local = time.FixedZone("MSK", 3*60*60)
	t.Cleanup(func() {
		time.Local = originalLocal
	})

	tomorrow := time.Now().In(time.Local).AddDate(0, 0, 1)
	date := time.Date(tomorrow.Year(), tomorrow.Month(), tomorrow.Day(), 0, 0, 0, 0, time.FixedZone("UTC+14", 14*60*60))

	if err := ValidateDate(date); !errors.Is(err, ErrDateInFuture) {
		t.Fatalf("ValidateDate(%v) = %v, want ErrDateInFuture", date, err)
	}
}

func TestValidateDateUTCInputWithNonUTCLocal(t *testing.T) {
	originalLocal := time.Local
	time.Local = time.FixedZone("UTC+10", 10*60*60)
	t.Cleanup(func() {
		time.Local = originalLocal
	})

	localNow := time.Now().In(time.Local)
	date := time.Date(localNow.Year(), localNow.Month(), localNow.Day(), 0, 0, 0, 0, time.UTC)

	if err := ValidateDate(date); err != nil {
		t.Fatalf("ValidateDate() неожиданная ошибка для даты в UTC при локальной зоне, отличной от UTC: %v", err)
	}
}

// Тесты для formatter.go

func TestAddThousandsSeparator(t *testing.T) {
	tests := []struct {
		name     string
		input    string
		expected string
	}{
		{
			name:     "Без разделителей (до 3 цифр)",
			input:    "500",
			expected: "500",
		},
		{
			name:     "Одна тысяча",
			input:    "1000",
			expected: "1 000",
		},
		{
			name:     "Несколько тысяч",
			input:    "80722",
			expected: "80 722",
		},
		{
			name:     "Миллион",
			input:    "1000000",
			expected: "1 000 000",
		},
		{
			name:     "Сложное число",
			input:    "123456789",
			expected: "123 456 789",
		},
		{
			name:     "Двузначное число",
			input:    "99",
			expected: "99",
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got := addThousandsSeparator(tt.input)
			if got != tt.expected {
				t.Errorf("addThousandsSeparator() = %s, expected %s", got, tt.expected)
			}
		})
	}
}

func TestFormatNumber(t *testing.T) {
	tests := []struct {
		name     string
		number   float64
		expected string
	}{
		{
			name:     "Целое число",
			number:   1000.0,
			expected: "1 000,00",
		},
		{
			name:     "Число с копейками",
			number:   1000.50,
			expected: "1 000,50",
		},
		{
			name:     "Большое число",
			number:   80722.0,
			expected: "80 722,00",
		},
		{
			name:     "Миллион",
			number:   1000000.0,
			expected: "1 000 000,00",
		},
		{
			name:     "Число с округлением",
			number:   999.999,
			expected: "1 000,00", // Округляется до 1000.00
		},
		{
			name:     "Маленькое число",
			number:   100.5,
			expected: "100,50",
		},
		{
			name:     "Ноль",
			number:   0.0,
			expected: "0,00",
		},
		{
			// двоичное 1.005 = 1.00499999..., округлять надо по введённому 1.005
			name:     "Половина копейки вверх (1.005)",
			number:   1.005,
			expected: "1,01",
		},
		{
			name:     "Половина копейки вверх (2.675)",
			number:   2.675,
			expected: "2,68",
		},
		{
			name:     "Чуть меньше половины",
			number:   2.6749,
			expected: "2,67",
		},
		{
			// кратчайшая запись не половина - округление вниз (так же делает Intl во frontend)
			name:     "Не половина в кратчайшей записи",
			number:   1.4649999999999999,
			expected: "1,46",
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got := formatNumber(tt.number)
			if got != tt.expected {
				t.Errorf("formatNumber() = %s, expected %s", got, tt.expected)
			}
		})
	}
}

func TestFormatResult(t *testing.T) {
	tests := []struct {
		name      string
		amount    float64
		rate      float64
		currency  models.Currency
		resultRUB float64
		expected  string
	}{
		{
			name:      "USD конвертация",
			amount:    1000.0,
			rate:      80.7220,
			currency:  models.USD,
			resultRUB: 80722.0,
			expected:  "80 722,00 руб. ($1 000,00 по курсу 80,7220)",
		},
		{
			name:      "EUR конвертация",
			amount:    500.0,
			rate:      94.5120,
			currency:  models.EUR,
			resultRUB: 47256.0,
			expected:  "47 256,00 руб. (€500,00 по курсу 94,5120)",
		},
		{
			name:      "Маленькая сумма USD",
			amount:    100.0,
			rate:      80.0,
			currency:  models.USD,
			resultRUB: 8000.0,
			expected:  "8 000,00 руб. ($100,00 по курсу 80,0000)",
		},
		{
			name:      "Дробная сумма",
			amount:    100.50,
			rate:      80.0,
			currency:  models.USD,
			resultRUB: 8040.0,
			expected:  "8 040,00 руб. ($100,50 по курсу 80,0000)",
		},
		{
			name:      "Юань за 10 единиц: пятый знак курса сохраняется",
			amount:    1000.0,
			rate:      4.31075,
			currency:  models.CNY,
			resultRUB: 4310.75,
			expected:  "4 310,75 руб. (¥1 000,00 по курсу 4,31075)",
		},
		{
			name:      "Номинал 10000: все значащие знаки до 8",
			amount:    1.0,
			rate:      0.00570123,
			currency:  models.USD,
			resultRUB: 0.01,
			expected:  "0,01 руб. ($1,00 по курсу 0,00570123)",
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got := FormatResult(tt.amount, tt.rate, tt.currency, tt.resultRUB)
			if got != tt.expected {
				t.Errorf("FormatResult() = %s, expected %s", got, tt.expected)
			}
		})
	}
}

func TestMultiplyKopecks(t *testing.T) {
	tests := []struct {
		name   string
		amount float64
		rate   float64
		want   float64
	}{
		// float64: 10 * 80.7225 = 807.2249999..., раньше выходило 807,22
		{"Половина копейки вверх", 10, 80.7225, 807.23},
		{"Половина копейки вверх, курс X.XX50", 1, 80.125, 80.13},
		{"Дробная сумма", 2.5, 80.7225, 201.81},
		{"Без округления", 1000, 80.7220, 80722},
		{"Меньше половины копейки", 1, 80.7249, 80.72},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got := multiplyKopecks(tt.amount, tt.rate); got != tt.want {
				t.Errorf("multiplyKopecks(%v, %v) = %v, want %v", tt.amount, tt.rate, got, tt.want)
			}
		})
	}
}

// Сверка с целочисленным эталоном: сумма в копейках * курс в 1e-4 руб.
// даёт произведение в 1e-6 руб., половина копейки округляется вверх
func TestMultiplyKopecks_MatchesIntegerArithmetic(t *testing.T) {
	rates := []int64{807225, 801250, 921235, 780005, 1000050, 954325}
	for _, rateUnits := range rates {
		rate := float64(rateUnits) / 1e4
		for cents := int64(1); cents <= 20000; cents++ {
			amount := float64(cents) / 100
			wantKopecks := (cents*rateUnits + 5000) / 10000
			want := float64(wantKopecks) / 100
			if got := multiplyKopecks(amount, rate); got != want {
				t.Fatalf("multiplyKopecks(%v, %v) = %v, want %v", amount, rate, got, want)
			}
		}
	}
}

// Тесты для converter.go

func TestNewConverter(t *testing.T) {
	provider := &MockRateProvider{}
	cache := NewMockCache()

	converter := NewConverter(provider, cache)

	if converter == nil {
		t.Fatal("Converter не должен быть nil")
	}

	if converter.provider != provider {
		t.Error("Provider не установлен корректно")
	}

	if converter.cache != cache {
		t.Error("Cache не установлен корректно")
	}
}

func TestNewConverter_NilCacheUsesNoop(t *testing.T) {
	provider := &MockRateProvider{}

	converter := NewConverter(provider, nil)

	if converter == nil {
		t.Fatal("Converter не должен быть nil")
	}

	if converter.cache == nil {
		t.Fatal("Cache не должен быть nil, ожидался noopCache")
	}

	// Проверяем, что noopCache работает корректно
	date := testPastDateUTC()

	// Get должен возвращать false
	rate, actualDate, found := converter.cache.Get(models.USD, date)
	if found {
		t.Error("noopCache.Get() должен возвращать false")
	}
	if rate != 0 {
		t.Errorf("noopCache.Get() должен возвращать rate=0, получено %v", rate)
	}
	if !actualDate.IsZero() {
		t.Errorf("noopCache.Get() должен возвращать нулевую дату, получено %v", actualDate)
	}

	// Set не должен вызывать ошибок
	converter.cache.Set(models.USD, date, 80.0, date)

	// После Set Get все равно должен возвращать false (noop cache)
	_, _, found = converter.cache.Get(models.USD, date)
	if found {
		t.Error("noopCache.Get() после Set должен все равно возвращать false")
	}
}

func TestConverter_Convert_Success(t *testing.T) {
	date := testPastDateUTC()

	// Настройка мок provider
	mockProvider := &MockRateProvider{
		rateData: &models.RateData{
			Date: date,
			Rates: map[models.Currency]models.ExchangeRate{
				models.USD: {
					Currency: models.USD,
					Rate:     80.7220,
					Nominal:  1,
					Date:     date,
				},
				models.EUR: {
					Currency: models.EUR,
					Rate:     94.5120,
					Nominal:  1,
					Date:     date,
				},
			},
		},
	}

	cache := NewMockCache()
	converter := NewConverter(mockProvider, cache)

	// Тест USD
	result, err := converter.Convert(context.Background(), 1000, models.USD, date)
	if err != nil {
		t.Fatalf("Неожиданная ошибка: %v", err)
	}

	if result == nil {
		t.Fatal("Result не должен быть nil")
	}

	if result.SourceAmount != 1000 {
		t.Errorf("SourceAmount: ожидалось 1000, получено %v", result.SourceAmount)
	}

	if result.SourceCurrency != models.USD {
		t.Errorf("SourceCurrency: ожидалось USD, получено %v", result.SourceCurrency)
	}

	if result.TargetCurrency != models.RUB {
		t.Errorf("TargetCurrency: ожидалось RUB, получено %v", result.TargetCurrency)
	}

	if result.Rate != 80.7220 {
		t.Errorf("Rate: ожидалось 80.7220, получено %v", result.Rate)
	}

	if result.TargetAmount != 80722.0 {
		t.Errorf("TargetAmount: ожидалось 80722.0, получено %v", result.TargetAmount)
	}

	expectedFormatted := "80 722,00 руб. ($1 000,00 по курсу 80,7220)"
	if result.FormattedStr != expectedFormatted {
		t.Errorf("FormattedStr: ожидалось %s, получено %s", expectedFormatted, result.FormattedStr)
	}

	// Проверяем что курс сохранен в кэше
	cachedRate, _, found := cache.Get(models.USD, date)
	if !found {
		t.Error("Курс должен быть сохранен в кэше")
	}
	if cachedRate != 80.7220 {
		t.Errorf("Cached rate: ожидалось 80.7220, получено %v", cachedRate)
	}
}

func TestConverter_Convert_CacheHit(t *testing.T) {
	date := testPastDateUTC()

	// Provider который не должен быть вызван
	mockProvider := &MockRateProvider{
		err: errors.New("provider should not be called"),
	}

	cache := NewMockCache()
	// Предварительно заполняем кэш
	cache.Set(models.USD, date, 85.0, date) // requestedDate и actualDate одинаковы

	converter := NewConverter(mockProvider, cache)

	result, err := converter.Convert(context.Background(), 1000, models.USD, date)
	if err != nil {
		t.Fatalf("Неожиданная ошибка: %v", err)
	}

	// Проверяем что использован курс из кэша
	if result.Rate != 85.0 {
		t.Errorf("Rate: ожидалось 85.0 (из кэша), получено %v", result.Rate)
	}

	if result.TargetAmount != 85000.0 {
		t.Errorf("TargetAmount: ожидалось 85000.0, получено %v", result.TargetAmount)
	}
}

func TestConverter_Convert_RUB(t *testing.T) {
	date := testPastDateUTC()

	mockProvider := &MockRateProvider{
		err: errors.New("provider should not be called"),
	}

	cache := NewMockCache()
	converter := NewConverter(mockProvider, cache)

	result, err := converter.Convert(context.Background(), 1000, models.RUB, date)
	if err != nil {
		t.Fatalf("Неожиданная ошибка: %v", err)
	}

	if result.Rate != 1 {
		t.Errorf("Rate: ожидалось 1, получено %v", result.Rate)
	}

	if result.TargetAmount != 1000 {
		t.Errorf("TargetAmount: ожидалось 1000, получено %v", result.TargetAmount)
	}

	expectedFormatted := "1 000,00 руб. (₽1 000,00 по курсу 1,0000)"
	if result.FormattedStr != expectedFormatted {
		t.Errorf("FormattedStr: ожидалось %s, получено %s", expectedFormatted, result.FormattedStr)
	}
}

func TestConverter_Convert_ValidationErrors(t *testing.T) {
	date := testPastDateUTC()
	futureDate := time.Now().AddDate(0, 0, 2) // +2, а не +1: устойчиво к полуночи

	mockProvider := &MockRateProvider{}
	cache := NewMockCache()
	converter := NewConverter(mockProvider, cache)

	tests := []struct {
		name     string
		amount   float64
		currency models.Currency
		date     time.Time
		wantErr  error
	}{
		{
			name:     "Отрицательная сумма",
			amount:   -100,
			currency: models.USD,
			date:     date,
			wantErr:  ErrInvalidAmount,
		},
		{
			name:     "Нулевая сумма",
			amount:   0,
			currency: models.USD,
			date:     date,
			wantErr:  ErrInvalidAmount,
		},
		{
			name:     "Неподдерживаемая валюта",
			amount:   1000,
			currency: models.Currency("GBP"),
			date:     date,
			wantErr:  models.ErrUnsupportedCurrency,
		},
		{
			name:     "Дата в будущем",
			amount:   1000,
			currency: models.USD,
			date:     futureDate,
			wantErr:  ErrDateInFuture,
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			_, err := converter.Convert(context.Background(), tt.amount, tt.currency, tt.date)
			if err == nil {
				t.Fatal("Ожидалась ошибка, но её нет")
			}

			if !errors.Is(err, tt.wantErr) {
				t.Errorf("Ожидалась ошибка %v, получена %v", tt.wantErr, err)
			}
		})
	}
}

// Конечная сумма, произведение которой на курс не помещается в float64,
// раньше давала +Inf и панику в formatNumber
func TestConverter_Convert_AmountTooLarge(t *testing.T) {
	date := testPastDateUTC()
	rateData := models.NewRateData(date)
	rateData.AddRate(models.ExchangeRate{Currency: models.USD, Rate: 80, Nominal: 1, Date: date})
	converter := NewConverter(&MockRateProvider{rateData: rateData}, NewMockCache())

	_, err := converter.Convert(context.Background(), 1e307, models.USD, date)
	if !errors.Is(err, ErrAmountTooLarge) {
		t.Fatalf("Convert(1e307) error = %v, want ErrAmountTooLarge", err)
	}
}

// Сумма с тремя и более знаками после запятой считается по сумме, округлённой
// до сотых: строка результата показывает $1 234,57, и проверка на калькуляторе
// 1234.57 * 80 должна дать ровно итог. Раньше считалось по 1234.567 (98 765,36)
func TestConverter_Convert_RoundsSourceAmountToCents(t *testing.T) {
	date := testPastDateUTC()
	rateData := models.NewRateData(date)
	rateData.AddRate(models.ExchangeRate{Currency: models.USD, Rate: 80, Nominal: 1, Date: date})
	converter := NewConverter(&MockRateProvider{rateData: rateData}, NewMockCache())

	tests := []struct {
		amount     float64
		wantSource float64
		wantTarget float64
		wantStr    string
	}{
		{1234.567, 1234.57, 98765.60, "98 765,60 руб. ($1 234,57 по курсу 80,0000)"},
		{1234.564, 1234.56, 98764.80, "98 764,80 руб. ($1 234,56 по курсу 80,0000)"},
		{0.005, 0.01, 0.80, "0,80 руб. ($0,01 по курсу 80,0000)"},
	}
	for _, tt := range tests {
		result, err := converter.Convert(context.Background(), tt.amount, models.USD, date)
		if err != nil {
			t.Fatalf("Convert(%v) error = %v", tt.amount, err)
		}
		if result.SourceAmount != tt.wantSource || result.TargetAmount != tt.wantTarget || result.FormattedStr != tt.wantStr {
			t.Errorf("Convert(%v) = (%v, %v, %q), want (%v, %v, %q)", tt.amount,
				result.SourceAmount, result.TargetAmount, result.FormattedStr, tt.wantSource, tt.wantTarget, tt.wantStr)
		}
	}
}

// Сумма меньше 0,01 после округления - ноль: такую конвертацию отвергаем,
// а не показываем «$0,00 = 0,00 руб.»
func TestConverter_Convert_AmountTooSmall(t *testing.T) {
	date := testPastDateUTC()
	rateData := models.NewRateData(date)
	rateData.AddRate(models.ExchangeRate{Currency: models.USD, Rate: 80, Nominal: 1, Date: date})
	converter := NewConverter(&MockRateProvider{rateData: rateData}, NewMockCache())

	_, err := converter.Convert(context.Background(), 0.004, models.USD, date)
	if !errors.Is(err, ErrAmountTooSmall) {
		t.Fatalf("Convert(0.004) error = %v, want ErrAmountTooSmall", err)
	}
}

// float64 восстанавливает копейки без потерь только до 15 значащих цифр,
// то есть для сумм меньше 10^13. Выше результат терял бы копейку:
// 1 000 000 000 000,05 * 80,7225 = 80 722 500 000 004,036 -> должно быть ...,04,
// а через float64 выходило ...,05. Такие суммы отвергаем
func TestConverter_Convert_KopeckPrecisionLimit(t *testing.T) {
	date := testPastDateUTC()
	rateData := models.NewRateData(date)
	rateData.AddRate(models.ExchangeRate{Currency: models.USD, Rate: 80.7225, Nominal: 1, Date: date})
	converter := NewConverter(&MockRateProvider{rateData: rateData}, NewMockCache())
	ctx := context.Background()

	// Результат за пределом точности (пример, где float64 менял копейку)
	if _, err := converter.Convert(ctx, 1000000000000.05, models.USD, date); !errors.Is(err, ErrAmountTooLarge) {
		t.Errorf("Convert(1e12 USD) error = %v, want ErrAmountTooLarge", err)
	}
	// Сама сумма за пределом, даже в рублях по курсу 1
	if _, err := converter.Convert(ctx, 1e13, models.RUB, date); !errors.Is(err, ErrAmountTooLarge) {
		t.Errorf("Convert(1e13 RUB) error = %v, want ErrAmountTooLarge", err)
	}
	// Сразу под пределом копейки точные
	result, err := converter.Convert(ctx, 9999999999999.99, models.RUB, date)
	if err != nil {
		t.Fatalf("Convert(9 999 999 999 999,99 RUB) error = %v", err)
	}
	if want := "9 999 999 999 999,99 руб. (₽9 999 999 999 999,99 по курсу 1,0000)"; result.FormattedStr != want {
		t.Errorf("FormattedStr = %q, want %q", result.FormattedStr, want)
	}
	// 100 000 000 000,01 * 80,7225 = 8 072 250 000 000,807225 -> ,81
	result, err = converter.Convert(ctx, 100000000000.01, models.USD, date)
	if err != nil {
		t.Fatalf("Convert(1e11 USD) error = %v", err)
	}
	if want := "8 072 250 000 000,81 руб. ($100 000 000 000,01 по курсу 80,7225)"; result.FormattedStr != want {
		t.Errorf("FormattedStr = %q, want %q", result.FormattedStr, want)
	}
}

// Любая сумма с копейками ниже maxExactKopecks переживает roundKopecks без
// потери копейки: проверяем по всей шкале порядков, от копеек до 10^13
func TestRoundKopecks_ExactBelowLimit(t *testing.T) {
	rng := rand.New(rand.NewPCG(1, 2))
	for i := 0; i < 20000; i++ {
		// число копеек с равномерным числом цифр от 1 до 16: и ниже, и выше предела
		digits := 1 + rng.IntN(16)
		kopecks := rng.Int64N(int64(math.Pow10(digits)))
		want := new(big.Rat).SetFrac64(kopecks, 100)
		got := roundKopecks(want)
		if got >= maxExactKopecks {
			continue
		}
		if s := strconv.FormatFloat(got, 'f', 2, 64); s != want.FloatString(2) {
			t.Fatalf("roundKopecks(%s) = %s", want.FloatString(2), s)
		}
		if decimalRat(got).Cmp(want) != 0 {
			t.Fatalf("кратчайшая запись %v не равна %s", got, want.FloatString(2))
		}
	}
}

// Результат для экрана (TargetAmount) и строка для буфера обмена должны
// совпадать до копейки: обе берутся из одного округлённого значения
func TestConverter_Convert_RoundsToKopecks(t *testing.T) {
	date := testPastDateUTC()
	rateData := models.NewRateData(date)
	rateData.AddRate(models.ExchangeRate{Currency: models.USD, Rate: 80.7225, Nominal: 1, Date: date})
	converter := NewConverter(&MockRateProvider{rateData: rateData}, NewMockCache())

	result, err := converter.Convert(context.Background(), 10, models.USD, date)
	if err != nil {
		t.Fatalf("Convert() error = %v", err)
	}
	if result.TargetAmount != 807.23 {
		t.Errorf("TargetAmount = %v, want 807.23", result.TargetAmount)
	}
	if want := "807,23 руб. ($10,00 по курсу 80,7225)"; result.FormattedStr != want {
		t.Errorf("FormattedStr = %q, want %q", result.FormattedStr, want)
	}
}

// Курс за 10 единиц делится десятично: 70.0025/10 во float64 = 7.000249999999999,
// и 100 единиц давали 700,02 вместо точных 700,03
func TestConverter_Convert_NominalExactRounding(t *testing.T) {
	date := testPastDateUTC()
	rateData := models.NewRateData(date)
	rateData.AddRate(models.ExchangeRate{Currency: models.USD, Rate: 70.0025, Nominal: 10, Date: date})
	converter := NewConverter(&MockRateProvider{rateData: rateData}, NewMockCache())

	result, err := converter.Convert(context.Background(), 100, models.USD, date)
	if err != nil {
		t.Fatalf("Convert() error = %v", err)
	}
	if result.TargetAmount != 700.03 {
		t.Errorf("TargetAmount = %v, want 700.03", result.TargetAmount)
	}
	if result.Rate != 7.00025 {
		t.Errorf("Rate = %v, want 7.00025", result.Rate)
	}
}

func TestConverter_Convert_ProviderError(t *testing.T) {
	date := testPastDateUTC()

	// Provider который возвращает ошибку
	mockProvider := &MockRateProvider{
		err: errors.New("network error"),
	}

	cache := NewMockCache()
	converter := NewConverter(mockProvider, cache)

	_, err := converter.Convert(context.Background(), 1000, models.USD, date)
	if err == nil {
		t.Fatal("Ожидалась ошибка от provider")
	}

	// Ошибка провайдера обёрнута в ErrFetchRates (по нему app выбирает текст
	// «Проверьте подключение»), исходная причина сохранена
	if !errors.Is(err, mockProvider.err) {
		t.Errorf("Ошибка должна содержать ошибку provider: %v", err)
	}
	if !errors.Is(err, ErrFetchRates) {
		t.Errorf("Ошибка должна оборачивать ErrFetchRates: %v", err)
	}
}

func TestConverter_Convert_CurrencyNotFound(t *testing.T) {
	date := testPastDateUTC()

	// Provider возвращает данные, но без USD
	mockProvider := &MockRateProvider{
		rateData: &models.RateData{
			Date: date,
			Rates: map[models.Currency]models.ExchangeRate{
				models.EUR: {
					Currency: models.EUR,
					Rate:     94.5120,
					Nominal:  1,
					Date:     date,
				},
			},
		},
	}

	cache := NewMockCache()
	converter := NewConverter(mockProvider, cache)

	_, err := converter.Convert(context.Background(), 1000, models.USD, date)
	if err == nil {
		t.Fatal("Ожидалась ошибка 'currency not found'")
	}
	// Ответ ЦБ получен, но курса валюты в нём нет: это не сбой сети
	if !errors.Is(err, ErrRateNotFound) || errors.Is(err, ErrFetchRates) {
		t.Errorf("ошибка = %v, want ErrRateNotFound без ErrFetchRates", err)
	}
}

func TestConverter_Convert_MultipleConversions(t *testing.T) {
	date := testPastDateUTC()

	mockProvider := &MockRateProvider{
		rateData: &models.RateData{
			Date: date,
			Rates: map[models.Currency]models.ExchangeRate{
				models.USD: {Currency: models.USD, Rate: 80.0, Nominal: 1, Date: date},
				models.EUR: {Currency: models.EUR, Rate: 90.0, Nominal: 1, Date: date},
			},
		},
	}

	cache := NewMockCache()
	converter := NewConverter(mockProvider, cache)

	// Первая конвертация USD
	result1, err := converter.Convert(context.Background(), 1000, models.USD, date)
	if err != nil {
		t.Fatalf("Ошибка первой конвертации: %v", err)
	}
	if result1.TargetAmount != 80000.0 {
		t.Errorf("USD результат: ожидалось 80000, получено %v", result1.TargetAmount)
	}

	// Вторая конвертация EUR
	result2, err := converter.Convert(context.Background(), 500, models.EUR, date)
	if err != nil {
		t.Fatalf("Ошибка второй конвертации: %v", err)
	}
	if result2.TargetAmount != 45000.0 {
		t.Errorf("EUR результат: ожидалось 45000, получено %v", result2.TargetAmount)
	}

	// Третья конвертация USD (должна использовать кэш)
	result3, err := converter.Convert(context.Background(), 2000, models.USD, date)
	if err != nil {
		t.Fatalf("Ошибка третьей конвертации: %v", err)
	}
	if result3.TargetAmount != 160000.0 {
		t.Errorf("USD результат: ожидалось 160000, получено %v", result3.TargetAmount)
	}
}

func TestConverter_Convert_NormalizesNominalRate(t *testing.T) {
	date := testPastDateUTC()

	mockProvider := &MockRateProvider{
		rateData: &models.RateData{
			Date: date,
			Rates: map[models.Currency]models.ExchangeRate{
				models.USD: {
					Currency: models.USD,
					Rate:     100.0,
					Nominal:  10,
					Date:     date,
				},
			},
		},
	}

	cache := NewMockCache()
	converter := NewConverter(mockProvider, cache)

	result, err := converter.Convert(context.Background(), 10, models.USD, date)
	if err != nil {
		t.Fatalf("Неожиданная ошибка: %v", err)
	}

	if result.Rate != 10.0 {
		t.Errorf("Rate: ожидалось 10.0 (100/10), получено %v", result.Rate)
	}

	if result.TargetAmount != 100.0 {
		t.Errorf("TargetAmount: ожидалось 100.0, получено %v", result.TargetAmount)
	}

	cachedRate, _, found := cache.Get(models.USD, date)
	if !found {
		t.Fatal("Ожидался сохраненный курс в кэше")
	}
	if cachedRate != 10.0 {
		t.Errorf("Cached rate: ожидалось 10.0, получено %v", cachedRate)
	}
}

func TestConverter_Convert_NormalizesDateForCache(t *testing.T) {
	baseDate := testPastDateUTC()
	date := time.Date(baseDate.Year(), baseDate.Month(), baseDate.Day(), 15, 30, 0, 0, time.UTC)
	sameDayLater := time.Date(baseDate.Year(), baseDate.Month(), baseDate.Day(), 22, 45, 0, 0, time.UTC)

	mockProvider := &MockRateProvider{
		rateData: &models.RateData{
			Date: date,
			Rates: map[models.Currency]models.ExchangeRate{
				models.USD: {
					Currency: models.USD,
					Rate:     80.0,
					Nominal:  1,
					Date:     date,
				},
			},
		},
	}

	cache := NewMockCache()
	converter := NewConverter(mockProvider, cache)

	_, err := converter.Convert(context.Background(), 100, models.USD, date)
	if err != nil {
		t.Fatalf("Неожиданная ошибка первой конвертации: %v", err)
	}

	_, err = converter.Convert(context.Background(), 200, models.USD, sameDayLater)
	if err != nil {
		t.Fatalf("Неожиданная ошибка второй конвертации: %v", err)
	}

	if mockProvider.callCount != 1 {
		t.Errorf("Ожидался один вызов провайдера благодаря нормализации даты, получено %d", mockProvider.callCount)
	}
}

func TestConvert_NilProvider_RUB(t *testing.T) {
	cache := NewMockCache()
	converter := NewConverter(nil, cache)
	date := testPastDateUTC()

	result, err := converter.Convert(context.Background(), 1000, models.RUB, date)
	if err != nil {
		t.Fatalf("Convert(RUB) with nil provider should succeed, got error: %v", err)
	}
	if result.Rate != 1 {
		t.Errorf("Rate = %v, want 1", result.Rate)
	}
	if result.TargetAmount != 1000 {
		t.Errorf("TargetAmount = %v, want 1000", result.TargetAmount)
	}
}

func TestGetRate_NilProvider_RUB(t *testing.T) {
	cache := NewMockCache()
	converter := NewConverter(nil, cache)
	date := testPastDateUTC()

	rate, _, err := converter.GetRate(context.Background(), models.RUB, date)
	if err != nil {
		t.Fatalf("GetRate(RUB) with nil provider should succeed, got error: %v", err)
	}
	if rate != 1.0 {
		t.Errorf("Rate = %v, want 1.0", rate)
	}
}

func TestConvert_NilProvider_USD(t *testing.T) {
	cache := NewMockCache()
	converter := NewConverter(nil, cache)
	date := testPastDateUTC()

	_, err := converter.Convert(context.Background(), 1000, models.USD, date)
	if err == nil {
		t.Fatal("Convert(USD) with nil provider should return error")
	}
	if !errors.Is(err, ErrNilRateProvider) {
		t.Errorf("expected ErrNilRateProvider, got: %v", err)
	}
}

func TestConvert_ProviderReturnsNilData(t *testing.T) {
	// Провайдер возвращает (nil, nil) - нарушение контракта интерфейса
	mockProvider := &MockRateProvider{
		rateData: nil,
		err:      nil,
	}
	cache := NewMockCache()
	converter := NewConverter(mockProvider, cache)
	date := testPastDateUTC()

	_, err := converter.Convert(context.Background(), 1000, models.USD, date)
	if err == nil {
		t.Fatal("expected error when provider returns nil data")
	}
	if !strings.Contains(err.Error(), "nil data") {
		t.Errorf("expected error about nil data, got: %v", err)
	}
}

func TestGetRate_NilProvider_USD(t *testing.T) {
	cache := NewMockCache()
	converter := NewConverter(nil, cache)
	date := testPastDateUTC()

	_, _, err := converter.GetRate(context.Background(), models.USD, date)
	if err == nil {
		t.Fatal("GetRate(USD) with nil provider should return error")
	}
	if !errors.Is(err, ErrNilRateProvider) {
		t.Errorf("expected ErrNilRateProvider, got: %v", err)
	}
}

// FetchRatesFunc - адаптер, через который main подключает parser.FetchRates
func TestFetchRatesFunc(t *testing.T) {
	date := testPastDateUTC()
	want := models.NewRateData(date)
	var gotDate time.Time

	provider := FetchRatesFunc(func(_ context.Context, d time.Time) (*models.RateData, error) {
		gotDate = d
		return want, nil
	})

	got, err := provider.FetchRates(context.Background(), date)
	if err != nil || got != want {
		t.Fatalf("FetchRates() = %v, %v; want %v, nil", got, err, want)
	}
	if !gotDate.Equal(date) {
		t.Errorf("функция получила дату %v, want %v", gotDate, date)
	}
}

func TestSubtractKopecks(t *testing.T) {
	tests := []struct {
		a, b, want float64
	}{
		{80538.1, 79901.2, 636.9}, // float64 даёт 636.9000000000087
		{805.38, 810.0, -4.62},    // float64 даёт -4.6200000000000045
		{100, 100, 0},
		{0.1, 0.2, -0.1},
	}
	for _, tt := range tests {
		if got := SubtractKopecks(tt.a, tt.b); got != tt.want {
			t.Errorf("SubtractKopecks(%v, %v) = %v, want %v", tt.a, tt.b, got, tt.want)
		}
	}
}
