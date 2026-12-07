package converter

import (
	"encoding/json"
	"math"
	"math/rand/v2"
	"os"
	"path/filepath"
	"reflect"
	"strconv"
	"testing"

	"github.com/bivlked/currate-go/internal/models"
)

// Примеры для проверки веб-версии: site/src/scripts/rates-core.js должен считать
// ровно так же. Файл генерирует этот тест:
//
//	UPDATE_JS_FIXTURE=1 go test ./internal/converter -run TestJSParityFixture
//
// Без переменной тест сверяет файл с текущим кодом: если расчёт в Go изменится,
// тест упадёт, и пример для JS придётся перегенерировать.
const jsFixturePath = "../../tests/frontend/fixtures/money.json"

type jsConvertCase struct {
	Amount  float64 `json:"a"`
	Value   float64 `json:"v"`
	Nominal int     `json:"n"`
	Rate    float64 `json:"r"`             // курс за единицу
	Cents   float64 `json:"c"`             // сумма, округлённая до сотых
	RUB     float64 `json:"rub"`           // результат в рублях (0 при ошибке)
	Err     string  `json:"err,omitempty"` // too_small | too_large
	Format  string  `json:"f,omitempty"`   // строка результата
}

type jsFixture struct {
	Convert  []jsConvertCase `json:"convert"`
	Subtract [][3]float64    `json:"subtract"` // [a, b, a-b до копейки]
}

func cents(k int64) float64 {
	f, _ := strconv.ParseFloat(strconv.FormatInt(k/100, 10)+"."+strconv.FormatInt(100+k%100, 10)[1:], 64)
	return f
}

func buildJSFixture() jsFixture {
	r := rand.New(rand.NewPCG(20261208, 1))
	logUniform := func(lo, hi float64) float64 { return math.Pow(10, lo+r.Float64()*(hi-lo)) }

	amounts := []float64{0.004, 0.005, 0.01, 0.015, 1, 1.005, 2.675, 1234.565, 1000, 80722500000004.04,
		9999999999999.99, 1e13, 99999999999.99, 0.1, 0.2, 0.3}
	for range 1500 {
		amounts = append(amounts, cents(int64(logUniform(0, 15.2))))
	}
	for range 500 {
		// Три знака после запятой: проверка округления суммы до сотых
		k := int64(logUniform(0, 13))
		f, _ := strconv.ParseFloat(strconv.FormatInt(k/1000, 10)+"."+strconv.FormatInt(1000+k%1000, 10)[1:], 64)
		amounts = append(amounts, f)
	}

	type rv struct {
		v float64
		n int
	}
	rates := []rv{{80.7225, 1}, {90.5746, 1}, {102.2911, 1}, {89.1234, 10}, {70.0025, 10}, {13.8826, 1}, {19.4417, 100}, {0.0001, 1}, {9999.9999, 1}}
	nominals := []int{1, 1, 1, 10, 100, 1000}

	var fx jsFixture
	for i, a := range amounts {
		var rt rv
		if i < len(rates)*4 {
			rt = rates[i%len(rates)]
		} else {
			k := int64(logUniform(0, 6.3))
			v, _ := strconv.ParseFloat(strconv.FormatInt(k/10000, 10)+"."+strconv.FormatInt(10000+k%10000, 10)[1:], 64)
			if v == 0 {
				v = 0.0001
			}
			rt = rv{v, nominals[r.IntN(len(nominals))]}
		}
		fx.Convert = append(fx.Convert, jsCase(a, rt.v, rt.n))
	}

	// Ровно половина копейки в произведении: здесь обычное умножение во float64
	// чаще всего и теряет копейку, а случайные примеры сюда почти не попадают.
	// Сумма a копеек, курс k/10^4 (номинал 1) или k/10^5 (номинал 10)
	for _, n := range []int{1, 10} {
		mod, half := int64(10000), int64(5000)
		if n == 10 {
			mod, half = 100000, 50000
		}
		for found := 0; found < 200; {
			a := int64(logUniform(0, 11))
			k := int64(logUniform(3, 6.3))
			if (a*k)%mod != half {
				continue
			}
			v, _ := strconv.ParseFloat(strconv.FormatInt(k/10000, 10)+"."+strconv.FormatInt(10000+k%10000, 10)[1:], 64)
			fx.Convert = append(fx.Convert, jsCase(cents(a), v, n))
			found++
		}
	}

	for range 400 {
		a := cents(int64(logUniform(0, 12)))
		b := cents(int64(logUniform(0, 12)))
		fx.Subtract = append(fx.Subtract, [3]float64{a, b, SubtractKopecks(a, b)})
	}
	fx.Subtract = append(fx.Subtract, [3]float64{80538.10, 79901.20, SubtractKopecks(80538.10, 79901.20)})
	return fx
}

// jsCase считает пример тем же путём, что Converter.Convert после получения курса
func jsCase(amount, value float64, nominal int) jsConvertCase {
	rate := unitRate(models.ExchangeRate{Rate: value, Nominal: nominal})
	c := jsConvertCase{Amount: amount, Value: value, Nominal: nominal, Rate: rate, Cents: roundCents(amount)}
	switch {
	case c.Cents <= 0:
		c.Err = "too_small"
	case c.Cents >= maxExactKopecks:
		c.Err = "too_large"
	default:
		rub := multiplyKopecks(c.Cents, rate)
		if rub >= maxExactKopecks {
			c.Err = "too_large"
			break
		}
		c.RUB = rub
		c.Format = FormatResult(c.Cents, rate, models.USD, rub)
	}
	return c
}

func TestJSParityFixture(t *testing.T) {
	fx := buildJSFixture()
	path := filepath.FromSlash(jsFixturePath)
	if os.Getenv("UPDATE_JS_FIXTURE") == "1" {
		data, err := json.Marshal(fx)
		if err != nil {
			t.Fatal(err)
		}
		if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, append(data, '\n'), 0o644); err != nil {
			t.Fatal(err)
		}
		t.Logf("записано %d примеров пересчёта и %d разностей в %s", len(fx.Convert), len(fx.Subtract), path)
		return
	}
	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("нет примеров для JS: %v (UPDATE_JS_FIXTURE=1 go test ./internal/converter -run TestJSParityFixture)", err)
	}
	var stored jsFixture
	if err := json.Unmarshal(data, &stored); err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(stored, fx) {
		t.Fatal("tests/frontend/fixtures/money.json не совпадает с расчётом в Go: перегенерируйте (UPDATE_JS_FIXTURE=1)")
	}
}
