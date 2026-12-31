import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { settingsFrom } from '../config.js';
import type { LegalPage, Observation, Register, RegisterItem } from '../contract.js';
import { UsageError } from '../errors.js';
import { noticeFindings } from './findings.js';
import { lifetimeText, noticeFile, noticeFingerprint, noticeHtml, noticeMarkdown, noticeRows } from './table.js';

const entry = (pattern: string, more: Partial<RegisterItem> = {}): RegisterItem => ({
  id: `cookie:${pattern}@example.com`,
  kind: 'cookie',
  pattern,
  match: 'exact',
  domain: 'example.com',
  party: 'first',
  vendor: 'acme',
  vendorName: 'Acme',
  category: 'analytics',
  consent: ['analytics_storage'],
  purpose: { en: 'Counts visits.' },
  lifetime: { declared: '2 years', observedDays: 730, session: false },
  setBy: { via: 'script', host: 'example.com' },
  seen: { first: '', last: '', states: [] },
  classification: { source: 'knowledge-base', confidence: 1, evidence: [] },
  status: 'confirmed',
  ...more,
});
const register = (...items: RegisterItem[]): Register => ({ schema: 'keksdose/register@1', site: '', updatedAt: '', items });
const life = (declared: string | null, observedDays: number | null, lang: 'de' | 'en', kind: RegisterItem['kind'] = 'cookie') => lifetimeText({ kind, lifetime: { declared, observedDays, session: false } }, lang);

describe('lifetime', () => {
  it('translates what it can parse and mentions a real difference', () => {
    expect(life('2 years', 730, 'de')).toBe('2 Jahre');
    expect(life('2 years', 400, 'de')).toBe('2 Jahre (im Browser gemessen: 400 Tage)');
    expect(life('3 months', 90, 'en')).toBe('3 months');
    expect(life('1 day', null, 'de')).toBe('1 Tag');
  });
  it('falls back to what was measured, and never invents a number', () => {
    expect(life(null, 1, 'de')).toBe('1 Tag');
    expect(life(null, 0, 'en')).toBe('less than a day');
    expect(life(null, null, 'en')).toBe('Not known');
    expect(life(null, null, 'de', 'localStorage')).toBe('Bis Sie die Daten löschen');
    expect(life('2 years after last activity', 400, 'en')).toBe('2 years after last activity (measured in the browser: 400 days)');
    expect(life('2 years after last activity', 400, 'de')).toBe('400 Tage');
  });
});

describe('table', () => {
  it('leaves retired entries out, and keeps unclassified ones under their own heading', () => {
    const rows = noticeRows(register(entry('a'), entry('b', { status: 'retired' }), entry('c', { category: 'unclassified', vendorName: null, purpose: {} })), 'de');
    expect(rows.map((row) => row.name)).toEqual(['a', 'c']);
    const text = noticeMarkdown(rows, 'de');
    // Until 2026-12-31 the English purpose stood here. A missing translation is now said, see languages.test.ts.
    expect(text).not.toContain('Counts visits.');
    expect(text).toContain('### Nicht eingeordnet');
  });

  it('puts what is only proposed as necessary under "unclassified"', () => {
    const labels = (status: RegisterItem['status']) => noticeRows(register(entry('a', { category: 'necessary', status })), 'en').map((row) => row.categoryLabel);
    expect(labels('proposed')).toEqual(['Unclassified']);
    expect(labels('confirmed')).toEqual(['Necessary']);
  });

  it('escapes what comes from outside', () => {
    const rows = noticeRows(register(entry('a|b', { vendorName: '<b>A & B</b>', purpose: { en: 'x | y_z' } })), 'en');
    expect(noticeMarkdown(rows, 'en')).toContain('| `a\\|b` | \\<b>A & B\\</b> | x \\| y\\_z |');
    expect(noticeHtml(rows, 'en')).toContain('<td>&lt;b&gt;A &amp; B&lt;/b&gt;</td>');
  });

  it('is outdated by what a reader would see, not by a status or a date', () => {
    const before = noticeFingerprint(register(entry('a')), ['de', 'en']);
    expect(noticeFingerprint(register(entry('a', { status: 'proposed', seen: { first: 'x', last: 'y', states: [] } })), ['en', 'de'])).toBe(before);
    expect(noticeFingerprint(register(entry('a', { vendorName: 'Other' })), ['de', 'en'])).not.toBe(before);
  });
});

describe('the reference to Keksdose under the table', () => {
  const one = register(entry('a'));
  const rows = noticeRows(one, 'en');
  const url = 'https://github.com/example/keksdose';

  it('is not there unless the config asks for it', () => {
    expect(noticeMarkdown(rows, 'en')).not.toContain('Keksdose');
    expect(noticeHtml(rows, 'en')).not.toContain('Keksdose');
    expect(noticeFile(one, ['en'])).not.toHaveProperty('credit');
    for (const credit of [undefined, false]) expect(settingsFrom({ site: 'https://example.com', notice: { credit } } as never, '/').noticeCredit).toBeNull();
  });

  it('is plain text with true, below the last table, and below the sentence of a site that stores nothing', () => {
    expect(settingsFrom({ site: 'https://example.com', notice: { credit: true } }, '/').noticeCredit).toBe(true);
    expect(noticeMarkdown(rows, 'en', true).endsWith('| Cookie, set by this website |\n\nPowered by Keksdose 🍪\n')).toBe(true);
    expect(noticeMarkdown([], 'de', true)).toBe('## Cookies und ähnliche Speicher\n\nDiese Website speichert nichts auf Ihrem Gerät.\n\nPowered by Keksdose 🍪\n');
    const html = noticeHtml(rows, 'en', true);
    expect(html).toContain('  </table>\n  <p class="keksdose-credit">Powered by Keksdose <span aria-hidden="true">🍪</span></p>\n</section>');
    expect(html).not.toContain('<a ');
    expect(noticeFile(one, ['en'], true).credit).toEqual({ label: 'Powered by', name: 'Keksdose 🍪' });
  });

  it('links "Keksdose 🍪" with an address: a new tab, and a screen reader is told so in the language of the table', () => {
    expect(settingsFrom({ site: 'https://example.com', notice: { credit: { url } } }, '/').noticeCredit).toEqual({ url });
    expect(noticeMarkdown(rows, 'en', { url })).toContain(`\nPowered by [Keksdose 🍪](${url})\n`);
    const link = `<a href="${url}" target="_blank" rel="noopener noreferrer"`;
    expect(noticeHtml(rows, 'en', { url })).toContain(`<p class="keksdose-credit">Powered by ${link} aria-label="Keksdose (opens in a new tab)">Keksdose <span aria-hidden="true">🍪</span></a></p>`);
    expect(noticeHtml(rows, 'de', { url })).toContain(`${link} aria-label="Keksdose (öffnet einen neuen Tab)">`);
    expect(noticeFile(one, ['en'], { url }).credit).toEqual({ label: 'Powered by', name: 'Keksdose 🍪', url });
  });

  it('refuses an address that is not a full https address, and writes one that is so that it cannot end its attribute', () => {
    for (const credit of [{ url: 'github.com/x' }, { url: 'http://example.com' }, { url: '' }, 'yes', { href: 'https://x.org' }]) {
      expect(() => settingsFrom({ site: 'https://example.com', notice: { credit } } as never, '/'), JSON.stringify(credit)).toThrow(UsageError);
    }
    expect(noticeHtml(rows, 'en', { url: 'https://x.org/?a="><b>&c' })).toContain('href="https://x.org/?a=&quot;&gt;&lt;b&gt;&amp;c"');
    expect(noticeMarkdown(rows, 'en', { url: 'https://x.org/a)b c' })).toContain('(https://x.org/a%29b%20c)');
  });

  it('writes the address as a browser reads it, so that nothing a config lets through can break the link', () => {
    const credit = (address: string) => settingsFrom({ site: 'https://example.com', notice: { credit: { url: address } } }, '/').noticeCredit;
    // Each of these is an https address to a browser, and was written as typed before.
    expect(credit('https:x.org/a')).toEqual({ url: 'https://x.org/a' });
    expect(credit('  https://x.org/a ')).toEqual({ url: 'https://x.org/a' });
    expect(credit('https://x.org/a\\')).toEqual({ url: 'https://x.org/a/' });
    expect(credit('https://x.org/\ta\nb')).toEqual({ url: 'https://x.org/ab' });
    expect(credit('HTTPS://X.org')).toEqual({ url: 'https://x.org/' });
    // A plain address stays as it was typed.
    expect(credit(url)).toEqual({ url });
    for (const address of ['https:x.org/a', '  https://x.org/a ', 'https://x.org/a\\', 'https://x.org/\ta\nb<script>x</script>']) {
      const line = noticeMarkdown(rows, 'en', credit(address)).trimEnd().split('\n').at(-1)!;
      expect(line, JSON.stringify(address)).toMatch(/^Powered by \[Keksdose 🍪\]\(https:\/\/x\.org\/[^\s()\\<>]*\)$/);
    }
  });

  it('changes the fingerprint only for a site that has the line, so that no other site is told its table is outdated', () => {
    const languages = ['de', 'en'] as const;
    const asBefore = createHash('sha256').update(JSON.stringify([...languages].sort().map((lang) => [lang, noticeRows(one, lang)]))).digest('hex').slice(0, 16);
    expect(noticeFingerprint(one, [...languages])).toBe(asBefore);
    expect(noticeFingerprint(one, [...languages], null)).toBe(asBefore);
    expect(noticeFile(one, [...languages]).builtFrom).toBe(asBefore);
    expect(noticeFingerprint(one, [...languages], true)).not.toBe(asBefore);
    expect(noticeFingerprint(one, [...languages], { url })).not.toBe(noticeFingerprint(one, [...languages], true));
    expect(noticeFile(one, [...languages], { url }).builtFrom).toBe(noticeFingerprint(one, [...languages], { url }));
  });

  it('is reported as an outdated table when the config got the line after the table was written', () => {
    const observation = { legalPages: [] as LegalPage[] } as Observation;
    const outdated = (written: ReturnType<typeof noticeFile>, credit: true | { url: string } | null) =>
      noticeFindings(observation, one, ['en'], written, credit).findings.filter((f) => f.details?.reason === 'table-outdated').length;
    expect(outdated(noticeFile(one, ['en']), null)).toBe(0);
    expect(outdated(noticeFile(one, ['en']), true)).toBe(1);
    expect(outdated(noticeFile(one, ['en'], true), true)).toBe(0);
    expect(outdated(noticeFile(one, ['en'], true), { url })).toBe(1);
    expect(outdated(noticeFile(one, ['en'], true), null)).toBe(1);
  });
});

describe('lifetime of session storage', () => {
  it('ends with the tab, not with the browser', () => {
    const session = { kind: 'sessionStorage' as const, lifetime: { declared: null, observedDays: null, session: true } };
    expect(lifetimeText(session, 'de')).toBe('Bis Sie den Tab schließen');
    expect(lifetimeText(session, 'en')).toBe('Until you close the tab');
    expect(lifetimeText({ ...session, lifetime: { declared: null, observedDays: null, session: false } }, 'en')).toBe('Until you close the tab');
    expect(lifetimeText({ kind: 'cookie', lifetime: { declared: null, observedDays: null, session: true } }, 'en')).toBe('Until you close the browser');
  });
});

describe('findings', () => {
  const observation = (...legalPages: LegalPage[]) => ({ legalPages }) as Observation;
  const page: LegalPage = { what: 'privacy', lang: null, url: 'https://example.com/privacy', ok: true, status: 200, text: 'We use  ACME.' };
  const check = (pages: LegalPage | LegalPage[] | undefined, ...items: RegisterItem[]) => noticeFindings(observation(...[pages ?? []].flat()), register(...items), ['de'], null);

  it('finds a name whatever the case and spacing, and asks only for vendors that need consent', () => {
    const { findings } = check(page, entry('a'), entry('b', { vendorName: 'Other' }), entry('c', { vendorName: 'Shop', category: 'necessary' }), entry('d', { vendorName: 'Gone', status: 'retired' }));
    expect(findings.map((f) => f.details)).toEqual([{ reason: 'vendor-not-named', page: '/privacy', vendor: 'Other' }]);
  });
  it('takes the vendor id when the readable name is missing, and reports an entry that has neither', () => {
    const { findings } = check(page, entry('a', { vendorName: null, vendor: 'some-ads' }), entry('b', { vendorName: null, vendor: null }));
    expect(findings.map((f) => f.details)).toEqual([{ reason: 'vendor-unnamed', item: 'cookie:b@example.com' }, { reason: 'vendor-not-named', page: '/privacy', vendor: 'some-ads' }]);
  });
  it('checks every language, and the imprint only for being there', () => {
    const { findings } = check(
      [
        { ...page, lang: 'en' },
        { ...page, lang: 'de', url: 'https://example.com/datenschutz', text: 'Wir messen nichts.' },
        { ...page, what: 'imprint', lang: 'de', url: 'https://example.com/impressum', text: '' },
        { ...page, what: 'imprint', lang: 'en', url: 'https://example.com/imprint', ok: false, status: 404, text: '' },
      ],
      entry('a'),
    );
    expect(findings.map((f) => f.message)).toEqual([
      'Acme stores something that needs consent, but the German privacy page /datenschutz does not name it.',
      'The English imprint /imprint does not exist: the site answered 404.',
    ]);
  });
  it('reports one address for two languages once', () => {
    expect(check([{ ...page, lang: 'de', text: '' }, { ...page, lang: 'en', text: '' }], entry('a')).findings).toHaveLength(1);
  });
  it('reports a page that does not exist, and calls one it could not read a blind spot', () => {
    const missing = check({ ...page, ok: false, status: 404, text: '' }, entry('a'));
    expect(missing.findings[0]).toMatchObject({ details: { reason: 'page-missing', vendors: ['Acme'] } });
    const broken = check({ ...page, ok: false, status: 500, text: '' }, entry('a'));
    expect(broken.findings).toEqual([]);
    expect(broken.blindSpots[0]).toContain('could not be read');
    expect(check(undefined, entry('a')).blindSpots[0]).toContain('no address is configured');
  });
  it('reports a legal page the banner locks, with the address it ended on, and nothing when it was free or not checked', () => {
    const imprint: LegalPage = { ...page, what: 'imprint', lang: 'de', url: 'https://example.com/impressum', text: '' };
    const locked = check([{ ...page, text: 'ACME', locked: true, endsOn: '/en/privacy' }, { ...imprint, locked: true }], entry('a'));
    expect(locked.findings.map((f) => [f.severity, f.details])).toEqual([
      ['high', { reason: 'page-locked', page: '/privacy', endsOn: '/en/privacy' }],
      ['high', { reason: 'page-locked', page: '/impressum' }],
    ]);
    expect(locked.findings[0]!.message).toContain('/en/privacy');
    expect(locked.findings[1]!.message).toContain('consent.imprintUrl');
    expect(check([{ ...page, text: 'ACME', locked: false }, imprint], entry('a')).findings).toEqual([]);
  });
});
