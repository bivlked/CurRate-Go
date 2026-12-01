package app

import (
	"context"
	"io"
	"net/http"
	"strings"
	"testing"

	"github.com/bivlked/currate-go/internal/converter"
	"github.com/bivlked/currate-go/internal/parser"
)

type roundTripFunc func(*http.Request) (*http.Response, error)

func (fn roundTripFunc) RoundTrip(req *http.Request) (*http.Response, error) { return fn(req) }

// Сквозная проверка: настоящий parser.FetchRates (HTTP подменён на уровне
// транспорта), настоящий конвертер и translateError. Если где-то по пути
// ошибку обернут через %v вместо %w, пользователь увидит не ту причину
func TestConvert_CBRResponsesReachUserAsRightMessage(t *testing.T) {
	tests := []struct {
		name     string
		currency string
		date     string
		body     string
		want     string
	}{
		{
			// Настоящий ответ ЦБ на дату, за которую курсов нет
			name:     "ЦБ отвечает Error in parameters (1990 год)",
			currency: "USD",
			date:     "01.01.1990",
			body:     "<?xml version=\"1.0\" encoding=\"windows-1251\"?><ValCurs>\nError in parameters\n</ValCurs>",
			want:     "ЦБ РФ не публиковал курсы на выбранную дату",
		},
		{
			name:     "в ответе нет EUR (до 1999 года)",
			currency: "EUR",
			date:     "05.03.1998",
			body: `<?xml version="1.0" encoding="windows-1251"?><ValCurs Date="05.03.1998" name="Foreign Currency Market">` +
				`<Valute ID="R01235"><NumCode>840</NumCode><CharCode>USD</CharCode><Nominal>1</Nominal><Name>USD</Name><Value>6,0960</Value></Valute></ValCurs>`,
			want: "ЦБ РФ не публиковал курс этой валюты на выбранную дату",
		},
		{
			name:     "страница прокси вместо XML с кодом 200",
			currency: "USD",
			date:     "05.03.2025",
			body:     `<html><body>Вход в сеть</body></html>`,
			want:     "ЦБ РФ вернул некорректный ответ. Попробуйте позже.",
		},
		{
			name:     "дата курса позже запрошенной",
			currency: "USD",
			date:     "05.03.2025",
			body: `<?xml version="1.0" encoding="windows-1251"?><ValCurs Date="06.03.2025" name="Foreign Currency Market">` +
				`<Valute ID="R01235"><NumCode>840</NumCode><CharCode>USD</CharCode><Nominal>1</Nominal><Name>USD</Name><Value>89,1234</Value></Valute></ValCurs>`,
			want: "ЦБ РФ вернул некорректный ответ. Попробуйте позже.",
		},
		{
			name:     "курс USD не разобрался",
			currency: "USD",
			date:     "05.03.2025",
			body: `<?xml version="1.0" encoding="windows-1251"?><ValCurs Date="05.03.2025" name="Foreign Currency Market">` +
				`<Valute ID="R01235"><NumCode>840</NumCode><CharCode>USD</CharCode><Nominal>1</Nominal><Name>USD</Name><Value>н/д</Value></Valute></ValCurs>`,
			want: "ЦБ РФ вернул некорректный ответ. Попробуйте позже.",
		},
	}

	original := http.DefaultTransport
	t.Cleanup(func() { http.DefaultTransport = original })

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			http.DefaultTransport = roundTripFunc(func(req *http.Request) (*http.Response, error) {
				return &http.Response{
					StatusCode: http.StatusOK,
					Status:     "200 OK",
					Header:     make(http.Header),
					Body:       io.NopCloser(strings.NewReader(tt.body)),
					Request:    req,
				}, nil
			})

			a := NewApp(converter.NewConverter(converter.FetchRatesFunc(parser.FetchRates), nil))
			a.Startup(context.Background())

			resp := a.Convert(ConvertRequest{Amount: 100, Currency: tt.currency, Date: tt.date})
			if resp.Success {
				t.Fatalf("Convert() успешна, want ошибку %q", tt.want)
			}
			if resp.Error != tt.want {
				t.Errorf("Error = %q, want %q", resp.Error, tt.want)
			}
		})
	}
}
