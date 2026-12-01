package app

import (
	"context"
	"errors"
	"testing"
)

// stubStar подменяет зависимости SendStar и возвращает их на место после теста.
// Тесты пакета не используют t.Parallel, поэтому подмена глобальных переменных безопасна.
func stubStar(t *testing.T, configured bool, userID func() (string, error), send func(context.Context, string, string) error) {
	t.Helper()
	oldConfigured, oldUserID, oldSend := starConfigured, starUserID, starSend
	t.Cleanup(func() { starConfigured, starUserID, starSend = oldConfigured, oldUserID, oldSend })

	starConfigured = func() bool { return configured }
	starUserID = userID
	starSend = send
}

func TestApp_SendStar_Success(t *testing.T) {
	var gotUser, gotVersion string
	var gotCtx context.Context
	stubStar(t, true,
		func() (string, error) { return "user-1", nil },
		func(ctx context.Context, userID, appVersion string) error {
			gotCtx, gotUser, gotVersion = ctx, userID, appVersion
			return nil
		})

	app := NewApp(createTestConverter(nil, nil, 0, false))
	res := app.SendStar()

	if !res.Success || res.Error != "" {
		t.Fatalf("SendStar() = %+v, want success", res)
	}
	if gotUser != "user-1" || gotVersion != AppVersion {
		t.Errorf("отправлено userID=%q version=%q, want user-1 и %q", gotUser, gotVersion, AppVersion)
	}
	if gotCtx == nil {
		t.Error("контекст не передан: без Startup должен использоваться context.Background()")
	}
}

func TestApp_SendStar_UserIDError(t *testing.T) {
	sent := false
	stubStar(t, true,
		func() (string, error) { return "", errors.New("нет доступа к %APPDATA%") },
		func(context.Context, string, string) error { sent = true; return nil })

	res := NewApp(createTestConverter(nil, nil, 0, false)).SendStar()

	if res.Success {
		t.Fatal("SendStar() Success = true при ошибке ID")
	}
	if res.Error != "Не удалось получить ID пользователя." {
		t.Errorf("Error = %q", res.Error)
	}
	if sent {
		t.Error("отправка не должна выполняться без ID")
	}
}

func TestApp_SendStar_SendError(t *testing.T) {
	stubStar(t, true,
		func() (string, error) { return "user-1", nil },
		func(context.Context, string, string) error { return errors.New("dial tcp: timeout") })

	res := NewApp(createTestConverter(nil, nil, 0, false)).SendStar()

	if res.Success {
		t.Fatal("SendStar() Success = true при ошибке сети")
	}
	if res.Error != "Не удалось отправить звезду. Проверьте подключение к интернету." {
		t.Errorf("Error = %q", res.Error)
	}
}

func TestApp_SendStar_NotConfiguredSkipsEverything(t *testing.T) {
	called := false
	stubStar(t, false,
		func() (string, error) { called = true; return "user-1", nil },
		func(context.Context, string, string) error { called = true; return nil })

	res := NewApp(createTestConverter(nil, nil, 0, false)).SendStar()

	if res.Success || res.Error != "Функция доступна только в release-версии приложения." {
		t.Errorf("SendStar() = %+v", res)
	}
	if called {
		t.Error("без токенов не должно быть ни чтения ID, ни отправки")
	}
}
