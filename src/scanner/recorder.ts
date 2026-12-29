// Collects what a scan sees and turns it into items and hosts at the end.
import type { Cookie } from 'playwright';
import type { ConsentState, ObservedHost, ObservedItem, StorageKind } from '../contract.js';
import { cookieDomain, hostOf, partyOf } from '../domains.js';
import type { Knowledge } from '../knowledge/index.js';
import type { PageStorage, StoredKind, WriteRecord } from './probe.js';

const DAY = 86_400;
const MAX_PATHS = 10;

type Via = 'http' | 'script';
interface Writer {
  via: Via;
  host: string | null;
  url?: string;
}

/** Name and domain of a `Set-Cookie` header. The value is not kept. */
export function parseSetCookie(header: string, responseHost: string): { name: string; domain: string } | null {
  const [pair = '', ...attributes] = header.split(';');
  const name = pair.includes('=') ? pair.slice(0, pair.indexOf('=')).trim() : '';
  if (!name) return null;
  const domain = attributes.map((a) => /^\s*domain\s*=\s*(.+?)\s*$/i.exec(a)?.[1]).find(Boolean);
  return { name, domain: cookieDomain(domain ?? responseHost) };
}

/** Query strings of trackers carry visitor ids. They have no place in a file somebody may share. */
const withoutQuery = (url: string) => url.replace(/[?#].*$/, '');

export const lifetimeDays = (expires: number, now: number): number => Math.max(0, Math.round((expires - now) / DAY));

/** A kind of storage that could not be listed, why, and on which pages. */
export interface Unread {
  kind: StoredKind;
  reason: string;
  pages: string[];
}

export class Recorder {
  private readonly items = new Map<string, ObservedItem>();
  private readonly hosts = new Map<string, ObservedHost>();
  private readonly writers = new Map<string, Writer[]>();
  /** Every single name that was found stored, before names are folded into patterns. */
  private readonly found = new Set<string>();
  /** Kinds of storage a page could not list, by kind and reason, with the pages. */
  private readonly unread = new Map<string, Unread>();

  constructor(
    private readonly siteHost: string,
    private readonly knowledge: Knowledge,
  ) {}

  request(url: string, state: ConsentState): void {
    const host = /^(https?|wss?):/i.test(url) ? hostOf(url) : null;
    if (!host) return;
    const known = this.hosts.get(host) ?? { host, party: partyOf(host, this.siteHost), states: [], requests: 0 };
    known.requests++;
    if (!known.states.includes(state)) known.states.push(state);
    this.hosts.set(host, known);
  }

  setCookieHeader(header: string, url: string): void {
    const host = hostOf(url);
    const cookie = host ? parseSetCookie(header, host) : null;
    if (cookie) this.wrote('cookie', cookie.name, cookie.domain, { via: 'http', host, url: withoutQuery(url) });
  }

  scriptWrite(record: WriteRecord): void {
    this.wrote(record.kind, record.name, cookieDomain(record.domain), {
      via: 'script',
      host: record.script ? hostOf(record.script) : null,
      ...(record.script ? { url: withoutQuery(record.script) } : {}),
    });
  }

  private wrote(kind: StorageKind, name: string, domain: string, writer: Writer): void {
    const key = `${kind}:${name}@${domain}`;
    const list = this.writers.get(key) ?? [];
    if (!list.some((w) => w.via === writer.via && w.host === writer.host)) list.push(writer);
    this.writers.set(key, list);
  }

  cookies(cookies: Cookie[], state: ConsentState, path: string, now = Date.now() / 1000): void {
    for (const cookie of cookies) {
      const session = cookie.expires < 0;
      const lifetime = session ? null : lifetimeDays(cookie.expires, now);
      const item = this.item('cookie', cookie.name, cookieDomain(cookie.domain), state, path);
      item.path ??= cookie.path;
      item.httpOnly = cookie.httpOnly;
      item.secure = cookie.secure;
      item.sameSite = cookie.sameSite;
      item.session = session;
      // Seen again later, a cookie has less time left. The longest reading is the one it was stored with.
      item.lifetimeDays = lifetime === null ? null : Math.max(lifetime, item.lifetimeDays ?? 0);
    }
  }

  storage(storage: PageStorage, state: ConsentState, path: string): void {
    for (const kind of ['localStorage', 'sessionStorage', 'indexedDB', 'cacheStorage'] as const) {
      for (const name of storage[kind]) this.item(kind, name, storage.host, state, path);
    }
    for (const { kind, reason } of storage.unread ?? []) {
      const known = this.unread.get(`${kind} ${reason}`) ?? { kind, reason, pages: [] };
      if (!known.pages.includes(path)) known.pages.push(path);
      this.unread.set(`${kind} ${reason}`, known);
    }
  }

  knows(cookie: { name: string; domain: string }): boolean {
    return this.found.has(`cookie:${cookie.name}@${cookieDomain(cookie.domain)}`);
  }

  private item(kind: StorageKind, name: string, domain: string, state: ConsentState, path: string): ObservedItem {
    const { match, pattern } = this.knowledge.lookup(name, { kind, domain });
    const id = `${kind}:${pattern}@${domain}`;
    this.found.add(`${kind}:${name}@${domain}`);
    let item = this.items.get(id);
    if (!item) {
      item = { id, kind, name, pattern, match: match === 'prefix' ? 'prefix' : 'exact', domain, party: partyOf(domain, this.siteHost), states: [], pages: [], setBy: { via: 'unknown', host: null } };
      this.items.set(id, item);
    }
    if (!item.states.includes(state)) {
      item.states.push(state);
      if (!item.pages.includes(path) && item.pages.length < MAX_PATHS) item.pages.push(path);
    }
    return item;
  }

  /**
   * The finished lists, sorted, each item with the ones who wrote it. `vanished`: written, but never
   * found stored. `unread`: what could not be listed, and where.
   */
  result(): { items: ObservedItem[]; hosts: ObservedHost[]; vanished: string[]; unread: Unread[] } {
    const items = [...this.items.values()].map((item) => {
      const writers = [...(this.writers.get(`${item.kind}:${item.name}@${item.domain}`) ?? [])];
      const [first] = writers;
      if (first) item.setBy = { ...first };
      // Only a script can write these, even when the call itself was not seen.
      else if (item.kind !== 'cookie') item.setBy = { via: 'script', host: null };
      if (writers.length > 1) item.writers = writers.map(({ via, host }) => ({ via, host }));
      return item;
    });
    return {
      items: items.sort((a, b) => a.id.localeCompare(b.id)),
      hosts: [...this.hosts.values()].sort((a, b) => a.host.localeCompare(b.host)),
      vanished: [...this.writers.keys()].filter((key) => !this.found.has(key)).sort(),
      unread: [...this.unread.values()],
    };
  }
}
