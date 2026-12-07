//go:build windows

package sysproxy

import (
	"errors"
	"fmt"
	"net/url"
	"unsafe"

	"golang.org/x/sys/windows"
)

var (
	winhttp                         = windows.NewLazySystemDLL("winhttp.dll")
	procGetIEProxyConfigForCurrUser = winhttp.NewProc("WinHttpGetIEProxyConfigForCurrentUser")
	procWinHTTPOpen                 = winhttp.NewProc("WinHttpOpen")
	procWinHTTPCloseHandle          = winhttp.NewProc("WinHttpCloseHandle")
	procWinHTTPSetTimeouts          = winhttp.NewProc("WinHttpSetTimeouts")
	procWinHTTPGetProxyForURL       = winhttp.NewProc("WinHttpGetProxyForUrl")

	kernel32       = windows.NewLazySystemDLL("kernel32.dll")
	procGlobalFree = kernel32.NewProc("GlobalFree")
)

const (
	winhttpAccessTypeNoProxy    = 1 // WINHTTP_ACCESS_TYPE_NO_PROXY
	winhttpAccessTypeNamedProxy = 3 // WINHTTP_ACCESS_TYPE_NAMED_PROXY

	winhttpAutoproxyAutoDetect = 0x00000001 // WINHTTP_AUTOPROXY_AUTO_DETECT
	winhttpAutoproxyConfigURL  = 0x00000002 // WINHTTP_AUTOPROXY_CONFIG_URL
	winhttpAutoDetectTypeDHCP  = 0x00000001 // WINHTTP_AUTO_DETECT_TYPE_DHCP
	winhttpAutoDetectTypeDNSA  = 0x00000002 // WINHTTP_AUTO_DETECT_TYPE_DNS_A

	// Таймауты сессии WinHTTP для загрузки сценария PAC, мс
	pacTimeoutMs = 3000
)

// WINHTTP_CURRENT_USER_IE_PROXY_CONFIG
type ieProxyConfig struct {
	AutoDetect    int32 // BOOL
	AutoConfigURL *uint16
	Proxy         *uint16
	ProxyBypass   *uint16
}

// WINHTTP_AUTOPROXY_OPTIONS
type autoProxyOptions struct {
	Flags           uint32
	AutoDetectFlags uint32
	AutoConfigURL   *uint16
	Reserved        uintptr
	Reserved2       uint32
	AutoLogon       int32 // BOOL fAutoLogonIfChallenged
}

// WINHTTP_PROXY_INFO
type proxyInfo struct {
	AccessType  uint32
	Proxy       *uint16
	ProxyBypass *uint16
}

// ieConfig - настройки прокси текущего пользователя
// («Параметры» -> «Сеть и Интернет» -> «Прокси»)
type ieConfig struct {
	AutoDetect bool   // «Определять параметры автоматически»
	PACURL     string // «Использовать сценарий настройки»
	Proxy      string // «Использовать прокси-сервер»
	Bypass     string // исключения
}

// systemProxy: прокси для target по настройкам Windows. Сначала сценарий
// (PAC или автоопределение), если он включён и ответил; иначе сервер,
// заданный вручную
func systemProxy(target *url.URL) (proxy, bypass string, err error) {
	cfg, err := readIEConfig()
	if err != nil {
		return "", "", err
	}
	if cfg.AutoDetect || cfg.PACURL != "" {
		p, b, err := proxyFromScript(target.String(), cfg.AutoDetect, cfg.PACURL)
		if err == nil {
			return p, b, nil
		}
		// Сценарий не нашёлся или не ответил (обычное дело для домашней
		// сети с включённым автоопределением): смотрим ручные настройки
	}
	return cfg.Proxy, cfg.Bypass, nil
}

func readIEConfig() (ieConfig, error) {
	if err := procGetIEProxyConfigForCurrUser.Find(); err != nil {
		return ieConfig{}, err
	}
	var c ieProxyConfig
	r, _, callErr := procGetIEProxyConfigForCurrUser.Call(uintptr(unsafe.Pointer(&c)))
	if r == 0 {
		return ieConfig{}, fmt.Errorf("WinHttpGetIEProxyConfigForCurrentUser: %w", callErr)
	}
	defer globalFree(c.AutoConfigURL)
	defer globalFree(c.Proxy)
	defer globalFree(c.ProxyBypass)
	return ieConfig{
		AutoDetect: c.AutoDetect != 0,
		PACURL:     windows.UTF16PtrToString(c.AutoConfigURL),
		Proxy:      windows.UTF16PtrToString(c.Proxy),
		Bypass:     windows.UTF16PtrToString(c.ProxyBypass),
	}, nil
}

// proxyFromScript выполняет сценарий PAC (по адресу pacURL или найденный
// автоопределением) для адреса target. Пустой proxy - напрямую
func proxyFromScript(target string, autoDetect bool, pacURL string) (proxy, bypass string, err error) {
	if err := procWinHTTPOpen.Find(); err != nil {
		return "", "", err
	}
	agent, _ := windows.UTF16PtrFromString("CurRate-Go") //nolint:errcheck // строка без нулей
	session, _, callErr := procWinHTTPOpen.Call(uintptr(unsafe.Pointer(agent)), winhttpAccessTypeNoProxy, 0, 0, 0)
	if session == 0 {
		return "", "", fmt.Errorf("WinHttpOpen: %w", callErr)
	}
	defer procWinHTTPCloseHandle.Call(session)                                                   //nolint:errcheck
	procWinHTTPSetTimeouts.Call(session, pacTimeoutMs, pacTimeoutMs, pacTimeoutMs, pacTimeoutMs) //nolint:errcheck

	opts := autoProxyOptions{AutoLogon: 1}
	if pacURL != "" {
		opts.Flags |= winhttpAutoproxyConfigURL
		if opts.AutoConfigURL, err = windows.UTF16PtrFromString(pacURL); err != nil {
			return "", "", err
		}
	}
	if autoDetect {
		opts.Flags |= winhttpAutoproxyAutoDetect
		opts.AutoDetectFlags = winhttpAutoDetectTypeDHCP | winhttpAutoDetectTypeDNSA
	}
	if opts.Flags == 0 {
		return "", "", errors.New("сценарий прокси не задан")
	}
	targetW, err := windows.UTF16PtrFromString(target)
	if err != nil {
		return "", "", err
	}

	var info proxyInfo
	r, _, callErr := procWinHTTPGetProxyForURL.Call(session, uintptr(unsafe.Pointer(targetW)),
		uintptr(unsafe.Pointer(&opts)), uintptr(unsafe.Pointer(&info)))
	if r == 0 {
		return "", "", fmt.Errorf("WinHttpGetProxyForUrl: %w", callErr)
	}
	defer globalFree(info.Proxy)
	defer globalFree(info.ProxyBypass)
	if info.AccessType != winhttpAccessTypeNamedProxy {
		return "", "", nil
	}
	return windows.UTF16PtrToString(info.Proxy), windows.UTF16PtrToString(info.ProxyBypass), nil
}

// globalFree освобождает строку, выделенную WinHTTP
func globalFree(p *uint16) {
	if p != nil {
		procGlobalFree.Call(uintptr(unsafe.Pointer(p))) //nolint:errcheck
	}
}
