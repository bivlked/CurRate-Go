/**
 * Управление строкой состояния (Status Bar)
 */

// Хранение ID таймера для автоматического скрытия статус-бара
// Это предотвращает конфликт таймеров при быстрой смене сообщений
let statusTimeoutId = null;
let announceTimeoutId = null;

/**
 * Передаёт текст экранному диктору через постоянную область #sr-live.
 * Область сначала очищается: тот же текст подряд иначе не прозвучит
 * @param {string} text - Текст для озвучивания
 */
function announce(text) {
    const live = document.getElementById('sr-live');
    if (!live) return;
    if (announceTimeoutId !== null) clearTimeout(announceTimeoutId);
    live.textContent = '';
    announceTimeoutId = setTimeout(() => {
        live.textContent = text;
        announceTimeoutId = null;
    }, 50);
}

/**
 * Показывает сообщение в строке состояния
 * @param {string} message - Текст сообщения
 * @param {string} type - Тип сообщения: 'success', 'error', 'warning', 'info'
 * @param {number} duration - Длительность отображения в мс (0 = не скрывать автоматически)
 * @param {string} [spoken] - Что озвучить вместо message (например, сам результат)
 */
function showStatus(message, type = 'info', duration = 3000, spoken = message) {
    const statusBar = document.getElementById('status-bar');
    const statusIcon = document.getElementById('status-icon');
    const statusMessage = document.getElementById('status-message');

    if (!statusBar || !statusIcon || !statusMessage) {
        console.error('Status bar elements not found');
        return;
    }

    // Очищаем предыдущий таймер, если он есть
    // Это предотвращает преждевременное скрытие нового сообщения старым таймером
    if (statusTimeoutId !== null) {
        clearTimeout(statusTimeoutId);
        statusTimeoutId = null;
    }

    // Устанавливаем иконку в зависимости от типа
    const icons = {
        success: '✅',
        error: '❌',
        warning: '⚠️',
        info: 'ℹ️'
    };

    statusIcon.textContent = icons[type] || icons.info;

    // Устанавливаем класс для стилизации
    statusMessage.className = `status-message ${type}`;
    statusMessage.textContent = message;

    // Показываем строку состояния
    statusBar.classList.remove('hidden');
    announce(spoken);

    // Автоматическое скрытие для success, info и warning (если duration > 0)
    // Ошибки не скрываются автоматически (showError передаёт duration = 0)
    if ((type === 'success' || type === 'info' || type === 'warning') && duration > 0) {
        statusTimeoutId = setTimeout(() => {
            hideStatus();
            statusTimeoutId = null;
        }, duration);
    }
}

/**
 * Показывает сообщение об ошибке
 * @param {string} message - Текст ошибки
 */
function showError(message) {
    showStatus(message, 'error', 0); // Ошибки не скрываются автоматически
}

/**
 * Показывает сообщение об успехе
 * @param {string} message - Текст сообщения
 * @param {number} duration - Длительность отображения (по умолчанию 3 секунды)
 * @param {string} [spoken] - Что озвучить вместо message
 */
function showSuccess(message, duration = 3000, spoken = message) {
    showStatus(message, 'success', duration, spoken);
}

/**
 * Показывает информационное сообщение
 * @param {string} message - Текст сообщения
 * @param {number} duration - Длительность отображения (по умолчанию 3 секунды)
 */
function showInfo(message, duration = 3000) {
    showStatus(message, 'info', duration);
}

/**
 * Показывает предупреждение
 * @param {string} message - Текст предупреждения
 * @param {number} duration - Длительность отображения (по умолчанию 5 секунд)
 */
function showWarning(message, duration = 5000) {
    showStatus(message, 'warning', duration);
}

/**
 * Скрывает строку состояния
 */
function hideStatus() {
    const statusBar = document.getElementById('status-bar');
    if (statusBar) {
        statusBar.classList.add('hidden');
    }
}

/**
 * Очищает сообщение (скрывает строку состояния)
 */
function clearStatus() {
    hideStatus();
}

