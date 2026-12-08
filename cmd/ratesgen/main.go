// Команда ratesgen собирает статический архив официальных курсов ЦБ РФ для веб-версии
// на curva.info: v1/<CODE>/<YYYY>.json, v1/latest.json, v1/meta.json.
//
//	ratesgen -out /path/to/rates            обновить архив
//	ratesgen -out /path/to/rates -verify 300 обновить и сверить 300 случайных дат с XML_daily.asp
//
// Вся история валюты берётся одним запросом XML_dynamic.asp. Курс на дату D -
// последняя запись с датой не позже D (так отвечает XML_daily.asp на выходные и праздники);
// -verify проверяет это на живых ответах ЦБ.
package main

import (
	"context"
	"flag"
	"fmt"
	"io"
	"log"
	"math/rand/v2"
	"net/http"
	"os"
	"path/filepath"
	"time"

	"github.com/bivlked/currate-go/internal/parser"
)

const (
	dynamicURL = "https://www.cbr.ru/scripts/XML_dynamic.asp"
	dailyURL   = "https://www.cbr.ru/scripts/XML_daily.asp"
	userAgent  = "CurRate-ratesgen/1 (+https://curva.info)"
)

// msk - время ЦБ: «сегодня» и «завтра» считаются по Москве
var msk = time.FixedZone("MSK", 3*60*60)

// firstDate - с этой даты ЦБ устанавливает официальный курс
var firstDate = time.Date(1992, 7, 1, 0, 0, 0, 0, time.UTC)

func main() {
	out := flag.String("out", "", "папка архива (в ней создаётся v1/)")
	verify := flag.Int("verify", 0, "сверить столько случайных дат с XML_daily.asp")
	seed := flag.Uint64("seed", uint64(time.Now().UnixNano()), "зерно случайных дат для -verify")
	flag.Parse()
	if *out == "" {
		flag.Usage()
		os.Exit(2)
	}
	log.SetFlags(log.LstdFlags)
	ctx := context.Background()
	client := &http.Client{Timeout: 90 * time.Second}

	now := time.Now().In(msk)
	today := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, time.UTC)
	data := map[string][]parser.Record{}
	for i, c := range currencies {
		if i > 0 {
			time.Sleep(time.Second) // 54 запроса подряд: ЦБ отвечает 429 на частые запросы
		}
		// До завтрашнего дня включительно: курс на завтра ЦБ ставит днём
		url := fmt.Sprintf("%s?date_req1=%s&date_req2=%s&VAL_NM_RQ=%s",
			dynamicURL, firstDate.Format("02/01/2006"), today.AddDate(0, 0, 1).Format("02/01/2006"), c.cbrID)
		recs, err := fetch(ctx, client, url, parser.ParseDynamicXML)
		if err != nil {
			log.Fatalf("%s: %v", c.Code, err)
		}
		recs = sinceDaily(c, recs)
		if len(recs) == 0 {
			log.Fatalf("%s: нет записей", c.Code)
		}
		data[c.Code] = recs
		log.Printf("%s: %d записей, %s .. %s", c.Code, len(recs), recs[0].Date.Format(time.DateOnly), recs[len(recs)-1].Date.Format(time.DateOnly))
	}

	dir := filepath.Join(*out, "v1")
	changed, err := writeArchive(dir, data, now)
	if err != nil {
		log.Fatalf("запись архива: %v", err)
	}
	log.Printf("архив %s: изменено годовых файлов %d", dir, changed)

	if *verify > 0 {
		if bad := verifyDates(ctx, client, data, sampleDates(*verify, *seed, today)); bad > 0 {
			log.Fatalf("сверка: расхождений %d", bad)
		}
	}
}

// fetch читает ответ ЦБ с тремя попытками: ЦБ иногда отвечает 5xx или рвёт соединение
func fetch[T any](ctx context.Context, client *http.Client, url string, parse func(io.Reader) (T, error)) (T, error) {
	var zero T
	var lastErr error
	for attempt := range 3 {
		if attempt > 0 {
			time.Sleep(time.Duration(attempt) * 15 * time.Second) // ЦБ отвечает 429 на частые запросы
		}
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
		if err != nil {
			return zero, err
		}
		req.Header.Set("User-Agent", userAgent)
		resp, err := client.Do(req)
		if err != nil {
			lastErr = err
			continue
		}
		if resp.StatusCode != http.StatusOK {
			resp.Body.Close()
			lastErr = fmt.Errorf("HTTP %d", resp.StatusCode)
			continue
		}
		v, err := parse(resp.Body)
		resp.Body.Close()
		if err != nil {
			return zero, err
		}
		return v, nil
	}
	return zero, lastErr
}

// sampleDates - n случайных дат с 1998 года по сегодня плюс даты с известными
// особенностями (новогодние каникулы, выходные, смена номинала юаня)
func sampleDates(n int, seed uint64, today time.Time) []time.Time {
	day := func(y int, m time.Month, d int) time.Time { return time.Date(y, m, d, 0, 0, 0, 0, time.UTC) }
	out := []time.Time{
		day(2025, 1, 1), day(2025, 1, 9), day(2025, 1, 11), day(2025, 1, 12), day(2025, 1, 13),
		day(2020, 3, 31), day(2016, 1, 10), day(2005, 7, 15),
	}
	from := time.Date(1998, 1, 1, 0, 0, 0, 0, time.UTC)
	days := int(today.Sub(from).Hours() / 24)
	r := rand.New(rand.NewPCG(seed, seed^0x9e3779b97f4a7c15))
	for range n {
		out = append(out, from.AddDate(0, 0, r.IntN(days+1)))
	}
	return out
}

// verifyDates сверяет курс из архива с ответом XML_daily.asp на те же даты
func verifyDates(ctx context.Context, client *http.Client, data map[string][]parser.Record, dates []time.Time) (bad int) {
	type daily struct {
		date  time.Time
		rates map[string]parser.Record
	}
	parse := func(r io.Reader) (daily, error) {
		d, rates, err := parser.ParseDailyXML(r)
		return daily{d, rates}, err
	}
	checked, skipped := 0, 0
	for _, d := range dates {
		time.Sleep(time.Second)
		resp, err := fetch(ctx, client, fmt.Sprintf("%s?date_req=%s", dailyURL, d.Format("02/01/2006")), parse)
		if err != nil {
			log.Printf("%s: XML_daily: %v", d.Format(time.DateOnly), err)
			bad++
			continue
		}
		for _, c := range currencies {
			want, inDaily := resp.rates[c.Code]
			got, inArchive := lookup(data[c.Code], d)
			switch {
			case !inDaily && !inArchive:
				skipped++
			case !inDaily && d.Before(c.dailyFrom):
				// ежемесячный курс: XML_daily.asp его в эти годы не показывал
				skipped++
			case !inDaily || !inArchive:
				log.Printf("%s %s: в XML_daily %v, в архиве %v", d.Format(time.DateOnly), c.Code, inDaily, inArchive)
				bad++
			case !got.Date.Equal(resp.date) || got.Value != want.Value || got.Nominal != want.Nominal:
				log.Printf("%s %s: XML_daily %s %v/%d, архив %s %v/%d", d.Format(time.DateOnly), c.Code,
					resp.date.Format(time.DateOnly), want.Value, want.Nominal, got.Date.Format(time.DateOnly), got.Value, got.Nominal)
				bad++
			default:
				checked++
			}
		}
	}
	log.Printf("сверка: дат %d, совпало %d, нет валюты ни там ни там %d, расхождений %d", len(dates), checked, skipped, bad)
	return bad
}
