package app

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/bivlked/currate-go/internal/converter"
	"github.com/bivlked/currate-go/internal/models"
	"github.com/bivlked/currate-go/internal/parser"
	"github.com/bivlked/currate-go/internal/telegram"
)

// AppVersion - версия приложения
const AppVersion = "2.5.0"

// App - основной backend для GUI приложения
// Предоставляет методы для взаимодействия с frontend через Wails bindings
type App struct {
	ctx       context.Context
	converter *converter.Converter
}

// NewApp создает новый экземпляр App
func NewApp(conv *converter.Converter) *App {
	if conv == nil {
		panic("NewApp: converter must not be nil")
	}
	return &App{
		converter: conv,
	}
}

// Startup вызывается при запуске приложения (из OnStartup в main_gui.go)
// Метод публичный, поэтому Wails биндит его и во frontend - guard ниже
// не даёт повторному вызову из JS затереть рабочий контекст
func (a *App) Startup(ctx context.Context) {
	if a.ctx != nil {
		return
	}
	a.ctx = ctx
}

// ConvertRequest - запрос на конвертацию из JavaScript
type ConvertRequest struct {
	Amount   float64 `json:"amount"`   // Сумма для конвертации
	Currency string  `json:"currency"` // "USD", "EUR", "CNY" или "RUB"
	Date     string  `json:"date"`     // "DD.MM.YYYY"
	RefDate  string  `json:"refDate"`  // Референсная дата "DD.MM.YYYY" (необязательно)
}

// ConvertResponse - ответ на конвертацию для JavaScript
type ConvertResponse struct {
	Success bool   `json:"success"` // Успешность операции
	Result  string `json:"result"`  // Отформатированный результат (совместимость)
	Error   string `json:"error"`   // Сообщение об ошибке (если success=false)

	// Дополнительные поля для более богатого UI
	SourceAmount    float64 `json:"sourceAmount"`
	TargetAmountRUB float64 `json:"targetAmountRUB"`
	Rate            float64 `json:"rate"`
	Currency        string  `json:"currency"`
	CurrencySymbol  string  `json:"currencySymbol"`
	RequestedDate   string  `json:"requestedDate"`
	ActualDate      string  `json:"actualDate"`

	// Сравнение с референсной датой. RefRequestedDate заполняется при непустом RefDate,
	// остальные поля - если курс на неё получен (HasReference). Ошибка референса
	// не отменяет основную конвертацию: она уходит в RefError
	HasReference     bool    `json:"hasReference"`
	RefRate          float64 `json:"refRate"`
	RefAmountRUB     float64 `json:"refAmountRUB"`
	RefDiffRUB       float64 `json:"refDiffRUB"` // TargetAmountRUB - RefAmountRUB, точно до копейки
	RefRequestedDate string  `json:"refRequestedDate"`
	RefActualDate    string  `json:"refActualDate"`
	RefError         string  `json:"refError"`
}

// RateResponse - ответ для получения курса (live preview)
type RateResponse struct {
	Success    bool    `json:"success"`    // Успешность операции
	Rate       float64 `json:"rate"`       // Курс валюты (если success=true)
	ActualDate string  `json:"actualDate"` // Фактическая дата курса "DD.MM.YYYY" (на выходные - дата последнего установленного курса)
	Error      string  `json:"error"`      // Сообщение об ошибке (если success=false)
}

// Convert конвертирует валюту
// Вызывается из JavaScript для выполнения конвертации
func (a *App) Convert(req ConvertRequest) ConvertResponse {
	if a.ctx == nil {
		return ConvertResponse{
			Success: false,
			Error:   "Приложение не инициализировано",
		}
	}

	// Парсим валюту
	currency, err := models.ParseCurrency(req.Currency)
	if err != nil {
		return ConvertResponse{
			Success: false,
			Error:   fmt.Sprintf("Неподдерживаемая валюта: %s", req.Currency),
		}
	}

	// Парсим дату (формат DD.MM.YYYY)
	date, err := parseDate(req.Date)
	if err != nil {
		return ConvertResponse{
			Success: false,
			Error:   fmt.Sprintf("Неверный формат даты: %s. Используйте формат ДД.ММ.ГГГГ", req.Date),
		}
	}

	// Выполняем конвертацию
	result, err := a.converter.Convert(a.ctx, req.Amount, currency, date)
	if err != nil {
		// Преобразуем ошибку в понятное сообщение на русском
		return ConvertResponse{
			Success: false,
			Error:   translateError(err),
		}
	}

	resp := ConvertResponse{
		Success:         true,
		Result:          result.FormattedStr,
		SourceAmount:    result.SourceAmount,
		TargetAmountRUB: result.TargetAmount,
		Rate:            result.Rate,
		Currency:        string(result.SourceCurrency),
		CurrencySymbol:  result.SourceCurrency.Symbol(),
		RequestedDate:   req.Date,
		ActualDate:      result.Date.Format("02.01.2006"),
	}
	if req.RefDate != "" {
		a.fillReference(&resp, req, currency)
	}
	return resp
}

// fillReference считает ту же сумму по курсу на референсную дату.
// Сбой референса (неверная дата, нет курса, сеть) не отменяет основной
// результат, а уходит в RefError
func (a *App) fillReference(resp *ConvertResponse, req ConvertRequest, currency models.Currency) {
	resp.RefRequestedDate = req.RefDate

	refDate, err := parseDate(req.RefDate)
	if err != nil {
		resp.RefError = fmt.Sprintf("Неверный формат референсной даты: %s", req.RefDate)
		return
	}

	refResult, err := a.converter.Convert(a.ctx, req.Amount, currency, refDate)
	if err != nil {
		resp.RefError = translateError(err)
		return
	}

	resp.HasReference = true
	resp.RefRate = refResult.Rate
	resp.RefAmountRUB = refResult.TargetAmount
	resp.RefDiffRUB = converter.SubtractKopecks(resp.TargetAmountRUB, refResult.TargetAmount)
	resp.RefActualDate = refResult.Date.Format("02.01.2006")
}

// GetRate получает курс валюты на указанную дату (для live preview)
// Вызывается из JavaScript при изменении даты для автоматического отображения курса
func (a *App) GetRate(currencyStr string, dateStr string) RateResponse {
	if a.ctx == nil {
		return RateResponse{
			Success: false,
			Error:   "Приложение не инициализировано",
		}
	}

	// Парсим валюту
	currency, err := models.ParseCurrency(currencyStr)
	if err != nil {
		return RateResponse{
			Success: false,
			Error:   fmt.Sprintf("Неподдерживаемая валюта: %s", currencyStr),
		}
	}

	// Парсим дату
	date, err := parseDate(dateStr)
	if err != nil {
		return RateResponse{
			Success: false,
			Error:   fmt.Sprintf("Неверный формат даты: %s. Используйте формат ДД.ММ.ГГГГ", dateStr),
		}
	}

	// Используем оптимизированный метод GetRate для получения курса без форматирования
	// Для RUB он сам вернёт 1.0, но после той же проверки даты, что и Convert
	rate, actualDate, err := a.converter.GetRate(a.ctx, currency, date)
	if err != nil {
		return RateResponse{
			Success: false,
			Error:   translateError(err),
		}
	}

	return RateResponse{
		Success:    true,
		Rate:       rate,
		ActualDate: actualDate.Format("02.01.2006"),
	}
}

// parseDate парсит дату из формата "DD.MM.YYYY"
// Использует time.ParseInLocation для сохранения локальной календарной даты
// Это предотвращает сдвиг дня для пользователей в отрицательных временных зонах
func parseDate(dateStr string) (time.Time, error) {
	layout := "02.01.2006"
	// Парсим дату в локальной временной зоне для сохранения календарной даты
	date, err := time.ParseInLocation(layout, dateStr, time.Local)
	if err != nil {
		return time.Time{}, fmt.Errorf("неверный формат даты: %w", err)
	}
	return date, nil
}

// translateError преобразует ошибку в понятное сообщение на русском языке
// Использует errors.Is для распознавания базовых ошибок, даже если они обёрнуты
func translateError(err error) string {
	if err == nil {
		return ""
	}

	// Проверяем базовые ошибки через errors.Is (работает с обёрнутыми ошибками)
	switch {
	case errors.Is(err, converter.ErrNilRateProvider):
		return "Ошибка конфигурации: источник курсов не настроен"
	case errors.Is(err, converter.ErrInvalidAmount):
		return "Сумма должна быть положительным числом"
	case errors.Is(err, converter.ErrAmountTooSmall):
		return "Сумма должна быть не меньше 0,01"
	case errors.Is(err, converter.ErrAmountTooLarge):
		return "Сумма слишком велика"
	case errors.Is(err, converter.ErrDateInFuture):
		return "Дата не может быть позже завтрашней"
	case errors.Is(err, converter.ErrRatePending):
		return "ЦБ РФ ещё не установил курс на завтра. Обычно он появляется во второй половине рабочего дня"
	case errors.Is(err, models.ErrUnsupportedCurrency):
		return "Неподдерживаемая валюта. Поддерживаются только USD, EUR, CNY и RUB"
	case errors.Is(err, converter.ErrRateNotFound):
		return "ЦБ РФ не публиковал курс этой валюты на выбранную дату"
	case errors.Is(err, parser.ErrNoXMLRates):
		return "ЦБ РФ не публиковал курсы на выбранную дату"
	case errors.Is(err, parser.ErrInvalidXML), errors.Is(err, parser.ErrInvalidXMLDate), errors.Is(err, parser.ErrInvalidXMLRate):
		return "ЦБ РФ вернул некорректный ответ. Попробуйте позже."
	case errors.Is(err, converter.ErrFetchRates):
		return "Не удалось получить курсы ЦБ РФ. Проверьте подключение к интернету."
	default:
		// Технический текст (часто на английском) пользователю не показываем
		return "Произошла ошибка при выполнении операции. Попробуйте еще раз."
	}
}

// SendStarResponse - ответ на отправку звезды
type SendStarResponse struct {
	Success bool   `json:"success"`
	Error   string `json:"error"`
}

// Зависимости SendStar вынесены в переменные, чтобы тесты подменяли их
// без настоящих токенов, файла в %APPDATA% и запросов в Telegram
var (
	starConfigured = telegram.IsConfigured
	starUserID     = telegram.GetOrCreateUserID
	starSend       = func(ctx context.Context, userID, appVersion string) error {
		return telegram.NewClient().SendStar(ctx, userID, appVersion)
	}
)

// SendStar отправляет звезду в Telegram бот автора
func (a *App) SendStar() SendStarResponse {
	// Проверяем наличие Telegram-токенов (внедряются через ldflags при release-сборке)
	if !starConfigured() {
		return SendStarResponse{
			Success: false,
			Error:   "Функция доступна только в release-версии приложения.",
		}
	}

	// Получаем или создаем уникальный ID пользователя
	userID, err := starUserID()
	if err != nil {
		return SendStarResponse{
			Success: false,
			Error:   "Не удалось получить ID пользователя.",
		}
	}

	// Отправляем уведомление
	ctx := a.ctx
	if ctx == nil {
		ctx = context.Background()
	}
	err = starSend(ctx, userID, AppVersion)
	if err != nil {
		return SendStarResponse{
			Success: false,
			Error:   "Не удалось отправить звезду. Проверьте подключение к интернету.",
		}
	}

	return SendStarResponse{
		Success: true,
	}
}
