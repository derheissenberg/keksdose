// The words of the cookie table in the two languages the package brings. Others come from the site: languages.ts.
import type { Category, Party, StorageKind } from '../contract.js';

export type Unit = 'year' | 'month' | 'week' | 'day' | 'hour' | 'minute' | 'second';

export interface NoticeTexts {
  title: string;
  intro: string;
  empty: string;
  columns: { name: string; vendor: string; purpose: string; lifetime: string; kind: string };
  categories: Record<Category, string>;
  kinds: Record<StorageKind, string>;
  parties: Record<Party, string>;
  unknownVendor: string;
  unknownPurpose: string;
  /** The purpose is known, and nobody has written it in this language. */
  untranslated: string;
  session: string;
  /** Session storage ends with the tab, not with the browser. */
  tab: string;
  untilDeleted: string;
  unknownLifetime: string;
  underADay: string;
  /** What the browser really kept, when that differs from what the vendor declares. */
  measured: (value: string) => string;
  /** "2 years" in the words of the language. */
  span: (count: number, unit: Unit) => string;
  /** Said to a screen reader on the link of the reference line. */
  newTab: string;
}

const counted =
  (units: Record<Unit, [one: string, many: string]>) =>
  (count: number, unit: Unit): string =>
    `${count} ${units[unit][count === 1 ? 0 : 1]}`;

export const NOTICE_TEXTS: Record<'de' | 'en', NoticeTexts> = {
  de: {
    title: 'Cookies und ähnliche Speicher',
    intro: 'Diese Website speichert Folgendes auf Ihrem Gerät:',
    empty: 'Diese Website speichert nichts auf Ihrem Gerät.',
    columns: { name: 'Name', vendor: 'Anbieter', purpose: 'Zweck', lifetime: 'Speicherdauer', kind: 'Art' },
    categories: { necessary: 'Notwendig', functional: 'Funktional', analytics: 'Statistik', marketing: 'Marketing', unclassified: 'Nicht eingeordnet' },
    kinds: { cookie: 'Cookie', localStorage: 'Local Storage', sessionStorage: 'Session Storage', indexedDB: 'IndexedDB', cacheStorage: 'Cache Storage' },
    parties: { first: 'von dieser Website', third: 'von Dritten' },
    unknownVendor: 'Noch nicht geklärt',
    unknownPurpose: 'Noch nicht geklärt',
    untranslated: 'Noch nicht übersetzt',
    session: 'Bis Sie den Browser schließen',
    tab: 'Bis Sie den Tab schließen',
    untilDeleted: 'Bis Sie die Daten löschen',
    unknownLifetime: 'Nicht bekannt',
    underADay: 'weniger als ein Tag',
    measured: (value) => `im Browser gemessen: ${value}`,
    span: counted({ year: ['Jahr', 'Jahre'], month: ['Monat', 'Monate'], week: ['Woche', 'Wochen'], day: ['Tag', 'Tage'], hour: ['Stunde', 'Stunden'], minute: ['Minute', 'Minuten'], second: ['Sekunde', 'Sekunden'] }),
    newTab: 'öffnet einen neuen Tab',
  },
  en: {
    title: 'Cookies and similar storage',
    intro: 'This website stores the following on your device:',
    empty: 'This website stores nothing on your device.',
    columns: { name: 'Name', vendor: 'Provider', purpose: 'Purpose', lifetime: 'Lifetime', kind: 'Type' },
    categories: { necessary: 'Necessary', functional: 'Functional', analytics: 'Analytics', marketing: 'Marketing', unclassified: 'Unclassified' },
    kinds: { cookie: 'Cookie', localStorage: 'Local storage', sessionStorage: 'Session storage', indexedDB: 'IndexedDB', cacheStorage: 'Cache storage' },
    parties: { first: 'set by this website', third: 'set by a third party' },
    unknownVendor: 'Not known yet',
    unknownPurpose: 'Not known yet',
    untranslated: 'Not translated yet',
    session: 'Until you close the browser',
    tab: 'Until you close the tab',
    untilDeleted: 'Until you delete it',
    unknownLifetime: 'Not known',
    underADay: 'less than a day',
    measured: (value) => `measured in the browser: ${value}`,
    span: counted({ year: ['year', 'years'], month: ['month', 'months'], week: ['week', 'weeks'], day: ['day', 'days'], hour: ['hour', 'hours'], minute: ['minute', 'minutes'], second: ['second', 'seconds'] }),
    newTab: 'opens in a new tab',
  },
};
