// Языки сайта: русский по умолчанию в корне, английский в /en/.
export type Lang = 'ru' | 'en';
export const home = (lang: Lang) => (lang === 'en' ? '/en/' : '/');
