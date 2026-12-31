// From an observed item to a register entry.
import type { Category, ConsentType, ObservedItem, RegisterItem } from '../contract.js';
import { CONSENT_TYPES } from '../contract.js';
import type { Hit, Knowledge } from '../knowledge/index.js';
import { isWithin } from '../domains.js';

/**
 * A name as a code span. Names come from strangers: a storage key can hold line breaks and
 * back-ticks, and must not be able to write headings or links into a report.
 */
export const code = (text: string) => `\`${text.replaceAll('`', "'").replace(/\s+/g, ' ')}\``;

/**
 * Free text from outside, for the running text of a Markdown file: page addresses, error
 * messages, tag names. Nothing in it may become a link, an image or a heading.
 */
export const escapeText = (text: string) => text.replace(/\s+/g, ' ').replace(/([\\`*_[\]<>|])/g, '\\$1');

/** People write the readable name, the id, or both. */
export const vendorLabel = (entry: Pick<RegisterItem, 'vendor' | 'vendorName'>): string | null => entry.vendorName || entry.vendor || null;

export const KIND_NAME = {
  cookie: 'cookie',
  localStorage: 'local storage key',
  sessionStorage: 'session storage key',
  indexedDB: 'database (IndexedDB)',
  cacheStorage: 'cache',
} as const;

export const consentTypes = (category: Category): ConsentType[] => [...CONSENT_TYPES[category]];

/** "Set by a response header from …", or null when nobody saw who wrote it. */
export const writerText = ({ via, host }: { via: string; host: string | null }): string | null =>
  via === 'http' ? `Set by a response header from ${host}.` : via === 'script' && host ? `Written by a script from ${host}.` : null;

/** Taken for necessary by the cookie data, or by an older version of the tool, and no person has said so. */
export const awaitsNecessary = (entry: Pick<RegisterItem, 'category' | 'status' | 'classification'>): boolean =>
  entry.status === 'proposed' && (entry.category === 'necessary' || (entry.category === 'unclassified' && entry.classification.suggested === 'necessary'));

/**
 * The category everything goes by: findings, banner and cookie table. `necessary` counts only after a
 * person has confirmed it, because half of the cookie data's entries carry that label, Hotjar's tracking
 * cookies among them.
 */
export const categoryInForce = (entry: Pick<RegisterItem, 'category' | 'status' | 'classification'>): Category => (awaitsNecessary(entry) ? 'unclassified' : entry.category);

function classify(item: ObservedItem, hit: Hit | null): RegisterItem['classification'] {
  const written = writerText(item.setBy);
  if (!hit) return { source: 'none', confidence: 0, evidence: ['No knowledge file has an entry for this name.', ...(written ? [written] : [])] };
  const { entry, source, alternatives } = hit;
  const evidence = [`${source}: ${entry.match === 'prefix' ? `names that start with "${entry.name}" belong` : `"${entry.name}" belongs`} to ${entry.vendorName || 'a vendor the source does not name'}.`];
  let confidence = entry.match === 'exact' ? 0.9 : 0.8;
  if (entry.domain && !isWithin(item.domain, entry.domain)) {
    evidence.push(`The source lists the name for ${entry.domain}; it was seen on ${item.domain}.`);
    confidence = 0.6;
  }
  if (alternatives.length) {
    evidence.push(`Also claimed by ${alternatives.map((other) => `${other.vendorName} (${other.category})`).join(', ')}.`);
    confidence = 0.5;
  }
  if (written) evidence.push(written);
  return { source: 'knowledge-base', confidence, evidence, ...(entry.original ? { original: entry.original } : {}) };
}

/** A proposal. Only a person turns it into `confirmed`. */
export function propose(item: ObservedItem, knowledge: Knowledge, seenAt: string): RegisterItem {
  const hit = knowledge.find(item.name, { kind: item.kind, domain: item.domain });
  const known = hit?.entry.category ?? 'unclassified';
  const category = known === 'necessary' ? 'unclassified' : known;
  return {
    id: item.id,
    kind: item.kind,
    pattern: item.pattern,
    match: item.match,
    domain: item.domain,
    party: item.party,
    vendor: hit?.entry.vendor || null,
    vendorName: hit?.entry.vendorName || null,
    category,
    consent: consentTypes(category),
    purpose: { ...hit?.entry.purpose },
    lifetime: { declared: hit?.entry.retention ?? null, observedDays: item.lifetimeDays ?? null, session: isSession(item) },
    setBy: { via: item.setBy.via, host: item.setBy.host },
    seen: { first: seenAt, last: seenAt, states: item.states, pages: item.pages },
    classification: { ...classify(item, hit), ...(known === 'necessary' ? { suggested: known } : {}) },
    status: 'proposed',
  };
}

/** Session storage ends with the tab, the way a session cookie ends with the browser. */
export const isSession = (item: ObservedItem): boolean => item.session ?? item.kind === 'sessionStorage';

const covers = (entry: RegisterItem, item: ObservedItem): boolean =>
  entry.id === item.id ||
  (entry.kind === item.kind && entry.domain === item.domain && entry.match === 'prefix' && item.name.startsWith(entry.pattern.replace(/\*$/, '')));

/**
 * The register entry an observed item belongs to. The id decides; after that, a prefix entry
 * a person wrote by hand (`draft_*` for `draft_8f3a`). Retired entries do not count: an item
 * that comes back is new again.
 */
export function entryFor(item: ObservedItem, entries: RegisterItem[]): RegisterItem | undefined {
  const active = entries.filter((entry) => entry.status !== 'retired');
  return active.find((entry) => entry.id === item.id) ?? active.filter((entry) => covers(entry, item)).sort((a, b) => b.pattern.length - a.pattern.length)[0];
}
