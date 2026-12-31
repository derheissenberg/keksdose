import { describe, expect, it } from 'vitest';
import type { Category, LegalPage, Observation, Register, RegisterItem } from '../contract.js';
import { claimFindings } from './claims.js';

const entry = (pattern: string, category: Category, more: Partial<RegisterItem> = {}): RegisterItem => ({
  id: `cookie:${pattern}@example.com`,
  kind: 'cookie',
  pattern,
  match: 'exact',
  domain: 'example.com',
  party: 'first',
  vendor: 'acme',
  vendorName: 'Acme Stats',
  category,
  consent: [],
  purpose: {},
  lifetime: { declared: null, observedDays: 1, session: false },
  setBy: { via: 'unknown', host: null },
  seen: { first: '', last: '', states: ['accept-all'] },
  classification: { source: 'human', confidence: 1, evidence: [] },
  status: 'confirmed',
  ...more,
});
const own = entry('session', 'necessary', { vendorName: 'Shop' });
const stat = entry('_stat', 'analytics');
const ad = entry('_ad', 'marketing', { party: 'third', domain: 'ads.example', vendorName: 'Ads' });
const key = entry('theme', 'necessary', { kind: 'localStorage', vendorName: 'Shop' });

const check = (text: string, items: RegisterItem[], more: Partial<LegalPage> = {}, leaks: string[] = []) =>
  claimFindings(
    { legalPages: [{ what: 'privacy', lang: null, url: 'https://example.com/privacy', ok: true, status: 200, text, ...more }] } as unknown as Observation,
    { schema: 'keksdose/register@1', site: '', updatedAt: '', items } as Register,
    leaks,
  );
const claims = (text: string, ...items: RegisterItem[]) => check(text, items).findings.map((f) => f.details!.claim);

describe('sentences on the privacy page that are no longer true', () => {
  it('"there are no cookies", in the ways people write it', () => {
    for (const text of ['Es gibt keine Cookies.', 'Diese Website verwendet keine Cookies.', 'Wir setzen auf unserer Seite keinerlei Cookies ein.', 'Unsere Website kommt ganz ohne Cookies aus.', 'Wir verzichten auf den Einsatz von Cookies.', 'This website does not use cookies.', 'We don’t set any cookies.', 'There are no cookies on this site.', 'This site is cookie-free.', 'It works without any cookies.']) {
      expect(claims(text, own), text).toEqual(['no-cookies']);
      // The same sentence is true on a site that has none, and says nothing about other storage.
      expect(claims(text), text).toEqual([]);
      expect(claims(text, key), text).toEqual([]);
      expect(claims(text, { ...own, status: 'retired' }), text).toEqual([]);
    }
  });

  it('reads what the sentence is about: tracking, advertising, third parties, only necessary ones, no storage at all', () => {
    const cases: Array<[string, RegisterItem, RegisterItem, string]> = [
      ['Wir verwenden keine Tracking-Cookies.', stat, own, 'no-tracking'],
      ['Es findet kein Tracking statt.', stat, own, 'no-tracking'],
      ['We do not use analytics cookies.', stat, own, 'no-tracking'],
      ['We do not track you.', stat, own, 'no-tracking'],
      ['Wir setzen keine Marketing-Cookies.', ad, stat, 'no-advertising'],
      ['There are no advertising cookies.', ad, stat, 'no-advertising'],
      ['Wir setzen keine Cookies von Drittanbietern ein.', ad, stat, 'no-third-party'],
      ['No third-party cookies are used.', ad, stat, 'no-third-party'],
      ['Wir verwenden ausschließlich technisch notwendige Cookies.', stat, own, 'only-necessary'],
      ['We only use strictly necessary cookies.', stat, own, 'only-necessary'],
      ['Diese Website speichert nichts auf Ihrem Gerät.', key, { ...key, status: 'retired' }, 'no-storage'],
      ['This website stores nothing on your device.', key, { ...key, status: 'retired' }, 'no-storage'],
    ];
    for (const [text, against, fine, claim] of cases) {
      expect(claims(text, against), text).toEqual([claim]);
      expect(claims(text, fine), text).toEqual([]);
    }
  });

  it('"not without your consent" is untrue only when something was stored without it', () => {
    for (const text of ['Ohne Ihre Einwilligung setzen wir keine Cookies.', 'We do not set cookies until you agree.', 'Solange Sie nicht zustimmen, werden keine Cookies gesetzt.']) {
      expect(claims(text, stat), text).toEqual([]);
      const { findings } = check(text, [stat], {}, [stat.id]);
      expect(findings.map((f) => f.details), text).toMatchObject([{ claim: 'not-before-consent', items: [stat.id] }]);
    }
  });

  it('a vendor the page says it does not use', () => {
    expect(claims('Wir verwenden kein Acme Stats.', stat)).toEqual(['no-vendor']);
    expect(claims('We work without Acme Stats.', stat)).toEqual(['no-vendor']);
    expect(claims('Wir nutzen Acme Stats nicht.', stat)).toEqual(['no-vendor']);
    expect(claims('Wir verwenden Acme Stats. Es gibt keinen Rabatt.', stat)).toEqual([]);
    expect(claims('Acme Stats speichert Ihre IP-Adresse nicht.', stat)).toEqual([]);
  });

  it('leaves other sentences with these words alone', () => {
    for (const text of [
      'Wir verwenden Cookies.',
      'Cookies sind kleine Textdateien. Sie richten keinen Schaden an.',
      'Sie können Ihren Browser so einstellen, dass er keine Cookies annimmt.',
      'Wenn Sie keine Cookies zulassen, funktionieren einige Seiten nicht.',
      'You can set your browser to accept no cookies.',
      'If you do not want cookies, change your browser settings.',
      'We use cookies to remember your choice.',
      'Es besteht keine Pflicht, Cookies zu akzeptieren.',
    ]) expect(claims(text, own, stat, ad), text).toEqual([]);
  });

  it('quotes the sentence and names what was found, and nothing on the page can write into the report', () => {
    const { findings } = check('Hallo.\nEs gibt keine Cookies [hier](https://evil.example) | x.\nWeiter.', [own, stat], { lang: 'de' });
    expect(findings).toMatchObject([{ kind: 'NOTICE', severity: 'high', details: { reason: 'sentence-outdated', page: '/privacy', items: [own.id, stat.id] } }]);
    expect(findings[0]!.message).toMatch(/German privacy page \/privacy says.*Es gibt keine Cookies.*`session`, `_stat`.*still true/);
    expect(findings[0]!.message).not.toMatch(/(?<!\\)\[hier|(?<!\\)\|/);
    expect(check(`Es gibt keine Cookies, ${'x '.repeat(500)}`, [own]).findings[0]!.message.length).toBeLessThan(600);
  });

  it('says for which language nobody looked, and is silent about a page that did not load', () => {
    expect(check('Pas de cookies.', [own], { lang: 'fr' }).blindSpots.join()).toMatch(/French/);
    expect(check('Es gibt keine Cookies.', [own], { ok: false })).toEqual({ findings: [], blindSpots: [] });
    expect(check('Es gibt keine Cookies.', [own], { what: 'imprint' }).findings).toEqual([]);
  });

  it('reads one address once, also when it serves two languages', () => {
    const page = { what: 'privacy', url: 'https://example.com/privacy', ok: true, status: 200, text: 'Es gibt keine Cookies.' };
    const two = { legalPages: [{ ...page, lang: 'de' }, { ...page, lang: 'en' }] } as unknown as Observation;
    expect(claimFindings(two, { schema: 'keksdose/register@1', site: '', updatedAt: '', items: [own] }, []).findings).toHaveLength(1);
  });
});
