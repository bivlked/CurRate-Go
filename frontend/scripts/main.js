/**
 * Основная логика приложения CurRate-Go
 */

// Глобальные переменные
let appInstance = null;

/**
 * Последние полученные курсы для строки сравнения: { rate, actualDate, currency } или null.
 * Обновляются только ответами на актуальные запросы (см. createRatePreview)
 */
const rateState = {
    main: null,
    ref: null
};

let mainPreview = null;
let refPreview = null;

/**
 * Инициализация приложения
 */
function initApp() {
    // Wails автоматически создает window.go.app.App при запуске
    // Ждем инициализации Wails (может быть асинхронной)
    function checkWailsBindings() {
        if (typeof window.go !== 'undefined' && window.go.app && window.go.app.App) {
            appInstance = window.go.app.App;

            mainPreview = createRatePreview({
                inputId: 'date-input',
                boxId: 'rate-preview',
                valueId: 'rate-value',
                stateKey: 'main',
                dateLabel: ''
            });
            refPreview = createRatePreview({
                inputId: 'ref-date-input',
                boxId: 'ref-rate-preview',
                valueId: 'ref-rate-value',
                stateKey: 'ref',
                dateLabel: 'референсную дату '
            });

            // Инициализация компонентов
            initCalendar(); // Сначала календарь
            initDateInput(); // Затем поля дат (запрашивают курсы)
            initReferenceInput();
            initCurrencySelection();
            initAmountInput();
            initConvertButton();
            initCopyButton();
            initAboutButton();

            // Показываем начальное сообщение
            showInfo('Готов к работе', 2000);
            return true;
        }
        return false;
    }

    // Проверяем сразу
    if (checkWailsBindings()) {
        return;
    }

    // Если не готово, ждем с повторными попытками
    let attempts = 0;
    const maxAttempts = 50; // 5 секунд максимум

    const checkInterval = setInterval(() => {
        attempts++;
        if (checkWailsBindings()) {
            clearInterval(checkInterval);
        } else if (attempts >= maxAttempts) {
            clearInterval(checkInterval);
            console.error('Wails bindings not found after', attempts * 100, 'ms');
            showError('Ошибка инициализации приложения. Перезапустите программу.');
        }
    }, 100);
}

/**
 * Подключает к полю маску и проверку даты ДД.ММ.ГГГГ: фильтр клавиш (с учётом
 * выделения), форматирование вставки, автоточки, проверка будущего.
 * Общий код для поля даты курса и поля референсной даты
 * @param {HTMLInputElement} input - Поле даты
 * @param {{onValid: function(string, Date): void, onInvalid: function(): void}} handlers
 *        onValid - дата полная и допустимая; onInvalid - пусто, не дописано или ошибка
 */
function bindDateInput(input, handlers) {
    // Обработчик keydown для валидации ввода
    input.addEventListener('keydown', (e) => {
        // Backspace после точки и Delete перед ней стирают цифру за точкой:
        // саму точку маска сразу вернула бы, и курсор стоял бы на месте
        if ((e.key === 'Backspace' || e.key === 'Delete') && !e.ctrlKey && !e.metaKey &&
            input.selectionStart === input.selectionEnd) {
            const erased = eraseAcrossDot(input.value, input.selectionStart, e.key === 'Delete');
            if (erased) {
                e.preventDefault();
                input.value = erased.value;
                input.dispatchEvent(new Event('input', { bubbles: true }));
                input.setSelectionRange(erased.cursor, erased.cursor);
                return;
            }
        }

        // Разрешаем специальные клавиши и любые сочетания с Ctrl/Cmd
        // (включая вставку Ctrl+V - её форматирует обработчик paste)
        if (e.key === 'Backspace' || e.key === 'Delete' || e.key === 'Tab' ||
            e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'ArrowUp' || e.key === 'ArrowDown' ||
            e.key === 'Home' || e.key === 'End' || e.key === 'Enter' || e.key === 'Escape' ||
            e.ctrlKey || e.metaKey) {
            return;
        }

        // Для остальных символов проверяем валидность
        if (e.key.length === 1) {
            const cursorPos = input.selectionStart || 0;
            const selectionEnd = input.selectionEnd ?? cursorPos;
            if (!isValidDateChar(input.value, e.key, cursorPos, selectionEnd)) {
                e.preventDefault();
            }
        }
    });

    // Обработчик paste для форматирования вставленного текста
    input.addEventListener('paste', (e) => {
        const clipboard = e.clipboardData || window.clipboardData;
        if (!clipboard) return; // вставка без данных (не из буфера): обычный путь
        e.preventDefault();
        // ГГГГ-ММ-ДД, Д.М.ГГГГ и просто цифры (до 8)
        const formatted = normalizePastedDate(clipboard.getData('text'));
        if (formatted) {
            input.value = formatted;

            // Программная установка value не генерирует input: вызываем явно
            input.dispatchEvent(new Event('input', { bubbles: true }));

            setTimeout(() => {
                input.setSelectionRange(formatted.length, formatted.length);
            }, 0);
        }
    });

    // Обработчик input: автоформатирование + валидация
    input.addEventListener('input', () => {
        const value = input.value;
        const cursorPos = input.selectionStart || 0;

        // Автоформатирование даты
        if (!value.includes('.')) {
            const formatted = autoFormatDate(value);
            if (formatted !== value) {
                input.value = formatted;
                const newCursorPos = Math.min(cursorPos + (formatted.length - value.length), formatted.length);
                setTimeout(() => {
                    input.setSelectionRange(newCursorPos, newCursorPos);
                }, 0);
            }
        } else {
            const digits = value.replace(/\D/g, '');
            if (digits.length > 0 && digits.length <= 8) {
                const formatted = autoFormatDate(digits);
                if (formatted !== value) {
                    input.value = formatted;
                    setTimeout(() => {
                        const newCursorPos = Math.min(cursorPos, formatted.length);
                        input.setSelectionRange(newCursorPos, newCursorPos);
                    }, 0);
                }
            }
        }

        const dateStr = input.value.trim();

        // Неполная или неверная дата гасит превью сразу: иначе ответ на
        // запрос для прежней даты показал бы курс рядом с недописанной
        if (!dateStr || !isValidDateFormat(dateStr)) {
            // Недописанная дата - ещё не ошибка, полная и неверная - ошибка
            const complete = dateStr.length === 10;
            if (complete) {
                showError('Неверная дата. Используйте формат ДД.ММ.ГГГГ');
            }
            setFieldInvalid(input, complete);
            handlers.onInvalid();
            return;
        }

        const date = parseDate(dateStr);
        if (isAfterTomorrow(date)) {
            showError('Дата не может быть позже завтрашней');
            setFieldInvalid(input, true);
            handlers.onInvalid();
            return;
        }

        setFieldInvalid(input, false);
        handlers.onValid(dateStr, date);
        // Ошибку снимаем, только когда в порядке обе даты: иначе исправленная
        // референсная дата погасила бы ошибку неверной даты курса, и наоборот
        if (datesAreValid()) {
            clearStatus();
        }
    });

    // При фокусе выделяем дату целиком: её можно сразу перепечатать
    input.addEventListener('focus', () => {
        input.select();
    });
}

/**
 * Отмечает поле ошибочным или снимает отметку: красная рамка и состояние
 * для экранного диктора. Текст ошибки озвучивает строка состояния (#sr-live);
 * ссылки aria-describedby на неё нет: строка общая, и в ней могло остаться
 * чужое сообщение, например об успешном пересчёте
 * @param {HTMLInputElement} input - Поле
 * @param {boolean} invalid - Есть ли ошибка
 */
function setFieldInvalid(input, invalid) {
    if (!input) return;
    input.classList.toggle('error', invalid);
    input.setAttribute('aria-invalid', invalid ? 'true' : 'false');
}

/**
 * Обе даты допустимы: дата курса задана и верна, референсная пуста или верна
 * @returns {boolean}
 */
function datesAreValid() {
    const refInput = document.getElementById('ref-date-input');
    const refEmpty = !refInput || refInput.value.trim() === '';
    return readValidDate('date-input') !== null && (refEmpty || readValidDate('ref-date-input') !== null);
}

/**
 * Возвращает допустимую дату из поля или null (пусто, не дописано, будущее)
 * @param {string} inputId - id поля даты
 * @returns {string|null} Дата ДД.ММ.ГГГГ
 */
function readValidDate(inputId) {
    const input = document.getElementById(inputId);
    const dateStr = input ? input.value.trim() : '';
    if (!dateStr || !isValidDateFormat(dateStr)) {
        return null;
    }
    const date = parseDate(dateStr);
    if (!date || isAfterTomorrow(date)) {
        return null;
    }
    return dateStr;
}

/**
 * Инициализация поля даты курса
 */
function initDateInput() {
    const dateInput = document.getElementById('date-input');
    if (!dateInput) return;

    // Устанавливаем сегодняшнюю дату по умолчанию
    const today = new Date();
    dateInput.value = formatDate(today);
    setCalendarDate(today);

    bindDateInput(dateInput, {
        onValid: (dateStr, date) => {
            setCalendarDate(date);
            mainPreview.request();
        },
        onInvalid: () => mainPreview.invalidate()
    });

    // Кнопка «Сегодня» возвращает дату курса и календарь к сегодняшнему дню
    document.getElementById('today-btn')?.addEventListener('click', () => {
        dateInput.value = formatDate(new Date());
        dateInput.dispatchEvent(new Event('input', { bubbles: true }));
    });

    // Курс на сегодня при запуске
    mainPreview.request();
}

/**
 * Инициализация референсной даты: при запуске - сегодня,
 * кнопка «Сегодня» возвращает её к текущей дате
 */
function initReferenceInput() {
    const refInput = document.getElementById('ref-date-input');
    const todayBtn = document.getElementById('ref-today-btn');
    if (!refInput) return;

    bindDateInput(refInput, {
        onValid: (dateStr, date) => {
            setCalendarReference(date);
            refPreview.request();
        },
        onInvalid: () => {
            setCalendarReference(null);
            refPreview.invalidate();
        }
    });

    const setToday = () => {
        refInput.value = formatDate(new Date());
        refInput.dispatchEvent(new Event('input', { bubbles: true }));
    };

    if (todayBtn) {
        todayBtn.addEventListener('click', setToday);
    }

    setToday();
}

/**
 * Инициализация выбора валюты
 */
function initCurrencySelection() {
    const currencyInputs = document.querySelectorAll('input[name="currency"]');

    currencyInputs.forEach(input => {
        input.addEventListener('change', () => {
            updateAmountSuffix();
            mainPreview.request();
            refPreview.request();
        });
    });

    updateAmountSuffix();
}

// Знаки валют в поле суммы (те же, что models.Currency.Symbol в Go)
const CURRENCY_SIGNS = { USD: '$', EUR: '€', CNY: '¥' };

/**
 * Знак выбранной валюты в поле суммы
 */
function updateAmountSuffix() {
    const suffix = document.getElementById('amount-suffix');
    const currencyInput = document.querySelector('input[name="currency"]:checked');
    if (suffix && currencyInput) {
        suffix.textContent = CURRENCY_SIGNS[currencyInput.value] || currencyInput.value;
    }
}

/**
 * Инициализация поля ввода суммы
 */
function initAmountInput() {
    const amountInput = document.getElementById('amount-input');
    if (!amountInput) return;

    // Обработчик ввода
    amountInput.addEventListener('input', () => {
        const value = amountInput.value.trim();
        setFieldInvalid(amountInput, Boolean(value) && parseAmount(value) === null);
    });

    // Обработчик Enter
    amountInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
            performConvert();
        }
    });
}

/**
 * Инициализация кнопки конвертации
 */
function initConvertButton() {
    const convertBtn = document.getElementById('convert-btn');
    if (!convertBtn) return;

    convertBtn.addEventListener('click', performConvert);
}

// Сумма последнего результата для кнопки «Число» (123553,80), '' - нет результата
let resultNumber = '';

/**
 * Инициализация кнопок копирования
 */
function initCopyButton() {
    const copyBtn = document.getElementById('copy-btn');
    if (!copyBtn) return;

    copyBtn.addEventListener('click', async () => {
        const resultText = document.getElementById('result-text');
        if (!resultText || !resultText.textContent) {
            showWarning('Нет результата для копирования');
            return;
        }

        const success = await copyToClipboard(resultText.textContent);
        if (success) {
            showSuccess('Результат скопирован в буфер обмена', 2000);
        } else {
            showError('Не удалось скопировать в буфер обмена');
        }
    });

    const copyNumberBtn = document.getElementById('copy-number-btn');
    if (!copyNumberBtn) return;
    copyNumberBtn.addEventListener('click', async () => {
        if (!resultNumber) {
            showWarning('Нет результата для копирования');
            return;
        }
        if (await copyToClipboard(resultNumber)) {
            showSuccess(`Скопировано число ${resultNumber}`, 2000);
        } else {
            showError('Не удалось скопировать в буфер обмена');
        }
    });
}

/**
 * Инициализация окна «О программе»
 */
function initAboutButton() {
    const aboutModal = document.getElementById('about-modal');
    const closeBtn = aboutModal?.querySelector('.about-modal-close');
    const sendStarBtn = document.getElementById('send-star-btn');
    const aboutStatus = document.getElementById('about-status');

    if (!aboutModal) return;

    // Ошибка звезды - в самом окне: строка состояния под ним не видна,
    // а фон открытого окна недоступен экранному диктору
    const setAboutStatus = (text) => {
        if (aboutStatus) aboutStatus.textContent = text;
        else if (text) showError(text);
    };

    // Открытие модального окна: пунктом «О программе» в меню значка окна
    // (событие присылает Go), клавишей F1 и щелчком по логотипу
    const openAbout = () => {
        if (!aboutModal.open) {
            setAboutStatus('');
            aboutModal.showModal();
        }
    };
    document.getElementById('start-logo')?.addEventListener('click', openAbout);
    document.addEventListener('keydown', (e) => {
        if (e.key === 'F1') {
            e.preventDefault();
            openAbout();
        }
    });
    window.runtime?.EventsOn?.('about:open', openAbout);

    // Ссылки на сайт и на страницу релизов открывает браузер пользователя:
    // обычный переход увёл бы саму программу (WebView2) со страницы
    // калькулятора. Программа сама ничего не запрашивает, новую версию
    // человек видит на странице релизов
    for (const id of ['about-site-link', 'about-update-link']) {
        const link = document.getElementById(id);
        if (link && typeof window.runtime?.BrowserOpenURL === 'function') {
            link.addEventListener('click', (e) => {
                e.preventDefault();
                window.runtime.BrowserOpenURL(link.href);
            });
        }
    }

    // Закрытие по кнопке ×
    if (closeBtn) {
        closeBtn.addEventListener('click', () => {
            aboutModal.close();
        });
    }

    // Закрытие по клику на backdrop
    aboutModal.addEventListener('click', (e) => {
        if (e.target === aboutModal) {
            aboutModal.close();
        }
    });

    // Кнопка "Отправить звезду"
    if (sendStarBtn) {
        sendStarBtn.addEventListener('click', async () => {
            // Повторные клики во время отправки не шлют вторую звезду
            if (sendStarBtn.disabled) return;
            setAboutStatus('');
            if (appInstance && typeof appInstance.SendStar === 'function') {
                sendStarBtn.disabled = true;
                try {
                    const response = await appInstance.SendStar();
                    if (response.success) {
                        showSuccess('Спасибо за звезду! ⭐', 3000);
                        aboutModal.close();
                    } else {
                        setAboutStatus(response.error || 'Не удалось отправить звезду');
                    }
                } catch (error) {
                    console.error('SendStar error:', error);
                    setAboutStatus('Произошла ошибка при отправке');
                } finally {
                    sendStarBtn.disabled = false;
                }
            } else {
                // Биндинги Wails не подключились (например, страница открыта в браузере)
                setAboutStatus('Нет связи с приложением: звезду отправить не получилось');
            }
        });
    }
}

/**
 * Выполняет конвертацию валюты
 */
async function performConvert() {
    const amountInput = document.getElementById('amount-input');
    const dateInput = document.getElementById('date-input');
    const currencyInput = document.querySelector('input[name="currency"]:checked');
    const convertBtn = document.getElementById('convert-btn');
    const resultCard = document.getElementById('result-card');
    const resultText = document.getElementById('result-text');

    if (!amountInput || !dateInput || !currencyInput || !convertBtn || !resultCard || !resultText) {
        showError('Ошибка: не найдены необходимые элементы интерфейса');
        return;
    }

    // Enter в поле суммы вызывает конвертацию в обход заблокированной кнопки:
    // второй параллельный запрос мог бы перезаписать результат устаревшим
    if (convertBtn.disabled) {
        return;
    }

    // Валидация суммы
    const amount = parseAmount(amountInput.value);
    if (amount === null || amount <= 0) {
        showError('Введите корректную сумму (положительное число)');
        setFieldInvalid(amountInput, true);
        amountInput.focus();
        return;
    }

    // Валидация даты
    const dateStr = dateInput.value.trim();
    if (!dateStr || !isValidDateFormat(dateStr)) {
        showError('Введите корректную дату в формате ДД.ММ.ГГГГ');
        setFieldInvalid(dateInput, true);
        dateInput.focus();
        return;
    }

    const date = parseDate(dateStr);
    if (!date || isAfterTomorrow(date)) {
        showError('Дата не может быть позже завтрашней');
        setFieldInvalid(dateInput, true);
        dateInput.focus();
        return;
    }

    // Референс необязателен: недопустимая референсная дата просто не участвует
    const refDate = readValidDate('ref-date-input') || '';

    // Получаем валюту
    const currency = currencyInput.value;

    // Снимок полей: если их изменят, пока идёт запрос, ответ будет уже не про них
    const inputsNow = () => [
        amountInput.value,
        dateInput.value,
        document.getElementById('ref-date-input')?.value ?? '',
        document.querySelector('input[name="currency"]:checked')?.value
    ].join('|');
    const sentInputs = inputsNow();

    // Блокируем кнопку
    convertBtn.disabled = true;
    convertBtn.textContent = 'Конвертация…';
    clearStatus();

    try {
        // Вызываем метод Go через Wails bindings
        const response = await appInstance.Convert({
            amount: amount,
            currency: currency,
            date: dateStr,
            refDate: refDate
        });

        // Расчёт для прежних значений рядом с новыми вводил бы в заблуждение
        // и ушёл бы в буфер по кнопке «Копировать»
        if (inputsNow() !== sentInputs) {
            resultCard.classList.add('hidden');
            showWarning('Данные изменились, пока шёл расчёт. Нажмите «Конвертировать» ещё раз');
            return;
        }

        if (response.success) {
            renderResult(response);
            // Логотип стоит на месте результата только до первой конвертации
            document.getElementById('start-logo')?.classList.add('hidden');
            resultCard.classList.remove('hidden');
            // Низкое окно (ноутбук с крупным масштабом): результат мог
            // оказаться ниже края, показываем его
            if (typeof resultCard.scrollIntoView === 'function') {
                resultCard.scrollIntoView({ block: 'nearest' });
            }
            // Диктор озвучивает сам результат, а не «выполнена успешно»
            showSuccess('Конвертация выполнена успешно', 2000, describeResultForSpeech());
        } else {
            showError(response.error || 'Ошибка конвертации');
            resultCard.classList.add('hidden');
        }
    } catch (error) {
        console.error('Convert error:', error);
        showError(error.message || 'Произошла ошибка при конвертации');
        resultCard.classList.add('hidden');
    } finally {
        // Разблокируем кнопку
        convertBtn.disabled = false;
        convertBtn.textContent = 'Конвертировать';
    }
}

/**
 * Результат одной фразой для экранного диктора: сумма, курс и сравнение
 * @returns {string}
 */
function describeResultForSpeech() {
    const text = (id) => document.getElementById(id)?.textContent?.trim() || '';
    const refEl = document.getElementById('result-ref');
    const ref = refEl && !refEl.classList.contains('hidden') ? text('result-ref-text') : '';
    // Разделитель «·» диктор читает вслух как знак: заменяем запятой
    const meta = text('result-meta').replace(/ · /g, ', ');
    return [`Результат: ${text('result-amount')}`, meta, ref].filter(Boolean).join('. ');
}

/**
 * Заполняет карточку результата
 * @param {object} response - ConvertResponse из Go
 */
function renderResult(response) {
    // Полная строка результата - для копирования (формат для документов не меняется)
    document.getElementById('result-text').textContent = response.result;
    resultNumber = formatPlainNumber(response.targetAmountRUB);

    const resultAmountEl = document.getElementById('result-amount');
    const resultMetaEl = document.getElementById('result-meta');
    if (resultAmountEl && resultMetaEl) {
        const amountRub = typeof response.targetAmountRUB === 'number' ? response.targetAmountRUB : NaN;
        const rate = typeof response.rate === 'number' ? response.rate : NaN;
        const srcAmount = typeof response.sourceAmount === 'number' ? response.sourceAmount : NaN;
        const symbol = response.currencySymbol || '';
        const requestedDate = response.requestedDate || '';
        const actualDate = response.actualDate || '';

        resultAmountEl.textContent = `${formatNumber(amountRub, 2)} ₽`;

        const dateLine = (actualDate && requestedDate && actualDate !== requestedDate)
            ? `Курс фактически за ${actualDate} (запрошено ${requestedDate})`
            : (actualDate ? `Курс за ${actualDate}` : '');

        resultMetaEl.textContent = `${dateLine}${dateLine ? ' · ' : ''}${symbol}${formatNumber(srcAmount, 2)} по курсу ${formatRate(rate)} ₽`;
    }

    // Сравнение с суммой по референсному курсу. Не показываем, если референса
    // нет или он совпадает с датой курса (сравнивать нечего). Если референс
    // задан, но не посчитался, говорим об этом, а причина - в подсказке
    const refEl = document.getElementById('result-ref');
    const refTextEl = document.getElementById('result-ref-text');
    if (!refEl || !refTextEl) return;

    if (!response.refRequestedDate || response.refRequestedDate === response.requestedDate) {
        refEl.classList.add('hidden');
        return;
    }

    if (!response.hasReference) {
        refEl.className = 'compare result-ref compare-none';
        refTextEl.textContent = 'Сравнение с референсом недоступно';
        refEl.title = response.refError || '';
        console.warn('Reference conversion error:', response.refError);
        return;
    }

    const view = describeAmountComparison(response.refDiffRUB, response.refAmountRUB);
    refEl.className = `compare result-ref ${view.className}`;
    refTextEl.textContent = view.text;
    refEl.title = `Референс ${response.refRequestedDate}: курс ${formatRate(response.refRate)} ₽ (курс ЦБ за ${response.refActualDate})`;
}

/**
 * Превью курса для поля даты: плашка с курсом, свой счётчик запросов и
 * состояние загрузки. Курс попадает в rateState только из ответа на
 * последний запрос; устаревшие ответы отбрасываются
 * @param {{inputId: string, boxId: string, valueId: string, stateKey: 'main'|'ref', dateLabel: string}} cfg
 * @returns {{request: function(): void, invalidate: function(): void, isPending: function(): boolean}}
 */
function createRatePreview(cfg) {
    let requestId = 0;
    let pending = false;

    const box = () => document.getElementById(cfg.boxId);
    const value = () => document.getElementById(cfg.valueId);

    function setPending(isPending) {
        pending = isPending;
        const el = box();
        if (el) el.classList.toggle('loading', isPending);
        renderComparison();
    }

    function show(text, title) {
        const valueEl = value();
        const boxEl = box();
        if (valueEl) valueEl.textContent = text;
        if (boxEl) boxEl.title = title || '';
    }

    const fetchRate = debounce(async (id) => {
        const dateStr = readValidDate(cfg.inputId);
        const currencyInput = document.querySelector('input[name="currency"]:checked');
        if (id !== requestId) return;
        if (!dateStr || !currencyInput || !appInstance) {
            rateState[cfg.stateKey] = null;
            show('…');
            setPending(false);
            return;
        }

        const currency = currencyInput.value;
        try {
            const response = await appInstance.GetRate(currency, dateStr);
            if (id !== requestId) return; // пока ждали, ввод изменился

            if (response.success) {
                rateState[cfg.stateKey] = { rate: response.rate, actualDate: response.actualDate, currency };
                const title = response.actualDate && response.actualDate !== dateStr
                    ? `Курс ЦБ за ${response.actualDate}: на ${cfg.dateLabel}${dateStr} курс не устанавливался`
                    : `Курс ЦБ на ${cfg.dateLabel}${dateStr}`;
                show(`${formatRate(response.rate)} ₽`, title);
            } else {
                rateState[cfg.stateKey] = null;
                show('н/д', response.error || '');
                console.warn('Rate preview error:', response.error);
            }
        } catch (error) {
            if (id !== requestId) return;
            rateState[cfg.stateKey] = null;
            show('н/д', 'Не удалось получить курс');
            console.warn('Rate preview error:', error);
        }
        setPending(false);
    }, 300);

    return {
        // Номер запроса растёт сразу, а не после debounce: ответ, который ещё
        // летит для прежней даты или валюты, становится устаревшим немедленно
        request() {
            requestId++;
            setPending(true);
            fetchRate(requestId);
        },
        // Дата пуста, не дописана или в будущем: гасим курс и ответы в пути
        invalidate() {
            requestId++;
            rateState[cfg.stateKey] = null;
            show('…');
            setPending(false);
        },
        isPending: () => pending
    };
}

/**
 * Обновляет строку сравнения курса с референсом. Пока любой из курсов
 * загружается, сравнение не пересчитывается: прежний текст (верный для
 * прежней пары курсов) приглушён. Иначе после смены валюты пришедший
 * первым курс EUR сравнился бы со старым курсом USD
 */
function renderComparison() {
    const el = document.getElementById('ref-compare');
    const textEl = document.getElementById('ref-compare-text');
    if (!el || !textEl) return;

    const loading = (mainPreview && mainPreview.isPending()) || (refPreview && refPreview.isPending());
    el.classList.toggle('loading', loading);
    el.setAttribute('aria-busy', loading ? 'true' : 'false');
    if (loading) return;

    const main = rateState.main;
    const ref = rateState.ref;
    const comparable = main && ref && main.currency === ref.currency;
    const view = describeRateComparison(comparable ? compareRates(main.rate, ref.rate) : null);

    el.className = `compare ${view.className}`;
    textEl.textContent = view.text;
    const pctWrap = document.getElementById('ref-compare-pct-wrap');
    const pctEl = document.getElementById('ref-compare-pct');
    if (pctWrap && pctEl) {
        pctEl.textContent = view.percent;
        pctWrap.classList.toggle('hidden', !view.percent);
    }
}

// Инициализация при загрузке страницы
document.addEventListener('DOMContentLoaded', () => {
    initApp();
});

