// Package converter предоставляет функциональность конвертации валют
package converter

import (
	"errors"
	"math"
	"time"
)

// Ошибки валидации
var (
	ErrInvalidAmount  = errors.New("сумма должна быть положительным числом")
	ErrAmountTooSmall = errors.New("сумма меньше 0,01")
	ErrAmountTooLarge = errors.New("сумма слишком велика")
	ErrDateInFuture   = errors.New("дата позже завтрашней")
)

// timeNow - часы для проверок даты; тесты подменяют их
var timeNow = time.Now

// ValidateAmount проверяет корректность суммы для конвертации
// Сумма должна быть положительным числом (> 0)
//
// Пример использования:
//
//	if err := ValidateAmount(amount); err != nil {
//	    return err
//	}
func ValidateAmount(amount float64) error {
	if math.IsNaN(amount) || math.IsInf(amount, 0) || amount <= 0 {
		return ErrInvalidAmount
	}
	return nil
}

// ValidateDate проверяет корректность даты для получения курса
// Дата не позже завтрашней: курс на завтра ЦБ устанавливает днём раньше.
// Календарная дата (год, месяц, день) в её собственной временной зоне
// сравнивается с сегодняшней локальной датой.
// Именно эта календарная дата уходит в запрос к ЦБ (buildURL), поэтому
// перевод в другую зону здесь недопустим: 25.10 00:00 UTC+14 в Москве ещё
// 24.10, но запрошен будет курс на 25.10
//
// Пример использования:
//
//	if err := ValidateDate(date); err != nil {
//	    return err
//	}
func ValidateDate(date time.Time) error {
	if civilDay(date).After(civilDay(timeNow()).AddDate(0, 0, 1)) {
		return ErrDateInFuture
	}
	return nil
}

// civilDay - календарная дата t (в её собственной зоне) как полночь UTC:
// такие значения сравниваются между собой без учёта зон
func civilDay(t time.Time) time.Time {
	y, m, d := t.Date()
	return time.Date(y, m, d, 0, 0, 0, 0, time.UTC)
}

// ratePending сообщает, что ЦБ ещё может установить курс на date, хотя
// ответ пришёл с более ранней датой. ЦБ ставит курс в рабочий день на
// следующий календарный день (в пятницу - на субботу, она действует до
// понедельника). Поэтому свой курс у завтрашней даты бывает, только если
// сегодня будний день; в субботу и воскресенье курс на завтра уже известен.
// Праздник в будний день отсюда не виден: тогда курс на завтра тоже считается
// ещё не установленным, и он появится в программе на следующий день
func ratePending(date time.Time) bool {
	now := timeNow()
	if !civilDay(date).After(civilDay(now)) {
		return false
	}
	wd := now.Weekday()
	return wd != time.Saturday && wd != time.Sunday
}

func normalizeDate(date time.Time) time.Time {
	return time.Date(date.Year(), date.Month(), date.Day(), 0, 0, 0, 0, date.Location())
}
