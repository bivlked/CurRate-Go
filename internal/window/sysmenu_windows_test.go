//go:build windows

package window

import "testing"

func TestIsAboutCommand(t *testing.T) {
	tests := []struct {
		name   string
		msg    uint32
		wparam uintptr
		want   bool
	}{
		{"наш пункт", wmSysCommand, idmAbout, true},
		{"наш пункт с системными младшими битами", wmSysCommand, idmAbout | 0x3, true},
		{"SC_CLOSE", wmSysCommand, 0xF060, false},
		{"SC_MOVE с битами", wmSysCommand, 0xF012, false},
		{"тот же номер в другом сообщении", 0x0111, idmAbout, false}, // WM_COMMAND
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got := isAboutCommand(tt.msg, tt.wparam); got != tt.want {
				t.Errorf("isAboutCommand(%#x, %#x) = %v, want %v", tt.msg, tt.wparam, got, tt.want)
			}
		})
	}
}

// Окна с таким классом у тестового процесса нет: ошибка, а не паника.
// Отдельный тест на nil-обработчик идёт первым: он не тратит sync.Once
func TestAddAboutMenuItemErrors(t *testing.T) {
	if err := AddAboutMenuItem("CurRateNoSuchWindowClass", "x", nil); err == nil {
		t.Fatal("ожидалась ошибка для пустого обработчика")
	}
	if err := AddAboutMenuItem("CurRateNoSuchWindowClass", "x", func() {}); err == nil {
		t.Fatal("ожидалась ошибка для отсутствующего окна")
	}
	if err := AddAboutMenuItem("CurRateNoSuchWindowClass", "x", func() {}); err == nil {
		t.Fatal("повторный вызов должен вернуть ошибку")
	}
}
