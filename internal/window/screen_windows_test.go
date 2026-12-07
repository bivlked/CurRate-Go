//go:build windows

package window

import "testing"

func TestRefitNeeded(t *testing.T) {
	tests := []struct {
		name           string
		msg            uint32
		wparam         uintptr
		inMove         bool
		monitorChanged bool
		want           bool
	}{
		{"сменили разрешение или монитор отключили", wmDisplayChange, 0, false, false, true},
		{"передвинули панель задач", wmSettingChange, spiSetWorkArea, false, false, true},
		{"другая настройка системы", wmSettingChange, 0x0049, false, false, false},
		{"отпустили окно на другом мониторе", wmExitSizeMove, 0, false, true, true},
		{"отпустили окно: монитор мог смениться посреди перетаскивания", wmExitSizeMove, 0, false, false, true},
		{"сменился масштаб экрана под окном", wmDPIChanged, 0, false, false, true},
		{"Win+Shift+стрелка: окно на другом мониторе", wmWindowPosChanged, 0, false, true, true},
		{"окно тащат через границу мониторов", wmWindowPosChanged, 0, true, true, false},
		{"окно сдвинули в пределах монитора", wmWindowPosChanged, 0, false, false, false},
		{"постороннее сообщение", wmSysCommand, 0, false, true, false},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got := refitNeeded(tt.msg, tt.wparam, tt.inMove, tt.monitorChanged); got != tt.want {
				t.Errorf("refitNeeded(%#x, %#x, %v, %v) = %v, want %v",
					tt.msg, tt.wparam, tt.inMove, tt.monitorChanged, got, tt.want)
			}
		})
	}
}

func TestClampTop(t *testing.T) {
	tests := []struct {
		name                                   string
		winTop, winBottom, workTop, workBottom int32
		wantTop                                int32
		wantMove                               bool
	}{
		{"помещается", 100, 922, 0, 1032, 100, false},
		{"низ ровно по краю", 210, 1032, 0, 1032, 210, false},
		{"низ ушёл за край: поднять", 400, 1222, 0, 1032, 210, true},
		{"окно выше области: верх по верху области", 100, 1000, 0, 720, 0, true},
		{"окно выше области и уже наверху", 0, 900, 0, 720, 0, false},
		{"второй монитор ниже первого", 1500, 2400, 1080, 2280, 1380, true},
		{"монитор левее и выше основного (отрицательные координаты)", -100, 750, -1080, 672, -178, true},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			top, move := clampTop(tt.winTop, tt.winBottom, tt.workTop, tt.workBottom)
			if top != tt.wantTop || move != tt.wantMove {
				t.Errorf("clampTop(%d, %d, %d, %d) = %d, %v; want %d, %v",
					tt.winTop, tt.winBottom, tt.workTop, tt.workBottom, top, move, tt.wantTop, tt.wantMove)
			}
		})
	}
}

// Окна с таким классом у тестового процесса нет: ошибка, а не паника
func TestWatchScreenErrors(t *testing.T) {
	if err := WatchScreen("CurRateNoSuchWindowClass", nil); err == nil {
		t.Fatal("ожидалась ошибка для пустого обработчика")
	}
	if err := WatchScreen("CurRateNoSuchWindowClass", func() {}); err == nil {
		t.Fatal("ожидалась ошибка для отсутствующего окна")
	}
	if err := KeepInWorkArea("CurRateNoSuchWindowClass"); err == nil {
		t.Fatal("ожидалась ошибка для отсутствующего окна")
	}
}
