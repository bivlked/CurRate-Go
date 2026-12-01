package telegram

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"
)

// Переменные для внедрения при сборке через ldflags
// Путь должен совпадать с module path из go.mod (lowercase!)
// Пример: go build -ldflags "-X github.com/bivlked/currate-go/internal/telegram.botToken=YOUR_TOKEN"
var (
	// botToken - токен Telegram бота (внедряется при сборке)
	botToken = ""
	// chatID - ID чата для уведомлений (внедряется при сборке)
	chatID = ""
)

const (
	// API URL
	telegramAPI = "https://api.telegram.org/bot"
)

// Client представляет клиент для работы с Telegram API
type Client struct {
	httpClient *http.Client
}

// NewClient создает новый клиент Telegram
func NewClient() *Client {
	return &Client{
		httpClient: &http.Client{
			Timeout: 10 * time.Second,
		},
	}
}

// sanitizeSendError убирает из ошибки HTTP-клиента данные, содержащие botToken.
// *url.Error включает полный URL запроса (с токеном) в свой текст, поэтому
// разворачиваем всю цепочку таких ошибок; на случай иных обёрток дополнительно
// маскируем токен в итоговом тексте
func sanitizeSendError(err error) error {
	var urlErr *url.Error
	for errors.As(err, &urlErr) && urlErr.Err != nil {
		err = urlErr.Err
	}
	if botToken != "" && strings.Contains(err.Error(), botToken) {
		return errors.New(redactToken(err.Error()))
	}
	return err
}

// redactToken маскирует botToken в произвольном тексте (например, в теле
// ответа прокси, который процитировал URL запроса)
func redactToken(s string) string {
	if botToken == "" {
		return s
	}
	return strings.ReplaceAll(s, botToken, "***")
}

// sendMessageRequest - структура запроса для отправки сообщения
type sendMessageRequest struct {
	ChatID    string `json:"chat_id"`
	Text      string `json:"text"`
	ParseMode string `json:"parse_mode,omitempty"`
}

// IsConfigured проверяет, настроена ли интеграция с Telegram
func IsConfigured() bool {
	return botToken != "" && chatID != ""
}

// SendStar отправляет уведомление о "звезде" в Telegram.
// ctx отменяет запрос, например при закрытии приложения
func (c *Client) SendStar(ctx context.Context, userID string, appVersion string) error {
	// Проверяем, настроена ли интеграция
	if !IsConfigured() {
		return fmt.Errorf("Telegram интеграция не настроена")
	}

	// Формируем текст сообщения
	timestamp := time.Now().Format("02.01.2006 15:04:05")
	text := fmt.Sprintf("⭐ *Новая звезда!*\n\n"+
		"📱 Приложение: Конвертер валют\n"+
		"📦 Версия: %s\n"+
		"👤 ID пользователя: `%s`\n"+
		"🕐 Время: %s",
		appVersion, userID, timestamp)

	// Создаем запрос
	reqBody := sendMessageRequest{
		ChatID:    chatID,
		Text:      text,
		ParseMode: "Markdown",
	}

	jsonData, err := json.Marshal(reqBody)
	if err != nil {
		return fmt.Errorf("ошибка сериализации: %w", err)
	}

	// Отправляем запрос
	apiURL := telegramAPI + botToken + "/sendMessage"
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, apiURL, bytes.NewReader(jsonData))
	if err != nil {
		return fmt.Errorf("ошибка запроса: %w", sanitizeSendError(err))
	}
	req.Header.Set("Content-Type", "application/json")
	resp, err := c.httpClient.Do(req)
	if err != nil {
		return fmt.Errorf("ошибка отправки: %w", sanitizeSendError(err))
	}
	defer resp.Body.Close()

	body, readErr := io.ReadAll(io.LimitReader(resp.Body, 4096))

	if resp.StatusCode != http.StatusOK {
		if readErr != nil || len(body) == 0 {
			return fmt.Errorf("Telegram API вернул статус %d", resp.StatusCode)
		}
		return fmt.Errorf("Telegram API вернул статус %d: %s", resp.StatusCode, redactToken(string(body)))
	}

	// 200 ещё не подтверждение: страница прокси или авторизации тоже отвечает 200.
	// Telegram подтверждает отправку полем ok=true
	var apiResp struct {
		OK bool `json:"ok"`
	}
	if readErr != nil || json.Unmarshal(body, &apiResp) != nil || !apiResp.OK {
		return errors.New("Telegram API не подтвердил отправку")
	}

	return nil
}
