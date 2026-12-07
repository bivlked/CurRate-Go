//go:build windows

package window

import (
	"errors"
	"sync/atomic"
	"time"
	"unsafe"
)

var (
	procGetWindowRect = user32.NewProc("GetWindowRect")
	procSetWindowPos  = user32.NewProc("SetWindowPos")
)

const (
	wmWindowPosChanged = 0x0047 // WM_WINDOWPOSCHANGED
	wmSettingChange    = 0x001A // WM_SETTINGCHANGE
	wmDisplayChange    = 0x007E // WM_DISPLAYCHANGE
	wmEnterSizeMove    = 0x0231 // WM_ENTERSIZEMOVE
	wmExitSizeMove     = 0x0232 // WM_EXITSIZEMOVE
	wmDPIChanged       = 0x02E0 // WM_DPICHANGED: сменился масштаб под окном
	spiSetWorkArea     = 0x002F // SPI_SETWORKAREA: сменилась рабочая область (панель задач)

	swpNoSize     = 0x0001 // SWP_NOSIZE
	swpNoZOrder   = 0x0004 // SWP_NOZORDER
	swpNoActivate = 0x0010 // SWP_NOACTIVATE

	// Пачку сообщений об одной смене экрана сводим в одну подгонку
	screenDebounce = 150 * time.Millisecond
)

var (
	onScreen      atomic.Pointer[func()]
	inSizeMove    atomic.Bool    // окно сейчас тащат или меняют ему размер
	lastMonitor   atomic.Uintptr // монитор, на котором окно было в прошлый раз
	screenPending atomic.Bool    // подгонка уже запланирована
)

// WatchScreen вызывает onChange (в отдельной горутине), когда окно могло
// оказаться на экране другого размера: его перетащили (мышью или
// Win+Shift+стрелкой), сменили разрешение или масштаб, передвинули панель
// задач. Вызовы могут идти одновременно: onChange сам их упорядочивает.
// Окно ищется по классу, как в WorkArea
func WatchScreen(className string, onChange func()) error {
	if onChange == nil {
		return errors.New("не задан обработчик смены экрана")
	}
	hwnd, err := findOwnWindow(className)
	if err != nil {
		return err
	}
	mon, err := call(procMonitorFromWindow, hwnd, monitorDefaultToNearest)
	if err != nil {
		return err
	}
	lastMonitor.Store(mon)
	onScreen.Store(&onChange)
	return subclass(hwnd)
}

// watchScreenMessage вызывается оконной процедурой на каждое сообщение
func watchScreenMessage(hwnd uintptr, msg uint32, wparam uintptr) {
	if onScreen.Load() == nil {
		return
	}
	switch msg {
	case wmEnterSizeMove:
		inSizeMove.Store(true)
		return
	case wmExitSizeMove:
		inSizeMove.Store(false)
	}
	monitorChanged := false
	if msg == wmWindowPosChanged {
		// MonitorFromWindow не падает: с MONITOR_DEFAULTTONEAREST монитор есть всегда
		mon, _, _ := procMonitorFromWindow.Call(hwnd, monitorDefaultToNearest) //nolint:errcheck
		monitorChanged = mon != 0 && lastMonitor.Swap(mon) != mon
	}
	if refitNeeded(msg, wparam, inSizeMove.Load(), monitorChanged) {
		scheduleRefit()
	}
}

// refitNeeded решает по сообщению, пора ли заново подогнать окно под экран.
// Пока окно тащат, не дёргаем: подгонка будет по отпусканию (WM_EXITSIZEMOVE).
// По отпусканию проверяем всегда: монитор мог смениться посреди
// перетаскивания, а повторная подгонка на том же экране ничего не меняет
func refitNeeded(msg uint32, wparam uintptr, inMove, monitorChanged bool) bool {
	switch msg {
	case wmDisplayChange, wmDPIChanged, wmExitSizeMove:
		return true
	case wmSettingChange:
		return wparam == spiSetWorkArea
	case wmWindowPosChanged:
		return monitorChanged && !inMove
	}
	return false
}

// scheduleRefit зовёт обработчик чуть позже и один раз на пачку сообщений.
// Не из оконной процедуры: обработчик сам меняет размер окна
func scheduleRefit() {
	f := onScreen.Load()
	if f == nil || !screenPending.CompareAndSwap(false, true) {
		return
	}
	go func() {
		time.Sleep(screenDebounce)
		screenPending.Store(false)
		(*f)()
	}()
}

// KeepInWorkArea сдвигает окно вверх, если его низ ушёл ниже рабочей
// области монитора (например, после увеличения высоты на другом экране).
// Если окно выше рабочей области, верх совпадёт с её верхом
func KeepInWorkArea(className string) error {
	hwnd, err := findOwnWindow(className)
	if err != nil {
		return err
	}
	var wr rect
	if _, err := call(procGetWindowRect, hwnd, uintptr(unsafe.Pointer(&wr))); err != nil {
		return err
	}
	mon, err := call(procMonitorFromWindow, hwnd, monitorDefaultToNearest)
	if err != nil {
		return err
	}
	mi := monitorInfo{CbSize: uint32(unsafe.Sizeof(monitorInfo{}))}
	if _, err := call(procGetMonitorInfo, mon, uintptr(unsafe.Pointer(&mi))); err != nil {
		return err
	}
	top, move := clampTop(wr.Top, wr.Bottom, mi.RcWork.Top, mi.RcWork.Bottom)
	if !move {
		return nil
	}
	_, err = call(procSetWindowPos, hwnd, 0, uintptr(int64(wr.Left)), uintptr(int64(top)), 0, 0,
		swpNoSize|swpNoZOrder|swpNoActivate)
	return err
}

// clampTop: куда поставить верх окна, чтобы низ не уходил ниже рабочей
// области, а верх не поднимался выше неё. move = false, если двигать не нужно
func clampTop(winTop, winBottom, workTop, workBottom int32) (top int32, move bool) {
	if winBottom <= workBottom {
		return winTop, false
	}
	top = max(workTop, workBottom-(winBottom-winTop))
	return top, top != winTop
}
