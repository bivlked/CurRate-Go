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
// dailyFrom - с этой даты ЦБ устанавливает курс валюты ежедневно. Раньше курс
// устанавливался раз в месяц: такие записи идут в архив (официальный курс на тот
// месяц, страница показывает, за какое число он взят), кроме валют с onlyDaily.
// onlyDaily - архив начинается с dailyFrom, как в программе (у неё юань только
// по XML_daily.asp, где ежемесячных курсов юаня нет)
type currency struct {
	Code      string `json:"code"`
	cbrID     string
	dailyFrom time.Time
	onlyDaily bool
	NameRU    string `json:"name_ru"`
	NameEN    string `json:"name_en"`
}

// currencies - все валюты, курс которых ЦБ устанавливает ежедневно (XML_daily.asp, декабрь 2026).
// dailyFrom проверен по живым ответам XML_daily.asp на границах: до этой даты ЦБ
// устанавливал курс раз в месяц (у многих валют до 12.01.2010, у части до 19.01.2023
// или 11.07.2025). Пустой dailyFrom - ежедневный курс с начала истории в XML_dynamic.asp.
// Ежемесячные курсы XML_daily.asp показывал не всегда (в 1998 году показывал, в 2003-2009
// нет), поэтому -verify сверяет даты до dailyFrom, только если валюта есть в ответе.
// cbrID - текущий код валюты: у белорусского рубля после деноминации 2016 года (R01090B)
// и турецкой лиры после 2005 года (R01700J) история начинается с новой валюты
var currencies = []currency{
	{Code: "USD", cbrID: "R01235", NameRU: "Доллар США", NameEN: "US Dollar"},
	{Code: "EUR", cbrID: "R01239", NameRU: "Евро", NameEN: "Euro"},
	{Code: "CNY", cbrID: "R01375", dailyFrom: day(2006, 5, 11), onlyDaily: true, NameRU: "Китайский юань", NameEN: "Chinese Yuan"},
	{Code: "AUD", cbrID: "R01010", NameRU: "Австралийский доллар", NameEN: "Australian Dollar"},
	{Code: "AZN", cbrID: "R01020A", dailyFrom: day(2010, 1, 12), NameRU: "Азербайджанский манат", NameEN: "Azerbaijani Manat"},
	{Code: "DZD", cbrID: "R01030", dailyFrom: day(2025, 7, 11), NameRU: "Алжирский динар", NameEN: "Algerian Dinar"},
	{Code: "AMD", cbrID: "R01060", dailyFrom: day(2010, 1, 12), NameRU: "Армянский драм", NameEN: "Armenian Dram"},
	{Code: "BDT", cbrID: "R01685", dailyFrom: day(2025, 7, 11), NameRU: "Бангладешская така", NameEN: "Bangladeshi Taka"},
	{Code: "BHD", cbrID: "R01080", dailyFrom: day(2025, 7, 11), NameRU: "Бахрейнский динар", NameEN: "Bahraini Dinar"},
	{Code: "BYN", cbrID: "R01090B", NameRU: "Белорусский рубль", NameEN: "Belarusian Ruble"},
	{Code: "BOB", cbrID: "R01105", dailyFrom: day(2025, 7, 11), NameRU: "Боливийский боливиано", NameEN: "Bolivian Boliviano"},
	{Code: "BRL", cbrID: "R01115", dailyFrom: day(2010, 1, 12), NameRU: "Бразильский реал", NameEN: "Brazilian Real"},
	{Code: "HUF", cbrID: "R01135", dailyFrom: day(2010, 1, 12), NameRU: "Венгерский форинт", NameEN: "Hungarian Forint"},
	{Code: "VND", cbrID: "R01150", dailyFrom: day(2023, 1, 19), NameRU: "Вьетнамский донг", NameEN: "Vietnamese Dong"},
	{Code: "HKD", cbrID: "R01200", dailyFrom: day(2017, 4, 1), NameRU: "Гонконгский доллар", NameEN: "Hong Kong Dollar"},
	{Code: "GEL", cbrID: "R01210", dailyFrom: day(2023, 1, 19), NameRU: "Грузинский лари", NameEN: "Georgian Lari"},
	{Code: "DKK", cbrID: "R01215", NameRU: "Датская крона", NameEN: "Danish Krone"},
	{Code: "AED", cbrID: "R01230", dailyFrom: day(2023, 1, 19), NameRU: "Дирхам ОАЭ", NameEN: "UAE Dirham"},
	{Code: "EGP", cbrID: "R01240", dailyFrom: day(2023, 1, 19), NameRU: "Египетский фунт", NameEN: "Egyptian Pound"},
	{Code: "INR", cbrID: "R01270", dailyFrom: day(2010, 1, 12), NameRU: "Индийская рупия", NameEN: "Indian Rupee"},
	{Code: "IDR", cbrID: "R01280", dailyFrom: day(2023, 1, 19), NameRU: "Индонезийская рупия", NameEN: "Indonesian Rupiah"},
	{Code: "IRR", cbrID: "R01300", dailyFrom: day(2025, 7, 11), NameRU: "Иранский риал", NameEN: "Iranian Rial"},
	{Code: "KZT", cbrID: "R01335", NameRU: "Казахстанский тенге", NameEN: "Kazakhstani Tenge"},
	{Code: "CAD", cbrID: "R01350", NameRU: "Канадский доллар", NameEN: "Canadian Dollar"},
	{Code: "QAR", cbrID: "R01355", dailyFrom: day(2023, 1, 19), NameRU: "Катарский риал", NameEN: "Qatari Riyal"},
	{Code: "KGS", cbrID: "R01370", dailyFrom: day(2010, 1, 12), NameRU: "Киргизский сом", NameEN: "Kyrgyzstani Som"},
	{Code: "CUP", cbrID: "R01395", dailyFrom: day(2025, 7, 11), NameRU: "Кубинское песо", NameEN: "Cuban Peso"},
	{Code: "MDL", cbrID: "R01500", dailyFrom: day(2010, 1, 12), NameRU: "Молдавский лей", NameEN: "Moldovan Leu"},
	{Code: "MNT", cbrID: "R01503", dailyFrom: day(2025, 7, 11), NameRU: "Монгольский тугрик", NameEN: "Mongolian Tugrik"},
	{Code: "MMK", cbrID: "R02005", NameRU: "Мьянманский кьят", NameEN: "Myanmar Kyat"},
	{Code: "NGN", cbrID: "R01520", dailyFrom: day(2025, 7, 11), NameRU: "Нигерийская найра", NameEN: "Nigerian Naira"},
	{Code: "NZD", cbrID: "R01530", dailyFrom: day(2023, 1, 19), NameRU: "Новозеландский доллар", NameEN: "New Zealand Dollar"},
	{Code: "NOK", cbrID: "R01535", NameRU: "Норвежская крона", NameEN: "Norwegian Krone"},
	{Code: "OMR", cbrID: "R01540", dailyFrom: day(2025, 7, 11), NameRU: "Оманский риал", NameEN: "Omani Rial"},
	{Code: "PLN", cbrID: "R01565", dailyFrom: day(2010, 1, 12), NameRU: "Польский злотый", NameEN: "Polish Zloty"},
	{Code: "RON", cbrID: "R01585F", dailyFrom: day(2010, 1, 12), NameRU: "Румынский лей", NameEN: "Romanian Leu"},
	{Code: "XDR", cbrID: "R01589", dailyFrom: day(1999, 5, 25), NameRU: "СДР (специальные права заимствования)", NameEN: "SDR (Special Drawing Rights)"},
	{Code: "SAR", cbrID: "R01580", dailyFrom: day(2025, 7, 11), NameRU: "Саудовский риял", NameEN: "Saudi Riyal"},
	{Code: "RSD", cbrID: "R01805F", dailyFrom: day(2023, 1, 19), NameRU: "Сербский динар", NameEN: "Serbian Dinar"},
	{Code: "SGD", cbrID: "R01625", NameRU: "Сингапурский доллар", NameEN: "Singapore Dollar"},
	{Code: "TJS", cbrID: "R01670", dailyFrom: day(2010, 1, 12), NameRU: "Таджикский сомони", NameEN: "Tajikistani Somoni"},
	{Code: "THB", cbrID: "R01675", dailyFrom: day(2023, 1, 19), NameRU: "Тайский бат", NameEN: "Thai Baht"},
	{Code: "TRY", cbrID: "R01700J", NameRU: "Турецкая лира", NameEN: "Turkish Lira"},
	{Code: "TMT", cbrID: "R01710A", dailyFrom: day(2010, 1, 12), NameRU: "Туркменский манат", NameEN: "Turkmenistani Manat"},
	{Code: "UZS", cbrID: "R01717", dailyFrom: day(2010, 1, 12), NameRU: "Узбекский сум", NameEN: "Uzbekistani Som"},
	{Code: "UAH", cbrID: "R01720", NameRU: "Украинская гривна", NameEN: "Ukrainian Hryvnia"},
	{Code: "GBP", cbrID: "R01035", NameRU: "Фунт стерлингов", NameEN: "British Pound"},
	{Code: "CZK", cbrID: "R01760", dailyFrom: day(2010, 1, 12), NameRU: "Чешская крона", NameEN: "Czech Koruna"},
	{Code: "SEK", cbrID: "R01770", NameRU: "Шведская крона", NameEN: "Swedish Krona"},
	{Code: "CHF", cbrID: "R01775", NameRU: "Швейцарский франк", NameEN: "Swiss Franc"},
	{Code: "ETB", cbrID: "R01800", dailyFrom: day(2025, 7, 11), NameRU: "Эфиопский быр", NameEN: "Ethiopian Birr"},
	{Code: "ZAR", cbrID: "R01810", dailyFrom: day(2010, 1, 12), NameRU: "Южноафриканский рэнд", NameEN: "South African Rand"},
	{Code: "KRW", cbrID: "R01815", dailyFrom: day(2010, 1, 12), NameRU: "Южнокорейская вона", NameEN: "South Korean Won"},
	{Code: "JPY", cbrID: "R01820", NameRU: "Японская иена", NameEN: "Japanese Yen"},
}

// day - дата без времени для таблицы валют
func day(y int, m time.Month, d int) time.Time { return time.Date(y, m, d, 0, 0, 0, 0, time.UTC) }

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
	// DailyFrom - с какого дня курс ежедневный, если раньше в архиве есть ежемесячные курсы
	DailyFrom string `json:"daily_from,omitempty"`
	First     string `json:"first"`
	Last      string `json:"last"`
	Count     int    `json:"count"`
	Years     []int  `json:"years"`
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

// sinceDaily отбрасывает записи раньше c.dailyFrom у валют с onlyDaily (записи по возрастанию даты)
func sinceDaily(c currency, recs []parser.Record) []parser.Record {
	if !c.onlyDaily {
		return recs
	}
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
		if recs[0].Date.Before(c.dailyFrom) {
			mc.DailyFrom = c.dailyFrom.Format(time.DateOnly)
		}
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
