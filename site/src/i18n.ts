// Языки сайта: русский по умолчанию в корне, английский в /en/.
export type Lang = 'ru' | 'en';
export const home = (lang: Lang) => (lang === 'en' ? '/en/' : '/');
// Страница пересчёта онлайн.
export const kurs = (lang: Lang) => (lang === 'en' ? '/en/rates/' : '/kurs/');
