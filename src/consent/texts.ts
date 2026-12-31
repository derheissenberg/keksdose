import type { Category, Lang } from '../contract.js';

/** Every text of the banner. Each key can be overridden through `texts` in the consent config. */
export type TextKey =
  | 'title' | 'intro' | 'vendors' | 'more' | 'note' | 'withdraw' | 'privacy' | 'imprint' | 'language'
  | 'reject' | 'accept' | 'settings' | 'save' | 'close'
  | 'dialogTitle' | 'details' | 'always' | 'credit' | 'newTab'
  | 'infoTitle' | 'infoIntro' | 'infoClose'
  | Exclude<Category, 'unclassified'>
  | `${Exclude<Category, 'unclassified'>}Purpose`;

/** The two languages the script brings. The texts of any other one stand in the site's config. */
export const TEXTS: Record<string, Record<TextKey, string>> & Record<'de' | 'en', Record<TextKey, string>> = {
  de: {
    title: 'Cookies auf dieser Website',
    intro: 'Wenn Sie zustimmen, speichern wir Daten auf Ihrem Gerät, lesen sie aus und verarbeiten sie:',
    vendors: 'Beteiligte Anbieter: {n}.',
    more: '{n} weitere',
    note: '',
    withdraw: 'Sie können Ihre Auswahl jederzeit ändern, mit Wirkung für die Zukunft.',
    privacy: 'Datenschutz',
    imprint: 'Impressum',
    language: 'Deutsch',
    reject: 'Alle ablehnen',
    credit: 'Powered by',
    newTab: '(öffnet einen neuen Tab)',
    accept: 'Alle akzeptieren',
    settings: 'Einstellungen',
    save: 'Auswahl speichern',
    close: 'Schließen',
    dialogTitle: 'Cookie-Einstellungen',
    details: 'Was gespeichert wird',
    always: 'immer aktiv',
    necessary: 'Notwendig',
    functional: 'Funktional',
    analytics: 'Statistik',
    marketing: 'Marketing',
    necessaryPurpose: 'Damit die Website funktioniert und Ihre Auswahl erhalten bleibt.',
    functionalPurpose: 'Einstellungen merken und eingebettete Inhalte anzeigen.',
    analyticsPurpose: 'Besuche zählen und sehen, welche Seiten gelesen werden.',
    marketingPurpose: 'Werbung zuschneiden und ihren Erfolg messen.',
    infoTitle: 'Was diese Website speichert',
    infoIntro: 'Diese Website speichert auf Ihrem Gerät nur, was sie zum Funktionieren braucht. Deshalb fragt sie Sie nichts.',
    infoClose: 'Schließen',
  },
  en: {
    title: 'Cookies on this website',
    intro: 'If you agree, we store data on your device, read it and process it:',
    vendors: 'Providers involved: {n}.',
    more: '{n} more',
    note: '',
    withdraw: 'You can change your choice at any time, with effect for the future.',
    privacy: 'Privacy notice',
    imprint: 'Legal notice',
    language: 'English',
    reject: 'Reject all',
    credit: 'Powered by',
    newTab: '(opens in a new tab)',
    accept: 'Accept all',
    settings: 'Settings',
    save: 'Save selection',
    close: 'Close',
    dialogTitle: 'Cookie settings',
    details: 'What is stored',
    always: 'always on',
    necessary: 'Necessary',
    functional: 'Functional',
    analytics: 'Analytics',
    marketing: 'Marketing',
    necessaryPurpose: 'To make the website work and to remember your choice.',
    functionalPurpose: 'Remember settings and show embedded content.',
    analyticsPurpose: 'Count visits and see which pages are read.',
    marketingPurpose: 'Tailor advertising and measure how well it works.',
    infoTitle: 'What this website stores',
    infoIntro: 'This website stores on your device only what it needs to work. That is why it asks you nothing.',
    infoClose: 'Close',
  },
};

/** The offered language a page means with `fr-CA` or `de_DE`: the same code, the same language, English, or the first one. */
export const langOf = (value: string, offered: Lang[] = ['de', 'en']): Lang => {
  const wanted = value.toLowerCase().replace('_', '-');
  const main = (lang: string) => lang.toLowerCase().split('-')[0];
  return offered.find((lang) => lang.toLowerCase() === wanted) ?? offered.find((lang) => main(lang) === main(wanted)) ?? (offered.includes('en') ? 'en' : offered[0]!);
};
