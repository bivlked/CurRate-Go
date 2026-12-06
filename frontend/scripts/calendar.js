/**
 * Календарь для выбора даты с выделением выходных
 */

let currentDate = new Date();
let selectedDate = null;
let referenceDate = null; // обводится рамкой в календаре
// Дата курса до первого щелчка по дню: если щелчок окажется началом
// двойного клика, selectReferenceDate вернёт её на место
let dateBeforeClick = null;
// День, в который календарь отрисован в последний раз (ДД.ММ.ГГГГ)
let renderedDay = '';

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
    
    // Инициализация отображения
    renderCalendar();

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
 * Рендерит календарь
 */
function renderCalendar() {
    const calendar = document.getElementById('calendar');
    if (!calendar) return;
    
    const year = currentDate.getFullYear();
    const month = currentDate.getMonth();
    
    // Заголовок календаря
    const monthNames = [
        'Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь',
        'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'
    ];
    
    const firstDay = getFirstDayOfMonth(currentDate);
    const lastDay = getLastDayOfMonth(currentDate);
    const firstDayWeekJS = firstDay.getDay(); // 0 = воскресенье, 1 = понедельник, ..., 6 = суббота
    // Конвертируем в европейский формат: понедельник = 0, воскресенье = 6
    const firstDayWeek = firstDayWeekJS === 0 ? 6 : firstDayWeekJS - 1;
    const daysInMonth = lastDay.getDate();
    
    // Названия дней недели (европейский формат: начинается с понедельника)
    const weekdays = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
    
    // innerHTML ниже пересоздаёт кнопки листания: запоминаем, была ли одна
    // из них в фокусе, чтобы с клавиатуры можно было листать дальше
    const focusedNavId = document.activeElement && document.activeElement.id;

    let html = `
        <div class="calendar-header">
            <button type="button" class="calendar-nav-btn" id="calendar-prev" aria-label="Предыдущий месяц" title="Предыдущий месяц"><svg viewBox="0 0 12 12" aria-hidden="true"><path d="M7.5 2.5 4 6l3.5 3.5"/></svg></button>
            <div class="calendar-month-year">${monthNames[month]} ${year}</div>
            <button type="button" class="calendar-nav-btn" id="calendar-next" aria-label="Следующий месяц" title="Следующий месяц"><svg viewBox="0 0 12 12" aria-hidden="true"><path d="M4.5 2.5 8 6 4.5 9.5"/></svg></button>
        </div>
        <div class="calendar-weekdays">
    `;
    
    // Заголовки дней недели (индексы: 0=Пн, 1=Вт, 2=Ср, 3=Чт, 4=Пт, 5=Сб, 6=Вс)
    weekdays.forEach((day, index) => {
        const isWeekend = index === 5 || index === 6; // Суббота (5) или воскресенье (6)
        html += `<div class="calendar-weekday ${isWeekend ? 'weekend' : ''}">${day}</div>`;
    });
    
    html += '</div><div class="calendar-days">';
    
    // Пустые ячейки до первого дня месяца
    for (let i = 0; i < firstDayWeek; i++) {
        html += '<div class="calendar-day other-month"></div>';
    }
    
    // Дни месяца
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    renderedDay = formatDate(today);
    
    for (let day = 1; day <= daysInMonth; day++) {
        const date = new Date(year, month, day);
        const isWeekendDay = isWeekend(date);
        const isToday = date.getTime() === today.getTime();
        const isSelected = selectedDate && 
            date.getTime() === selectedDate.getTime();
        const isReference = referenceDate &&
            date.getTime() === referenceDate.getTime();
        const isFuture = date > today;
        
        let classes = 'calendar-day';
        if (isWeekendDay) classes += ' weekend';
        if (isToday) classes += ' today';
        if (isSelected) classes += ' selected';
        if (isReference) classes += ' reference';
        if (isFuture) classes += ' disabled';

        const title = isReference ? ' title="Референсная дата"' : '';
        const handlers = isFuture ? '' : 'onclick="selectDate(this, event)" ondblclick="selectReferenceDate(this)"';
        html += `<div class="${classes}" data-date="${formatDate(date)}"${title} ${handlers}>${day}</div>`;
    }
    
    html += '</div>';
    
    calendar.innerHTML = html;
    
    // Обработчики навигации
    const prevBtn = document.getElementById('calendar-prev');
    const nextBtn = document.getElementById('calendar-next');
    
    if (prevBtn) {
        prevBtn.addEventListener('click', () => {
            currentDate = addMonths(currentDate, -1);
            renderCalendar();
        });
    }
    
    if (nextBtn) {
        nextBtn.addEventListener('click', () => {
            currentDate = addMonths(currentDate, 1);
            renderCalendar();
        });
    }

    if (focusedNavId === 'calendar-prev' || focusedNavId === 'calendar-next') {
        const btn = document.getElementById(focusedNavId);
        if (btn) btn.focus();
    }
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
        renderCalendar();
    }
}

/**
 * Помечает референсную дату в календаре (показанный месяц не меняется)
 * @param {Date|null} date - Референсная дата или null, чтобы снять пометку
 */
function setCalendarReference(date) {
    referenceDate = (date instanceof Date && !isNaN(date))
        ? new Date(date.getFullYear(), date.getMonth(), date.getDate())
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
    selectedDate = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    renderCalendar();
}

