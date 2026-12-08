package main

import (
	"context"
	"embed"
	"log"
	"sync"
	"sync/atomic"
	"time"

	"github.com/wailsapp/wails/v2"
	"github.com/wailsapp/wails/v2/pkg/options"
	"github.com/wailsapp/wails/v2/pkg/options/assetserver"
	"github.com/wailsapp/wails/v2/pkg/options/windows"
	"github.com/wailsapp/wails/v2/pkg/runtime"

	"github.com/bivlked/currate-go/internal/app"
	"github.com/bivlked/currate-go/internal/cache"
	"github.com/bivlked/currate-go/internal/converter"
	"github.com/bivlked/currate-go/internal/parser"
	"github.com/bivlked/currate-go/internal/sysproxy"
	"github.com/bivlked/currate-go/internal/window"
)

//go:embed all:frontend
var assets embed.FS

// Размер окна в Wails - внешний, с рамкой и заголовком: рамка Windows 11
// забирает около 15 px по ширине и 38 px по высоте. Внутри остаётся
// около 361x784, а странице в худшем случае нужно 361x782 (месяц в 6 недель,
// выходной, большая сумма и сравнение с референсом)
const (
	windowWidth  = 376
	windowHeight = 822
	// Свой класс окна, чтобы fitWindowToScreen нашла именно его
	windowClassName = "CurRateWindow"
)

func main() {
	// Прокси для запросов к ЦБ и Telegram: HTTPS_PROXY или настройки Windows
	if !sysproxy.Install() {
		log.Println("выбор прокси не включён: http.DefaultTransport подменён")
	}

	// Создаем кэш для курсов валют
	cacheStorage := cache.NewLRUCache(100, 24*time.Hour)

	// Создаем конвертер с парсером ЦБ РФ и кэшем
	conv := converter.NewConverter(converter.FetchRatesFunc(parser.FetchRates), cacheStorage)

	// Создаем App instance для GUI
	appInstance := app.NewApp(conv)

	// Запускаем Wails приложение
	err := wails.Run(&options.App{
		Title:         "Курсы валют (c) BiV",
		Width:         windowWidth,
		Height:        windowHeight,
		MinWidth:      windowWidth,
		MaxWidth:      windowWidth,
		MinHeight:     windowHeight,
		MaxHeight:     windowHeight,
		DisableResize: true,
		AssetServer: &assetserver.Options{
			Assets: assets,
		},
		BackgroundColour: windowBackground(),
		OnStartup: func(ctx context.Context) {
			appInstance.Startup(ctx)
			fittedHeight.Store(windowHeight)
			fitWindowToScreen(ctx, true)
			addAboutMenuItem(ctx)
			watchScreen(ctx)
		},
		Bind: []interface{}{
			appInstance,
		},
		Windows: &windows.Options{
			WebviewIsTransparent: false,
			WindowIsTranslucent:  false,
			DisableWindowIcon:    false, // Включаем иконку окна
			WindowClassName:      windowClassName,
			// Заголовок окна светлый или тёмный, как тема приложений Windows
			Theme: windows.SystemDefault,
		},
	})

	if err != nil {
		log.Fatal("Ошибка запуска приложения:", err)
	}
}

// windowBackground - цвет окна до загрузки страницы: в тёмной теме Windows
// белый прямоугольник мелькал бы при запуске. Цвет совпадает с фоном
// страницы (--bg-primary). Alpha 255 явно: в Wails на Windows любое
// значение, кроме 0, трактуется как 255
func windowBackground() *options.RGBA {
	if window.AppsUseDarkTheme() {
		return &options.RGBA{R: 0x20, G: 0x20, B: 0x20, A: 255}
	}
	return &options.RGBA{R: 255, G: 255, B: 255, A: 255}
}

var (
	// fittedHeight - высота окна после последней подгонки
	fittedHeight atomic.Int32
	// fitMu: подгонки идут по одной, иначе вызовы Wails двух подгонок
	// перемешаются и окно останется не той высоты, что записана
	fitMu sync.Mutex
)

// fitWindowToScreen уменьшает окно по высоте, если оно не помещается
// в рабочую область своего монитора (экран без панели задач). Так бывает
// на низких экранах: 1280x720 или 1920x1080 при масштабе от 125%. Размер окна
// менять нельзя, поэтому без подгонки низ с результатом оказался бы
// за краем экрана, а так страница просто прокручивается.
// Монитор берётся у самого окна, а не у курсора: Windows может открыть
// окно и на другом мониторе. Если система данные не отдала, окно остаётся
// прежнего размера.
// При запуске (center) уменьшенное окно ставится по центру. При переносе
// на другой экран высота может и вернуться к полной; тогда окно остаётся
// где было и только поднимается, если его низ ушёл за край
func fitWindowToScreen(ctx context.Context, center bool) {
	fitMu.Lock()
	defer fitMu.Unlock()
	workPx, dpi, err := window.WorkArea(windowClassName)
	if err != nil {
		// В production Wails пишет только ошибки, так что пользователь этого
		// не увидит, а в wails dev причина будет видна
		runtime.LogWarningf(ctx, "подгонка окна под экран пропущена: %v", err)
		return
	}
	height := window.FitHeight(windowHeight, workPx, dpi)
	if fittedHeight.Swap(int32(height)) == int32(height) {
		return
	}
	// Wails держит минимум не больше максимума, поэтому SetMaxSize опускает
	// и минимум, когда окно уменьшается; при увеличении максимум поднимается
	// первым, и минимум за ним
	runtime.WindowSetMaxSize(ctx, windowWidth, height)
	runtime.WindowSetMinSize(ctx, windowWidth, height)
	runtime.WindowSetSize(ctx, windowWidth, height)
	if center {
		runtime.WindowCenter(ctx)
		return
	}
	if err := window.KeepInWorkArea(windowClassName); err != nil {
		runtime.LogWarningf(ctx, "окно не поднято в границы экрана: %v", err)
	}
}

// watchScreen повторяет подгонку, когда окно переносят на другой монитор,
// меняют разрешение или масштаб экрана или двигают панель задач
func watchScreen(ctx context.Context) {
	err := window.WatchScreen(windowClassName, func() { fitWindowToScreen(ctx, false) })
	if err != nil {
		runtime.LogWarningf(ctx, "слежение за экраном не включено: %v", err)
	}
}

// addAboutMenuItem добавляет пункт «О программе» в меню значка окна
// (щелчок по значку в левом верхнем углу). Выбор пункта шлёт странице
// событие about:open, окно открывает main.js. Без пункта программа
// работает как раньше: «О программе» открывают F1 и логотип
func addAboutMenuItem(ctx context.Context) {
	err := window.AddAboutMenuItem(windowClassName, "О программе", func() {
		runtime.EventsEmit(ctx, "about:open")
	})
	if err != nil {
		runtime.LogWarningf(ctx, "пункт «О программе» в меню окна не добавлен: %v", err)
	}
}
