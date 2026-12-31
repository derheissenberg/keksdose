// The banner's config, made from the register.
import { createHash } from 'node:crypto';
import type { Category, ConsentConfig, Lang, Register, RegisterItem } from './contract.js';
import { BUILT_IN, isUntranslated, noticeTexts, purposeIn, spoken } from './languages.js';
import type { Settings } from './config.js';
import { noticeRows } from './notice/table.js';
import { categoryInForce, vendorLabel } from './register/entries.js';

const ASKED: Category[] = ['functional', 'analytics', 'marketing'];
/** The script writes one of these two itself, so it belongs in the list before any scan has seen it. */
const OWN: ConsentConfig['items'][number] = {
  kind: 'cookie',
  pattern: 'keksdose_consent',
  match: 'exact',
  category: 'necessary',
  vendor: 'Keksdose',
  purpose: { de: 'Merkt sich Ihre Auswahl zu Cookies.', en: 'Remembers your cookie choice.' },
  lifetime: { de: '180 Tage', en: '180 days' },
};
/** In its place on a site that only informs. Nothing is answered there, so the cookie is never set. */
const OWN_INFO: ConsentConfig['items'][number] = {
  kind: 'localStorage',
  pattern: 'keksdose_info',
  match: 'exact',
  category: 'necessary',
  vendor: 'Keksdose',
  purpose: { de: 'Merkt sich, dass Sie den Hinweis zu gespeicherten Daten geschlossen haben.', en: 'Remembers that you closed the note about stored data.' },
  lifetime: { de: 'Bis Sie die Daten löschen', en: 'Until you delete the data' },
};

/**
 * Which vendors are in which category. A new vendor changes it, so visitors are asked again;
 * a new cookie of a known vendor does not. Necessary items are left out: nobody is asked
 * about them, so a change there is no reason to ask again.
 */
export function configVersion(entries: RegisterItem[]): string {
  const pairs = entries.filter((entry) => ASKED.includes(entry.category)).map((entry) => `${entry.category}:${entry.vendor ?? entry.vendorName ?? entry.id}`);
  return createHash('sha256').update([...new Set(pairs)].sort().join('\n')).digest('hex').slice(0, 12);
}

export function makeConsentConfig(register: Register, settings: Pick<Settings, 'consent' | 'gtm' | 'noticeUrl' | 'languages' | 'words'>): { config: ConsentConfig; unclassified: RegisterItem[] } {
  const { words } = settings;
  // A language with a gap would show a banner with a gap, so it is left out until its texts are there.
  const languages = spoken(settings);
  const added = languages.filter((lang) => !BUILT_IN.has(lang));
  const perLanguage = (value: (lang: Lang) => string) => Object.fromEntries(added.map((lang) => [lang, value(lang)]));
  /** What the register says, and where a language of the site is missing, that it is missing. */
  const purposes = (entry: RegisterItem) => ({
    ...entry.purpose,
    ...Object.fromEntries(languages.filter((lang) => !entry.purpose[lang]?.trim() && isUntranslated(entry, lang, words)).map((lang) => [lang, noticeTexts(lang, words).untranslated])),
  });
  const active = register.items.filter((entry) => entry.status !== 'retired');
  const known = active.filter((entry) => categoryInForce(entry) !== 'unclassified');
  const lifetimes = new Map<string, Partial<Record<Lang, string>>>();
  for (const lang of languages) for (const row of noticeRows(register, lang, words)) lifetimes.set(row.id, { ...lifetimes.get(row.id), [lang]: row.lifetime });

  const items = known.map((entry): ConsentConfig['items'][number] => ({
    kind: entry.kind,
    pattern: entry.pattern,
    match: entry.match,
    category: entry.category,
    vendor: vendorLabel(entry),
    ...(entry.party === 'third' ? { domain: entry.domain } : {}),
    ...(Object.keys(entry.purpose).length ? { purpose: purposes(entry) } : {}),
    lifetime: lifetimes.get(entry.id)!,
  }));
  const informs = !!settings.consent.inform && !items.some((item) => ASKED.includes(item.category));
  const base = informs ? OWN_INFO : OWN;
  const own = {
    ...base,
    purpose: { ...base.purpose, ...perLanguage((lang) => words.get(lang)!.own[base.pattern]!) },
    lifetime: { ...base.lifetime, ...perLanguage((lang) => (informs ? noticeTexts(lang, words).untilDeleted : noticeTexts(lang, words).span(180, 'day'))) },
  };
  const isOwn = (item: Pick<RegisterItem, 'kind' | 'pattern'>) => item.kind === own.kind && item.pattern === own.pattern;
  // Not yet decided in the register, its entry is left out above. Its words are the site's all the same.
  const entry = { ...own, purpose: { ...own.purpose, ...active.find(isOwn)?.purpose } };
  // On the card the site's own items come first.
  if (!items.some(isOwn)) items[informs ? 'push' : 'unshift'](entry);

  const texts = { ...settings.consent.texts };
  for (const lang of added) texts[lang] = { ...words.get(lang)!.banner!, ...settings.consent.texts?.[lang] };
  const { containerId, src } = settings.gtm;
  const config: ConsentConfig = {
    schema: 'keksdose/consent-config@1',
    version: configVersion(known),
    mode: settings.consent.mode ?? 'after-consent',
    languages,
    ...(settings.noticeUrl ? { privacyUrl: settings.noticeUrl } : {}),
    ...(settings.consent.imprintUrl ? { imprintUrl: settings.consent.imprintUrl } : {}),
    ...(settings.consent.layout ? { layout: settings.consent.layout } : {}),
    ...(settings.consent.openPages?.length ? { openPages: settings.consent.openPages } : {}),
    ...(informs ? { inform: true as const } : {}),
    ...(containerId ? { gtm: { id: containerId, ...(src ? { src } : {}), loadWhen: ['analytics', 'marketing'] } } : {}),
    categories: ['necessary', ...ASKED.filter((category) => items.some((item) => item.category === category))],
    items,
    ...(settings.consent.texts || added.length ? { texts } : {}),
    ...(settings.consent.credit ? { credit: settings.consent.credit === true ? (true as const) : { url: settings.consent.credit.url } } : {}),
  };
  return { config, unclassified: active.filter((entry) => categoryInForce(entry) === 'unclassified' && !isOwn(entry)) };
}
