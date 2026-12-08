package main

import (
	"encoding/json"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
	"time"

	"github.com/bivlked/currate-go/internal/parser"
)

func d(s string) time.Time {
	t, err := time.Parse(time.DateOnly, s)
	if err != nil {
		panic(err)
	}
	return t
}

func rec(date string, value float64, nominal int) parser.Record {
	return parser.Record{Date: d(date), Value: value, Nominal: nominal}
}

// Реальные даты ЦБ: 29.12.2024 (последний курс 2024 года), 10.01.2025, 11.01.2025 (суббота)
var sample = []parser.Record{
	rec("2024-12-29", 101.6797, 1),
	rec("2025-01-10", 102.2911, 1),
	rec("2025-01-11", 101.9146, 1),
	rec("2025-01-14", 102.7081, 1),
}

func TestLookup(t *testing.T) {
	tests := []struct {
		date, want string
		ok         bool
	}{
		{"2024-12-28", "", false}, // раньше первой записи
		{"2024-12-29", "2024-12-29", true},
		{"2025-01-01", "2024-12-29", true}, // каникулы
		{"2025-01-09", "2024-12-29", true},
		{"2025-01-10", "2025-01-10", true},
		{"2025-01-12", "2025-01-11", true}, // воскресенье
		{"2025-01-13", "2025-01-11", true}, // понедельник до установки курса на 14.01
		{"2025-01-14", "2025-01-14", true},
		{"2026-01-01", "2025-01-14", true},
	}
	for _, tt := range tests {
		got, ok := lookup(sample, d(tt.date))
		if ok != tt.ok || (ok && got.Date.Format(time.DateOnly) != tt.want) {
			t.Errorf("lookup(%s) = %v %v, want %s %v", tt.date, got.Date.Format(time.DateOnly), ok, tt.want, tt.ok)
		}
	}
}

// threeCurrencies оставляет в таблице валют только USD, EUR и CNY: тестовые данные архива есть только для них
func threeCurrencies(t *testing.T) {
	t.Helper()
	all := currencies
	currencies = all[:3]
	t.Cleanup(func() { currencies = all })
}

func archiveData() map[string][]parser.Record {
	return map[string][]parser.Record{
		"USD": sample,
		"EUR": {rec("2025-01-10", 106.0, 1)},
		"CNY": {rec("2019-12-31", 89.1234, 10), rec("2025-01-10", 13.9, 1)},
	}
}

func TestWriteArchive(t *testing.T) {
	threeCurrencies(t)
	dir := t.TempDir()
	checked := time.Date(2025, 1, 14, 15, 45, 0, 0, msk)
	changed, err := writeArchive(dir, archiveData(), checked)
	if err != nil {
		t.Fatal(err)
	}
	// USD 2024 и 2025, EUR 2025, CNY 2019 и 2025
	if changed != 5 {
		t.Errorf("changed = %d, want 5", changed)
	}

	got, err := os.ReadFile(filepath.Join(dir, "USD", "2025.json"))
	if err != nil {
		t.Fatal(err)
	}
	want := `{"code":"USD","year":2025,"r":[["2025-01-10",102.2911],["2025-01-11",101.9146],["2025-01-14",102.7081]]}`
	if string(got) != want {
		t.Errorf("USD/2025.json:\n got %s\nwant %s", got, want)
	}
	// Номинал не 1 пишется третьим элементом
	got, _ = os.ReadFile(filepath.Join(dir, "CNY", "2019.json"))
	if !strings.Contains(string(got), `["2019-12-31",89.1234,10]`) {
		t.Errorf("CNY/2019.json = %s", got)
	}

	var meta metaFile
	b, _ := os.ReadFile(filepath.Join(dir, "meta.json"))
	if err := json.Unmarshal(b, &meta); err != nil {
		t.Fatal(err)
	}
	if meta.Version != 1 || len(meta.Currencies) != 3 || meta.Currencies[2].Code != "CNY" ||
		meta.Currencies[2].Count != 2 || len(meta.Currencies[2].Years) != 2 || meta.Currencies[0].Last != "2025-01-14" {
		t.Errorf("meta = %s", b)
	}
	if !strings.Contains(string(b), `"name_ru":"Доллар США"`) || strings.Contains(string(b), "R01235") {
		t.Errorf("meta names/ids = %s", b)
	}

	// Повторный запуск с теми же данными годовые файлы не трогает
	changed, err = writeArchive(dir, archiveData(), checked.Add(time.Hour))
	if err != nil || changed != 0 {
		t.Errorf("второй запуск: changed = %d, err = %v", changed, err)
	}
	if _, err := os.Stat(filepath.Join(dir, "USD", "2025.json.tmp")); !os.IsNotExist(err) {
		t.Error("остался временный файл")
	}
}

func TestWriteArchive_RefusesShrink(t *testing.T) {
	threeCurrencies(t)
	dir := t.TempDir()
	if _, err := writeArchive(dir, archiveData(), time.Now()); err != nil {
		t.Fatal(err)
	}
	short := archiveData()
	short["USD"] = sample[:2]
	if _, err := writeArchive(dir, short, time.Now()); err == nil {
		t.Fatal("урезанный ответ ЦБ должен остановить запись")
	}
	// Архив остался прежним
	got, _ := os.ReadFile(filepath.Join(dir, "USD", "2025.json"))
	if !strings.Contains(string(got), "2025-01-14") {
		t.Errorf("архив затёрт: %s", got)
	}
}

// Урезан ответ по последней валюте, а у первой есть новые данные: архив не меняется целиком
func TestWriteArchive_ShrinkLeavesOtherCurrenciesUntouched(t *testing.T) {
	threeCurrencies(t)
	dir := t.TempDir()
	if _, err := writeArchive(dir, archiveData(), time.Now()); err != nil {
		t.Fatal(err)
	}
	before, _ := os.ReadFile(filepath.Join(dir, "USD", "2025.json"))
	next := archiveData()
	next["USD"] = append(append([]parser.Record{}, sample...), rec("2025-01-15", 103.0, 1))
	next["CNY"] = next["CNY"][:1]
	if _, err := writeArchive(dir, next, time.Now()); err == nil {
		t.Fatal("урезанный ответ по юаню должен остановить запись")
	}
	after, _ := os.ReadFile(filepath.Join(dir, "USD", "2025.json"))
	if string(after) != string(before) {
		t.Errorf("файл доллара перезаписан до проверки юаня: %s", after)
	}
}

func TestWriteArchive_EmptyCurrency(t *testing.T) {
	data := archiveData()
	delete(data, "EUR")
	if _, err := writeArchive(t.TempDir(), data, time.Now()); err == nil {
		t.Fatal("валюта без записей должна быть ошибкой")
	}
}

func TestSampleDates(t *testing.T) {
	today := d("2026-12-08")
	a := sampleDates(50, 42, today)
	b := sampleDates(50, 42, today)
	if len(a) != 58 {
		t.Fatalf("len = %d", len(a))
	}
	for i := range a {
		if !a[i].Equal(b[i]) {
			t.Fatal("одно зерно должно давать одни даты")
		}
		if a[i].Before(d("1998-01-01")) && i >= 8 || a[i].After(today) {
			t.Errorf("дата вне диапазона: %s", a[i].Format(time.DateOnly))
		}
	}
}

func TestSinceDaily(t *testing.T) {
	cny := currency{Code: "CNY", dailyFrom: d("2006-05-11"), onlyDaily: true}
	recs := []parser.Record{rec("2006-04-01", 34.5951, 10), rec("2006-05-01", 34.1258, 10), rec("2006-05-11", 33.7674, 10), rec("2006-05-12", 33.8253, 10)}
	got := sinceDaily(cny, recs)
	if len(got) != 2 || got[0].Date.Format(time.DateOnly) != "2006-05-11" {
		t.Errorf("sinceDaily = %v", got)
	}
	if got := sinceDaily(currency{Code: "USD"}, recs); len(got) != 4 {
		t.Errorf("без dailyFrom записи не отбрасываются, got %d", len(got))
	}
	// Без onlyDaily ежемесячные курсы до dailyFrom остаются
	if got := sinceDaily(currency{Code: "HUF", dailyFrom: d("2006-05-11")}, recs); len(got) != 4 {
		t.Errorf("ежемесячные курсы отброшены, got %d", len(got))
	}
}

// Таблица валют: коды и коды ЦБ без повторов, первые три - как кнопки сайта и программы,
// dailyFrom не позже сегодняшнего дня
func TestCurrencyTable(t *testing.T) {
	if len(currencies) != 54 {
		t.Errorf("валют %d, want 54", len(currencies))
	}
	for i, code := range []string{"USD", "EUR", "CNY"} {
		if currencies[i].Code != code {
			t.Errorf("currencies[%d] = %s, want %s", i, currencies[i].Code, code)
		}
	}
	codes, ids := map[string]bool{}, map[string]bool{}
	for _, c := range currencies {
		if len(c.Code) != 3 || strings.ToUpper(c.Code) != c.Code || c.NameRU == "" || c.NameEN == "" || !strings.HasPrefix(c.cbrID, "R0") {
			t.Errorf("валюта %+v", c)
		}
		if codes[c.Code] || ids[c.cbrID] {
			t.Errorf("повтор %s %s", c.Code, c.cbrID)
		}
		codes[c.Code], ids[c.cbrID] = true, true
		if c.dailyFrom.After(time.Now()) {
			t.Errorf("%s: dailyFrom %s в будущем", c.Code, c.dailyFrom.Format(time.DateOnly))
		}
	}
}

// Список валют страницы пересчёта (site/src/scripts/currencies.js) - те же коды в том же порядке
func TestSiteCurrencyList(t *testing.T) {
	b, err := os.ReadFile(filepath.Join("..", "..", "site", "src", "scripts", "currencies.js"))
	if err != nil {
		t.Fatal(err)
	}
	var site []string
	for _, m := range regexp.MustCompile(`(?m)^  \['([A-Z]{3})',`).FindAllStringSubmatch(string(b), -1) {
		site = append(site, m[1])
	}
	var gen []string
	for _, c := range currencies {
		gen = append(gen, c.Code)
	}
	if strings.Join(site, " ") != strings.Join(gen, " ") {
		t.Errorf("currencies.js:\n %v\nratesgen:\n %v", site, gen)
	}
}
