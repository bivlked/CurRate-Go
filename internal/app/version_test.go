package app

import (
	"encoding/json"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
)

// Версия программы записана в трёх местах: AppVersion, окно «О программе»
// в index.html и productVersion в wails.json (оттуда она попадает в свойства exe).
// Тест ловит изменение, в котором подняли не все три. С тегом релиза их
// сверяет шаг «Check version matches tag» в release.yml (см. тест ниже).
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

// Релиз останавливается, если тег vX.Y.Z не совпадает с версией в трёх
// местах. Шаг ищет AppVersion и строку about-version своими регулярками.
// Тест проверяет, что в release.yml и шаблоне с подписью есть шаг с этими
// регулярками и что они находят текущую версию в app.go и index.html.
func TestReleaseWorkflowChecksVersionAgainstTag(t *testing.T) {
	root := filepath.Join("..", "..")
	for _, f := range []string{
		filepath.Join(".github", "workflows", "release.yml"),
		filepath.Join("docs", "release-with-signing.yml.template"),
	} {
		raw, err := os.ReadFile(filepath.Join(root, f))
		if err != nil {
			t.Fatalf("чтение %s: %v", f, err)
		}
		s := string(raw)
		for _, want := range []string{
			"name: Check version matches tag",
			`const AppVersion = "([^"]+)"`,
			`class="about-version">\D*([0-9][^<]*)</p>`,
			".info.productVersion",
		} {
			if !strings.Contains(s, want) {
				t.Errorf("%s: нет %q в шаге проверки версии", f, want)
			}
		}
	}

	src, err := os.ReadFile("app.go")
	if err != nil {
		t.Fatalf("чтение app.go: %v", err)
	}
	if m := regexp.MustCompile(`const AppVersion = "([^"]+)"`).FindSubmatch(src); m == nil || string(m[1]) != AppVersion {
		t.Errorf("шаблон шага не находит AppVersion в app.go: %q", m)
	}
	html, err := os.ReadFile(filepath.Join(root, "frontend", "index.html"))
	if err != nil {
		t.Fatalf("чтение index.html: %v", err)
	}
	if m := regexp.MustCompile(`class="about-version">\D*([0-9][^<]*)</p>`).FindSubmatch(html); m == nil || string(m[1]) != AppVersion {
		t.Errorf("шаблон шага не находит версию в index.html: %q", m)
	}
}
