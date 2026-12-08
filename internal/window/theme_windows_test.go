//go:build windows

package window

import (
	"os/exec"
	"regexp"
	"testing"
)

// Сверка с reg.exe - независимым чтением того же значения
func TestAppsUseDarkThemeMatchesReg(t *testing.T) {
	out, err := exec.Command("reg", "query", `HKCU\`+personalizeKey, "/v", "AppsUseLightTheme").Output()
	want := false
	if err == nil {
		m := regexp.MustCompile(`AppsUseLightTheme\s+REG_DWORD\s+0x([0-9a-fA-F]+)`).FindSubmatch(out)
		if m == nil {
			t.Fatalf("не разобран вывод reg query: %q", out)
		}
		want = string(m[1]) == "0"
	}
	if got := AppsUseDarkTheme(); got != want {
		t.Errorf("AppsUseDarkTheme() = %v, reg query даёт тёмную тему = %v", got, want)
	}
}
