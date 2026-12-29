import { describe, expect, it } from 'vitest';
import type { ObservedHost, ObservedItem, Register, RegisterItem } from '../contract.js';
import { asSite, toCopy } from './target.js';

const item = (name: string, domain: string, extra: Partial<ObservedItem> = {}): ObservedItem => ({
  id: `cookie:${name}@${domain}`,
  kind: 'cookie',
  name,
  pattern: name,
  match: 'exact',
  domain,
  party: 'first',
  states: ['accept-all'],
  pages: ['/'],
  setBy: { via: 'script', host: 'www.googletagmanager.com' },
  ...extra,
});

const entry = (pattern: string, domain: string, status: RegisterItem['status'] = 'confirmed'): RegisterItem => ({
  id: `cookie:${pattern}@${domain}`,
  kind: 'cookie',
  pattern,
  match: 'exact',
  domain,
  party: 'first',
  vendor: null,
  vendorName: null,
  category: 'analytics',
  consent: ['analytics_storage'],
  purpose: {},
  lifetime: { declared: null, observedDays: 400, session: false },
  setBy: { via: 'script', host: null },
  seen: { first: '', last: '', states: [] },
  classification: { source: 'human', confidence: 1, evidence: [] },
  status,
});

const register = (...items: RegisterItem[]): Register => ({ schema: 'keksdose/register@1', site: 'https://www.example.com', updatedAt: '', items });
const host = (name: string, party: ObservedHost['party'], states: ObservedHost['states'] = ['accept-all'], requests = 1): ObservedHost => ({ host: name, party, states, requests });

const local = { target: 'http://localhost:3000', site: 'https://www.example.com' };

describe('asSite: a scan of a local build or a preview, written as the site', () => {
  it('gives an item the register knows the domain of its entry, and any other item the host of the site', () => {
    const { items } = asSite(
      [item('_ga', 'localhost'), item('keksdose_consent', 'localhost', { setBy: { via: 'script', host: 'localhost', url: 'http://localhost:3000/keksdose-consent.js' } })],
      [],
      { ...local, register: register(entry('_ga', 'example.com')) },
    );
    expect(items.map((i) => i.id)).toEqual(['cookie:_ga@example.com', 'cookie:keksdose_consent@www.example.com']);
    expect(items.every((i) => i.party === 'first')).toBe(true);
    expect(items[1]!.setBy).toEqual({ via: 'script', host: 'www.example.com', url: 'https://www.example.com/keksdose-consent.js' });
  });

  it('works without a register, and on a preview whose host sits under a public suffix', () => {
    const { items } = asSite([item('_ga', 'site-git-branch-me.vercel.app')], [], { target: 'https://site-git-branch-me.vercel.app', site: 'https://www.example.com', register: null });
    expect(items.map((i) => i.id)).toEqual(['cookie:_ga@www.example.com']);
  });

  it('leaves other sites alone, and ignores retired entries and entries of other sites', () => {
    const { items } = asSite([item('IDE', 'doubleclick.net', { party: 'third' }), item('_ga', 'localhost')], [], {
      ...local,
      register: register(entry('_ga', 'old.example.com', 'retired'), entry('_ga', 'other.org')),
    });
    expect(items.map((i) => `${i.id} ${i.party}`)).toEqual(['cookie:_ga@www.example.com first', 'cookie:IDE@doubleclick.net third']);
  });

  it('prefers the entry on the site host when the register has the name on two of its names', () => {
    const { items } = asSite([item('pref', 'localhost')], [], { ...local, register: register(entry('pref', 'example.com'), entry('pref', 'www.example.com')) });
    expect(items[0]!.id).toBe('cookie:pref@www.example.com');
  });

  it('joins two items that become one, with the states and pages of both', () => {
    const { items } = asSite(
      [item('a', 'localhost', { states: ['fresh'], pages: ['/x'], lifetimeDays: 3 }), item('a', 'other.localhost', { states: ['accept-all'], pages: ['/y'], lifetimeDays: 5 })],
      [],
      { target: 'http://localhost:3000', site: 'https://www.example.com', register: null },
    );
    // other.localhost is its own site, so only the first one is the site's.
    expect(items.map((i) => i.id)).toEqual(['cookie:a@other.localhost', 'cookie:a@www.example.com']);
    const merged = asSite([item('a', 'preview.example.dev', { states: ['fresh'], pages: ['/x'], lifetimeDays: 3 }), item('a', 'example.dev', { states: ['accept-all'], pages: ['/y'], lifetimeDays: 5 })], [], {
      target: 'https://preview.example.dev',
      site: 'https://www.example.com',
      register: null,
    }).items;
    expect(merged).toHaveLength(1);
    expect(merged[0]).toMatchObject({ id: 'cookie:a@www.example.com', states: ['fresh', 'accept-all'], pages: ['/x', '/y'], lifetimeDays: 5 });
  });

  it('names the site instead of the other address among the hosts, and decides the party from the site', () => {
    const { hosts } = asSite([], [host('localhost', 'first', ['fresh'], 4), host('www.example.com', 'third', ['accept-all'], 2), host('www.googletagmanager.com', 'third')], { ...local, register: null });
    expect(hosts).toEqual([host('www.example.com', 'first', ['fresh', 'accept-all'], 6), host('www.googletagmanager.com', 'third')]);
  });
});

describe('toCopy: an address of the site itself, moved to the copy that is scanned', () => {
  const copy = { site: 'https://www.example.com', target: 'http://localhost:3000' };
  it('moves the site\'s own addresses, with or without www, and leaves every other one alone', () => {
    expect(toCopy('https://www.example.com/start?x=1', copy)).toBe('http://localhost:3000/start?x=1');
    expect(toCopy('https://example.com/sitemap-0.xml', copy)).toBe('http://localhost:3000/sitemap-0.xml');
    expect(toCopy('https://other.example/start', copy)).toBe('https://other.example/start');
    expect(toCopy('http://localhost:3000/a', copy)).toBe('http://localhost:3000/a');
    expect(toCopy('not an address', copy)).toBe('not an address');
  });
});

describe('asSite: names that were written but never found stored', () => {
  it('are named on the site too', () => {
    const { vanished } = asSite([], [], { ...local, register: null }, ['cookie:tmp@localhost', 'cookie:x@other.example']);
    expect(vanished).toEqual(['cookie:tmp@www.example.com', 'cookie:x@other.example']);
  });
});
