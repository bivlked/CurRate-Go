// Тесты превью курсов и строки сравнения из frontend/scripts/main.js:
// гонки ответов GetRate при смене дат и валюты.
// Запуск: node --test tests/frontend/main.test.js
// main.js работает с DOM, поэтому подставляем минимальный фейковый DOM
// и GetRate, ответами которого тест управляет вручную
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const scripts = path.join(__dirname, '..', '..', 'frontend', 'scripts');
const utilsSrc = fs.readFileSync(path.join(scripts, 'utils.js'), 'utf8');
const mainSrc = fs.readFileSync(path.join(scripts, 'main.js'), 'utf8');

function fakeElement() {
    const classes = new Set();
    const attrs = {};
    const handlers = {};
    return {
        addEventListener: (type, fn) => { (handlers[type] ||= []).push(fn); },
        fire: (type, e = {}) => (handlers[type] || []).forEach(fn => fn(e)),
        dispatchEvent: (e) => (handlers[e.type] || []).forEach(fn => fn(e)),
        value: '',
        textContent: '',
        title: '',
        get className() { return [...classes].join(' '); },
        set className(v) { classes.clear(); v.split(/\s+/).filter(Boolean).forEach(c => classes.add(c)); },
        classList: {
            add: (c) => classes.add(c),
            remove: (c) => classes.delete(c),
            contains: (c) => classes.has(c),
            toggle: (c, force) => { (force ?? !classes.has(c)) ? classes.add(c) : classes.delete(c); }
        },
        setAttribute: (k, v) => { attrs[k] = String(v); },
        getAttribute: (k) => attrs[k],
        removeAttribute: (k) => { delete attrs[k]; }
    };
}

function setup() {
    const ids = ['date-input', 'ref-date-input', 'rate-preview', 'rate-value', 'ref-rate-preview',
        'ref-rate-value', 'ref-compare', 'ref-compare-text', 'ref-compare-pct-wrap', 'ref-compare-pct',
        'amount-input', 'convert-btn', 'result-card', 'result-text', 'result-amount', 'result-meta',
        'result-ref', 'result-ref-text', 'start-logo', 'today-btn', 'about-modal', 'about-site-link', 'about-update-link',
        'send-star-btn', 'about-status', 'amount-suffix', 'copy-btn', 'copy-number-btn'];
    const els = Object.fromEntries(ids.map(id => [id, fakeElement()]));
    const modal = els['about-modal'];
    modal.opened = 0;
    modal.open = false;
    // opened считает каждый вызов: так видно, что уже открытое окно
    // main.js второй раз не открывает
    modal.showModal = () => {
        modal.open = true;
        modal.opened++;
    };
    modal.close = () => { modal.open = false; };
    modal.querySelector = () => null;
    const currency = { value: 'USD' };
    const calls = []; // ответы GetRate, которые тест разрешает вручную

    const docHandlers = {};
    const wailsEvents = {}; // подписки страницы на события Go (runtime.EventsOn)
    const document = {
        getElementById: (id) => els[id] || null,
        querySelector: (sel) => (sel === 'input[name="currency"]:checked' ? currency : null),
        addEventListener: (type, fn) => { (docHandlers[type] ||= []).push(fn); }
    };
    const opened = []; // адреса, переданные браузеру системы (runtime.BrowserOpenURL)
    const window = { runtime: {
        EventsOn: (name, fn) => { wailsEvents[name] = fn; },
        BrowserOpenURL: (url) => { opened.push(url); }
    } };
    const ctx = vm.createContext({ console, setTimeout, clearTimeout, document, window, Event });
    vm.runInContext(utilsSrc, ctx, { filename: path.join(scripts, 'utils.js') });
    vm.runInContext(mainSrc, ctx, { filename: path.join(scripts, 'main.js') });
    ctx.__getRate = (cur, date) => new Promise(resolve => calls.push({ cur, date, resolve }));
    vm.runInContext(`
        appInstance = { GetRate: (c, d) => __getRate(c, d) };
        mainPreview = createRatePreview({ inputId: 'date-input', boxId: 'rate-preview', valueId: 'rate-value', stateKey: 'main', dateLabel: '' });
        refPreview = createRatePreview({ inputId: 'ref-date-input', boxId: 'ref-rate-preview', valueId: 'ref-rate-value', stateKey: 'ref', dateLabel: 'референсную дату ' });
    `, ctx);

    els['date-input'].value = '01.10.2026';
    els['ref-date-input'].value = '02.10.2026';

    const run = (code) => vm.runInContext(code, ctx);
    // строка сравнения целиком, как её видит пользователь: текст и процент в скобках
    const compare = () => els['ref-compare-text'].textContent +
        (els['ref-compare-pct-wrap'].classList.contains('hidden') ? '' : ` (${els['ref-compare-pct'].textContent})`);
    const keydown = (key) => {
        const e = { key, prevented: false, preventDefault() { this.prevented = true; } };
        (docHandlers.keydown || []).forEach(fn => fn(e));
        return e;
    };
    return { els, currency, calls, run, compare, keydown, wailsEvents, opened };
}

// debounce превью - 300 мс; ждём срабатывания и разбора промисов
const afterDebounce = () => new Promise(r => setTimeout(r, 350));
const flush = () => new Promise(r => setImmediate(r));

function answer(call, rate) {
    call.resolve({ success: true, rate, actualDate: call.date });
}

test('смена валюты: курс, пришедший первым, не сравнивается со старым курсом другой валюты', async () => {
    const { els, currency, calls, run, compare } = setup();

    run('mainPreview.request(); refPreview.request();');
    await afterDebounce();
    assert.equal(calls.length, 2);
    answer(calls[0], 80);
    answer(calls[1], 80);
    await flush();
    assert.equal(compare(), 'Совпадает с референсом');

    // USD -> EUR: курс на дату приходит раньше референсного
    currency.value = 'EUR';
    run('mainPreview.request(); refPreview.request();');
    await afterDebounce();
    const [eurMain, eurRef] = calls.slice(2);
    assert.equal(eurMain.cur, 'EUR');
    answer(eurMain, 90);
    await flush();
    // раньше здесь было «Выше референса на 10,0000 ₽ (12,50%)»: EUR против USD
    assert.equal(compare(), 'Совпадает с референсом', 'сравнение не пересчитывается, пока референс грузится');
    assert.ok(els['ref-compare'].classList.contains('loading'));
    assert.equal(els['ref-compare'].getAttribute('aria-busy'), 'true');

    answer(eurRef, 85);
    await flush();
    assert.equal(compare(), 'Выше референса на 5,0000 ₽ (5,88%)');
    assert.ok(!els['ref-compare'].classList.contains('loading'));
    assert.equal(els['ref-compare'].getAttribute('aria-busy'), 'false');
});

test('ответ на устаревший запрос отбрасывается', async () => {
    const { els, calls, run, compare } = setup();

    run('mainPreview.request(); refPreview.request();');
    await afterDebounce();
    answer(calls[1], 80); // референс

    // пока первый запрос курса в пути, дата меняется
    els['date-input'].value = '05.10.2026';
    run('mainPreview.request();');
    await afterDebounce();
    answer(calls[2], 82); // актуальный ответ на 05.10
    await flush();
    answer(calls[0], 999); // запоздалый ответ на 01.10
    await flush();

    assert.equal(els['rate-value'].textContent, '82,0000 ₽');
    assert.equal(compare(), 'Выше референса на 2,0000 ₽ (2,50%)');
    assert.equal(els['ref-compare-pct'].textContent, '2,50%');
});

test('недописанная дата гасит курс и сравнение, ответ в пути игнорируется', async () => {
    const { els, calls, run } = setup();

    run('mainPreview.request(); refPreview.request();');
    await afterDebounce();
    answer(calls[0], 80);
    answer(calls[1], 80);
    await flush();

    els['ref-date-input'].value = '03.10.2026';
    run('refPreview.request();');
    await afterDebounce();
    els['ref-date-input'].value = '03.10.20';
    run('refPreview.invalidate();');
    answer(calls[2], 70); // ответ на 03.10 пришёл после того, как дату начали править
    await flush();

    assert.equal(els['ref-rate-value'].textContent, '…');
    assert.equal(els['ref-compare-text'].textContent, 'Сравнение недоступно');
    assert.ok(els['ref-compare-pct-wrap'].classList.contains('hidden'), 'без процента скобки скрыты');
});

test('ошибка GetRate: «н/д» и «Сравнение недоступно»', async () => {
    const { els, calls, run } = setup();

    run('mainPreview.request(); refPreview.request();');
    await afterDebounce();
    answer(calls[0], 80);
    calls[1].resolve({ success: false, error: 'ЦБ РФ не публиковал курсы на выбранную дату' });
    await flush();

    assert.equal(els['ref-rate-value'].textContent, 'н/д');
    assert.equal(els['ref-rate-preview'].title, 'ЦБ РФ не публиковал курсы на выбранную дату');
    assert.equal(els['ref-compare-text'].textContent, 'Сравнение недоступно');
});

test('процент в скобках скрывается, когда курсы снова совпали', async () => {
    const { els, calls, run, compare } = setup();

    run('mainPreview.request(); refPreview.request();');
    await afterDebounce();
    answer(calls[0], 81);
    answer(calls[1], 80);
    await flush();
    assert.equal(compare(), 'Выше референса на 1,0000 ₽ (1,25%)');
    assert.ok(!els['ref-compare-pct-wrap'].classList.contains('hidden'));

    els['date-input'].value = '02.10.2026';
    run('mainPreview.request();');
    await afterDebounce();
    answer(calls[2], 80);
    await flush();
    assert.equal(compare(), 'Совпадает с референсом');
    assert.ok(els['ref-compare-pct-wrap'].classList.contains('hidden'));
});

test('подсказка у курса: дата и курс прошлого рабочего дня на выходной', async () => {
    const { els, calls, run } = setup();

    run('mainPreview.request(); refPreview.request();');
    await afterDebounce();
    answer(calls[0], 80);
    calls[1].resolve({ success: true, rate: 80, actualDate: '01.10.2026' });
    await flush();

    assert.equal(els['rate-preview'].title, 'Курс ЦБ на 01.10.2026');
    assert.equal(els['ref-rate-preview'].title,
        'Курс ЦБ за 01.10.2026: на референсную дату 02.10.2026 курс не устанавливался');

    els['ref-date-input'].value = '01.10.2026';
    run('refPreview.request();');
    await afterDebounce();
    answer(calls[2], 80);
    await flush();
    assert.equal(els['ref-rate-preview'].title, 'Курс ЦБ на референсную дату 01.10.2026');
});

// Ответ Convert с референсом: 1000 USD, курс 81,5381, референс 80,9012
function convertResponse(extra) {
    return Object.assign({
        success: true, result: '81 538,10 руб. ($1 000,00 по курсу 81,5381)',
        targetAmountRUB: 81538.1, rate: 81.5381, sourceAmount: 1000, currencySymbol: '$',
        requestedDate: '05.10.2026', actualDate: '03.10.2026',
        hasReference: true, refRate: 80.9012, refAmountRUB: 80901.2, refDiffRUB: 636.9,
        refRequestedDate: '04.10.2026', refActualDate: '03.10.2026', refError: ''
    }, extra);
}

test('renderResult: строка сравнения суммы, её подсказка и скрытие', () => {
    const { els, run } = setup();
    const render = (resp) => { run(`renderResult(${JSON.stringify(resp)})`); };
    const ref = els['result-ref'];
    const nbsp = (str) => str.replace(/\s/g, ' ');

    render(convertResponse());
    assert.ok(!ref.classList.contains('hidden'));
    assert.ok(ref.classList.contains('compare-up'));
    assert.equal(nbsp(els['result-ref-text'].textContent), 'На 636,90 ₽ больше референса (80 901,20 ₽)');
    assert.equal(ref.title, 'Референс 04.10.2026: курс 80,9012 ₽ (курс ЦБ за 03.10.2026)');
    assert.equal(els['result-text'].textContent, '81 538,10 руб. ($1 000,00 по курсу 81,5381)');

    // референс совпадает с датой курса: сравнивать нечего
    render(convertResponse({ refRequestedDate: '05.10.2026' }));
    assert.ok(ref.classList.contains('hidden'));

    // референс задан, но не посчитался: строка не пропадает молча
    render(convertResponse());
    render(convertResponse({ hasReference: false, refError: 'Не удалось получить курсы ЦБ РФ' }));
    assert.ok(!ref.classList.contains('hidden'));
    assert.ok(ref.classList.contains('compare-none'));
    assert.equal(els['result-ref-text'].textContent, 'Сравнение с референсом недоступно');
    assert.equal(ref.title, 'Не удалось получить курсы ЦБ РФ');

    // референс не передавался вовсе
    render(convertResponse({ hasReference: false, refRequestedDate: '' }));
    assert.ok(ref.classList.contains('hidden'));
});

test('performConvert: недописанная референсная дата не уходит в Convert', async () => {
    const { els, run } = setup();
    // строка состояния (status-bar.js) здесь не нужна
    run(`
        showError = () => {}; showSuccess = () => {}; clearStatus = () => {};
        sentReqs = [];
        appInstance.Convert = (req) => { sentReqs.push(req); return Promise.resolve({ success: false, error: 'x' }); };
    `);
    els['amount-input'].value = '1000';
    els['date-input'].value = '05.10.2026';

    els['ref-date-input'].value = '04.10.20';
    await run('performConvert()');
    els['ref-date-input'].value = '04.10.2026';
    await run('performConvert()');

    const sent = run('sentReqs');
    assert.equal(sent.length, 2);
    assert.equal(sent[0].refDate, '');
    assert.equal(sent[1].refDate, '04.10.2026');
});

test('datesAreValid: ошибку снимаем, только когда в порядке обе даты', () => {
    const { els, run } = setup();
    const check = (main, ref) => {
        els['date-input'].value = main;
        els['ref-date-input'].value = ref;
        return run('datesAreValid()');
    };
    assert.equal(check('05.10.2026', '04.10.2026'), true);
    assert.equal(check('05.10.2026', ''), true, 'пустой референс не мешает');
    assert.equal(check('31.02.2024', '04.10.2026'), false, 'неверная дата курса');
    assert.equal(check('05.10.2026', '04.10.20'), false, 'недописанный референс');
    assert.equal(check('05.10.2026', '01.01.2999'), false, 'референс в будущем');
});

test('performConvert: логотип скрывается при первом результате, ошибка его не трогает', async () => {
    const { els, run } = setup();
    run(`
        showError = () => {}; showSuccess = () => {}; clearStatus = () => {};
        nextResp = { success: false, error: 'x' };
        appInstance.Convert = () => Promise.resolve(nextResp);
    `);
    els['amount-input'].value = '1000';
    els['date-input'].value = '05.10.2026';

    await run('performConvert()');
    assert.ok(!els['start-logo'].classList.contains('hidden'));

    run(`nextResp = { success: true, result: 'x', sourceAmount: 1000, targetAmountRUB: 80000,
        rate: 80, currency: 'USD', currencySymbol: '$', requestedDate: '05.10.2026',
        actualDate: '05.10.2026', hasReference: false };`);
    await run('performConvert()');
    assert.ok(els['start-logo'].classList.contains('hidden'));
    assert.ok(!els['result-card'].classList.contains('hidden'));
});

test('performConvert: ответ не показывается, если поля изменили, пока шёл запрос', async () => {
    const { els, currency, run } = setup();
    run(`
        showError = () => {}; showSuccess = () => {}; clearStatus = () => {};
        warnings = []; showWarning = (m) => { warnings.push(m); };
        pendingConvert = [];
        appInstance.Convert = () => new Promise(resolve => pendingConvert.push(resolve));
    `);
    const ok = `{ success: true, result: 'x', sourceAmount: 1000, targetAmountRUB: 80000,
        rate: 80, currency: 'USD', currencySymbol: '$', requestedDate: '05.10.2026',
        actualDate: '05.10.2026', hasReference: false }`;
    els['amount-input'].value = '1000';
    els['date-input'].value = '05.10.2026';
    els['result-card'].classList.add('hidden');

    // сумму и валюту меняют, пока ответ в пути: расчёт для 1000 USD рядом
    // с полями «2000 EUR» вводил бы в заблуждение и уходил бы в буфер
    let done = run('performConvert()');
    els['amount-input'].value = '2000';
    currency.value = 'EUR';
    run(`pendingConvert.shift()(${ok})`);
    await done;
    assert.ok(els['result-card'].classList.contains('hidden'), 'устаревший результат не показан');
    assert.equal(els['result-text'].textContent, '', 'и не попал в строку для копирования');
    assert.equal(run('warnings.length'), 1);
    assert.equal(els['convert-btn'].disabled, false, 'кнопка снова доступна');

    // поля не трогали: результат показывается как обычно
    done = run('performConvert()');
    run(`pendingConvert.shift()(${ok})`);
    await done;
    assert.ok(!els['result-card'].classList.contains('hidden'));
    assert.equal(els['result-text'].textContent, 'x');
    assert.equal(run('warnings.length'), 1);
});

test('окно «О программе» открывают логотип, F1 и пункт меню значка окна', () => {
    const { els, run, keydown, wailsEvents } = setup();
    const modal = els['about-modal'];
    run('initAboutButton()');

    els['start-logo'].fire('click');
    assert.equal(modal.opened, 1);
    modal.close();

    assert.ok(keydown('F1').prevented, 'F1 не уходит в WebView2');
    assert.equal(modal.opened, 2);
    // окно уже открыто: второй раз не открывается
    keydown('F1');
    assert.equal(modal.opened, 2);
    modal.close();

    assert.ok(!keydown('F2').prevented);
    assert.equal(modal.opened, 2);

    assert.equal(typeof wailsEvents['about:open'], 'function', 'подписка на событие из Go');
    wailsEvents['about:open']();
    assert.equal(modal.opened, 3);
});

test('ссылки на сайт и на новую версию в окне «О программе» открываются в браузере, а не в окне программы', () => {
    const { els, run, opened } = setup();
    els['about-site-link'].href = 'https://curva.info/';
    els['about-update-link'].href = 'https://github.com/bivlked/CurRate-Go/releases/latest';
    run('initAboutButton()');

    for (const id of ['about-site-link', 'about-update-link']) {
        const e = { prevented: false, preventDefault() { this.prevented = true; } };
        els[id].fire('click', e);
        assert.ok(e.prevented, `${id}: WebView2 не уходит со страницы программы`);
    }
    assert.deepEqual(opened, ['https://curva.info/', 'https://github.com/bivlked/CurRate-Go/releases/latest']);
});

test('кнопка «Сегодня» у даты курса ставит сегодняшнюю дату и запрашивает курс', async () => {
    const { els, calls, run } = setup();
    run('setCalendarDate = (d) => { calendarSet = d; }; calendarSet = null; showError = () => {}; clearStatus = () => {};');
    run('initDateInput()');
    await afterDebounce();
    const before = calls.length;

    els['date-input'].value = '05.03.2024';
    els['date-input'].fire('input');
    await afterDebounce();
    assert.equal(calls.at(-1).date, '05.03.2024');

    els['today-btn'].fire('click');
    const today = run('formatDate(new Date())');
    assert.equal(els['date-input'].value, today);
    assert.equal(run('formatDate(calendarSet)'), today, 'календарь вернулся к сегодняшнему дню');
    await afterDebounce();
    assert.equal(calls.at(-1).date, today);
    assert.ok(calls.length > before);
});

test('ошибка отправки звезды - в окне «О программе», а не в строке состояния под ним', async () => {
    const { els, run } = setup();
    run('statusErrors = []; showError = (m) => statusErrors.push(m); showSuccess = () => {};');
    run(`appInstance.SendStar = () => Promise.resolve({ success: false, error: 'Нет связи с Telegram' });`);
    run('initAboutButton()');
    els['start-logo'].fire('click');
    els['send-star-btn'].fire('click');
    await flush();
    await flush();
    assert.equal(els['about-status'].textContent, 'Нет связи с Telegram');
    assert.equal(run('statusErrors.length'), 0);
    assert.equal(els['about-modal'].open, true);
    // окно открыли заново: прежней ошибки нет
    els['about-modal'].close();
    els['start-logo'].fire('click');
    assert.equal(els['about-status'].textContent, '');
});

test('setFieldInvalid: красная рамка и aria-invalid, без ссылки на общую строку состояния', () => {
    const { els, run } = setup();
    const input = els['amount-input'];
    run("setFieldInvalid(document.getElementById('amount-input'), true)");
    assert.ok(input.classList.contains('error'));
    assert.equal(input.getAttribute('aria-invalid'), 'true');
    assert.equal(input.getAttribute('aria-describedby'), undefined);
    run("setFieldInvalid(document.getElementById('amount-input'), false)");
    assert.ok(!input.classList.contains('error'));
    assert.equal(input.getAttribute('aria-invalid'), 'false');
});

test('результат для экранного диктора: сумма, курс и сравнение, если оно показано', () => {
    const { els, run } = setup();
    els['result-amount'].textContent = '83 250,20 ₽';
    els['result-meta'].textContent = 'Курс за 08.12.2026 · $1 000,00 по курсу 83,2502 ₽';
    els['result-ref'].classList.add('hidden');
    els['result-ref-text'].textContent = 'старое сравнение';
    assert.equal(run('describeResultForSpeech()'),
        'Результат: 83 250,20 ₽. Курс за 08.12.2026, $1 000,00 по курсу 83,2502 ₽'); // «·» диктору не читаем
    els['result-ref'].classList.remove('hidden');
    els['result-ref-text'].textContent = 'На 1 200,00 ₽ больше, чем по референсу';
    assert.match(run('describeResultForSpeech()'), /83,2502 ₽\. На 1 200,00 ₽ больше/);
});

test('курс показывается с 4-6 знаками: юань за 10 единиц не теряет пятый знак', () => {
    const { run } = setup();
    assert.equal(run('formatRate(83.2502)'), '83,2502');
    assert.equal(run('formatRate(4.31075)'), '4,31075');
    assert.equal(run('formatRate(12)'), '12,0000');
});

test('знак валюты в поле суммы: $, €, ¥', () => {
    const { els, currency, run } = setup();
    for (const [code, sign] of [['USD', '$'], ['EUR', '€'], ['CNY', '¥']]) {
        currency.value = code;
        run('updateAmountSuffix()');
        assert.equal(run("document.getElementById('amount-suffix').textContent"), sign);
    }
});

test('кнопка «Число» копирует сумму для Excel, до результата - предупреждение', async () => {
    const { els, run } = setup();
    run(`
        __copied = []; __status = [];
        copyToClipboard = async (t) => { __copied.push(t); return true; };
        showSuccess = (m) => __status.push('ok: ' + m);
        showWarning = (m) => __status.push('warn: ' + m);
        showError = (m) => __status.push('err: ' + m);
        initCopyButton();
    `);
    els['copy-number-btn'].fire('click');
    await flush();
    assert.deepEqual(JSON.parse(run('JSON.stringify(__status)')), ['warn: Нет результата для копирования']);

    run(`renderResult(${JSON.stringify({ result: '123 553,80 руб. ($1 500,00 по курсу 82,3692)', targetAmountRUB: 123553.8, rate: 82.3692, sourceAmount: 1500, currencySymbol: '$', requestedDate: '08.12.2026', actualDate: '08.12.2026' })})`);
    els['copy-number-btn'].fire('click');
    await flush();
    assert.deepEqual(JSON.parse(run('JSON.stringify(__copied)')), ['123553,80']);
    assert.equal(JSON.parse(run('JSON.stringify(__status)'))[1], 'ok: Скопировано число 123553,80');
});
