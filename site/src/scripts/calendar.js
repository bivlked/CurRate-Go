// Календарь страницы пересчёта - как в программе: месяц с понедельника, выходные выделены,
// дата курса залита, дата сравнения обведена, будущие дни недоступны. Выбор дня ставит
// ту дату, что выбрана переключателем над сеткой. С клавиатуры: стрелки - день и неделя,
// PageUp/PageDown - месяц (с Shift - год), Home/End - начало и конец недели.

const NAMES = {
  ru: {
    months: ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'],
    monthsOf: ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'],
    days: ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'],
    daysFull: ['понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота', 'воскресенье'],
    label: (d, m, y, wd) => `${d} ${m} ${y}, ${wd}`,
    prevYear: 'Год назад',
    prevMonth: 'Предыдущий месяц',
    nextMonth: 'Следующий месяц',
    nextYear: 'Год вперёд',
    grid: 'Календарь',
    isMain: 'дата курса',
    isRef: 'дата сравнения',
  },
  en: {
    months: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
    monthsOf: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
    days: ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'],
    daysFull: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'],
    label: (d, m, y, wd) => `${wd}, ${d} ${m} ${y}`,
    prevYear: 'Previous year',
    prevMonth: 'Previous month',
    nextMonth: 'Next month',
    nextYear: 'Next year',
    grid: 'Calendar',
    isMain: 'rate date',
    isRef: 'comparison date',
  },
};

const pad = (n) => String(n).padStart(2, '0');
const iso = (y, m, d) => `${y}-${pad(m + 1)}-${pad(d)}`;
/** День недели с понедельника: 0 - понедельник, 6 - воскресенье. */
const weekday = (y, m, d) => (new Date(Date.UTC(y, m, d)).getUTCDay() + 6) % 7;
const daysIn = (y, m) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate();

/** Дата ГГГГ-ММ-ДД, сдвинутая на days дней (по UTC, без перехода на летнее время). */
export function shiftDays(day, days) {
  const [y, m, d] = day.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + days));
  return iso(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate());
}

/** Сдвиг на months месяцев; 31 января + 1 месяц = 28 (29) февраля. */
export function shiftMonths(day, months) {
  const [y, m, d] = day.split('-').map(Number);
  const total = y * 12 + (m - 1) + months;
  const ny = Math.floor(total / 12);
  const nm = total % 12;
  return iso(ny, nm, Math.min(d, daysIn(ny, nm)));
}

/** Сетка месяца: недели по 7 ячеек, пустые ячейки - null. */
export function monthGrid(y, m) {
  const cells = Array(weekday(y, m, 1)).fill(null);
  for (let d = 1; d <= daysIn(y, m); d++) cells.push(d);
  while (cells.length % 7) cells.push(null);
  const weeks = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}

/**
 * @param {HTMLElement} root - контейнер календаря (кнопки навигации и сетка рисуются внутри)
 * @param {{ lang: 'ru'|'en', min: string, today: () => string, max?: () => string, onPick: (iso: string, event: MouseEvent) => void }} opts
 * max - последний доступный день (по умолчанию сегодня): курс на завтра ЦБ устанавливает днём раньше.
 */
export function createCalendar(root, { lang, min, today, max = today, onPick }) {
  const t = NAMES[lang];
  let view = today().slice(0, 7); // ГГГГ-ММ показанного месяца
  let focus = today(); // день, на который попадает Tab
  let main = '';
  let ref = '';

  const button = (cls, label, svg) =>
    `<button type="button" class="cal-nav ${cls}" aria-label="${label}" title="${label}"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="${svg}"/></svg></button>`;
  root.innerHTML = `
    <div class="cal-head">
      ${button('py', t.prevYear, 'M8.5 3.5 4 8l4.5 4.5M12.5 3.5 8 8l4.5 4.5')}
      ${button('pm', t.prevMonth, 'M10 3.5 5.5 8l4.5 4.5')}
      <span class="cal-title" aria-live="polite"></span>
      ${button('nm', t.nextMonth, 'M6 3.5 10.5 8 6 12.5')}
      ${button('ny', t.nextYear, 'M3.5 3.5 8 8l-4.5 4.5M7.5 3.5 12 8l-4.5 4.5')}
    </div>
    <table class="cal-grid" role="grid" aria-label="${t.grid}">
      <thead><tr>${t.days.map((d, i) => `<th scope="col" class="${i > 4 ? 'we' : ''}" abbr="${t.daysFull[i]}">${d}</th>`).join('')}</tr></thead>
      <tbody></tbody>
    </table>`;
  const title = root.querySelector('.cal-title');
  const body = root.querySelector('tbody');

  const clamp = (day) => (day > max() ? max() : day < min ? min : day);

  function render(moveFocus = false) {
    const [y, m] = view.split('-').map(Number);
    // Заголовок объявляется экранным чтецом: меняем текст, только если сменился месяц
    const caption = `${t.months[m - 1]} ${y}`;
    if (title.textContent !== caption) title.textContent = caption;
    const now = today();
    const last = max();
    body.innerHTML = monthGrid(y, m - 1)
      .map(
        (week) =>
          `<tr>${week
            .map((d, i) => {
              if (d === null) return '<td></td>';
              const day = iso(y, m - 1, d);
              const cls = [i > 4 && 'we', day === now && 'today', day === main && 'sel', day === ref && 'ref']
                .filter(Boolean)
                .join(' ');
              const off = day > last || day < min;
              const marks = [day === main && t.isMain, day === ref && t.isRef].filter(Boolean).join(', ');
              const label = t.label(d, t.monthsOf[m - 1], y, t.daysFull[i]) + (marks ? `: ${marks}` : '');
              return `<td><button type="button" class="${cls}" data-day="${day}" tabindex="${day === focus ? 0 : -1}" aria-label="${label}"${
                day === now ? ' aria-current="date"' : ''
              }${off ? ' disabled' : ''}>${d}</button></td>`;
            })
            .join('')}</tr>`,
      )
      .join('');
    // День для Tab не в этом месяце: первый доступный день месяца
    if (!body.querySelector('[tabindex="0"]')) {
      const first = body.querySelector('button:not([disabled])');
      if (first) {
        first.tabIndex = 0;
        focus = first.dataset.day;
      }
    }
    if (moveFocus) body.querySelector('[tabindex="0"]')?.focus();
    const atEnd = view >= last.slice(0, 7);
    const atStart = view <= min.slice(0, 7);
    for (const [cls, off] of [['nm', atEnd], ['ny', atEnd], ['pm', atStart], ['py', atStart]]) {
      const b = root.querySelector(`.${cls}`);
      // Кнопка с фокусом становится недоступной: фокус переходит на день сетки, а не на body
      if (off && document.activeElement === b) body.querySelector('[tabindex="0"]')?.focus();
      b.disabled = off;
    }
  }

  function go(day, moveFocus) {
    focus = clamp(day);
    view = focus.slice(0, 7);
    render(moveFocus);
  }

  root.querySelector('.cal-head').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b || b.disabled) return;
    const step = { py: -12, pm: -1, nm: 1, ny: 12 }[[...b.classList].find((c) => c !== 'cal-nav')];
    view = shiftMonths(`${view}-01`, step).slice(0, 7);
    if (`${view}-01` > max()) view = max().slice(0, 7);
    if (view < min.slice(0, 7)) view = min.slice(0, 7);
    render();
  });
  body.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-day]');
    if (!b || b.disabled) return;
    focus = b.dataset.day;
    onPick(b.dataset.day, e);
  });
  body.addEventListener('keydown', (e) => {
    const b = e.target.closest('button[data-day]');
    if (!b || e.altKey || e.ctrlKey || e.metaKey) return; // Alt+стрелка - «назад» браузера
    const day = b.dataset.day;
    const wd = (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7;
    const moves = {
      ArrowLeft: () => shiftDays(day, -1),
      ArrowRight: () => shiftDays(day, 1),
      ArrowUp: () => shiftDays(day, -7),
      ArrowDown: () => shiftDays(day, 7),
      Home: () => shiftDays(day, -wd),
      End: () => shiftDays(day, 6 - wd),
      PageUp: () => shiftMonths(day, e.shiftKey ? -12 : -1),
      PageDown: () => shiftMonths(day, e.shiftKey ? 12 : 1),
    };
    if (!moves[e.key]) return;
    e.preventDefault();
    go(moves[e.key](), true);
  });

  render();

  return {
    /** Отметить дату курса и дату сравнения (ГГГГ-ММ-ДД или ''); новая дата курса показывает свой месяц. */
    set(next) {
      const moved = next.main && next.main !== main;
      main = next.main;
      ref = next.ref;
      if (moved) {
        focus = clamp(main); // дата раньше первого курса: сетка остаётся доступной с клавиатуры
        view = focus.slice(0, 7);
      }
      // Выбор с клавиатуры: фокус остаётся на дне после перерисовки
      render(body.contains(document.activeElement));
    },
  };
}
