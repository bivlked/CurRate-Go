package parser

import (
	"encoding/xml"
	"fmt"
	"io"
	"time"
)

// Record - курс одной валюты, установленный ЦБ на дату Date: Value рублей за Nominal единиц.
// Курс действует с Date до даты следующей записи
type Record struct {
	Date    time.Time
	Nominal int
	Value   float64
}

// valCursDynamic - ответ XML_dynamic.asp: курсы одной валюты за период.
// Пример: <ValCurs ID="R01235" ...><Record Date="10.01.2025" Id="R01235"><Nominal>1</Nominal><Value>102,2911</Value>...</Record></ValCurs>
type valCursDynamic struct {
	XMLName xml.Name `xml:"ValCurs"`
	Records []struct {
		Date    string `xml:"Date,attr"`
		Nominal string `xml:"Nominal"`
		Value   string `xml:"Value"`
	} `xml:"Record"`
}

// ParseDynamicXML разбирает ответ XML_dynamic.asp. Записи возвращаются по
// возрастанию даты; повтор или обратный порядок дат - ошибка формата, а не
// данные, которые можно молча переставить
func ParseDynamicXML(r io.Reader) ([]Record, error) {
	xmlData, err := readXML(r)
	if err != nil {
		return nil, err
	}
	var vc valCursDynamic
	if err := xml.Unmarshal(xmlData, &vc); err != nil {
		return nil, fmt.Errorf("%w: %w", ErrInvalidXML, err)
	}
	if len(vc.Records) == 0 {
		return nil, ErrNoXMLRates
	}
	out := make([]Record, 0, len(vc.Records))
	for _, rec := range vc.Records {
		r, err := parseRecord(rec.Date, rec.Nominal, rec.Value)
		if err != nil {
			return nil, err
		}
		if n := len(out); n > 0 && !r.Date.After(out[n-1].Date) {
			return nil, fmt.Errorf("%w: date %s after %s", ErrInvalidXMLDate, rec.Date, out[n-1].Date.Format("02.01.2006"))
		}
		out = append(out, r)
	}
	return out, nil
}

// ParseDailyXML разбирает ответ XML_daily.asp по всем валютам (ключ - буквенный код),
// без отбора поддерживаемых программой. Возвращает дату курсов из ответа
func ParseDailyXML(r io.Reader) (time.Time, map[string]Record, error) {
	xmlData, err := readXML(r)
	if err != nil {
		return time.Time{}, nil, err
	}
	var vc ValCurs
	if err := xml.Unmarshal(xmlData, &vc); err != nil {
		return time.Time{}, nil, fmt.Errorf("%w: %w", ErrInvalidXML, err)
	}
	if len(vc.Valutes) == 0 {
		return time.Time{}, nil, ErrNoXMLRates
	}
	out := make(map[string]Record, len(vc.Valutes))
	var date time.Time
	for _, v := range vc.Valutes {
		r, err := parseRecord(vc.Date, v.Nominal, v.Value)
		if err != nil {
			return time.Time{}, nil, fmt.Errorf("%s: %w", v.CharCode, err)
		}
		date = r.Date
		out[v.CharCode] = r
	}
	return date, out, nil
}

func parseRecord(date, nominal, value string) (Record, error) {
	d, err := time.Parse("02.01.2006", date)
	if err != nil {
		return Record{}, fmt.Errorf("%w: date %q", ErrInvalidXMLDate, date)
	}
	n, err := parseNominal(nominal)
	if err != nil {
		return Record{}, fmt.Errorf("%w: %s: %w", ErrInvalidXMLRate, date, err)
	}
	v, err := parseXMLValue(value)
	if err != nil {
		return Record{}, fmt.Errorf("%s: %w", date, err)
	}
	return Record{Date: d, Nominal: n, Value: v}, nil
}
