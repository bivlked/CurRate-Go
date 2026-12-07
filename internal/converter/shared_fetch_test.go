package converter

import (
	"context"
	"errors"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/bivlked/currate-go/internal/models"
)

// blockingProvider отвечает только после закрытия release и считает вызовы
type blockingProvider struct {
	calls   atomic.Int32
	started chan struct{} // закрывается при первом вызове
	release chan struct{}
	once    sync.Once
	data    *models.RateData
	err     error
}

func (p *blockingProvider) FetchRates(ctx context.Context, date time.Time) (*models.RateData, error) {
	p.calls.Add(1)
	p.once.Do(func() { close(p.started) })
	<-p.release
	return p.data, p.err
}

func newBlockingProvider(date time.Time) *blockingProvider {
	return &blockingProvider{
		started: make(chan struct{}),
		release: make(chan struct{}),
		data: &models.RateData{
			Date: date,
			Rates: map[models.Currency]models.ExchangeRate{
				models.USD: {Currency: models.USD, Rate: 80.7220, Nominal: 1, Date: date},
				models.EUR: {Currency: models.EUR, Rate: 88.1234, Nominal: 1, Date: date},
			},
		},
	}
}

// syncCache - потокобезопасный кэш для тестов с одновременными запросами
// (MockCache из converter_test.go не защищён мьютексом)
type syncCache struct {
	mu sync.Mutex
	m  map[string]float64
}

func newSyncCache() *syncCache { return &syncCache{m: map[string]float64{}} }

func syncCacheKey(cur models.Currency, d time.Time) string {
	return string(cur) + d.Format(time.DateOnly)
}

func (c *syncCache) Get(cur models.Currency, d time.Time) (float64, time.Time, bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	r, ok := c.m[syncCacheKey(cur, d)]
	return r, d, ok
}

func (c *syncCache) Set(cur models.Currency, d time.Time, rate float64, actual time.Time) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.m[syncCacheKey(cur, d)] = rate
}

// waitInflight ждёт, пока запрос на дату встанет в очередь общих запросов:
// без этого тест мог бы отпустить provider раньше, чем к нему подойдут ждущие
func waitInflight(t *testing.T, c *Converter, date time.Time) {
	t.Helper()
	deadline := time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) {
		c.mu.Lock()
		_, ok := c.inflight[date]
		c.mu.Unlock()
		if ok {
			return
		}
		time.Sleep(time.Millisecond)
	}
	t.Fatal("запрос к provider так и не начался")
}

func TestGetRate_SameDateConcurrentRequestsShareOneFetch(t *testing.T) {
	date := testPastDateUTC().Truncate(24 * time.Hour)
	p := newBlockingProvider(date)
	c := NewConverter(p, newSyncCache())

	type res struct {
		rate float64
		err  error
	}
	results := make(chan res, 3)
	for _, cur := range []models.Currency{models.USD, models.USD, models.EUR} {
		go func(cur models.Currency) {
			r, _, err := c.GetRate(context.Background(), cur, date)
			results <- res{r, err}
		}(cur)
	}
	<-p.started
	waitInflight(t, c, normalizeDate(date))
	// даём остальным горутинам дойти до ожидания общего запроса
	time.Sleep(50 * time.Millisecond)
	close(p.release)

	got := map[float64]int{}
	for range 3 {
		r := <-results
		if r.err != nil {
			t.Fatalf("GetRate: %v", r.err)
		}
		got[r.rate]++
	}
	if got[80.7220] != 2 || got[88.1234] != 1 {
		t.Errorf("курсы = %v, ожидались USD x2 и EUR x1", got)
	}
	if n := p.calls.Load(); n != 1 {
		t.Errorf("запросов к ЦБ = %d, ожидался 1", n)
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	if len(c.inflight) != 0 {
		t.Errorf("после ответа в очереди осталось %d запросов", len(c.inflight))
	}
}

func TestGetRate_SharedFetchErrorReachesEveryWaiter(t *testing.T) {
	date := testPastDateUTC().Truncate(24 * time.Hour)
	p := newBlockingProvider(date)
	p.err = errors.New("сеть недоступна")
	c := NewConverter(p, newSyncCache())

	errs := make(chan error, 2)
	for range 2 {
		go func() {
			_, _, err := c.GetRate(context.Background(), models.USD, date)
			errs <- err
		}()
	}
	<-p.started
	time.Sleep(50 * time.Millisecond)
	close(p.release)

	for range 2 {
		if err := <-errs; !errors.Is(err, ErrFetchRates) {
			t.Errorf("ошибка = %v, ожидалась ErrFetchRates", err)
		}
	}

	// ошибка не запоминается: следующий запрос снова идёт к ЦБ
	p.err = nil
	if _, _, err := c.GetRate(context.Background(), models.USD, date); err != nil {
		t.Fatalf("повторный запрос: %v", err)
	}
	if n := p.calls.Load(); n > 3 || n < 2 {
		t.Errorf("запросов к ЦБ = %d, ожидалось 2 (общий и повторный) или 3", n)
	}
}

func TestGetRate_WaiterCancelDoesNotWaitForSharedFetch(t *testing.T) {
	date := testPastDateUTC().Truncate(24 * time.Hour)
	p := newBlockingProvider(date)
	c := NewConverter(p, newSyncCache())

	leader := make(chan error, 1)
	go func() {
		_, _, err := c.GetRate(context.Background(), models.USD, date)
		leader <- err
	}()
	<-p.started
	waitInflight(t, c, normalizeDate(date))

	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if _, _, err := c.GetRate(ctx, models.USD, date); !errors.Is(err, context.Canceled) {
		t.Errorf("ошибка ждущего = %v, ожидалась отмена", err)
	}

	close(p.release)
	if err := <-leader; err != nil {
		t.Errorf("начавший запрос получил ошибку: %v", err)
	}
	if n := p.calls.Load(); n != 1 {
		t.Errorf("запросов к ЦБ = %d, ожидался 1", n)
	}
}
