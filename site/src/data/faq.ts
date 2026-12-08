import type { Lang } from '../i18n';

// Один источник для видимого FAQ и разметки FAQPage: текст вопроса и ответа совпадает дословно.
export const faq: Record<Lang, { q: string; a: string }[]> = {
  ru: [
    {
      q: 'Откуда программа берёт курс?',
      a: 'С официального сайта Банка России, через его XML-сервис. Это тот же курс, что ЦБ публикует в разделе официальных курсов валют.',
    },
    {
      q: 'Что будет, если на выбранную дату курса нет?',
      a: 'В выходные и праздники ЦБ курс не устанавливает. Программа возьмёт последний установленный курс и прямо напишет: «Курс фактически за 28.11.2026 (запрошено 29.11.2026)».',
    },
    {
      q: 'Почему курс отличается от курса в банке?',
      a: 'Официальный курс ЦБ не равен курсу покупки или продажи в банке: банки ставят свои. Курс ЦБ нужен в бухгалтерии, налогах и договорах, где написано «по курсу ЦБ РФ на дату».',
    },
    {
      q: 'Почему Windows предупреждает при первом запуске?',
      a: 'Так фильтр SmartScreen встречает программы без цифровой подписи, которые он ещё редко видел. Нажмите «Подробнее», затем «Выполнить в любом случае». Подлинность файла можно проверить по контрольной сумме SHA-256 и аттестации сборки на странице релиза в GitHub.',
    },
    {
      q: 'Нужны ли права администратора?',
      a: 'Нет. Установщик ставит программу только для вас, в папку профиля, и добавляет значок на рабочий стол и в меню «Пуск». Версия без установки - это один exe-файл, его можно положить в любую папку или переслать коллеге.',
    },
    {
      q: 'Работает ли программа без интернета?',
      a: 'Нет, курс берётся с сайта ЦБ. Уже полученные курсы программа держит в памяти, пока открыта, поэтому повторный расчёт на ту же дату обычно обходится без сети.',
    },
    {
      q: 'Это бесплатно?',
      a: 'Да. Программа бесплатная, без рекламы и регистрации, с открытым исходным кодом на GitHub под лицензией MIT. Поддерживает доллар США, евро и китайский юань, работает в Windows 10 и 11.',
    },
  ],
  en: [
    {
      q: 'Where does the app get the rate?',
      a: 'From the official Bank of Russia website, through its XML service. It is the same rate the Bank of Russia publishes as its official exchange rate.',
    },
    {
      q: 'What if there is no rate for the date I pick?',
      a: 'The Bank of Russia sets no rates on weekends and holidays. The app takes the last rate set and says so: «Курс фактически за 28.11.2026 (запрошено 29.11.2026)», that is, the rate is actually dated 28.11.2026 while you asked for 29.11.2026.',
    },
    {
      q: 'Why does the rate differ from my bank’s rate?',
      a: 'The official Bank of Russia rate is not a buy or sell rate. Banks set their own. The official rate is used in accounting, taxes and contracts that say “at the Bank of Russia rate on the date”.',
    },
    {
      q: 'Is the app in English?',
      a: 'No. The interface and the result line are in Russian: the app is made for Russian invoices and acts, where the line goes in as is. The buttons you need are «Конвертировать» (Convert) and «Копировать» (Copy).',
    },
    {
      q: 'Why does Windows warn me on first launch?',
      a: 'SmartScreen shows this for unsigned programs it has not seen often. Click “More info”, then “Run anyway”. You can check the file against its SHA-256 checksum and the build attestation on the GitHub release page.',
    },
    {
      q: 'Do I need admin rights?',
      a: 'No. The installer sets the app up for you only, in your profile folder, and adds desktop and Start menu icons. The no-install version is a single exe you can put in any folder or send to a colleague.',
    },
    {
      q: 'Does it work offline?',
      a: 'No, rates come from the Bank of Russia website. Rates already fetched stay in memory while the app is open, so a repeat on the same date usually needs no network.',
    },
    {
      q: 'Is it free?',
      a: 'Yes. Free, with no ads and no sign-up, open source on GitHub under the MIT license. It supports US dollars, euros and Chinese yuan and runs on Windows 10 and 11.',
    },
  ],
};

// Вопросы страницы пересчёта /kurs/ и /en/rates/: видимый блок и разметка FAQPage.
export const kursFaq: Record<Lang, { q: string; a: string }[]> = {
  ru: [
    {
      q: 'Какой курс действует в выходные и праздники?',
      a: 'Последний установленный перед ними. Например, курс, который ЦБ устанавливает в пятницу, действует в субботу, воскресенье и понедельник. Страница пишет, за какое число взят курс: «курс фактически за 11.01.2025 (запрошено 12.01.2025)».',
    },
    {
      q: 'За какие годы есть курсы?',
      a: 'Доллар - с 1 июля 1992 года, евро - с 1 января 1999 года, юань - с 11 мая 2006 года, когда ЦБ начал устанавливать его курс ежедневно. Другие валюты - с тех лет, когда ЦБ начал их котировать. Многие из них до 2010, 2023 или 2025 года имели курс раз в месяц: страница покажет, за какое число он установлен. Курсы до 1998 года - в рублях до деноминации: 5960 рублей за доллар 30 декабря 1997 года равны 5,96 нынешнего рубля.',
    },
    {
      q: 'Откуда берутся курсы и как часто обновляются?',
      a: 'С сайта Банка России. Архив курсов на сайте обновляется пять раз в день, внизу калькулятора видно время последнего обновления. Курс на завтра ЦБ устанавливает во второй половине рабочего дня, и после ближайшего обновления архива его можно выбрать в календаре.',
    },
    {
      q: 'Совпадёт ли результат с программой для Windows?',
      a: 'Да, до копейки: для доллара, евро и юаня страница считает тем же способом и округляет так же. Строка, которую копирует кнопка «Копировать», такая же, как в программе. Другие валюты есть только на сайте.',
    },
    {
      q: 'Работает ли страница без интернета?',
      a: 'Да. Когда вы открыли её с интернетом, браузер сохраняет страницу, курсы доллара, евро и юаня за этот и прошлый год и курсы, по которым вы уже считали. Без сети страница считает по ним и пишет, когда архив обновлялся; курса, которого нет в сохранённых, она не придумает. На телефоне страницу можно поставить на главный экран, как приложение: в Chrome - пункт меню «Добавить на главный экран» или «Установить приложение», в Safari на iPhone - «Поделиться», затем «На экран „Домой“».',
    },
  ],
  en: [
    {
      q: 'Which rate applies on weekends and holidays?',
      a: 'The last one set before them. For example, the rate the Bank of Russia sets on Friday applies on Saturday, Sunday and Monday. The page says which date the rate was set for: «rate set for 11.01.2025 (you asked for 12.01.2025)».',
    },
    {
      q: 'Which years are covered?',
      a: 'The US dollar from 1 July 1992, the euro from 1 January 1999, the Chinese yuan from 11 May 2006, when the Bank of Russia started setting its rate daily. Other currencies from the year the Bank of Russia started quoting them. Many of them had a monthly rate until 2010, 2023 or 2025: the page shows which date it was set for. Rates before 1998 are in pre-redenomination rubles: 5,960 rubles per dollar on 30 December 1997 equal 5.96 of today’s rubles.',
    },
    {
      q: 'Where do the rates come from and how often are they updated?',
      a: 'From the Bank of Russia website. The rates archive on this site is updated five times a day; the time of the last update is shown under the calculator. The Bank of Russia sets tomorrow’s rate in the second half of the working day, and once the archive picks it up, you can pick tomorrow in the calendar.',
    },
    {
      q: 'Will the result match the Windows app?',
      a: 'Yes, to the kopeck: for the US dollar, euro and yuan the page calculates and rounds the same way. The app itself has only these three currencies.',
    },
    {
      q: 'Does the page work offline?',
      a: 'Yes. Once you have opened it online, the browser keeps the page, the US dollar, euro and yuan rates for this year and last year, and the rates you have already used. Offline the page converts with them and shows when the archive was last updated; it never makes up a rate it does not have. On a phone you can put the page on the home screen like an app: in Chrome use the menu item “Add to Home screen” or “Install app”, in Safari on iPhone tap Share, then “Add to Home Screen”.',
    },
  ],
};
