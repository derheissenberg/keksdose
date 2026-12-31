// Runs inside every page and frame, before any script of the page. It notes who writes
// cookies and storage keys: the name and the address of the calling script, never the value.
//
// The function is sent to the browser as source text, so it may not use anything from
// outside its own body.

export interface WriteRecord {
  kind: 'cookie' | 'localStorage' | 'sessionStorage' | 'indexedDB' | 'cacheStorage';
  name: string;
  /** `Domain` attribute of a cookie, else the host of the document. */
  domain: string;
  /** Address of the script that made the call, or null when the stack does not name one. */
  script: string | null;
}

/** How the page's consent script came to run. Sent once per page, at the moment it announces itself. */
export interface ScriptRecord {
  kind: 'consent-script';
  how: 'defer' | 'async' | 'module' | 'after-load' | null;
  /** The addresses of the scripts that stand in front of it. */
  front: string[];
  /** The addresses of the scripts that had stored something by then. */
  wrote: string[];
}

export function probe(binding: string): void {
  const seen = new Set<string>();
  const wrote = new Set<string>();

  /** The first http address on the call stack: the script that called us. */
  const caller = (): string | null => {
    const limit = Error.stackTraceLimit;
    const prepare = (Error as { prepareStackTrace?: unknown }).prepareStackTrace;
    try {
      Error.stackTraceLimit = 50;
      (Error as { prepareStackTrace?: unknown }).prepareStackTrace = undefined;
      for (const line of (new Error().stack ?? '').split('\n')) {
        const match = /(https?:\/\/.+?):\d+:\d+/.exec(line);
        if (match) return match[1]!;
      }
      return null;
    } finally {
      Error.stackTraceLimit = limit;
      (Error as { prepareStackTrace?: unknown }).prepareStackTrace = prepare;
    }
  };

  const note = (kind: string, name: string, domain?: string) => {
    // Whatever goes wrong here must never reach the page.
    try {
      const record = { kind, name, domain: domain || location.hostname, script: caller() };
      const key = JSON.stringify(record);
      if (seen.has(key)) return;
      seen.add(key);
      if (record.script) wrote.add(record.script);
      const report = (window as unknown as Record<string, (record: unknown) => Promise<void> | undefined>)[binding];
      report?.(record)?.catch?.(() => {});
    } catch {
      /* nothing */
    }
  };

  /** Replaces a method by one that calls the original and then notes the call. */
  const watch = (prototype: object | undefined, method: string, describe: (self: unknown, args: unknown[]) => [string, string, string?] | null) => {
    try {
      const target = prototype as Record<string, unknown> | undefined;
      const original = target?.[method];
      if (!target || typeof original !== 'function') return;
      target[method] = function (this: unknown, ...args: unknown[]) {
        const result = original.apply(this, args);
        try {
          const what = describe(this, args);
          if (what) note(...what);
        } catch {
          /* nothing */
        }
        return result;
      };
    } catch {
      /* nothing */
    }
  };

  try {
    const cookie = Object.getOwnPropertyDescriptor(Document.prototype, 'cookie');
    if (cookie?.get && cookie.set) {
      Object.defineProperty(Document.prototype, 'cookie', {
        configurable: true,
        enumerable: cookie.enumerable ?? true,
        get: cookie.get,
        set(this: Document, value: string) {
          cookie.set!.call(this, value);
          const text = String(value);
          const pair = text.split(';', 1)[0]!;
          const name = pair.includes('=') ? pair.slice(0, pair.indexOf('=')).trim() : '';
          const domain = /;\s*domain\s*=\s*\.?([^;\s]+)/i.exec(text)?.[1];
          if (name) note('cookie', name, domain);
        },
      });
    }
  } catch {
    /* nothing */
  }

  // The consent script sets `window.keksdose` as soon as it runs. That moment says what was there before it.
  try {
    if (window.top === window) {
      Object.defineProperty(window, 'keksdose', {
        configurable: true,
        enumerable: false,
        get: () => undefined,
        set(api: unknown) {
          Object.defineProperty(window, 'keksdose', { configurable: true, enumerable: true, writable: true, value: api });
          try {
            const script = document.currentScript as HTMLScriptElement | null;
            const how = !script ? 'module' : script.src && script.async ? 'async' : script.src && script.defer ? 'defer' : document.readyState !== 'loading' ? 'after-load' : null;
            const front = [...document.scripts].filter((other) => script && other.src && other !== script && other.compareDocumentPosition(script) & Node.DOCUMENT_POSITION_FOLLOWING).map((other) => other.src);
            const report = (window as unknown as Record<string, (record: unknown) => Promise<void> | undefined>)[binding];
            report?.({ kind: 'consent-script', how, front, wrote: [...wrote] })?.catch?.(() => {});
          } catch {
            /* nothing */
          }
        },
      });
    }
  } catch {
    /* nothing */
  }

  const w = window as unknown as Record<string, { prototype: object } | undefined>;
  watch(w.CookieStore?.prototype, 'set', (_self, [first]) => {
    const options = (typeof first === 'object' ? first : { name: first }) as { name?: string; domain?: string };
    return options.name ? ['cookie', String(options.name), options.domain?.replace(/^\./, '')] : null;
  });
  watch(w.Storage?.prototype, 'setItem', (self, [key]) => [self === window.localStorage ? 'localStorage' : 'sessionStorage', String(key)]);
  watch(w.IDBFactory?.prototype, 'open', (_self, [name]) => ['indexedDB', String(name)]);
  watch(w.CacheStorage?.prototype, 'open', (_self, [name]) => ['cacheStorage', String(name)]);
}

export type StoredKind = 'localStorage' | 'sessionStorage' | 'indexedDB' | 'cacheStorage';

export interface PageStorage {
  host: string;
  localStorage: string[];
  sessionStorage: string[];
  indexedDB: string[];
  cacheStorage: string[];
  /**
   * The kinds this page could not list, each with the browser's reason. Their lists above are empty
   * because nobody could look, not because nothing is there. Empty when every kind was read.
   */
  unread: Array<{ kind: StoredKind; reason: string }>;
}

/**
 * Also runs in the page: the names of everything stored for its origin. Names only, no values.
 * A kind that cannot be listed is named in `unread`, never passed off as empty.
 */
export async function readStorage(): Promise<PageStorage> {
  const unread: Array<{ kind: 'localStorage' | 'sessionStorage' | 'indexedDB' | 'cacheStorage'; reason: string }> = [];
  const names = async (kind: 'localStorage' | 'sessionStorage' | 'indexedDB' | 'cacheStorage', read: () => string[] | Promise<string[]>) => {
    try {
      return await read();
    } catch (error) {
      const reason = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
      unread.push({ kind, reason: reason.replace(/\s+/g, ' ').slice(0, 200) });
      return [];
    }
  };
  return {
    host: location.hostname,
    localStorage: await names('localStorage', () => Object.keys(window.localStorage)),
    sessionStorage: await names('sessionStorage', () => Object.keys(window.sessionStorage)),
    indexedDB: await names('indexedDB', async () => (await indexedDB.databases()).map((db) => db.name ?? '').filter(Boolean)),
    cacheStorage: await names('cacheStorage', () => {
      // A page that is served neither over https nor from localhost has no caches. The site itself, over https, has them.
      if (typeof caches === 'undefined') throw new Error(window.isSecureContext ? 'this browser has no Cache Storage' : 'a page that is served neither over https nor from localhost has no Cache Storage');
      return caches.keys();
    }),
    unread,
  };
}

/** Also runs in the page: same-page links, resolved. */
export const readLinks = (): string[] => [...document.querySelectorAll<HTMLAnchorElement>('a[href]')].map((a) => a.href);

/** Also runs in the page: its text, collapsed sections included, scripts left out. */
export function readText(): string {
  const copy = document.body.cloneNode(true) as HTMLElement;
  for (const element of copy.querySelectorAll('script, style, noscript, template')) element.remove();
  // Block elements end a word: "Google</td><td>Analytics" must not become "GoogleAnalytics".
  const blocks = 'address,article,aside,blockquote,br,dd,details,div,dl,dt,figcaption,footer,h1,h2,h3,h4,h5,h6,header,hr,li,main,nav,ol,p,pre,section,summary,table,td,th,tr,ul';
  for (const element of copy.querySelectorAll(blocks)) element.append(' ');
  return (copy.textContent ?? '').replace(/\s+/g, ' ').trim();
}
