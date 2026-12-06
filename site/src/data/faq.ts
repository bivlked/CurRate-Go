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
      a: 'Да. Программа бесплатная, без рекламы и регистрации, с открытым исходным кодом на GitHub под лицензией MIT. Поддерживает доллар США и евро, работает в Windows 10 и 11.',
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
      a: 'Yes. Free, with no ads and no sign-up, open source on GitHub under the MIT license. It supports US dollars and euros and runs on Windows 10 and 11.',
    },
  ],
};
