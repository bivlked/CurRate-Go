// Package sysproxy выбирает прокси для HTTP-запросов программы: сначала
// переменные окружения (HTTPS_PROXY и другие), затем настройки прокси
// Windows: заданный вручную сервер, сценарий PAC или автоопределение (WPAD).
// Корпоративные сети часто выпускают в интернет только через прокси,
// а стандартный http.Client Go настройки Windows не читает
package sysproxy

import (
	"net"
	"net/http"
	"net/url"
	"os"
	"strings"
	"sync"
	"time"
)

const (
	// Сколько помнить найденный прокси для адреса: настройки Windows могут
	// поменяться, пока программа открыта, а спрашивать систему на каждый
	// запрос дорого (автоопределение ходит в сеть)
	cacheTTL = 5 * time.Minute
	// Сколько ждать ответ системы. Автоопределение в сети без WPAD обычно
	// отвечает быстро, но может и подвиснуть: тогда идём напрямую
	resolveTimeout = 5 * time.Second
)

// envProxyVars - переменные, при которых решает окружение, а не Windows
var envProxyVars = []string{"HTTPS_PROXY", "https_proxy", "HTTP_PROXY", "http_proxy"}

// Install ставит Proxy в http.DefaultTransport: им пользуются клиенты
// запросов к ЦБ и Telegram. Вызывать при запуске, до первого запроса.
// false - DefaultTransport кто-то подменил, прокси не поставлен
func Install() bool {
	t, ok := http.DefaultTransport.(*http.Transport)
	if ok {
		t.Proxy = Proxy
	}
	return ok
}

// Proxy - функция для http.Transport.Proxy. nil означает «без прокси».
// Свой компьютер (localhost, 127.0.0.1) всегда напрямую, как и в Go
func Proxy(req *http.Request) (*url.URL, error) {
	if envProxySet() {
		return http.ProxyFromEnvironment(req)
	}
	if isLoopback(req.URL.Hostname()) {
		return nil, nil
	}
	return defaultResolver.proxyFor(req.URL)
}

func isLoopback(host string) bool {
	if strings.EqualFold(host, "localhost") {
		return true
	}
	ip := net.ParseIP(host)
	return ip != nil && ip.IsLoopback()
}

func envProxySet() bool {
	for _, v := range envProxyVars {
		if os.Getenv(v) != "" {
			return true
		}
	}
	return false
}

// systemLookup спрашивает систему: строку прокси для адреса
// в формате Windows (см. chooseProxy) и список исключений.
// Пустая строка - напрямую
type systemLookup func(target *url.URL) (proxy, bypass string, err error)

type cacheEntry struct {
	proxy   *url.URL
	expires time.Time
}

type resolver struct {
	lookup  systemLookup
	timeout time.Duration
	now     func() time.Time

	mu    sync.Mutex
	cache map[string]cacheEntry
}

var defaultResolver = &resolver{lookup: systemProxy, timeout: resolveTimeout, now: time.Now}

func (r *resolver) proxyFor(target *url.URL) (*url.URL, error) {
	if r.lookup == nil {
		return nil, nil
	}
	// Ключ - адрес без параметров запроса: сценарий PAC получает полный
	// адрес и может выбирать прокси по пути, а параметры у запросов к ЦБ
	// разные (дата), и спрашивать систему на каждую дату незачем
	key := target.Scheme + "://" + target.Host + target.EscapedPath()
	r.mu.Lock()
	if e, ok := r.cache[key]; ok && r.now().Before(e.expires) {
		r.mu.Unlock()
		return e.proxy, nil
	}
	r.mu.Unlock()

	proxy := r.resolve(target)

	r.mu.Lock()
	if r.cache == nil {
		r.cache = make(map[string]cacheEntry)
	}
	r.cache[key] = cacheEntry{proxy: proxy, expires: r.now().Add(cacheTTL)}
	r.mu.Unlock()
	return proxy, nil
}

// resolve спрашивает систему с ограничением по времени. Любая неудача -
// запрос напрямую, как было до появления этого пакета: прокси здесь
// помощь, а не условие работы
func (r *resolver) resolve(target *url.URL) *url.URL {
	type answer struct{ proxy, bypass string }
	ch := make(chan answer, 1)
	go func() {
		p, b, err := r.lookup(target)
		if err != nil {
			p = ""
		}
		ch <- answer{p, b}
	}()
	select {
	case a := <-ch:
		if a.proxy == "" || bypassed(target.Hostname(), a.bypass) {
			return nil
		}
		return parseProxyURL(chooseProxy(a.proxy, target.Scheme))
	case <-time.After(r.timeout):
		return nil
	}
}

// chooseProxy выбирает из строки прокси Windows адрес для схемы scheme.
// Форматы: «host:port», «http=host:port;https=host2:port» (свой сервер
// для каждой схемы), список через «;» или пробел (из PAC - по порядку,
// берём первый). Слово DIRECT из PAC означает «напрямую»
func chooseProxy(list, scheme string) string {
	var plain string
	for _, item := range strings.FieldsFunc(list, func(r rune) bool { return r == ';' || r == ' ' || r == '\t' }) {
		if strings.EqualFold(item, "DIRECT") {
			if plain == "" {
				return ""
			}
			continue
		}
		if k, v, ok := strings.Cut(item, "="); ok {
			if strings.EqualFold(k, scheme) {
				return v
			}
			continue
		}
		if plain == "" {
			plain = item
		}
	}
	return plain
}

// parseProxyURL: «host:port» без схемы - HTTP-прокси
func parseProxyURL(s string) *url.URL {
	if s == "" {
		return nil
	}
	if !strings.Contains(s, "://") {
		s = "http://" + s
	}
	u, err := url.Parse(s)
	if err != nil || u.Host == "" {
		return nil
	}
	return u
}

// bypassed: host в списке исключений Windows («;» между элементами,
// «*» - любые символы, <local> - имена без точки)
func bypassed(host, list string) bool {
	host = strings.ToLower(host)
	for _, item := range strings.FieldsFunc(list, func(r rune) bool { return r == ';' || r == ' ' }) {
		item = strings.ToLower(item)
		if item == "<local>" {
			if !strings.Contains(host, ".") && net.ParseIP(host) == nil {
				return true
			}
			continue
		}
		// исключение может быть со схемой и портом: https://*.corp:443
		if _, rest, ok := strings.Cut(item, "://"); ok {
			item = rest
		}
		if h, _, err := net.SplitHostPort(item); err == nil {
			item = h
		}
		if wildcardMatch(item, host) {
			return true
		}
	}
	return false
}

// wildcardMatch: шаблон с «*» на любое число символов
func wildcardMatch(pattern, s string) bool {
	parts := strings.Split(pattern, "*")
	if len(parts) == 1 {
		return pattern == s
	}
	if !strings.HasPrefix(s, parts[0]) {
		return false
	}
	s = s[len(parts[0]):]
	for _, p := range parts[1 : len(parts)-1] {
		i := strings.Index(s, p)
		if i < 0 {
			return false
		}
		s = s[i+len(p):]
	}
	return strings.HasSuffix(s, parts[len(parts)-1])
}
