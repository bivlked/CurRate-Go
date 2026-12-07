//go:build windows

package window

import (
	"errors"
	"sync"
	"sync/atomic"
	"unsafe"

	"golang.org/x/sys/windows"
)

var (
	procGetSystemMenu    = user32.NewProc("GetSystemMenu")
	procAppendMenu       = user32.NewProc("AppendMenuW")
	procGetWindowLongPtr = user32.NewProc("GetWindowLongPtrW")
	procSetWindowLongPtr = user32.NewProc("SetWindowLongPtrW")
	procCallWindowProc   = user32.NewProc("CallWindowProcW")
)

const (
	wmSysCommand = 0x0112 // WM_SYSCOMMAND
	mfString     = 0x0000 // MF_STRING
	mfSeparator  = 0x0800 // MF_SEPARATOR
	// Свой пункт системного меню. Младшие 4 бита wParam в WM_SYSCOMMAND
	// система занимает под себя, а от 0xF000 идут её команды (SC_*),
	// поэтому номер кратен 16 и меньше 0xF000
	idmAbout = 0x0010
)

// GWLP_WNDPROC = -4; через переменную, потому что константу -4 Go
// не приводит к uintptr
var gwlpWndProc = -4

var (
	sysMenuOnce sync.Once
	// Своя оконная процедура ставится один раз, для пункта меню
	// и для слежения за экраном сразу
	subclassOnce sync.Once
	subclassErr  error
	// Процедура окна Wails и обработчики: их читает оконная процедура
	// в потоке окна, а записывают AddAboutMenuItem и WatchScreen из другого
	prevWndProc atomic.Uintptr
	onAbout     atomic.Pointer[func()]
	// Обратный вызов создаётся один раз: число таких вызовов в процессе ограничено
	wndProcCallback = windows.NewCallback(sysMenuWndProc)
)

// AddAboutMenuItem добавляет в системное меню окна (щелчок по значку
// в заголовке, правый щелчок по заголовку, Alt+Пробел) разделитель и пункт
// label. Выбор пункта вызывает onClick в отдельной горутине: оконная
// процедура не ждёт, пока событие дойдёт до страницы.
// Окно ищется по классу, как в WorkArea. Срабатывает только первый вызов
func AddAboutMenuItem(className, label string, onClick func()) error {
	if onClick == nil {
		return errors.New("не задан обработчик пункта меню")
	}
	err := errors.New("пункт меню уже добавляли")
	sysMenuOnce.Do(func() { err = addAboutMenuItem(className, label, onClick) })
	return err
}

func addAboutMenuItem(className, label string, onClick func()) error {
	hwnd, err := findOwnWindow(className)
	if err != nil {
		return err
	}
	text, err := windows.UTF16PtrFromString(label)
	if err != nil {
		return err
	}

	// Обработчик запоминаем до подмены процедуры: сообщение может прийти
	// сразу после SetWindowLongPtrW
	onAbout.Store(&onClick)
	if err := subclass(hwnd); err != nil {
		return err
	}

	// Пункт добавляется после подмены: без неё выбор пункта ничего бы не делал
	menu, err := call(procGetSystemMenu, hwnd, 0)
	if err != nil {
		return err
	}
	if _, err := call(procAppendMenu, menu, mfSeparator, 0, 0); err != nil {
		return err
	}
	_, err = call(procAppendMenu, menu, mfString, idmAbout, uintptr(unsafe.Pointer(text)))
	return err
}

// subclass ставит окну свою процедуру поверх процедуры Wails.
// Срабатывает один раз, повторные вызовы возвращают тот же результат
func subclass(hwnd uintptr) error {
	subclassOnce.Do(func() {
		// Сначала запоминаем процедуру Wails, потом подменяем:
		// сообщение может прийти сразу после SetWindowLongPtrW
		prev, err := call(procGetWindowLongPtr, hwnd, uintptr(gwlpWndProc))
		if err != nil {
			subclassErr = err
			return
		}
		prevWndProc.Store(prev)
		_, subclassErr = call(procSetWindowLongPtr, hwnd, uintptr(gwlpWndProc), wndProcCallback)
	})
	return subclassErr
}

// isAboutCommand: сообщение - выбор нашего пункта системного меню
func isAboutCommand(msg uint32, wparam uintptr) bool {
	return msg == wmSysCommand && wparam&0xFFF0 == idmAbout
}

// sysMenuWndProc ловит наш пункт меню, всё остальное отдаёт процедуре Wails.
// После ответа Wails смотрит, не сменился ли экран под окном
func sysMenuWndProc(hwnd uintptr, msg uint32, wparam, lparam uintptr) uintptr {
	if isAboutCommand(msg, wparam) {
		if f := onAbout.Load(); f != nil {
			go (*f)()
		}
		return 0
	}
	// У CallWindowProcW нет кода ошибки: r - ответ процедуры Wails на сообщение
	r, _, _ := procCallWindowProc.Call(prevWndProc.Load(), hwnd, uintptr(msg), wparam, lparam) //nolint:errcheck
	watchScreenMessage(hwnd, msg, wparam)
	return r
}
