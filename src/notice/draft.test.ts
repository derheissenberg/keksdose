import { describe, expect, it } from 'vitest';
import type { Register, RegisterItem } from '../contract.js';
import { BUILT_IN } from '../languages.js';
import { privacyDraft } from './draft.js';

const entry = (pattern: string, more: Partial<RegisterItem> = {}): RegisterItem => ({
  id: `cookie:${pattern}@example.com`,
  kind: 'cookie',
  pattern,
  match: 'exact',
  domain: 'example.com',
  party: 'first',
  vendor: 'acme',
  vendorName: 'Acme Stats',
  category: 'analytics',
  consent: [],
  purpose: { de: 'Zählt Besuche.', en: 'Counts visits.' },
  lifetime: { declared: '2 years', observedDays: 730, session: false },
  setBy: { via: 'script', host: 'cdn.acme.example' },
  seen: { first: '2026-12-31T04:17:00Z', last: '', states: [] },
  classification: { source: 'knowledge-base', confidence: 0.9, evidence: ['open-cookie-database: "_stat" belongs to Acme Stats.'] },
  status: 'proposed',
  ...more,
});
const draft = (lang: 'de' | 'en', items: RegisterItem[], asks = true) => privacyDraft({ schema: 'keksdose/register@1', site: 'https://example.com', updatedAt: '2026-12-31T04:17:00Z', items } as Register, lang, { asks }, BUILT_IN);
const section = (text: string, title: string) => text.split(`\n## ${title}\n`)[1]!.split('\n## ')[0]!;

describe('the draft for the privacy notice', () => {
  it('has a section per vendor with purpose, vendor, lifetime, withdrawal and source, in every language', () => {
    const items = [entry('_stat'), entry('_stat_*', { purpose: { de: 'Erkennt einen Besuch.', en: 'Knows a visit.' } }), entry('_ad', { vendor: 'ads', vendorName: 'Ads', category: 'marketing' })];
    const de = section(draft('de', items), 'Acme Stats');
    expect(de).toContain('`_stat`: Zählt Besuche. Speicherdauer: 2 Jahre.');
    expect(de).toContain('`_stat_*`: Erkennt einen Besuch.');
    expect(de).toMatch(/„Statistik“/);
    expect(de).toMatch(/jederzeit.*Cookie-Einstellungen/);
    expect(de).toMatch(/Quelle.*open-cookie-database.*0,9.*2026-12-31/s);
    expect(de).not.toContain('_ad');
    const en = section(draft('en', items), 'Acme Stats');
    expect(en).toContain('`_stat`: Counts visits. Lifetime: 2 years.');
    expect(en).toMatch(/Source.*open-cookie-database.*0\.9/s);
  });

  it('marks what nobody knows as open, and invents nothing', () => {
    const de = section(draft('de', [entry('_stat')]), 'Acme Stats');
    // Address, legal basis, and transfer to other countries are never in the register.
    expect(de.match(/\*\*OFFEN:\*\*/g)!.length).toBe(3);
    expect(de).toMatch(/OFFEN:\*\*[^\n]*Anschrift/);
    expect(de).toMatch(/OFFEN:\*\*[^\n]*Rechtsgrundlage/);
    expect(de).toMatch(/OFFEN:\*\*[^\n]*Europäischen Wirtschaftsraums/);
    // A purpose that is missing in the language is open too, with the known one as help.
    expect(section(draft('de', [entry('_stat', { purpose: { en: 'Counts visits.' } })]), 'Acme Stats')).toMatch(/`_stat`: \*\*OFFEN:\*\*[^\n]*Zweck[^\n]*Counts visits\./);
    // Without a banner nobody can say how consent is given or withdrawn.
    expect(section(draft('de', [entry('_stat')], false), 'Acme Stats')).toMatch(/OFFEN:\*\*[^\n]*widerruf/i);
    for (const lang of ['de', 'en'] as const) expect(draft(lang, [entry('_stat')])).not.toMatch(/compliant|konform|Art\. ?6/i);
  });

  it('asks who and what for an item nobody knows, and never calls an unconfirmed one necessary', () => {
    const open = entry('x', { vendor: null, vendorName: null, category: 'unclassified', purpose: {}, classification: { source: 'none', confidence: 0, evidence: ['No knowledge file has an entry for this name.'] } });
    const de = section(draft('de', [open]), 'Noch nicht geklärt');
    expect(de).toMatch(/OFFEN:\*\*[^\n]*Anbieter/);
    expect(de).toMatch(/OFFEN:\*\*[^\n]*Einwilligung/);
    const hint = entry('login', { vendorName: 'Shop', category: 'unclassified', classification: { source: 'knowledge-base', confidence: 0.9, evidence: [], suggested: 'necessary' } });
    expect(draft('de', [hint])).not.toMatch(/funktioniert die Website nicht/);
    expect(draft('de', [{ ...hint, category: 'necessary', status: 'confirmed' }])).toMatch(/funktioniert die Website nicht/);
  });

  it('is the same text until the register changes, and leaves retired entries out', () => {
    const items = [entry('_stat'), entry('gone', { vendorName: 'Gone', status: 'retired' })];
    expect(draft('de', items)).toBe(draft('de', items));
    expect(draft('de', items)).not.toContain('Gone');
    expect(draft('de', [])).toMatch(/nichts/);
  });

  it('lets no name from outside write Markdown', () => {
    const text = draft('en', [entry('a`b', { vendorName: 'Evil\n# [x](https://evil.example)' })]);
    expect(text).not.toMatch(/^# \[x\]/m);
    expect(text).not.toMatch(/(?<!\\)\[x/);
  });
});
