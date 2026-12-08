package converter

import (
	"fmt"
	"math/big"
	"strconv"
	"strings"

	"github.com/bivlked/currate-go/internal/models"
)

// FormatResult форматирует результат конвертации в читаемую строку
// Формат: "80 722,00 руб. ($1 000,00 по курсу 80,7220)"
//
// Пример использования:
//
//	formatted := FormatResult(1000.0, 80.7220, models.USD, 80722.0)
//	// Результат: "80 722,00 руб. ($1 000,00 по курсу 80,7220)"
func FormatResult(amount, rate float64, currency models.Currency, resultRUB float64) string {
	// Форматирование с разделителями тысяч и запятой
	resultStr := formatNumber(resultRUB)
	amountStr := formatNumber(amount)

	rateStr := formatRate(rate)

	symbol := currency.Symbol()

	return fmt.Sprintf("%s руб. (%s%s по курсу %s)",
		resultStr, symbol, amountStr, rateStr)
}

// formatRate форматирует курс за единицу валюты: не меньше 4 знаков после
// запятой (как публикует ЦБ) и дальше все значащие, до 8. Курс за 10 юаней
// 43,1075 даёт за 1 юань 4,31075: с 4 знаками строка показала бы 4,3108,
// и сумма в ней с курсом бы не сошлась
func formatRate(rate float64) string {
	intPart, frac, _ := strings.Cut(strings.TrimRight(decimalRat(rate).FloatString(8), "0"), ".")
	for len(frac) < 4 {
		frac += "0"
	}
	return intPart + "," + frac
}

// decimalRat возвращает точное десятичное значение x по его кратчайшему
// представлению: 80.7225 -> 807225/10000, а не двоичное 80.72249999999999659...
// Так округление идёт по тому числу, которое ввёл пользователь или прислал ЦБ.
// x должен быть конечным (NaN и Inf отсекаются валидацией раньше)
func decimalRat(x float64) *big.Rat {
	r, ok := new(big.Rat).SetString(strconv.FormatFloat(x, 'f', -1, 64))
	if !ok {
		panic(fmt.Sprintf("converter: non-finite value %v", x))
	}
	return r
}

// maxExactKopecks - сумма, ниже которой float64 восстанавливает копейки без
// потерь: десятичное число до 15 значащих цифр (13 цифр рублей и 2 копеек)
// переживает перевод во float64 и обратно в кратчайшую запись. Выше уже
// не так: 80722500000004.04 превращается в ...004.05
const maxExactKopecks = 1e13

// roundKopecks округляет точное значение до копеек (половина - от нуля)
// и возвращает ближайший float64. Ниже maxExactKopecks его кратчайшая
// запись совпадает с округлённым десятичным значением
func roundKopecks(x *big.Rat) float64 {
	rounded, _ := new(big.Rat).SetString(x.FloatString(2))
	result, _ := rounded.Float64()
	return result
}

// roundCents округляет введённую сумму до сотых десятично: 1234.567 -> 1234.57.
// Конвертация идёт именно по этой сумме, её же показывает строка результата
func roundCents(amount float64) float64 {
	return roundKopecks(decimalRat(amount))
}

// multiplyKopecks перемножает сумму и курс точно и округляет до копеек
// (половина копейки - вверх): 10 * 80.7225 = 807.225 -> 807.23.
// Умножение float64 дало бы 807.2249999... и потерю копейки
func multiplyKopecks(amount, rate float64) float64 {
	return roundKopecks(new(big.Rat).Mul(decimalRat(amount), decimalRat(rate)))
}

// SubtractKopecks возвращает разность двух сумм в рублях (a - b), посчитанную
// десятично и округлённую до копеек: 80538.10 - 79901.20 = 636.90 ровно,
// а float64 дал бы 636.9000000000087
func SubtractKopecks(a, b float64) float64 {
	return roundKopecks(new(big.Rat).Sub(decimalRat(a), decimalRat(b)))
}

// divideNominal делит курс за nominal единиц на nominal десятично и
// возвращает ближайший float64: его кратчайшая запись совпадает с точным
// частным (7.00025), поэтому decimalRat дальше восстановит его без потерь
func divideNominal(rate float64, nominal int) float64 {
	q, _ := new(big.Rat).Quo(decimalRat(rate), big.NewRat(int64(nominal), 1)).Float64()
	return q
}

// formatNumber форматирует число с разделителями тысяч (пробел) и запятой
// Округление до 2 знаков - половина вверх по десятичному значению
// Примеры:
//   - 1000.5 → "1 000,50"
//   - 80722.0 → "80 722,00"
//   - 123456789.12 → "123 456 789,12"
func formatNumber(num float64) string {
	// big.Rat.FloatString округляет половину от нуля: 1.005 -> "1.01"
	str := decimalRat(num).FloatString(2)

	// Разделение на целую и дробную части
	intPart, decPart, _ := strings.Cut(str, ".")

	// Добавление разделителей тысяч
	intPart = addThousandsSeparator(intPart)

	return intPart + "," + decPart
}

// addThousandsSeparator добавляет пробелы как разделители тысяч
// Примеры:
//   - "1000" → "1 000"
//   - "80722" → "80 722"
//   - "123456789" → "123 456 789"
//   - "500" → "500"
func addThousandsSeparator(s string) string {
	if len(s) <= 3 {
		return s
	}

	var result strings.Builder

	for i, c := range s {
		if i > 0 && (len(s)-i)%3 == 0 {
			result.WriteString(" ")
		}
		result.WriteRune(c)
	}

	return result.String()
}
