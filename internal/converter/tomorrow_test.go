package converter

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/bivlked/currate-go/internal/models"
)

// setNow фиксирует часы проверок даты на время теста
func setNow(t *testing.T, now time.Time) {
	t.Helper()
	orig := timeNow
	timeNow = func() time.Time { return now }
	t.Cleanup(func() { timeNow = orig })
}

func day(y int, m time.Month, d int) time.Time {
	return time.Date(y, m, d, 0, 0, 0, 0, time.UTC)
}

func TestValidateDate_Tomorrow(t *testing.T) {
	// Вторник 08.12.2026, поздний вечер
	setNow(t, time.Date(2026, 12, 8, 23, 59, 0, 0, time.Local))

	for _, tc := range []struct {
		date    time.Time
		wantErr bool
	}{
		{day(2026, 12, 8), false},
		{day(2026, 12, 9), false},
		{day(2026, 12, 10), true},
		{day(2027, 1, 1), true},
	} {
		err := ValidateDate(tc.date)
		if tc.wantErr != errors.Is(err, ErrDateInFuture) || (!tc.wantErr && err != nil) {
			t.Errorf("ValidateDate(%s) = %v, wantErr %v", tc.date.Format("02.01.2006"), err, tc.wantErr)
		}
	}
}

// msk - момент по Москве: ratePending считает дни по времени ЦБ
func msk(y int, m time.Month, d, h, mi int) time.Time {
	return time.Date(y, m, d, h, mi, 0, 0, time.FixedZone("MSK", 3*60*60))
}

// ЦБ ставит курс в рабочий день на следующий календарный день (в пятницу -
// на субботу). Курс ещё может выйти, если до запрошенной даты есть будний
// день, чей курс новее присланного
func TestRatePending(t *testing.T) {
	for _, tc := range []struct {
		name   string
		now    time.Time
		date   time.Time
		actual time.Time
		want   bool
	}{
		{"вторник, на среду пришёл вторничный", msk(2026, 12, 8, 12, 0), day(2026, 12, 9), day(2026, 12, 8), true},
		{"вторник, сегодня (пришёл субботний)", msk(2026, 12, 8, 12, 0), day(2026, 12, 8), day(2026, 12, 5), false},
		{"вторник, прошлое", msk(2026, 12, 8, 12, 0), day(2026, 12, 1), day(2026, 11, 28), false},
		{"пятница, на субботу пришёл пятничный", msk(2026, 12, 11, 12, 0), day(2026, 12, 12), day(2026, 12, 11), true},
		{"суббота, на воскресенье пришёл субботний", msk(2026, 12, 12, 12, 0), day(2026, 12, 13), day(2026, 12, 12), false},
		{"воскресенье, на понедельник пришёл субботний", msk(2026, 12, 13, 12, 0), day(2026, 12, 14), day(2026, 12, 12), false},
		{"понедельник, на вторник пришёл субботний", msk(2026, 12, 14, 12, 0), day(2026, 12, 15), day(2026, 12, 12), true},
		// UTC+14: местная суббота 00:30, в Москве пятница 13:30, курс на субботу ещё не вышел
		{"восточнее Москвы: местная суббота, московская пятница", time.Date(2026, 12, 12, 0, 30, 0, 0, time.FixedZone("UTC+14", 14*60*60)), day(2026, 12, 13), day(2026, 12, 11), true},
		{"восточнее Москвы: пятничный курс вышел", time.Date(2026, 12, 12, 0, 30, 0, 0, time.FixedZone("UTC+14", 14*60*60)), day(2026, 12, 13), day(2026, 12, 12), false},
		// местное утро среды, в Москве вторник вечер: курс на среду вышел, на четверг - нет
		{"восточнее Москвы: на послезавтра по Москве", time.Date(2026, 12, 9, 6, 0, 0, 0, time.FixedZone("UTC+12", 12*60*60)), day(2026, 12, 10), day(2026, 12, 9), true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			setNow(t, tc.now)
			if got := ratePending(tc.date, tc.actual); got != tc.want {
				t.Errorf("ratePending(%s, %s) = %v, want %v", tc.date.Format("02.01.2006"), tc.actual.Format("02.01.2006"), got, tc.want)
			}
		})
	}
}

func usdOn(date time.Time, rate float64) *models.RateData {
	return &models.RateData{Date: date, Rates: map[models.Currency]models.ExchangeRate{
		models.USD: {Rate: rate, Nominal: 1},
	}}
}

func TestConverter_TomorrowRate(t *testing.T) {
	ctx := context.Background()

	t.Run("будний день, курс ещё не вышел - ошибка и без кэша", func(t *testing.T) {
		setNow(t, msk(2026, 12, 8, 12, 0))
		provider := &MockRateProvider{rateData: usdOn(day(2026, 12, 8), 80.1)}
		cache := NewMockCache()
		conv := NewConverter(provider, cache)

		for i := 1; i <= 2; i++ {
			if _, err := conv.Convert(ctx, 100, models.USD, day(2026, 12, 9)); !errors.Is(err, ErrRatePending) {
				t.Fatalf("Convert #%d: err = %v, want ErrRatePending", i, err)
			}
			if provider.callCount != i {
				t.Fatalf("Convert #%d: запросов к ЦБ %d, want %d (неготовый курс не кэшируется)", i, provider.callCount, i)
			}
		}
		if _, _, err := conv.GetRate(ctx, models.USD, day(2026, 12, 9)); !errors.Is(err, ErrRatePending) {
			t.Fatalf("GetRate: err = %v, want ErrRatePending", err)
		}
		if _, _, found := cache.Get(models.USD, day(2026, 12, 9)); found {
			t.Fatal("курс на завтра попал в кэш")
		}

		// Курс вышел: следующий запрос его получает
		provider.rateData = usdOn(day(2026, 12, 9), 81.2)
		res, err := conv.Convert(ctx, 100, models.USD, day(2026, 12, 9))
		if err != nil {
			t.Fatalf("после выхода курса: %v", err)
		}
		if res.Rate != 81.2 || !res.Date.Equal(day(2026, 12, 9)) {
			t.Fatalf("после выхода курса: курс %v за %v", res.Rate, res.Date)
		}
	})

	t.Run("суббота, курс на воскресенье - действующий субботний", func(t *testing.T) {
		setNow(t, msk(2026, 12, 12, 12, 0))
		provider := &MockRateProvider{rateData: usdOn(day(2026, 12, 12), 80.1)}
		conv := NewConverter(provider, NewMockCache())

		res, err := conv.Convert(ctx, 100, models.USD, day(2026, 12, 13))
		if err != nil {
			t.Fatalf("Convert: %v", err)
		}
		if res.Rate != 80.1 || !res.Date.Equal(day(2026, 12, 12)) {
			t.Fatalf("курс %v за %v, want 80.1 за 12.12", res.Rate, res.Date)
		}
	})

	t.Run("пятница после выхода курса на субботу", func(t *testing.T) {
		setNow(t, msk(2026, 12, 11, 18, 0))
		provider := &MockRateProvider{rateData: usdOn(day(2026, 12, 12), 79.9)}
		conv := NewConverter(provider, NewMockCache())

		rate, actual, err := conv.GetRate(ctx, models.USD, day(2026, 12, 12))
		if err != nil || rate != 79.9 || !actual.Equal(day(2026, 12, 12)) {
			t.Fatalf("GetRate = %v, %v, %v", rate, actual, err)
		}
	})
}
