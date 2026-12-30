// The remembered choice, and removing what a withdrawn choice had allowed.
import type { ConsentCategory, ConsentConfig } from '../contract.js';

export const COOKIE = 'keksdose_consent';
const MAX_AGE = 180 * 86400;
/** Holds that the note of a site that asks nothing was closed. Not the consent cookie: a closed note is no answer. */
const INFO = 'keksdose_info';
export const CATEGORIES: ConsentCategory[] = ['functional', 'analytics', 'marketing'];

export interface Stored {
  version: string;
  granted: ConsentCategory[];
  updatedAt: string;
}

const secure = () => (location.protocol === 'https:' ? '; Secure' : '');

/** In a sandboxed frame the mere look at `document.cookie` throws. */
const cookies = (): string => {
  try {
    return document.cookie;
  } catch {
    return '';
  }
};

/** Version, categories, date. No id: the cookie must not make a visitor recognisable. */
export const encode = ({ version, granted, updatedAt }: Stored): string => encodeURIComponent([version, granted.join('+'), updatedAt].join('|'));

export const load = (): Stored | null => decode(cookies());

export function decode(text: string): Stored | null {
  try {
    const value = text.split('; ').find((part) => part.startsWith(`${COOKIE}=`))!.slice(COOKIE.length + 1);
    const parts = decodeURIComponent(value).split('|');
    if (parts.length !== 3 || !parts[0]) return null;
    const names = parts[1]!.split('+');
    return { version: parts[0], granted: CATEGORIES.filter((category) => names.includes(category)), updatedAt: parts[2]! };
  } catch {
    return null;
  }
}

export function save(stored: Stored): void {
  attempt(() => (document.cookie = `${COOKIE}=${encode(stored)}; Max-Age=${MAX_AGE}; Path=/; SameSite=Lax${secure()}`));
}

/** `www.shop.example.com` -> itself, `shop.example.com`, `example.com`. A browser refuses the ones that are too short. */
export function parentDomains(host: string): string[] {
  const labels = host.split('.');
  return labels.slice(0, -1).map((_, i) => labels.slice(i).join('.'));
}

/** Where storage is switched off the note comes back on the next page. */
export const informed = (): boolean => {
  try {
    return localStorage.getItem(INFO) !== null;
  } catch {
    return false;
  }
};
export const saveInformed = (): void => void attempt(() => localStorage.setItem(INFO, 'closed'));

type Item = ConsentConfig['items'][number];

export const matches = (item: Pick<Item, 'match' | 'pattern'>, name: string): boolean =>
  item.match === 'prefix' ? name.startsWith(item.pattern.replace(/\*$/, '')) : name === item.pattern;

/** Never throws and never rejects. Work that goes on after the call comes back as a promise. */
const attempt = (work: () => unknown): Promise<unknown> | undefined => {
  try {
    const result = work();
    if (result instanceof Promise) return result.catch(() => {});
  } catch {
    /* storage is switched off, or not there */
  }
  return undefined;
};

/** Settles when the database is gone, or could not go. "Blocked" means this page still holds it open; waiting would not help. */
const drop = (name: string) =>
  new Promise<void>((done) => {
    const request = indexedDB.deleteDatabase(name);
    request.onsuccess = request.onerror = request.onblocked = () => done();
  });

/**
 * The item a name belongs to: the exact one first, then the longest prefix. "id_*" can be
 * marketing while "id_login" is necessary, and refusing marketing must not log anybody out.
 */
export function ownerOf<T extends Pick<Item, 'match' | 'pattern'>>(items: T[], name: string): T | undefined {
  const rank = (item: T) => (item.match === 'exact' ? Infinity : item.pattern.length);
  return items.filter((item) => matches(item, name)).sort((a, b) => rank(b) - rank(a))[0];
}

/** `/a/b/c` -> `/`, `/a`, `/a/`, `/a/b`, `/a/b/`, `/a/b/c`: every path a visible cookie can have been set for. */
export function parentPaths(path: string): string[] {
  const parts = path.split('/').filter(Boolean);
  return ['/', ...parts.flatMap((_, i) => [`/${parts.slice(0, i + 1).join('/')}`, `/${parts.slice(0, i + 1).join('/')}/`])];
}

/**
 * Removes the site's own items of these categories. What belongs to another site is out of reach.
 * Cookies and web storage are gone when this returns; the promise settles when databases and caches are too.
 */
export function remove(all: Item[], categories: ConsentCategory[]): Promise<void> {
  const host = location.hostname;
  const items = all.filter((item) => !item.domain || host === item.domain || host.endsWith(`.${item.domain}`));
  const pending: Promise<unknown>[] = [];
  for (const item of items) {
    if (!categories.includes(item.category as ConsentCategory)) continue;
    const siblings = items.filter((other) => other.kind === item.kind);
    const owned = (name: string) => ownerOf(siblings, name) === item;
    const work = attempt(() => {
      if (item.kind === 'cookie') {
        for (const pair of document.cookie.split('; ')) {
          const name = pair.split('=')[0]!;
          if (!owned(name)) continue;
          for (const domain of ['', ...parentDomains(host).map((parent) => `; Domain=${parent}`)]) {
            for (const path of parentPaths(location.pathname)) document.cookie = `${name}=; Max-Age=0; Path=${path}${domain}${secure()}`;
          }
        }
      } else if (item.kind === 'indexedDB') {
        return indexedDB.databases().then((all) => Promise.all(all.map(({ name }) => name && owned(name) && drop(name))));
      } else if (item.kind === 'cacheStorage') {
        return caches.keys().then((all) => Promise.all(all.map((name) => owned(name) && caches.delete(name))));
      } else {
        const storage = window[item.kind];
        for (const key of Object.keys(storage)) if (owned(key)) storage.removeItem(key);
      }
      return undefined;
    });
    if (work) pending.push(work);
  }
  return Promise.all(pending).then(() => undefined);
}
