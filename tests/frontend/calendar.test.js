// Тесты календаря frontend/scripts/calendar.js: сетка месяца, выходные,
// будущие дни, листание, выбор дня и фокус на кнопках листания.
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
    const calendar = { innerHTML: '' };
    const dateInput = { value: '', events: [], dispatchEvent(e) { this.events.push(e); } };
    const buttons = {};
    const document = {
        activeElement: null,
        getElementById: (id) => {
            if (id === 'calendar') return calendar;
            if (id === 'date-input') return dateInput;
            if (id === 'calendar-prev' || id === 'calendar-next') {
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
    const ctx = vm.createContext({ document, console, Event: FakeEvent });
    vm.runInContext(utilsSrc, ctx, { filename: path.join(scripts, 'utils.js') });
    vm.runInContext(calendarSrc, ctx, { filename: path.join(scripts, 'calendar.js') });
    const run = (code) => vm.runInContext(code, ctx);
    const html = () => calendar.innerHTML;
    // Ячейка дня по дате ДД.ММ.ГГГГ: строка div целиком
    const cell = (d) => {
        const m = html().match(new RegExp(`<div class="([^"]*)" data-date="${d.replace(/\./g, '\\.')}"[^>]*>`));
        return m ? { classes: m[1].split(' '), tag: m[0] } : null;
    };
    const header = () => (html().match(/calendar-month-year">([^<]+)</) || [])[1];
    return { ctx, run, html, cell, header, buttons, document, dateInput };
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

test('будущий день недоступен и без onclick, прошедший кликается', () => {
    const { run, cell } = setup();
    const today = new Date();
    run(`setCalendarDate(new Date(${today.getFullYear()}, ${today.getMonth()}, ${today.getDate()}))`);
    run('currentDate = addMonths(currentDate, 1); renderCalendar()');
    const next = new Date(today.getFullYear(), today.getMonth() + 1, 1);
    const d = `01.${String(next.getMonth() + 1).padStart(2, '0')}.${next.getFullYear()}`;
    const future = cell(d);
    assert.ok(future.classes.includes('disabled'));
    assert.ok(!future.tag.includes('onclick'));

    run('setCalendarDate(new Date(2026, 0, 15))');
    assert.ok(cell('15.01.2026').tag.includes('onclick="selectDate(this)"'));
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
