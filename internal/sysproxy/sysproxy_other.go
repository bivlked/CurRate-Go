//go:build !windows

package sysproxy

import (
	"errors"
	"net/url"
)

// systemProxy: системные настройки прокси читаем только в Windows
func systemProxy(_ *url.URL) (string, string, error) {
	return "", "", errors.ErrUnsupported
}
