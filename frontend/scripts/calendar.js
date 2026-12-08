/**
 * Календарь для выбора даты с выделением выходных.
 * Дни - кнопки с полной датой в названии, с клавиатуры: стрелки - день и
 * неделя, Home/End - начало и конец недели, PageUp/PageDown - месяц
 * (с Shift - год), Enter - дата курса, Shift+Enter - референсная дата
 */

let currentDate = new Date();
let selectedDate = null;
let referenceDate = null; // обводится рамкой в календаре
// День, на который попадает Tab (у остальных дней tabindex="-1")
let focusDate = null;
// Месяц сменили кнопкой листания: его название объявит экранный диктор
let announceMonth = false;
// Дата курса до первого щелчка по дню: если щелчок окажется началом
// двойного клика, selectReferenceDate вернёт её на место
let dateBeforeClick = null;
// День, в который календарь отрисован в последний раз (ДД.ММ.ГГГГ)
let renderedDay = '';

const MONTH_NAMES = [
    'Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь',
    'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'
];
const MONTH_NAMES_OF = [
    'января', 'февраля', 'марта', 'апреля', 'мая', 'июня',
    'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'
];
// Европейский порядок: 0 = понедельник, 6 = воскресенье
const WEEKDAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
const WEEKDAYS_FULL = ['понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота', 'воскресенье'];
const CALENDAR_HINT = 'Щелчок - дата курса. Двойной щелчок или Shift+Enter - референсная дата';

// Кнопки листания: id, подпись, сдвиг в месяцах, путь стрелки
const CALENDAR_NAV = [
    ['calendar-prev-year', 'Год назад', -12, 'M6.5 2.5 3 6l3.5 3.5M10 2.5 6.5 6 10 9.5'],
    ['calendar-prev', 'Предыдущий месяц', -1, 'M7.5 2.5 4 6l3.5 3.5'],
    ['calendar-next', 'Следующий месяц', 1, 'M4.5 2.5 8 6 4.5 9.5'],
    ['calendar-next-year', 'Год вперёд', 12, 'M2 2.5 5.5 6 2 9.5M5.5 2.5 9 6 5.5 9.5']
];

/**
 * Инициализация календаря
 */
function initCalendar() {
    const calendar = document.getElementById('calendar');

    if (!calendar) {
        console.error('Calendar element not found');
        return;
    }

    // Устанавливаем текущую дату по умолчанию
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    currentDate = new Date(today.getFullYear(), today.getMonth(), 1);
    selectedDate = today;
    focusDate = today;

    // Инициализация отображения
    renderCalendar();

    // Клавиатура: контейнер не перерисовывается, подписка одна на всё время
    calendar.addEventListener('keydown', onCalendarKeydown);

    // Программу оставили открытой на ночь: возврат в окно или наведение на
    // календарь перерисовывает его, если наступил новый день
    calendar.addEventListener('pointerenter', refreshCalendarOnNewDay);
    window.addEventListener('focus', refreshCalendarOnNewDay);
}

/**
 * Перерисовывает календарь, если с последней отрисовки сменился день:
 * иначе новый сегодняшний день остался бы «будущим» и не выбирался щелчком
 */
function refreshCalendarOnNewDay() {
    if (formatDate(new Date()) !== renderedDay) {
        renderCalendar();
    }
}

/**
 * Дата без времени
 * @param {Date} date
 * @returns {Date}
 */
function dayOf(date) {
    return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

/**
 * Сдвиг на months месяцев с тем же числом; 31 января + 1 месяц = 28 (29) февраля
 * @param {Date} date
 * @param {number} months
 * @returns {Date}
 */
function shiftMonthsKeepDay(date, months) {
    const first = new Date(date.getFullYear(), date.getMonth() + months, 1);
    const days = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
    return new Date(first.getFullYear(), first.getMonth(), Math.min(date.getDate(), days));
}

/**
 * Рендерит календарь
 * @param {boolean} [moveFocus] - поставить фокус на день, куда попадает Tab
 */
function renderCalendar(moveFocus = false) {
    const calendar = document.getElementById('calendar');
    if (!calendar) return;

    const year = currentDate.getFullYear();
    const month = currentDate.getMonth();

    const firstDay = getFirstDayOfMonth(currentDate);
    const lastDay = getLastDayOfMonth(currentDate);
    const firstDayWeekJS = firstDay.getDay(); // 0 = воскресенье, 1 = понедельник, ..., 6 = суббота
    // Конвертируем в европейский формат: понедельник = 0, воскресенье = 6
    const firstDayWeek = firstDayWeekJS === 0 ? 6 : firstDayWeekJS - 1;
    const daysInMonth = lastDay.getDate();
    const caption = `${MONTH_NAMES[month]} ${year}`;

    // innerHTML ниже пересоздаёт кнопки: запоминаем, где был фокус, чтобы
    // с клавиатуры можно было листать и ходить по дням дальше
    const active = document.activeElement;
    const focusedNavId = active && active.id;
    const dayHadFocus = Boolean(active && typeof active.getAttribute === 'function' &&
        active.getAttribute('data-date') &&
        typeof calendar.contains === 'function' && calendar.contains(active));

    const today = new Date();
    today.setHours(0, 0, 0, 0);
    renderedDay = formatDate(today);
    // Завтра выбрать можно: курс на него ЦБ ставит днём раньше
    const lastSelectable = lastRateDay();

    // День, на который попадает Tab: выбранный с клавиатуры, иначе дата курса,
    // иначе сегодня, иначе 1-е число; дни после завтра фокус не получают
    const inMonth = (d) => d && d.getFullYear() === year && d.getMonth() === month && d <= lastSelectable;
    let tabDay = [focusDate, selectedDate, today].find(inMonth);
    if (!tabDay && new Date(year, month, 1) <= lastSelectable) tabDay = new Date(year, month, 1);
    const tabTime = tabDay ? tabDay.getTime() : null;

    const navButton = ([id, label, , path]) =>
        `<button type="button" class="calendar-nav-btn" id="${id}" aria-label="${label}" title="${label}"><svg viewBox="0 0 12 12" aria-hidden="true"><path d="${path}"/></svg></button>`;

    let html = `
        <div class="calendar-header">
            ${navButton(CALENDAR_NAV[0])}${navButton(CALENDAR_NAV[1])}
            <div class="calendar-month-year">${caption}</div>
            ${navButton(CALENDAR_NAV[2])}${navButton(CALENDAR_NAV[3])}
        </div>
        <div class="calendar-weekdays" aria-hidden="true">
    `;

    // Заголовки дней недели (индексы: 0=Пн, 1=Вт, 2=Ср, 3=Чт, 4=Пт, 5=Сб, 6=Вс).
    // Скрыты от экранного диктора: день недели есть в названии каждого дня
    WEEKDAYS.forEach((day, index) => {
        const isWeekend = index === 5 || index === 6; // Суббота (5) или воскресенье (6)
        html += `<div class="calendar-weekday ${isWeekend ? 'weekend' : ''}">${day}</div>`;
    });

    html += `</div><div class="calendar-days" role="group" aria-label="${caption}" aria-describedby="calendar-hint" title="${CALENDAR_HINT}">`;

    // Пустые ячейки до первого дня месяца
    for (let i = 0; i < firstDayWeek; i++) {
        html += '<div class="calendar-day other-month" aria-hidden="true"></div>';
    }

    // Дни месяца
    for (let day = 1; day <= daysInMonth; day++) {
        const date = new Date(year, month, day);
        const weekdayIndex = (firstDayWeek + day - 1) % 7;
        const isWeekendDay = isWeekend(date);
        const isToday = date.getTime() === today.getTime();
        const isSelected = selectedDate &&
            date.getTime() === selectedDate.getTime();
        const isReference = referenceDate &&
            date.getTime() === referenceDate.getTime();
        const isFuture = date > lastSelectable;

        let classes = 'calendar-day';
        if (isWeekendDay) classes += ' weekend';
        if (isToday) classes += ' today';
        if (isSelected) classes += ' selected';
        if (isReference) classes += ' reference';
        if (isFuture) classes += ' disabled';

        // Название для экранного диктора: «8 декабря 2026, вторник: дата курса»
        const marks = [isSelected && 'дата курса', isReference && 'референсная дата'].filter(Boolean).join(', ');
        const label = `${day} ${MONTH_NAMES_OF[month]} ${year}, ${WEEKDAYS_FULL[weekdayIndex]}${marks ? `: ${marks}` : ''}`;
        const title = isReference ? ' title="Референсная дата"' : '';
        const current = isToday ? ' aria-current="date"' : '';
        const tabindex = date.getTime() === tabTime ? '0' : '-1';
        const handlers = isFuture ? ' disabled' : ' onclick="selectDate(this, event)" ondblclick="selectReferenceDate(this)"';
        html += `<button type="button" class="${classes}" data-date="${formatDate(date)}" tabindex="${tabindex}" aria-label="${label}"${current}${title}${handlers}>${day}</button>`;
    }

    html += `</div><span id="calendar-hint" class="sr-only">${CALENDAR_HINT}</span>`;

    calendar.innerHTML = html;

    // Обработчики листания
    for (const [id, , step] of CALENDAR_NAV) {
        const btn = document.getElementById(id);
        if (btn) {
            btn.addEventListener('click', () => {
                currentDate = addMonths(currentDate, step);
                announceMonth = true;
                renderCalendar();
            });
        }
    }

    // Название нового месяца объявляет отдельная область вне календаря:
    // сам календарь перерисовывается целиком, и его текст диктор не заметит
    if (announceMonth) {
        announceMonth = false;
        const live = document.getElementById('calendar-live');
        if (live) live.textContent = caption;
    }

    if (dayHadFocus || moveFocus) {
        const day = typeof calendar.querySelector === 'function' && calendar.querySelector('[tabindex="0"]');
        if (day) day.focus();
    } else if (focusedNavId && CALENDAR_NAV.some(([id]) => id === focusedNavId)) {
        const btn = document.getElementById(focusedNavId);
        if (btn) btn.focus();
    }
}

/**
 * Клавиатура на днях календаря
 * @param {KeyboardEvent} e
 */
function onCalendarKeydown(e) {
    const el = e.target;
    const dateStr = el && typeof el.getAttribute === 'function' && el.getAttribute('data-date');
    if (!dateStr || e.altKey || e.ctrlKey || e.metaKey) return;
    const date = parseDate(dateStr);
    if (!date) return;

    // Shift+Enter: день становится референсным, дата курса не меняется
    if (e.key === 'Enter' && e.shiftKey) {
        e.preventDefault();
        dateBeforeClick = null;
        focusDate = dayOf(date);
        selectReferenceDate(el);
        return;
    }

    const weekday = (date.getDay() + 6) % 7;
    const dayShift = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7, Home: -weekday, End: 6 - weekday };
    let next;
    if (e.key in dayShift) {
        next = new Date(date.getFullYear(), date.getMonth(), date.getDate() + dayShift[e.key]);
    } else if (e.key === 'PageUp' || e.key === 'PageDown') {
        next = shiftMonthsKeepDay(date, (e.key === 'PageUp' ? -1 : 1) * (e.shiftKey ? 12 : 1));
    } else {
        return;
    }
    e.preventDefault();

    const lastSelectable = lastRateDay();
    if (next > lastSelectable) next = lastSelectable; // дни после завтра недоступны
    focusDate = next;
    currentDate = new Date(next.getFullYear(), next.getMonth(), 1);
    renderCalendar(true);
}

/**
 * Выбирает дату в календаре
 * @param {HTMLElement} element - Элемент дня календаря
 * @param {MouseEvent} [event] - Событие щелчка: detail - номер щелчка в серии
 */
function selectDate(element, event) {
    const dateStr = element.getAttribute('data-date');
    if (!dateStr) return;

    const dateInput = document.getElementById('date-input');
    if (!dateInput || !parseDate(dateStr)) return;

    // Второй щелчок двойного клика дату курса не трогает: этот день станет
    // референсным в selectReferenceDate
    if (event && event.detail > 1) return;
    dateBeforeClick = dateInput.value;

    // Тот же путь, что ручной ввод: обработчик input поля (main.js) проверит
    // дату, отметит её в календаре, запросит курс и снимет прежнюю ошибку
    dateInput.value = dateStr;
    dateInput.dispatchEvent(new Event('input', { bubbles: true }));
}

/**
 * Двойной клик по дню: этот день становится референсной датой
 * @param {HTMLElement} element - Элемент дня календаря
 */
function selectReferenceDate(element) {
    const dateStr = element.getAttribute('data-date');
    const refInput = document.getElementById('ref-date-input');
    if (!dateStr || !refInput || !parseDate(dateStr)) return;

    // Первый щелчок двойного клика уже поставил этот день датой курса.
    // Возвращаем прежнюю дату курса, иначе обе даты совпадут и сравнивать
    // будет нечего
    const dateInput = document.getElementById('date-input');
    const shownMonth = currentDate;
    if (dateInput && dateBeforeClick !== null && dateInput.value === dateStr) {
        dateInput.value = dateBeforeClick;
        dateInput.dispatchEvent(new Event('input', { bubbles: true }));
    }
    dateBeforeClick = null;

    // Тот же путь, что ручной ввод референсной даты
    refInput.value = dateStr;
    refInput.dispatchEvent(new Event('input', { bubbles: true }));

    // Возврат даты курса перелистнул бы календарь на её месяц, и только что
    // отмеченный день пропал бы из виду: остаёмся на месяце, где щёлкнули
    if (currentDate !== shownMonth) {
        currentDate = shownMonth;
        focusDate = parseDate(dateStr);
        renderCalendar();
    }
}

/**
 * Помечает референсную дату в календаре (показанный месяц не меняется)
 * @param {Date|null} date - Референсная дата или null, чтобы снять пометку
 */
function setCalendarReference(date) {
    referenceDate = (date instanceof Date && !isNaN(date))
        ? dayOf(date)
        : null;
    renderCalendar();
}

/**
 * Устанавливает текущую дату в календаре
 * @param {Date} date - Дата для установки
 */
function setCalendarDate(date) {
    if (!(date instanceof Date) || isNaN(date)) {
        return;
    }

    currentDate = new Date(date.getFullYear(), date.getMonth(), 1);
    // Нормализуем до полуночи: сравнение selected-ячейки идёт через getTime(),
    // дата с ненулевым временем (например new Date()) никогда бы не совпала
    selectedDate = dayOf(date);
    focusDate = selectedDate;
    renderCalendar();
}
