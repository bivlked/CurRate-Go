// Тесты календаря frontend/scripts/calendar.js: сетка месяца, выходные,
// будущие дни, листание, выбор дня, клавиатура и фокус.
// Запуск: node --test tests/frontend/
// calendar.js пишет разметку в innerHTML, поэтому подставляем минимальный
// фейковый DOM, а разметку разбираем регулярными выражениями
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const scripts = path.join(__dirname, '..', '..', 'frontend', 'scripts');
const utilsSrc = fs.readFileSync(path.join(scripts, 'utils.js'), 'utf8');
const calendarSrc = fs.readFileSync(path.join(scripts, 'calendar.js'), 'utf8');

function fakeButton(id) {
    const handlers = {};
    return {
        id,
        focused: false,
        addEventListener: (type, fn) => { handlers[type] = fn; },
        click: () => handlers.click && handlers.click(),
        focus() { this.focused = true; }
    };
}

function setup() {
    const listeners = {}; // подписки календаря и окна: 'calendar:pointerenter', 'window:focus'
    const focused = { date: null }; // день, получивший фокус (focus() на кнопке дня)
    const calendar = {
        innerHTML: '',
        addEventListener: (type, fn) => { listeners[`calendar:${type}`] = fn; },
        contains: () => true,
        // Только запрос календаря: кнопка дня, куда попадает Tab
        querySelector: (sel) => {
            if (sel !== '[tabindex="0"]') return null;
            const m = calendar.innerHTML.match(/data-date="([^"]+)" tabindex="0"/);
            return m ? { focus: () => { focused.date = m[1]; } } : null;
        }
    };
    const live = { textContent: '' };
    const fakeInput = () => ({
        value: '',
        events: [],
        dispatchEvent(e) { this.events.push({ type: e.type, bubbles: e.bubbles, value: this.value }); }
    });
    const dateInput = fakeInput();
    const refInput = fakeInput();
    const buttons = {};
    const document = {
        activeElement: null,
        getElementById: (id) => {
            if (id === 'calendar') return calendar;
            if (id === 'date-input') return dateInput;
            if (id === 'ref-date-input') return refInput;
            if (id === 'calendar-live') return live;
            if (['calendar-prev', 'calendar-next', 'calendar-prev-year', 'calendar-next-year'].includes(id)) {
                // innerHTML пересоздаёт кнопки: каждый рендер - новый объект
                buttons[id] = fakeButton(id);
                return buttons[id];
            }
            return null;
        }
    };
    class FakeEvent {
        constructor(type, opts = {}) { this.type = type; this.bubbles = !!opts.bubbles; }
    }
    const window = { addEventListener: (type, fn) => { listeners[`window:${type}`] = fn; } };
    const ctx = vm.createContext({ document, window, console, Event: FakeEvent });
    vm.runInContext(utilsSrc, ctx, { filename: path.join(scripts, 'utils.js') });
    vm.runInContext(calendarSrc, ctx, { filename: path.join(scripts, 'calendar.js') });
    const run = (code) => vm.runInContext(code, ctx);
    const html = () => calendar.innerHTML;
    // Кнопка дня по дате ДД.ММ.ГГГГ: открывающий тег целиком
    const cell = (d) => {
        const m = html().match(new RegExp(`<button type="button" class="([^"]*)" data-date="${d.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"[^>]*>`));
        return m ? { classes: m[1].split(' '), tag: m[0] } : null;
    };
    const header = () => (html().match(/calendar-month-year">([^<]+)</) || [])[1];
    // Нажатие клавиши на дне d (keydown всплывает до контейнера календаря)
    const key = (d, k, mods = {}) => {
        let prevented = false;
        listeners['calendar:keydown']({
            key: k, shiftKey: !!mods.shift, altKey: false, ctrlKey: false, metaKey: false,
            target: { getAttribute: (a) => (a === 'data-date' ? d : null) },
            preventDefault: () => { prevented = true; }
        });
        return prevented;
    };
    return { ctx, run, html, cell, header, buttons, document, dateInput, refInput, listeners, calendar, live, focused, key };
}

test('ноябрь 2026 начинается с воскресенья: 6 пустых ячеек перед 1-м числом', () => {
    const { run, html, header } = setup();
    run('setCalendarDate(new Date(2026, 10, 15))');
    assert.equal(header(), 'Ноябрь 2026');
    const beforeFirst = html().split('data-date="01.11.2026"')[0];
    assert.equal((beforeFirst.match(/calendar-day other-month/g) || []).length, 6);
});

test('выходные помечены классом weekend, будни - нет', () => {
    const { run, cell } = setup();
    run('setCalendarDate(new Date(2026, 9, 15))');
    assert.ok(cell('10.10.2026').classes.includes('weekend')); // суббота
    assert.ok(cell('11.10.2026').classes.includes('weekend')); // воскресенье
    assert.ok(!cell('12.10.2026').classes.includes('weekend')); // понедельник
});

test('будущий день недоступен и без обработчиков щелчков, прошедший кликается', () => {
    const { run, cell } = setup();
    const today = new Date();
    run(`setCalendarDate(new Date(${today.getFullYear()}, ${today.getMonth()}, ${today.getDate()}))`);
    // послезавтра (завтра уже доступно); месяц - того дня
    const next = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 2);
    run(`currentDate = new Date(${next.getFullYear()}, ${next.getMonth()}, 1); renderCalendar()`);
    const d = `${String(next.getDate()).padStart(2, '0')}.${String(next.getMonth() + 1).padStart(2, '0')}.${next.getFullYear()}`;
    const future = cell(d);
    assert.ok(future.classes.includes('disabled'));
    assert.ok(!future.tag.includes('onclick'));
    assert.ok(!future.tag.includes('ondblclick'));

    run('setCalendarDate(new Date(2026, 0, 15))');
    assert.ok(cell('15.01.2026').tag.includes('onclick="selectDate(this, event)"'));
    assert.ok(cell('15.01.2026').tag.includes('ondblclick="selectReferenceDate(this)"'));
});

test('выбранный и референсный дни помечены, референс не меняет месяц', () => {
    const { run, cell, header } = setup();
    run('setCalendarDate(new Date(2026, 4, 20))');
    run('setCalendarReference(new Date(2026, 2, 3))');
    assert.equal(header(), 'Май 2026');
    assert.ok(cell('20.05.2026').classes.includes('selected'));
    run('setCalendarReference(new Date(2026, 4, 5))');
    assert.ok(cell('05.05.2026').classes.includes('reference'));
});

test('листание через границу года: январь <-> декабрь прошлого года', () => {
    const { run, header, buttons } = setup();
    run('setCalendarDate(new Date(2026, 0, 10))');
    buttons['calendar-prev'].click();
    assert.equal(header(), 'Декабрь 2025');
    buttons['calendar-next'].click();
    assert.equal(header(), 'Январь 2026');
});

test('после листания с клавиатуры фокус остаётся на кнопке листания', () => {
    const { run, header, buttons, document } = setup();
    run('setCalendarDate(new Date(2026, 5, 10))');
    document.activeElement = buttons['calendar-next'];
    buttons['calendar-next'].click();
    assert.equal(header(), 'Июль 2026');
    assert.ok(buttons['calendar-next'].focused, 'новая кнопка «Следующий месяц» получила фокус');
});

test('клик по дню идёт через событие input поля даты', () => {
    const { run, dateInput } = setup();
    run('setCalendarDate(new Date(2026, 3, 10))');
    run('selectDate({ getAttribute: () => "14.04.2026" })');
    assert.equal(dateInput.value, '14.04.2026');
    assert.equal(dateInput.events.length, 1);
    assert.equal(dateInput.events[0].type, 'input');
    assert.ok(dateInput.events[0].bubbles);
});

// Двойной щелчок по дню в браузере - это click (detail 1), click (detail 2)
// и dblclick. Эмулируем ту же последовательность
function doubleClick(run, d) {
    run(`selectDate({ getAttribute: () => "${d}" }, { detail: 1 })`);
    run(`selectDate({ getAttribute: () => "${d}" }, { detail: 2 })`);
    run(`selectReferenceDate({ getAttribute: () => "${d}" })`);
}

test('двойной щелчок делает день референсным и возвращает прежнюю дату курса', () => {
    const { run, dateInput, refInput } = setup();
    dateInput.value = '10.04.2026';
    doubleClick(run, '03.04.2026');
    assert.equal(refInput.value, '03.04.2026');
    assert.equal(refInput.events.length, 1);
    assert.equal(refInput.events[0].type, 'input');
    assert.ok(refInput.events[0].bubbles);
    // первый щелчок поставил 03.04 датой курса, dblclick вернул 10.04
    assert.equal(dateInput.value, '10.04.2026');
    assert.deepEqual(dateInput.events.map(e => e.value), ['03.04.2026', '10.04.2026']);
});

test('второй щелчок двойного клика дату курса не меняет', () => {
    const { run, dateInput } = setup();
    dateInput.value = '10.04.2026';
    run('selectDate({ getAttribute: () => "03.04.2026" }, { detail: 2 })');
    assert.equal(dateInput.value, '10.04.2026');
    assert.equal(dateInput.events.length, 0);
});

test('двойной щелчок по текущей дате курса делает её и референсной', () => {
    const { run, dateInput, refInput } = setup();
    dateInput.value = '03.04.2026';
    doubleClick(run, '03.04.2026');
    assert.equal(dateInput.value, '03.04.2026');
    assert.equal(refInput.value, '03.04.2026');
});

test('после обычного щелчка и ручного ввода двойной щелчок не возвращает старую дату', () => {
    const { run, dateInput, refInput } = setup();
    dateInput.value = '01.04.2026';
    run('selectDate({ getAttribute: () => "02.04.2026" }, { detail: 1 })');
    dateInput.value = '05.04.2026'; // пользователь перепечатал дату курса
    run('selectReferenceDate({ getAttribute: () => "07.04.2026" })');
    assert.equal(dateInput.value, '05.04.2026');
    assert.equal(refInput.value, '07.04.2026');
});

test('после двойного щелчка календарь остаётся на месяце, где щёлкнули', () => {
    const { run, dateInput, header, cell } = setup();
    // как в приложении: input поля даты курса перелистывает календарь на её месяц
    const dispatch = dateInput.dispatchEvent.bind(dateInput);
    dateInput.dispatchEvent = (e) => { dispatch(e); run(`setCalendarDate(parseDate("${dateInput.value}"))`); };
    run('setCalendarReference(null)');
    dateInput.value = '10.04.2026';
    run('setCalendarDate(new Date(2026, 3, 10))');
    run('currentDate = addMonths(currentDate, -1); renderCalendar()');
    assert.equal(header(), 'Март 2026');
    doubleClick(run, '03.03.2026');
    run('setCalendarReference(new Date(2026, 2, 3))'); // это делает обработчик поля референса
    assert.equal(dateInput.value, '10.04.2026');
    assert.equal(header(), 'Март 2026');
    assert.ok(cell('03.03.2026').classes.includes('reference'));
});

test('после полуночи новый завтрашний день становится доступным', () => {
    const { run, cell, listeners, calendar } = setup();
    // часы стенда можно сдвинуть: new Date() без аргументов учитывает clockShift
    run(`
        clockShift = 0;
        RealDate = Date;
        Date = class extends RealDate {
            constructor(...args) { if (args.length) { super(...args); } else { super(RealDate.now() + clockShift); } }
        };
        initCalendar();
    `);
    // Послезавтра: завтра выбрать можно уже сегодня
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 2);
    const d = `${String(tomorrow.getDate()).padStart(2, '0')}.${String(tomorrow.getMonth() + 1).padStart(2, '0')}.${tomorrow.getFullYear()}`;
    // показываем месяц этого дня (на случай конца месяца)
    run(`currentDate = new Date(${tomorrow.getFullYear()}, ${tomorrow.getMonth()}, 1); renderCalendar();`);
    assert.ok(cell(d).classes.includes('disabled'), 'послезавтра пока недоступно');

    // тот же день: календарь не перерисовывается
    calendar.innerHTML = 'метка';
    listeners['window:focus']();
    assert.equal(calendar.innerHTML, 'метка');

    // прошли сутки: возврат в окно или наведение на календарь перерисовывает его
    run(`currentDate = new Date(${tomorrow.getFullYear()}, ${tomorrow.getMonth()}, 1); renderCalendar();`);
    run('clockShift = 24 * 60 * 60 * 1000;');
    assert.ok(cell(d).classes.includes('disabled'), 'отрисовано ещё вчера');
    listeners['calendar:pointerenter']();
    assert.ok(!cell(d).classes.includes('disabled'), 'послезавтра стало завтра и кликается');
});

test('день - кнопка с полной датой в названии, сегодня помечено aria-current', () => {
    const { run, cell } = setup();
    run('setCalendarDate(new Date(2026, 11, 8))');
    run('setCalendarReference(new Date(2026, 11, 1))');
    const sel = cell('08.12.2026').tag;
    assert.ok(sel.includes('aria-label="8 декабря 2026, вторник: дата курса"'), sel);
    assert.ok(cell('01.12.2026').tag.includes('aria-label="1 декабря 2026, вторник: референсная дата"'));
    assert.ok(cell('06.12.2026').tag.includes('aria-label="6 декабря 2026, воскресенье"'));

    const today = new Date();
    const d = `${String(today.getDate()).padStart(2, '0')}.${String(today.getMonth() + 1).padStart(2, '0')}.${today.getFullYear()}`;
    run(`setCalendarDate(new Date(${today.getFullYear()}, ${today.getMonth()}, ${today.getDate()}))`);
    assert.ok(cell(d).tag.includes('aria-current="date"'));
});

test('завтра выбирается: курс на него ЦБ ставит днём раньше', () => {
    const { run, cell } = setup();
    const t = new Date();
    const tm = new Date(t.getFullYear(), t.getMonth(), t.getDate() + 1);
    run(`currentDate = new Date(${tm.getFullYear()}, ${tm.getMonth()}, 1); renderCalendar()`);
    const d = `${String(tm.getDate()).padStart(2, '0')}.${String(tm.getMonth() + 1).padStart(2, '0')}.${tm.getFullYear()}`;
    assert.ok(!cell(d).classes.includes('disabled'));
    assert.ok(cell(d).tag.includes('onclick="selectDate(this, event)"'));
});

test('будущий день - недоступная кнопка (disabled)', () => {
    const { run, cell } = setup();
    const today = new Date();
    run(`setCalendarDate(new Date(${today.getFullYear()}, ${today.getMonth()}, ${today.getDate()}))`);
    // послезавтра (завтра уже доступно); месяц - того дня
    const next = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 2);
    run(`currentDate = new Date(${next.getFullYear()}, ${next.getMonth()}, 1); renderCalendar()`);
    const d = `${String(next.getDate()).padStart(2, '0')}.${String(next.getMonth() + 1).padStart(2, '0')}.${next.getFullYear()}`;
    assert.ok(/ disabled>/.test(cell(d).tag));
    assert.ok(cell(d).tag.includes('tabindex="-1"'));
});

test('Tab попадает ровно на один день: дату курса', () => {
    const { run, html, cell } = setup();
    run('setCalendarDate(new Date(2026, 3, 14))');
    assert.equal((html().match(/tabindex="0"/g) || []).length, 1);
    assert.ok(cell('14.04.2026').tag.includes('tabindex="0"'));
    // в месяце без даты курса - 1-е число
    run('currentDate = addMonths(currentDate, -1); renderCalendar()');
    assert.ok(cell('01.03.2026').tag.includes('tabindex="0"'));
});

test('стрелки, Home/End и PageUp/PageDown двигают фокус по дням и месяцам', () => {
    const { run, key, focused, header, dateInput } = setup();
    run('initCalendar()'); // подписка на клавиатуру
    run('setCalendarDate(new Date(2026, 3, 30))'); // четверг
    assert.ok(key('30.04.2026', 'ArrowRight'));
    assert.equal(focused.date, '01.05.2026');
    assert.equal(header(), 'Май 2026');
    key('01.05.2026', 'ArrowUp');
    assert.equal(focused.date, '24.04.2026');
    key('24.04.2026', 'Home'); // пятница -> понедельник
    assert.equal(focused.date, '20.04.2026');
    key('20.04.2026', 'End');
    assert.equal(focused.date, '26.04.2026');
    key('31.03.2026', 'PageUp'); // 31 марта - 1 месяц = 28 февраля
    assert.equal(focused.date, '28.02.2026');
    key('28.02.2026', 'PageUp', { shift: true });
    assert.equal(focused.date, '28.02.2025');
    // перемещение фокуса дату курса не меняет
    assert.equal(dateInput.events.length, 0);
    // посторонняя клавиша не перехватывается
    assert.equal(key('28.02.2025', 'a'), false);
});

test('с клавиатуры дальше завтра не уйти: фокус останавливается на завтра', () => {
    const { run, key, focused } = setup();
    const t = new Date();
    const tm = new Date(t.getFullYear(), t.getMonth(), t.getDate() + 1);
    const fmt = (d) => `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${d.getFullYear()}`;
    run('initCalendar()'); // подписка на клавиатуру
    run(`setCalendarDate(new Date(${t.getFullYear()}, ${t.getMonth()}, ${t.getDate()}))`);
    key(fmt(t), 'ArrowDown');
    assert.equal(focused.date, fmt(tm));
    key(fmt(tm), 'PageDown', { shift: true });
    assert.equal(focused.date, fmt(tm));
});

test('Shift+Enter делает день референсным и не трогает дату курса', () => {
    const { run, key, dateInput, refInput } = setup();
    run('initCalendar()'); // подписка на клавиатуру
    dateInput.value = '10.04.2026';
    run('setCalendarDate(new Date(2026, 3, 10))');
    assert.ok(key('03.04.2026', 'Enter', { shift: true }));
    assert.equal(refInput.value, '03.04.2026');
    assert.equal(dateInput.value, '10.04.2026');
    assert.equal(dateInput.events.length, 0);
});

test('кнопки листания по годам и объявление месяца для диктора', () => {
    const { run, header, buttons, live } = setup();
    run('setCalendarDate(new Date(2026, 5, 10))');
    assert.equal(live.textContent, '', 'смена даты курса месяц не объявляет');
    buttons['calendar-prev-year'].click();
    assert.equal(header(), 'Июнь 2025');
    assert.equal(live.textContent, 'Июнь 2025');
    buttons['calendar-next-year'].click();
    assert.equal(header(), 'Июнь 2026');
});
