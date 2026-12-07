package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"time"

	"github.com/bivlked/currate-go/internal/parser"
)

// currency - валюта архива: код ЦБ для XML_dynamic.asp и названия для страницы.
// dailyFrom - с этой даты валюта есть в XML_daily.asp; более ранние записи
// XML_dynamic (ежемесячные курсы) в архив не идут, чтобы архив отвечал так же,
// как ежедневный курс ЦБ и программа
type currency struct {
	Code      string `json:"code"`
	cbrID     string
	dailyFrom time.Time
	NameRU    string `json:"name_ru"`
	NameEN    string `json:"name_en"`
}

var currencies = []currency{
	{Code: "USD", cbrID: "R01235", NameRU: "Доллар США", NameEN: "US Dollar"},
	{Code: "EUR", cbrID: "R01239", NameRU: "Евро", NameEN: "Euro"},
	// До 11.05.2006 ЦБ устанавливал курс юаня раз в месяц, в XML_daily.asp его не было
	{Code: "CNY", cbrID: "R01375", dailyFrom: time.Date(2006, 5, 11, 0, 0, 0, 0, time.UTC), NameRU: "Китайский юань", NameEN: "Chinese Yuan"},
}

// latestDays - сколько последних записей каждой валюты кладётся в latest.json
const latestDays = 14

// yearFile - v1/<CODE>/<YYYY>.json. Запись r: [дата, курс] или [дата, курс, номинал],
// если номинал не 1. Курс - Value из ответа ЦБ за Nominal единиц, без пересчёта
type yearFile struct {
	Code string  `json:"code"`
	Year int     `json:"year"`
	R    [][]any `json:"r"`
}

type metaCurrency struct {
	currency
	First string `json:"first"`
	Last  string `json:"last"`
	Count int    `json:"count"`
	Years []int  `json:"years"`
}

// metaFile - v1/meta.json: что есть в архиве и когда его проверяли
type metaFile struct {
	Version    int            `json:"version"`
	Checked    string         `json:"checked"`
	Currencies []metaCurrency `json:"currencies"`
}

type latestFile struct {
	Checked string             `json:"checked"`
	Rates   map[string][][]any `json:"rates"`
}

func row(r parser.Record) []any {
	if r.Nominal != 1 {
		return []any{r.Date.Format(time.DateOnly), r.Value, r.Nominal}
	}
	return []any{r.Date.Format(time.DateOnly), r.Value}
}

// byYear раскладывает записи (по возрастанию даты) по годам
func byYear(recs []parser.Record) map[int][]parser.Record {
	out := map[int][]parser.Record{}
	for _, r := range recs {
		out[r.Date.Year()] = append(out[r.Date.Year()], r)
	}
	return out
}

// sinceDaily отбрасывает записи раньше c.dailyFrom (записи по возрастанию даты)
func sinceDaily(c currency, recs []parser.Record) []parser.Record {
	i := sort.Search(len(recs), func(i int) bool { return !recs[i].Date.Before(c.dailyFrom) })
	return recs[i:]
}

// lookup - курс, действующий на дату d: последняя запись с датой не позже d.
// Так же отвечает XML_daily.asp на выходные и праздники
func lookup(recs []parser.Record, d time.Time) (parser.Record, bool) {
	i := sort.Search(len(recs), func(i int) bool { return recs[i].Date.After(d) })
	if i == 0 {
		return parser.Record{}, false
	}
	return recs[i-1], true
}

// writeIfChanged пишет файл атомарно (временный файл и переименование) и только
// если содержимое изменилось: у неизменных лет остаются прежние дата и ETag
func writeIfChanged(path string, data []byte) (bool, error) {
	if old, err := os.ReadFile(path); err == nil && bytes.Equal(old, data) {
		return false, nil
	}
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return false, err
	}
	tmp := path + ".tmp"
	if err := os.WriteFile(tmp, data, 0o644); err != nil {
		return false, err
	}
	if err := os.Rename(tmp, path); err != nil {
		os.Remove(tmp)
		return false, err
	}
	return true, nil
}

// checkShrink не даёт затереть архив урезанным ответом ЦБ: записей валюты
// не может стать меньше, чем в прошлый раз
func checkShrink(prev *metaFile, code string, count int) error {
	if prev == nil {
		return nil
	}
	for _, c := range prev.Currencies {
		if c.Code == code && count < c.Count {
			return fmt.Errorf("%s: в ответе ЦБ %d записей, в архиве было %d", code, count, c.Count)
		}
	}
	return nil
}

func readMeta(dir string) (*metaFile, error) {
	data, err := os.ReadFile(filepath.Join(dir, "meta.json"))
	if os.IsNotExist(err) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	var m metaFile
	if err := json.Unmarshal(data, &m); err != nil {
		return nil, fmt.Errorf("meta.json: %w", err)
	}
	return &m, nil
}

// writeArchive пишет годовые файлы, latest.json и meta.json в dir (папка v1).
// meta.json пишется последним: пока он старый, страница читает прежний набор лет
func writeArchive(dir string, data map[string][]parser.Record, checked time.Time) (changed int, err error) {
	prev, err := readMeta(dir)
	if err != nil {
		return 0, err
	}
	meta := metaFile{Version: 1, Checked: checked.Format(time.RFC3339)}
	latest := latestFile{Checked: meta.Checked, Rates: map[string][][]any{}}
	// Сначала проверяем все валюты: урезанный ответ по одной не должен оставить
	// архив, где годы других валют уже перезаписаны, а meta.json прежний
	for _, c := range currencies {
		if len(data[c.Code]) == 0 {
			return 0, fmt.Errorf("%s: нет записей", c.Code)
		}
		if err := checkShrink(prev, c.Code, len(data[c.Code])); err != nil {
			return 0, err
		}
	}
	for _, c := range currencies {
		recs := data[c.Code]
		years := byYear(recs)
		mc := metaCurrency{currency: c, First: recs[0].Date.Format(time.DateOnly), Last: recs[len(recs)-1].Date.Format(time.DateOnly), Count: len(recs)}
		for y := recs[0].Date.Year(); y <= recs[len(recs)-1].Date.Year(); y++ {
			yr := years[y]
			if len(yr) == 0 {
				continue
			}
			f := yearFile{Code: c.Code, Year: y}
			for _, r := range yr {
				f.R = append(f.R, row(r))
			}
			b, err := json.Marshal(f)
			if err != nil {
				return changed, err
			}
			ok, err := writeIfChanged(filepath.Join(dir, c.Code, fmt.Sprintf("%d.json", y)), b)
			if err != nil {
				return changed, err
			}
			if ok {
				changed++
			}
			mc.Years = append(mc.Years, y)
		}
		for _, r := range recs[max(0, len(recs)-latestDays):] {
			latest.Rates[c.Code] = append(latest.Rates[c.Code], row(r))
		}
		meta.Currencies = append(meta.Currencies, mc)
	}
	lb, err := json.Marshal(latest)
	if err != nil {
		return changed, err
	}
	if _, err := writeIfChanged(filepath.Join(dir, "latest.json"), lb); err != nil {
		return changed, err
	}
	mb, err := json.Marshal(meta)
	if err != nil {
		return changed, err
	}
	if _, err := writeIfChanged(filepath.Join(dir, "meta.json"), mb); err != nil {
		return changed, err
	}
	return changed, nil
}
