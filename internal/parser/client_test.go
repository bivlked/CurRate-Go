package parser

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func TestFetchXML(t *testing.T) {
	ctx := context.Background()

	t.Run("Успешный HTTP запрос", func(t *testing.T) {
		// Создаем мок сервер
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			// Проверяем User-Agent
			userAgent := r.Header.Get("User-Agent")
			if !strings.Contains(userAgent, "CurRate-Go") {
				t.Errorf("Ожидался User-Agent 'CurRate-Go', получен: %s", userAgent)
			}

			w.WriteHeader(http.StatusOK)
			w.Write([]byte("<html><body>Test</body></html>"))
		}))
		defer server.Close()

		body, err := fetchXML(ctx, server.URL)
		if err != nil {
			t.Fatalf("Неожиданная ошибка: %v", err)
		}
		defer body.Close()

		content, err := io.ReadAll(body)
		if err != nil {
			t.Fatalf("Ошибка чтения body: %v", err)
		}

		expected := "<html><body>Test</body></html>"
		if string(content) != expected {
			t.Errorf("Контент: ожидалось %s, получено %s", expected, string(content))
		}
	})

	t.Run("Сервер возвращает 404 (без retry)", func(t *testing.T) {
		attemptCount := 0
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			attemptCount++
			w.WriteHeader(http.StatusNotFound)
		}))
		defer server.Close()

		body, err := fetchXML(ctx, server.URL)
		if err == nil {
			body.Close()
			t.Fatal("Ожидалась ошибка для статуса 404")
		}

		// 4xx ошибки не ретраятся - должна быть ровно 1 попытка
		if attemptCount != 1 {
			t.Errorf("Ожидалась 1 попытка (без retry для 4xx), выполнено: %d", attemptCount)
		}

		// 4xx оборачивается в ErrInvalidStatus (не ErrMaxRetries)
		if !errors.Is(err, ErrInvalidStatus) {
			t.Errorf("Ожидалась ошибка ErrInvalidStatus, получена: %v", err)
		}

		// 4xx НЕ должна содержать ErrMaxRetries - retry не выполнялся
		if errors.Is(err, ErrMaxRetries) {
			t.Errorf("Ошибка 4xx не должна содержать ErrMaxRetries, получена: %v", err)
		}

		// Проверяем, что в сообщении есть упоминание статуса
		errMsg := err.Error()
		if !strings.Contains(errMsg, "404") {
			t.Errorf("Ожидалось упоминание статуса 404 в ошибке: %s", errMsg)
		}
	})

	t.Run("Сервер возвращает 500 (с retry)", func(t *testing.T) {
		originalSleep := sleepWithContext
		sleepWithContext = func(context.Context, time.Duration) error { return nil }
		t.Cleanup(func() {
			sleepWithContext = originalSleep
		})

		attemptCount := 0
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			attemptCount++
			w.WriteHeader(http.StatusInternalServerError)
		}))
		defer server.Close()

		body, err := fetchXML(ctx, server.URL)
		if err == nil {
			body.Close()
			t.Fatal("Ожидалась ошибка для статуса 500")
		}

		// 5xx ошибки ретраятся - должно быть MaxRetries попыток
		if attemptCount != MaxRetries {
			t.Errorf("Ожидалось %d попыток (retry для 5xx), выполнено: %d", MaxRetries, attemptCount)
		}

		// 5xx после всех retry оборачивается в ErrMaxRetries
		if !errors.Is(err, ErrMaxRetries) {
			t.Errorf("Ожидалась ошибка ErrMaxRetries, получена: %v", err)
		}
	})

	t.Run("Сервер недоступен (retry logic)", func(t *testing.T) {
		originalSleep := sleepWithContext
		sleepWithContext = func(context.Context, time.Duration) error { return nil }
		t.Cleanup(func() {
			sleepWithContext = originalSleep
		})

		// Настоящий отказ в соединении: порт, который только что освободили.
		// Раньше здесь был порт 99999, а это ошибка разбора адреса, не сети
		l, err := net.Listen("tcp", "127.0.0.1:0")
		if err != nil {
			t.Fatalf("net.Listen: %v", err)
		}
		addr := l.Addr().String()
		l.Close()

		body, err := fetchXML(ctx, "http://"+addr)
		if err == nil {
			body.Close()
			t.Fatal("Ожидалась ошибка для недоступного сервера")
		}

		if !errors.Is(err, ErrMaxRetries) {
			t.Errorf("Ожидалась ошибка ErrMaxRetries, получена: %v", err)
		}
	})

	t.Run("Сервер восстанавливается после нескольких попыток", func(t *testing.T) {
		originalSleep := sleepWithContext
		sleepWithContext = func(context.Context, time.Duration) error { return nil }
		t.Cleanup(func() {
			sleepWithContext = originalSleep
		})

		attemptCount := 0
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			attemptCount++
			if attemptCount < 3 {
				// Первые 2 попытки - ошибка
				w.WriteHeader(http.StatusInternalServerError)
				return
			}
			// 3я попытка - успех
			w.WriteHeader(http.StatusOK)
			w.Write([]byte("Success after retry"))
		}))
		defer server.Close()

		body, err := fetchXML(ctx, server.URL)
		if err != nil {
			t.Fatalf("Неожиданная ошибка: %v", err)
		}
		defer body.Close()

		if attemptCount != 3 {
			t.Errorf("Ожидалось 3 попытки, выполнено: %d", attemptCount)
		}
	})

	t.Run("Контекст отменен во время retry backoff", func(t *testing.T) {
		originalSleep := sleepWithContext
		sleepWithContext = func(ctx context.Context, d time.Duration) error {
			// Симулируем отмену контекста во время backoff
			return context.Canceled
		}
		t.Cleanup(func() {
			sleepWithContext = originalSleep
		})

		attemptCount := 0
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			attemptCount++
			w.WriteHeader(http.StatusInternalServerError)
		}))
		defer server.Close()

		body, err := fetchXML(ctx, server.URL)
		if err == nil {
			body.Close()
			t.Fatal("Ожидалась ошибка при отмене контекста")
		}

		// Должна быть 1 попытка (после первой ошибки backoff отменяется контекстом)
		if attemptCount != 1 {
			t.Errorf("Ожидалась 1 попытка, выполнено: %d", attemptCount)
		}

		// Ошибка должна быть context.Canceled
		if !errors.Is(err, context.Canceled) {
			t.Errorf("Ожидалась ошибка context.Canceled, получена: %v", err)
		}
	})
}

func TestDoRequest(t *testing.T) {
	ctx := context.Background()

	t.Run("Успешный запрос", func(t *testing.T) {
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.WriteHeader(http.StatusOK)
			w.Write([]byte("OK"))
		}))
		defer server.Close()

		client := newHTTPClient()
		resp, err := doRequest(ctx, client, server.URL)
		if err != nil {
			t.Fatalf("Неожиданная ошибка: %v", err)
		}
		defer resp.Body.Close()

		if resp.StatusCode != http.StatusOK {
			t.Errorf("Статус код: ожидалось %d, получено %d", http.StatusOK, resp.StatusCode)
		}
	})

	t.Run("Невалидный URL", func(t *testing.T) {
		client := newHTTPClient()
		resp, err := doRequest(ctx, client, "://invalid-url")
		if err == nil {
			resp.Body.Close()
			t.Fatal("Ожидалась ошибка для невалидного URL")
		}
	})

	t.Run("User-Agent установлен", func(t *testing.T) {
		var receivedUserAgent string
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			receivedUserAgent = r.Header.Get("User-Agent")
			w.WriteHeader(http.StatusOK)
		}))
		defer server.Close()

		client := newHTTPClient()
		resp, err := doRequest(ctx, client, server.URL)
		if err != nil {
			t.Fatalf("Неожиданная ошибка: %v", err)
		}
		defer resp.Body.Close()

		if receivedUserAgent != UserAgent {
			t.Errorf("User-Agent: ожидалось %s, получено %s", UserAgent, receivedUserAgent)
		}
	})
}

func TestNewHTTPClient(t *testing.T) {
	client := newHTTPClient()

	if client == nil {
		t.Fatal("Клиент не должен быть nil")
	}

	if client.Timeout != DefaultTimeout {
		t.Errorf("Timeout: ожидалось %v, получено %v", DefaultTimeout, client.Timeout)
	}

	if client.CheckRedirect == nil {
		t.Error("CheckRedirect не должен быть nil")
	}
}

func TestBuildURL(t *testing.T) {
	baseDate := testPastDateUTC()
	tests := []struct {
		name     string
		date     time.Time
		expected string
	}{
		{
			name:     "Базовая дата",
			date:     baseDate,
			expected: fmt.Sprintf("https://www.cbr.ru/scripts/XML_daily.asp?date_req=%s", baseDate.Format("02/01/2006")),
		},
		{
			name:     "Дата на 30 дней ранее",
			date:     baseDate.AddDate(0, 0, -30),
			expected: fmt.Sprintf("https://www.cbr.ru/scripts/XML_daily.asp?date_req=%s", baseDate.AddDate(0, 0, -30).Format("02/01/2006")),
		},
		{
			name:     "Дата на 60 дней ранее",
			date:     baseDate.AddDate(0, 0, -60),
			expected: fmt.Sprintf("https://www.cbr.ru/scripts/XML_daily.asp?date_req=%s", baseDate.AddDate(0, 0, -60).Format("02/01/2006")),
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got := buildURL(tt.date)
			if got != tt.expected {
				t.Errorf("URL: ожидалось %s, получено %s", tt.expected, got)
			}
		})
	}
}

// Тест redirect логики
func TestHTTPClientRedirects(t *testing.T) {
	ctx := context.Background()

	t.Run("Автоматическая обработка редиректов", func(t *testing.T) {
		requestCount := 0
		server := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			requestCount++
			switch r.URL.Path {
			case "/":
				// Первый запрос - редирект
				http.Redirect(w, r, "/final", http.StatusFound)
			case "/final":
				// Финальный запрос после редиректа
				w.WriteHeader(http.StatusOK)
				_, _ = w.Write([]byte("OK"))
			}
		}))
		defer server.Close()

		client := newHTTPClient()
		client.Transport = server.Client().Transport // доверие к тестовому сертификату
		resp, err := doRequest(ctx, client, server.URL)
		if err != nil {
			t.Fatalf("Не ожидалась ошибка для редиректа: %v", err)
		}
		defer resp.Body.Close()

		if resp.StatusCode != http.StatusOK {
			t.Errorf("Ожидался статус 200, получен %d", resp.StatusCode)
		}

		// Должно быть 2 запроса: начальный и после редиректа
		if requestCount != 2 {
			t.Errorf("Ожидалось 2 запроса (начальный + редирект), получено %d", requestCount)
		}
	})

	t.Run("Too many redirects (10+)", func(t *testing.T) {
		client := newHTTPClient()

		// Создаем запрос, который будет иметь 10+ редиректов
		// Для этого используем мок, который симулирует 10 редиректов
		req, _ := http.NewRequest("GET", "http://example.com", nil)
		via := make([]*http.Request, 10)
		for i := 0; i < 10; i++ {
			via[i], _ = http.NewRequest("GET", "http://example.com", nil)
		}

		err := client.CheckRedirect(req, via)
		if err == nil {
			t.Fatal("Ожидалась ошибка 'too many redirects' для 10+ редиректов")
		}

		if err.Error() != "too many redirects" {
			t.Errorf("Ожидалась ошибка 'too many redirects', получена: %v", err)
		}
	})

	t.Run("Less than 10 redirects (разрешает автоматическую обработку)", func(t *testing.T) {
		client := newHTTPClient()

		// Создаем запрос с менее чем 10 редиректами
		req, _ := http.NewRequest("GET", "https://example.com", nil)
		via := make([]*http.Request, 5)
		for i := 0; i < 5; i++ {
			via[i], _ = http.NewRequest("GET", "https://example.com", nil)
		}

		err := client.CheckRedirect(req, via)
		// Теперь возвращаем nil для автоматической обработки редиректа
		if err != nil {
			t.Errorf("Ожидался nil для <10 редиректов (автоматическая обработка), получена ошибка: %v", err)
		}
	})

	t.Run("Редирект с HTTPS на HTTP запрещён", func(t *testing.T) {
		plain := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			t.Error("запрос не должен дойти до HTTP-сервера")
		}))
		defer plain.Close()

		tlsServer := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			http.Redirect(w, r, plain.URL, http.StatusFound)
		}))
		defer tlsServer.Close()

		client := newHTTPClient()
		client.Transport = tlsServer.Client().Transport
		resp, err := doRequest(ctx, client, tlsServer.URL)
		if err == nil {
			resp.Body.Close()
			t.Fatal("Ожидалась ошибка для редиректа на HTTP")
		}
		if !strings.Contains(err.Error(), "non-HTTPS") {
			t.Errorf("Ожидалась ошибка про non-HTTPS, получена: %v", err)
		}
	})
}

// Бенчмарк для doRequest
func BenchmarkDoRequest(b *testing.B) {
	ctx := context.Background()
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusOK)
		w.Write([]byte("OK"))
	}))
	defer server.Close()

	client := newHTTPClient()

	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		resp, err := doRequest(ctx, client, server.URL)
		if err != nil {
			b.Fatal(err)
		}
		io.ReadAll(resp.Body)
		resp.Body.Close()
	}
}

// Настоящий sleeper (не подмена): отменённый контекст прерывает ожидание
// backoff сразу, без ожидания полной задержки
func TestDefaultSleepWithContext(t *testing.T) {
	t.Run("Отмена контекста", func(t *testing.T) {
		ctx, cancel := context.WithCancel(context.Background())
		cancel()

		start := time.Now()
		err := defaultSleepWithContext(ctx, time.Hour)
		if !errors.Is(err, context.Canceled) {
			t.Fatalf("defaultSleepWithContext() error = %v, want context.Canceled", err)
		}
		if elapsed := time.Since(start); elapsed > time.Second {
			t.Errorf("ожидание не прервано: %v", elapsed)
		}
	})

	t.Run("Задержка истекла", func(t *testing.T) {
		if err := defaultSleepWithContext(context.Background(), time.Millisecond); err != nil {
			t.Fatalf("defaultSleepWithContext() error = %v, want nil", err)
		}
	})
}

// Обрыв соединения посреди тела ответа - такой же временный сбой, как ошибка
// соединения: запрос повторяется, а не падает на разборе XML
func TestFetchXML_RetriesWhenBodyIsCutOff(t *testing.T) {
	originalSleep := sleepWithContext
	sleepWithContext = func(context.Context, time.Duration) error { return nil }
	t.Cleanup(func() { sleepWithContext = originalSleep })

	const full = "<ValCurs>ok</ValCurs>"
	hits := 0
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hits++
		if hits == 1 {
			// обещаем больше, чем отдаём, и рвём соединение
			w.Header().Set("Content-Length", "1000")
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write([]byte("<ValCurs>"))
			if f, ok := w.(http.Flusher); ok {
				f.Flush()
			}
			conn, _, err := w.(http.Hijacker).Hijack()
			if err == nil {
				conn.Close()
			}
			return
		}
		_, _ = w.Write([]byte(full))
	}))
	defer server.Close()

	body, err := fetchXML(context.Background(), server.URL)
	if err != nil {
		t.Fatalf("fetchXML() error = %v, want nil after retry", err)
	}
	defer body.Close()
	data, err := io.ReadAll(body)
	if err != nil {
		t.Fatalf("read body: %v", err)
	}
	if string(data) != full {
		t.Errorf("body = %q, want %q", data, full)
	}
	if hits != 2 {
		t.Errorf("hits = %d, want 2", hits)
	}
}
