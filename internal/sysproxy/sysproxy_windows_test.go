//go:build windows

package sysproxy

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"
)

// Настройки прокси пользователя читаются без ошибки (какими бы они ни были)
func TestReadIEConfig(t *testing.T) {
	if _, err := readIEConfig(); err != nil {
		t.Fatalf("readIEConfig: %v", err)
	}
}

// Настоящий WinHTTP выполняет сценарий PAC с локального сервера:
// так проверяется вызов WinHttpGetProxyForUrl и разбор ответа,
// не трогая настройки прокси Windows
func TestProxyFromScript_LocalPAC(t *testing.T) {
	const pac = `function FindProxyForURL(url, host) {
	if (dnsDomainIs(host, ".cbr.ru")) return "PROXY 127.0.0.1:3128; DIRECT";
	return "DIRECT";
}`
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/x-ns-proxy-autoconfig")
		fmt.Fprint(w, pac)
	}))
	defer srv.Close()

	p, _, err := proxyFromScript("https://www.cbr.ru/scripts/XML_daily.asp", false, srv.URL+"/proxy.pac")
	if err != nil {
		t.Fatalf("proxyFromScript: %v", err)
	}
	if got := chooseProxy(p, "https"); got != "127.0.0.1:3128" {
		t.Errorf("прокси для www.cbr.ru = %q (строка WinHTTP %q), ожидался 127.0.0.1:3128", got, p)
	}

	p, _, err = proxyFromScript("https://api.telegram.org/", false, srv.URL+"/proxy.pac")
	if err != nil {
		t.Fatalf("proxyFromScript: %v", err)
	}
	if p != "" {
		t.Errorf("для api.telegram.org сценарий велел напрямую, а WinHTTP вернул %q", p)
	}
}
