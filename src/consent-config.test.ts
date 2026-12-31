import { describe, expect, it } from 'vitest';
import type { Category, Register, RegisterItem } from './contract.js';
import { settingsFrom } from './config.js';
import { makeConsentConfig } from './consent-config.js';
import { UsageError } from './errors.js';

const entry = (pattern: string, category: Category, vendor: string, more: Partial<RegisterItem> = {}): RegisterItem => ({
  id: `cookie:${pattern}@example.com`,
  kind: 'cookie',
  pattern,
  match: 'exact',
  domain: 'example.com',
  party: 'first',
  vendor,
  vendorName: vendor,
  category,
  consent: [],
  purpose: {},
  lifetime: { declared: null, observedDays: 1, session: false },
  setBy: { via: 'unknown', host: null },
  seen: { first: '', last: '', states: [] },
  classification: { source: 'human', confidence: 1, evidence: [] },
  status: 'confirmed',
  ...more,
});
const make = (...items: RegisterItem[]) => {
  const register: Register = { schema: 'keksdose/register@1', site: '', updatedAt: '', items };
  return makeConsentConfig(register, settingsFrom({ site: 'https://example.com', gtm: { containerId: 'GTM-TEST' } }, '/'));
};

describe('consent config', () => {
  it('asks again for a new vendor, a moved vendor and a lost vendor, not for a new cookie or a necessary one', () => {
    const base = make(entry('a', 'analytics', 'one')).config.version;
    expect(make(entry('a', 'analytics', 'one'), entry('b', 'analytics', 'one')).config.version).toBe(base);
    expect(make(entry('a', 'analytics', 'one'), entry('s', 'necessary', 'site')).config.version).toBe(base);
    expect(make(entry('a', 'analytics', 'one'), entry('b', 'analytics', 'two')).config.version).not.toBe(base);
    expect(make(entry('a', 'marketing', 'one')).config.version).not.toBe(base);
    expect(make(entry('a', 'analytics', 'one', { status: 'retired' })).config.version).not.toBe(base);
  });

  it('offers only categories with items, always lists its own cookie, and names what it had to leave out', () => {
    const { config, unclassified } = make(entry('a', 'analytics', 'one'), entry('x', 'unclassified', '?'));
    expect(config.categories).toEqual(['necessary', 'analytics']);
    expect(config.items.map((item) => item.pattern)).toEqual(['keksdose_consent', 'a']);
    expect(unclassified.map((item) => item.pattern)).toEqual(['x']);
  });
});

describe('what nobody has confirmed as necessary', () => {
  it('is not shown as necessary, also when an older version proposed it', () => {
    const { config, unclassified } = make(entry('old', 'necessary', 'x', { status: 'proposed' }), entry('ok', 'necessary', 'y'));
    expect(config.items.map((item) => item.pattern)).toEqual(['keksdose_consent', 'ok']);
    expect(unclassified.map((item) => item.pattern)).toEqual(['old']);
  });
  it('is no name on the list of open items when the script itself writes it and shows it', () => {
    const { config, unclassified } = make(entry('keksdose_consent', 'unclassified', 'Keksdose', { status: 'proposed' }));
    expect(config.items.map((item) => item.pattern)).toEqual(['keksdose_consent']);
    expect(unclassified).toEqual([]);
  });
});

describe('a site that asks nothing and says so', () => {
  const settings = (consent: object) => settingsFrom({ site: 'https://example.com', consent } as never, '/');
  const configOf = (items: RegisterItem[], consent: object) => makeConsentConfig({ schema: 'keksdose/register@1', site: '', updatedAt: '', items }, settings(consent)).config;

  it('lists the item that remembers the closed note, and no cookie that is never set', () => {
    const config = configOf([entry('basket', 'necessary', 'shop')], { adapter: 'keksdose', inform: true });
    expect(config.inform).toBe(true);
    expect(config.items.map((item) => `${item.kind}:${item.pattern}`)).toEqual(['cookie:basket', 'localStorage:keksdose_info']);
  });

  it('says its own item in the words of the register, also while nobody has decided about that entry', () => {
    const own = entry('keksdose_info', 'unclassified', 'Keksdose', { kind: 'localStorage', purpose: { de: 'Merkt sich, dass du den Hinweis geschlossen hast.' }, status: 'proposed' });
    const { items } = configOf([own], { adapter: 'keksdose', inform: true });
    expect(items).toMatchObject([{ pattern: 'keksdose_info', category: 'necessary', purpose: { de: 'Merkt sich, dass du den Hinweis geschlossen hast.', en: 'Remembers that you closed the note about stored data.' } }]);
  });

  it('is the ordinary banner as soon as one entry needs an answer', () => {
    const config = configOf([entry('a', 'analytics', 'one')], { adapter: 'keksdose', inform: true });
    expect(config).not.toHaveProperty('inform');
    expect(config.items.map((item) => item.pattern)).toEqual(['keksdose_consent', 'a']);
  });

  it('refuses the setting where no script of Keksdose runs, and a value that is no yes or no', () => {
    expect(() => settings({ adapter: 'none', inform: true })).toThrow(UsageError);
    expect(() => settings({ adapter: 'keksdose', inform: 'yes' })).toThrow(UsageError);
  });
});

describe('where the banner locks the page', () => {
  const register: Register = { schema: 'keksdose/register@1', site: '', updatedAt: '', items: [entry('a', 'analytics', 'one')] };
  const withConsent = (consent: object, notice?: object) => makeConsentConfig(register, settingsFrom({ site: 'https://example.com', consent: { adapter: 'keksdose', ...consent }, ...(notice ? { notice } : {}) } as never, '/')).config;

  it('hands the layout, the imprint and the free pages to the banner, and leaves out what the config does not say', () => {
    expect(withConsent({ layout: 'bar', imprintUrl: '/imprint', openPages: ['/en/privacy'] }, { url: '/privacy' })).toMatchObject({ layout: 'bar', privacyUrl: '/privacy', imprintUrl: '/imprint', openPages: ['/en/privacy'] });
    const plain = withConsent({ openPages: [] });
    for (const key of ['layout', 'privacyUrl', 'imprintUrl', 'openPages']) expect(plain, key).not.toHaveProperty(key);
  });

  it('refuses a layout it does not know and pages that are not paths', () => {
    for (const consent of [{ layout: 'modal' }, { imprintUrl: 5 }, { openPages: '/privacy' }, { openPages: [1] }]) {
      expect(() => withConsent(consent), JSON.stringify(consent)).toThrow(UsageError);
    }
  });
});

describe('the credit', () => {
  const register: Register = { schema: 'keksdose/register@1', site: '', updatedAt: '', items: [entry('a', 'analytics', 'one')] };
  const withCredit = (credit: unknown) => makeConsentConfig(register, settingsFrom({ site: 'https://example.com', consent: { adapter: 'keksdose', credit } } as never, '/')).config;

  it('is off unless the config asks for it, plain text with true, a link with an address', () => {
    expect(withCredit(undefined)).not.toHaveProperty('credit');
    expect(withCredit(false)).not.toHaveProperty('credit');
    expect(withCredit(true).credit).toBe(true);
    expect(withCredit({ url: 'https://github.com/example/keksdose' }).credit).toEqual({ url: 'https://github.com/example/keksdose' });
  });

  it('writes the address as a browser reads it, and leaves a plain one and the label as text as they were', () => {
    expect(withCredit({ url: 'https:x.org/a' }).credit).toEqual({ url: 'https://x.org/a' });
    expect(withCredit({ url: '  https://x.org/a\\ ' }).credit).toEqual({ url: 'https://x.org/a/' });
    expect(withCredit({ url: 'https://x.org/\ta' }).credit).toEqual({ url: 'https://x.org/a' });
    expect(withCredit({ url: 'https://github.com/example/keksdose' }).credit).toEqual({ url: 'https://github.com/example/keksdose' });
    // The first site has the label as text. Its config, and with it what visitors were asked, stays byte for byte.
    const before = withCredit(true);
    expect(JSON.stringify(before)).toBe(JSON.stringify({ ...withCredit(undefined), credit: true }));
    expect(before.version).toBe(withCredit(undefined).version);
    expect(before.version).toBe(withCredit({ url: 'https:x.org/a' }).version);
  });

  it('refuses an address that is not a full https address', () => {
    for (const credit of [{ url: 'github.com/x' }, { url: 'http://example.com' }, { url: '' }, 'yes', { href: 'https://x.org' }]) {
      expect(() => withCredit(credit), JSON.stringify(credit)).toThrow(UsageError);
    }
  });
});

describe('two languages', () => {
  it('takes one address or one per language, and nothing else', () => {
    const urls = { de: '/datenschutz', en: '/privacy' };
    const both = settingsFrom({ site: 'https://example.com', notice: { url: urls }, consent: { adapter: 'none', imprintUrl: '/imprint' } }, '/');
    expect(makeConsentConfig({ schema: 'keksdose/register@1', site: '', updatedAt: '', items: [] }, both).config).toMatchObject({ privacyUrl: urls, imprintUrl: '/imprint', languages: ['de', 'en'] });
    for (const url of ['', {}, { fr: '/x' }, { de: 1 }, ['/a']]) expect(() => settingsFrom({ site: 'https://example.com', notice: { url: url as never } }, '/'), JSON.stringify(url)).toThrow(UsageError);
  });
});

describe('config file', () => {
  const wrong = (config: object) => () => settingsFrom(config as never, '/');
  it('explains what is wrong instead of scanning something else', () => {
    for (const config of [{}, { site: 'example.com' }, { site: 'ftp://example.com' }, { site: 'https://a.example/project/' }, { site: 'https://a.example', consent: { adapter: 'other' } }, { site: 'https://a.example', states: ['reject-all'] }, { site: 'https://a.example', consent: { adapter: 'selectors' } }]) {
      expect(wrong(config), JSON.stringify(config)).toThrow(UsageError);
    }
    expect(settingsFrom({ site: 'https://a.example/' }, '/base')).toMatchObject({ site: 'https://a.example', goneAfter: 3 });
  });
});
