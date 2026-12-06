//go:build !windows

package window

import "errors"

// AddAboutMenuItem: системное меню окна есть только в Windows
func AddAboutMenuItem(_, _ string, _ func()) error {
	return errors.ErrUnsupported
}
