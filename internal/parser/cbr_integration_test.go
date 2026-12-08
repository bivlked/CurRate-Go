//go:build integration
// +build integration

package parser

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/bivlked/currate-go/internal/models"
)

// Интеграционные тесты с реальным XML API ЦБ РФ
// Запускаются с флагом: go test -tags=integration ./internal/parser
// Требуют доступа к интернету

func TestFetchRatesIntegration(t *testing.T) {
	if testing.Short() {
		t.Skip("Пропускаем интеграционный тест в кратком режиме")
	}

	ctx := context.Background()

	t.Run("Реальный запрос к XML API ЦБ РФ", func(t *testing.T) {
		// Используем недавнюю дату (не сегодняшнюю, так как данные могут обновляться)
		date := testPastDateUTC()
		data, err := FetchRates(ctx, date)

		if err != nil {
			t.Fatalf("Ошибка получения курсов: %v", err)
		}

		if data == nil {
			t.Fatal("Data не должна быть nil")
		}

		if len(data.Rates) == 0 {
			t.Error("Ожидались валюты в результате")
		}

		// Проверяем наличие основных валют
		usd, hasUSD := data.Rates[models.USD]
		if !hasUSD {
			t.Error("USD должен присутствовать в результатах")
		} else {
			// Проверяем, что курс в разумных пределах (не ноль, не отрицательный)
			if usd.Rate <= 0 {
				t.Errorf("USD курс должен быть положительным, получено: %.4f", usd.Rate)
			}
			if usd.Nominal != 1 {
				t.Errorf("USD nominal должен быть 1, получено: %d", usd.Nominal)
			}
			t.Logf("USD курс: %.4f (номинал: %d)", usd.Rate, usd.Nominal)
		}

		eur, hasEUR := data.Rates[models.EUR]
		if !hasEUR {
			t.Error("EUR должен присутствовать в результатах")
		} else {
			if eur.Rate <= 0 {
				t.Errorf("EUR курс должен быть положительным, получено: %.4f", eur.Rate)
			}
			if eur.Nominal != 1 {
				t.Errorf("EUR nominal должен быть 1, получено: %d", eur.Nominal)
			}
			t.Logf("EUR курс: %.4f (номинал: %d)", eur.Rate, eur.Nominal)
		}

		// Проверяем, что есть хотя бы одна валюта с номиналом > 1
		foundMultiNominal := false
		for code, rate := range data.Rates {
			if rate.Nominal > 1 {
				foundMultiNominal = true
				t.Logf("Валюта с номиналом > 1: %s курс: %.4f (номинал: %d)", code, rate.Rate, rate.Nominal)
				break
			}
		}
		if !foundMultiNominal {
			t.Log("Внимание: не найдено валют с номиналом > 1")
		}

		t.Logf("Всего получено валют: %d", len(data.Rates))
		t.Logf("Дата курсов: %v", data.Date)
	})

	t.Run("Запрос с устаревшей датой", func(t *testing.T) {
		// Проверяем, что API работает и с более старыми датами
		date := testPastDateUTC().AddDate(0, 0, -90)
		data, err := FetchRates(ctx, date)

		if err != nil {
			t.Fatalf("Ошибка получения курсов для старой даты: %v", err)
		}

		if data == nil {
			t.Fatal("Data не должна быть nil")
		}

		if len(data.Rates) == 0 {
			t.Error("Ожидались валюты в результате для старой даты")
		}

		t.Logf("Получено валют для даты %v: %d", date, len(data.Rates))
	})
}

func TestXMLAPIResponseFormat(t *testing.T) {
	if testing.Short() {
		t.Skip("Пропускаем интеграционный тест в кратком режиме")
	}

	ctx := context.Background()

	t.Run("Проверка формата XML ответа", func(t *testing.T) {
		date := testPastDateUTC()

		// Строим URL и выполняем запрос вручную, чтобы проверить формат
		url := buildURL(date)
		t.Logf("URL запроса: %s", url)

		body, err := fetchXML(ctx, url)
		if err != nil {
			t.Fatalf("Ошибка получения XML: %v", err)
		}
		defer body.Close()

		// Парсим XML
		data, err := ParseXML(body, date)
		if err != nil {
			t.Fatalf("Ошибка парсинга XML: %v", err)
		}

		// Проверяем, что получены данные
		if len(data.Rates) == 0 {
			t.Fatal("Не получено ни одной валюты из XML")
		}

		// Выводим информацию о первых 5 валютах для проверки
		count := 0
		for code, rate := range data.Rates {
			if count >= 5 {
				break
			}
			t.Logf("%s: %.4f (номинал: %d)", code, rate.Rate, rate.Nominal)
			count++
		}

		t.Logf("Всего валют в XML: %d", len(data.Rates))
	})
}

// Фиксированные исторические даты: результат воспроизводим при каждом запуске,
// в отличие от «сегодня минус 30 дней». Значения сверены с ответами ЦБ
// (XML_daily.asp) 1 декабря 2026
func TestFetchRatesIntegration_FixedDates(t *testing.T) {
	if testing.Short() {
		t.Skip("Пропускаем интеграционный тест в кратком режиме")
	}
	ctx := context.Background()
	day := func(y int, m time.Month, d int) time.Time { return time.Date(y, m, d, 0, 0, 0, 0, time.UTC) }

	tests := []struct {
		name       string
		requested  time.Time
		wantActual time.Time
		wantUSD    float64
		wantEUR    float64 // 0 - EUR в ответе быть не должно
		wantCNY    float64 // 0 - CNY в ответе быть не должно
		wantCNYNom int
	}{
		// Курс, установленный в субботу 13.01, действует по понедельник
		{"понедельник", day(2024, 1, 15), day(2024, 1, 13), 88.1324, 96.7517, 12.2428, 1},
		{"воскресенье", day(2024, 1, 14), day(2024, 1, 13), 88.1324, 96.7517, 12.2428, 1},
		// Новогодние праздники: действует курс от 29.12
		{"праздник 1 января", day(2025, 1, 1), day(2024, 12, 29), 101.6797, 106.1028, 13.4272, 1},
		// В 2010 году ЦБ давал курс юаня за 10 единиц
		{"юань за 10", day(2010, 1, 15), day(2010, 1, 15), 29.4299, 42.7764, 43.1075, 10},
		// До 1999 года евро нет, юаня тоже
		{"1998 год без EUR", day(1998, 3, 5), day(1998, 3, 5), 6.0770, 0, 0, 0},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			data, err := FetchRates(ctx, tt.requested)
			if err != nil {
				t.Fatalf("FetchRates(%s): %v", tt.requested.Format("02.01.2006"), err)
			}
			if !data.Date.Equal(tt.wantActual) {
				t.Errorf("дата курса = %s, want %s", data.Date.Format("02.01.2006"), tt.wantActual.Format("02.01.2006"))
			}
			if got := data.Rates[models.USD].Rate; got != tt.wantUSD {
				t.Errorf("USD = %v, want %v", got, tt.wantUSD)
			}
			eur, ok := data.Rates[models.EUR]
			if tt.wantEUR == 0 && ok {
				t.Errorf("EUR = %v, want отсутствие", eur.Rate)
			}
			if tt.wantEUR != 0 && eur.Rate != tt.wantEUR {
				t.Errorf("EUR = %v, want %v", eur.Rate, tt.wantEUR)
			}
			cny, ok := data.Rates[models.CNY]
			if tt.wantCNY == 0 && ok {
				t.Errorf("CNY = %v, want отсутствие", cny.Rate)
			}
			if tt.wantCNY != 0 && (cny.Rate != tt.wantCNY || cny.Nominal != tt.wantCNYNom) {
				t.Errorf("CNY = %v за %d, want %v за %d", cny.Rate, cny.Nominal, tt.wantCNY, tt.wantCNYNom)
			}
		})
	}

	// На дату без курсов ЦБ отвечает «Error in parameters» без валют
	if _, err := FetchRates(ctx, day(1990, 1, 1)); !errors.Is(err, ErrNoXMLRates) {
		t.Errorf("FetchRates(01.01.1990) error = %v, want ErrNoXMLRates", err)
	}
}
