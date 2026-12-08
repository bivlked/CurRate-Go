//go:build windows

package window

import "golang.org/x/sys/windows/registry"

// personalizeKey - настройки темы пользователя (Параметры - Персонализация - Цвета)
const personalizeKey = `Software\Microsoft\Windows\CurrentVersion\Themes\Personalize`

// AppsUseDarkTheme сообщает, выбран ли в Windows тёмный режим приложений.
// Нужен только для цвета фона окна до загрузки страницы: сама страница
// следует теме через prefers-color-scheme. Нет ключа или значения
// (Windows Server, старые сборки) - светлая тема, как по умолчанию в Windows
func AppsUseDarkTheme() bool {
	k, err := registry.OpenKey(registry.CURRENT_USER, personalizeKey, registry.QUERY_VALUE)
	if err != nil {
		return false
	}
	defer k.Close()
	v, _, err := k.GetIntegerValue("AppsUseLightTheme")
	return err == nil && v == 0
}
