package parser

import (
	"errors"
	"strings"
	"testing"
	"time"
)

const dynamicXML = `<?xml version="1.0" encoding="windows-1251"?><ValCurs ID="R01375" DateRange1="01.01.2020" DateRange2="31.12.2020" name="Foreign Currency Market Dynamic">` +
	`<Record Date="10.01.2020" Id="R01375"><Nominal>10</Nominal><Value>89,1234</Value><VunitRate>8,91234</VunitRate></Record>` +
	`<Record Date="11.01.2020" Id="R01375"><Nominal>1</Nominal><Value>8,9000</Value><VunitRate>8,9</VunitRate></Record>` +
	`</ValCurs>`

func TestParseDynamicXML(t *testing.T) {
	got, err := ParseDynamicXML(strings.NewReader(dynamicXML))
	if err != nil {
		t.Fatal(err)
	}
	want := []Record{
		{Date: time.Date(2020, 1, 10, 0, 0, 0, 0, time.UTC), Nominal: 10, Value: 89.1234},
		{Date: time.Date(2020, 1, 11, 0, 0, 0, 0, time.UTC), Nominal: 1, Value: 8.9},
	}
	if len(got) != len(want) {
		t.Fatalf("got %d records, want %d", len(got), len(want))
	}
	for i := range want {
		if !got[i].Date.Equal(want[i].Date) || got[i].Nominal != want[i].Nominal || got[i].Value != want[i].Value {
			t.Errorf("record %d = %+v, want %+v", i, got[i], want[i])
		}
	}
}

func TestParseDynamicXML_Errors(t *testing.T) {
	rec := func(date, nominal, value string) string {
		return `<Record Date="` + date + `"><Nominal>` + nominal + `</Nominal><Value>` + value + `</Value></Record>`
	}
	tests := []struct {
		name string
		body string
		want error
	}{
		{"пусто", ``, ErrNoXMLRates},
		{"повтор даты", rec("10.01.2020", "1", "1,0") + rec("10.01.2020", "1", "1,0"), ErrInvalidXMLDate},
		{"обратный порядок", rec("11.01.2020", "1", "1,0") + rec("10.01.2020", "1", "1,0"), ErrInvalidXMLDate},
		{"битая дата", rec("2020-01-10", "1", "1,0"), ErrInvalidXMLDate},
		{"битый курс", rec("10.01.2020", "1", "abc"), ErrInvalidXMLRate},
		{"нулевой номинал", rec("10.01.2020", "0", "1,0"), ErrInvalidXMLRate},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			_, err := ParseDynamicXML(strings.NewReader(`<ValCurs ID="R01235">` + tt.body + `</ValCurs>`))
			if !errors.Is(err, tt.want) {
				t.Errorf("err = %v, want %v", err, tt.want)
			}
		})
	}
}

func TestParseDailyXML_AllCurrencies(t *testing.T) {
	body := `<?xml version="1.0" encoding="windows-1251"?><ValCurs Date="11.01.2025" name="Foreign Currency Market">` +
		`<Valute ID="R01235"><NumCode>840</NumCode><CharCode>USD</CharCode><Nominal>1</Nominal><Name>Доллар США</Name><Value>101,9146</Value></Valute>` +
		`<Valute ID="R01375"><NumCode>156</NumCode><CharCode>CNY</CharCode><Nominal>1</Nominal><Name>Юань</Name><Value>13,8826</Value></Valute>` +
		`<Valute ID="R01335"><NumCode>398</NumCode><CharCode>KZT</CharCode><Nominal>100</Nominal><Name>Тенге</Name><Value>19,4417</Value></Valute>` +
		`</ValCurs>`
	date, rates, err := ParseDailyXML(strings.NewReader(body))
	if err != nil {
		t.Fatal(err)
	}
	if !date.Equal(time.Date(2025, 1, 11, 0, 0, 0, 0, time.UTC)) {
		t.Errorf("date = %v", date)
	}
	if len(rates) != 3 || rates["CNY"].Value != 13.8826 || rates["KZT"].Nominal != 100 {
		t.Errorf("rates = %+v", rates)
	}
}
