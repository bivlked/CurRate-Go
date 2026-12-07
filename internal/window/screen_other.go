//go:build !windows

package window

import "errors"

// WatchScreen: следить за мониторами окна умеем только в Windows
func WatchScreen(_ string, _ func()) error {
	return errors.ErrUnsupported
}

// KeepInWorkArea: на других системах окно не двигаем
func KeepInWorkArea(_ string) error {
	return errors.ErrUnsupported
}
