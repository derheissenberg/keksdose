// The banner's config, made from the register.
import { createHash } from 'node:crypto';
import type { Category, ConsentConfig, Lang, Register, RegisterItem } from './contract.js';
import type { Settings } from './config.js';
import { noticeRows } from './notice/table.js';
import { vendorLabel } from './register/entries.js';

const ASKED: Category[] = ['functional', 'analytics', 'marketing'];
/** The script writes this cookie itself, so it belongs in the list before any scan has seen it. */
const OWN: ConsentConfig['items'][number] = {
  kind: 'cookie',
  pattern: 'keksdose_consent',
  match: 'exact',
  category: 'necessary',
  vendor: 'Keksdose',
  purpose: { de: 'Merkt sich Ihre Auswahl zu Cookies.', en: 'Remembers your cookie choice.' },
  lifetime: { de: '180 Tage', en: '180 days' },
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

export function makeConsentConfig(register: Register, settings: Pick<Settings, 'consent' | 'gtm' | 'noticeUrl' | 'languages'>): { config: ConsentConfig; unclassified: RegisterItem[] } {
  const active = register.items.filter((entry) => entry.status !== 'retired');
  const known = active.filter((entry) => entry.category !== 'unclassified');
  const lifetimes = new Map<string, Partial<Record<Lang, string>>>();
  for (const lang of settings.languages) for (const row of noticeRows(register, lang)) lifetimes.set(row.id, { ...lifetimes.get(row.id), [lang]: row.lifetime });

  const items = known.map((entry): ConsentConfig['items'][number] => ({
    kind: entry.kind,
    pattern: entry.pattern,
    match: entry.match,
    category: entry.category,
    vendor: vendorLabel(entry),
    ...(entry.party === 'third' ? { domain: entry.domain } : {}),
    ...(Object.keys(entry.purpose).length ? { purpose: entry.purpose } : {}),
    lifetime: lifetimes.get(entry.id)!,
  }));
  if (!items.some((item) => item.kind === OWN.kind && item.pattern === OWN.pattern)) items.unshift(OWN);

  const { containerId, src } = settings.gtm;
  const config: ConsentConfig = {
    schema: 'keksdose/consent-config@1',
    version: configVersion(known),
    mode: settings.consent.mode ?? 'after-consent',
    languages: settings.languages,
    ...(settings.noticeUrl ? { privacyUrl: settings.noticeUrl } : {}),
    ...(settings.consent.imprintUrl ? { imprintUrl: settings.consent.imprintUrl } : {}),
    ...(settings.consent.layout ? { layout: settings.consent.layout } : {}),
    ...(settings.consent.openPages?.length ? { openPages: settings.consent.openPages } : {}),
    ...(containerId ? { gtm: { id: containerId, ...(src ? { src } : {}), loadWhen: ['analytics', 'marketing'] } } : {}),
    categories: ['necessary', ...ASKED.filter((category) => items.some((item) => item.category === category))],
    items,
    ...(settings.consent.texts ? { texts: settings.consent.texts } : {}),
    ...(settings.consent.credit ? { credit: settings.consent.credit === true ? (true as const) : { url: settings.consent.credit.url } } : {}),
  };
  return { config, unclassified: active.filter((entry) => entry.category === 'unclassified') };
}
