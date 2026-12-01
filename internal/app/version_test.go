package app

import (
	"encoding/json"
	"os"
	"path/filepath"
	"regexp"
	"testing"
)

// Версия программы записана в трёх местах: AppVersion, окно «О программе»
// в index.html и productVersion в wails.json (оттуда она попадает в свойства exe).
// Тест ловит релиз, в котором забыли поднять одно из них.
func TestAppVersionMatchesWailsJSONAndAbout(t *testing.T) {
	root := filepath.Join("..", "..")

	raw, err := os.ReadFile(filepath.Join(root, "wails.json"))
	if err != nil {
		t.Fatalf("чтение wails.json: %v", err)
	}
	var cfg struct {
		Info struct {
			ProductVersion string `json:"productVersion"`
		} `json:"info"`
	}
	if err := json.Unmarshal(raw, &cfg); err != nil {
		t.Fatalf("разбор wails.json: %v", err)
	}
	if cfg.Info.ProductVersion != AppVersion {
		t.Errorf("wails.json productVersion = %q, AppVersion = %q", cfg.Info.ProductVersion, AppVersion)
	}

	html, err := os.ReadFile(filepath.Join(root, "frontend", "index.html"))
	if err != nil {
		t.Fatalf("чтение index.html: %v", err)
	}
	m := regexp.MustCompile(`class="about-version">Версия ([0-9][0-9A-Za-z.\-]*)<`).FindSubmatch(html)
	if m == nil {
		t.Fatal("в index.html не найдена строка версии в окне «О программе»")
	}
	if got := string(m[1]); got != AppVersion {
		t.Errorf("index.html: версия %q, AppVersion = %q", got, AppVersion)
	}
}
