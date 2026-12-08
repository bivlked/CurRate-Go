//go:build !windows

package window

// AppsUseDarkTheme на других системах всегда false: окно стартует светлым
func AppsUseDarkTheme() bool {
	return false
}
