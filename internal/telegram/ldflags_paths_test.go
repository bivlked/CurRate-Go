package telegram

import (
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
)

// Токен вшивается через -X <module>/internal/telegram.botToken. Если путь
// не совпадает с module из go.mod (например, CurRate-Go вместо currate-go),
// Go молча пропускает -X, и сборка выходит без звезды. Сверяем все места,
// где путь записан руками
func TestLdflagsPathsMatchModule(t *testing.T) {
	root := filepath.Join("..", "..")
	gomod, err := os.ReadFile(filepath.Join(root, "go.mod"))
	if err != nil {
		t.Fatalf("go.mod: %v", err)
	}
	m := regexp.MustCompile(`(?m)^module\s+(\S+)`).FindSubmatch(gomod)
	if m == nil {
		t.Fatal("в go.mod нет строки module")
	}
	module := string(m[1])

	files := []string{
		"build-with-telegram.ps1",
		".github/workflows/release.yml",
		".github/workflows/release-with-signing.yml.template",
		"docs/10-WAILS-GUI-РУКОВОДСТВО-РАЗРАБОТЧИКА.md",
	}
	ref := regexp.MustCompile(`-X '?([^'=\s]+)/internal/telegram\.(botToken|chatID)=`)
	for _, f := range files {
		data, err := os.ReadFile(filepath.Join(root, filepath.FromSlash(f)))
		if err != nil {
			t.Errorf("%s: %v", f, err)
			continue
		}
		found := ref.FindAllStringSubmatch(string(data), -1)
		if len(found) == 0 {
			t.Errorf("%s: нет -X ...internal/telegram.botToken/chatID", f)
		}
		for _, x := range found {
			if x[1] != module {
				t.Errorf("%s: путь %q в -X для %s, а module в go.mod %q", f, x[1], x[2], module)
			}
		}
		if !strings.Contains(string(data), module+"/internal/telegram.botToken") {
			t.Errorf("%s: нет пути %s/internal/telegram.botToken", f, module)
		}
	}
}
