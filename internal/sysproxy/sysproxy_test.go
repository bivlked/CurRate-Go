package sysproxy

import (
	"errors"
	"net/http"
	"net/url"
	"sync/atomic"
	"testing"
	"time"
)

func TestChooseProxy(t *testing.T) {
	tests := []struct {
		name, list, scheme, want string
	}{
		{"один сервер на все схемы", "proxy.corp:3128", "https", "proxy.corp:3128"},
		{"свой сервер для https", "http=p1:80;https=p2:443", "https", "p2:443"},
		{"свой сервер для http", "http=p1:80;https=p2:443", "http", "p1:80"},
		{"для схемы сервера нет", "http=p1:80;ftp=p3:21", "https", ""},
		{"список из PAC через «;»: первый", "p1:8080;p2:8080", "https", "p1:8080"},
		{"список через пробел", "p1:8080 p2:8080", "https", "p1:8080"},
		{"DIRECT первым - напрямую", "DIRECT", "https", ""},
		{"DIRECT после прокси не мешает", "p1:8080;DIRECT", "https", "p1:8080"},
		{"пусто", "", "https", ""},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got := chooseProxy(tt.list, tt.scheme); got != tt.want {
				t.Errorf("chooseProxy(%q, %q) = %q, want %q", tt.list, tt.scheme, got, tt.want)
			}
		})
	}
}

func TestParseProxyURL(t *testing.T) {
	tests := []struct{ in, want string }{
		{"proxy.corp:3128", "http://proxy.corp:3128"},
		{"http://proxy.corp:3128", "http://proxy.corp:3128"},
		{"socks5://127.0.0.1:1080", "socks5://127.0.0.1:1080"},
		{"", ""},
		{"http://", ""},
	}
	for _, tt := range tests {
		got := parseProxyURL(tt.in)
		s := ""
		if got != nil {
			s = got.String()
		}
		if s != tt.want {
			t.Errorf("parseProxyURL(%q) = %q, want %q", tt.in, s, tt.want)
		}
	}
}

func TestBypassed(t *testing.T) {
	tests := []struct {
		name, host, list string
		want             bool
	}{
		{"точное имя", "www.cbr.ru", "www.cbr.ru", true},
		{"маска домена", "www.cbr.ru", "*.cbr.ru", true},
		{"маска не того домена", "www.cbr.ru", "*.corp.local", false},
		{"регистр не важен", "WWW.CBR.RU", "*.Cbr.Ru", true},
		{"маска адресов", "10.1.2.3", "10.*;192.168.*", true},
		{"<local>: имя без точки", "intranet", "<local>", true},
		{"<local>: имя с точкой", "www.cbr.ru", "<local>", false},
		{"исключение со схемой и портом", "api.telegram.org", "https://*.telegram.org:443", true},
		{"маска в середине", "a.mid.b", "a.*.b", true},
		{"пустой список", "www.cbr.ru", "", false},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got := bypassed(tt.host, tt.list); got != tt.want {
				t.Errorf("bypassed(%q, %q) = %v, want %v", tt.host, tt.list, got, tt.want)
			}
		})
	}
}

func mustURL(t *testing.T, s string) *url.URL {
	t.Helper()
	u, err := url.Parse(s)
	if err != nil {
		t.Fatal(err)
	}
	return u
}

func TestResolver_CachesPerURL(t *testing.T) {
	var calls atomic.Int32
	now := time.Date(2026, 12, 7, 12, 0, 0, 0, time.UTC)
	r := &resolver{
		lookup: func(*url.URL) (string, string, error) {
			calls.Add(1)
			return "proxy.corp:3128", "", nil
		},
		timeout: time.Second,
		now:     func() time.Time { return now },
	}
	target := mustURL(t, "https://www.cbr.ru/scripts/XML_daily.asp")
	for range 3 {
		p, err := r.proxyFor(target)
		if err != nil || p == nil || p.String() != "http://proxy.corp:3128" {
			t.Fatalf("proxyFor = %v, %v", p, err)
		}
	}
	if calls.Load() != 1 {
		t.Errorf("система спрошена %d раз, ожидался 1", calls.Load())
	}
	now = now.Add(cacheTTL + time.Second)
	if _, err := r.proxyFor(target); err != nil {
		t.Fatal(err)
	}
	if calls.Load() != 2 {
		t.Errorf("после истечения кэша система спрошена %d раз, ожидалось 2", calls.Load())
	}
}

func TestResolver_CacheKeyIgnoresQueryButNotPath(t *testing.T) {
	var calls atomic.Int32
	r := &resolver{
		lookup: func(*url.URL) (string, string, error) {
			calls.Add(1)
			return "proxy.corp:3128", "", nil
		},
		timeout: time.Second,
		now:     time.Now,
	}
	for _, s := range []string{
		"https://www.cbr.ru/scripts/XML_daily.asp?date_req=01/12/2026",
		"https://www.cbr.ru/scripts/XML_daily.asp?date_req=02/12/2026",
	} {
		if _, err := r.proxyFor(mustURL(t, s)); err != nil {
			t.Fatal(err)
		}
	}
	if calls.Load() != 1 {
		t.Errorf("другая дата в параметрах: система спрошена %d раз, ожидался 1", calls.Load())
	}
	if _, err := r.proxyFor(mustURL(t, "https://www.cbr.ru/other/path")); err != nil {
		t.Fatal(err)
	}
	if calls.Load() != 2 {
		t.Errorf("другой путь: система спрошена %d раз, ожидалось 2", calls.Load())
	}
}

func TestResolver_DirectOnErrorBypassAndTimeout(t *testing.T) {
	target := mustURL(t, "https://www.cbr.ru/")
	tests := []struct {
		name   string
		lookup systemLookup
	}{
		{"ошибка системы", func(*url.URL) (string, string, error) { return "p:1", "", errors.New("сбой") }},
		{"прокси не задан", func(*url.URL) (string, string, error) { return "", "", nil }},
		{"хост в исключениях", func(*url.URL) (string, string, error) { return "p:1", "*.cbr.ru", nil }},
		{"система не ответила вовремя", func(*url.URL) (string, string, error) {
			time.Sleep(time.Second)
			return "p:1", "", nil
		}},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			r := &resolver{lookup: tt.lookup, timeout: 50 * time.Millisecond, now: time.Now}
			p, err := r.proxyFor(target)
			if err != nil || p != nil {
				t.Errorf("proxyFor = %v, %v; ожидалось напрямую", p, err)
			}
		})
	}
}

func TestEnvProxySet(t *testing.T) {
	for _, v := range envProxyVars {
		t.Setenv(v, "")
	}
	if envProxySet() {
		t.Fatal("переменные пустые, а envProxySet = true")
	}
	t.Setenv("https_proxy", "http://p:1")
	if !envProxySet() {
		t.Fatal("https_proxy задана, а envProxySet = false")
	}
}

func TestProxy_LoopbackDirect(t *testing.T) {
	for _, v := range envProxyVars {
		t.Setenv(v, "")
	}
	for _, s := range []string{"http://127.0.0.1:8080/", "http://localhost/", "http://[::1]:80/"} {
		req := &http.Request{URL: mustURL(t, s)}
		if p, err := Proxy(req); p != nil || err != nil {
			t.Errorf("Proxy(%s) = %v, %v; ожидалось напрямую", s, p, err)
		}
	}
}

func TestInstall(t *testing.T) {
	orig := http.DefaultTransport
	t.Cleanup(func() { http.DefaultTransport = orig })

	tr := &http.Transport{}
	http.DefaultTransport = tr
	if !Install() || tr.Proxy == nil {
		t.Fatal("Install не поставил выбор прокси в DefaultTransport")
	}

	http.DefaultTransport = roundTripperFunc(func(*http.Request) (*http.Response, error) { return nil, nil })
	if Install() {
		t.Fatal("подменённый DefaultTransport: Install должен вернуть false")
	}
}

type roundTripperFunc func(*http.Request) (*http.Response, error)

func (f roundTripperFunc) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }
