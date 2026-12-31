// The browser part of Keksdose. What it promises to a page is in docs/contracts.md.
import type { ConsentCategory, ConsentConfig, ConsentRecord, ConsentType, KeksdoseApi } from '../contract.js';
import { CONSENT_TYPES } from '../contract.js';
import { CATEGORIES, informed, load, remove, save, saveInformed, type Stored } from './store.js';
import { Dialogs } from './ui.js';

interface KeksdoseWindow {
  dataLayer?: unknown[];
  keksdose?: KeksdoseApi;
  keksdoseConfig?: ConsentConfig;
}

const SYNC = 'keksdose:sync';
/** The version of the package. scripts/build-consent.mjs puts it in. */
declare const KEKSDOSE_VERSION: string;

function start(w: KeksdoseWindow): void {
  const layer = (w.dataLayer = w.dataLayer || []);
  /** Tag Manager tells consent commands by the `arguments` object. An array would be ignored. */
  function gtag(..._command: unknown[]): void {
    layer.push(arguments);
  }

  const signals = (granted: ConsentCategory[]) => {
    const state: Partial<Record<ConsentType, 'granted' | 'denied'>> = {};
    for (const category of ['marketing', 'analytics', 'functional'] as const) {
      for (const type of CONSENT_TYPES[category]) state[type] = granted.includes(category) ? 'granted' : 'denied';
    }
    state.security_storage = 'granted';
    return state;
  };

  // Before anything else: nothing is allowed.
  gtag('consent', 'default', signals([]));

  const nonce = (document.currentScript as HTMLScriptElement | null)?.nonce;
  const config = w.keksdoseConfig;
  /** Only for browsers that keep no cookie: the choice then lasts as long as the page. */
  let unsaved: Stored | null = null;
  /**
   * Asked again every time, because another tab may have changed it. A choice for another
   * version was made about other vendors and does not count.
   */
  const current = (): Stored | null => {
    const stored = config ? (load() ?? unsaved) : null;
    return stored?.version === config?.version ? stored : null;
  };

  const record = (): ConsentRecord => {
    const stored = current();
    const has = (category: ConsentCategory) => !!stored?.granted.includes(category);
    return {
      necessary: true,
      functional: has('functional'),
      analytics: has('analytics'),
      marketing: has('marketing'),
      decided: !!stored,
      version: stored?.version ?? null,
      updatedAt: stored?.updatedAt ?? null,
    };
  };

  let loaded = false;
  const loadTagManager = () => {
    if (loaded || !config?.gtm) return;
    loaded = true;
    layer.push({ 'gtm.start': Date.now(), event: 'gtm.js' });
    const script = document.createElement('script');
    script.async = true;
    if (nonce) script.nonce = nonce;
    const url = new URL(config.gtm.src ?? 'https://www.googletagmanager.com/gtm.js', location.href);
    url.searchParams.set('id', config.gtm.id);
    script.src = url.href;
    document.head.append(script);
  };

  /** The choice this page acts on. */
  let applied = '';
  /** The categories this page has let in. What they started may be running. */
  let active: ConsentCategory[] = [];
  /**
   * Taking back what this page let in. A script that runs cannot be stopped: Tag Manager stays
   * in the page, and Google's tag may go on sending pings without cookies. A new page has none of it.
   */
  const withdrawn = (granted: ConsentCategory[]) => active.some((category) => !granted.includes(category));
  /** At most a second for the removal to finish. A page that never reloads would be worse. */
  const reload = (removed?: Promise<void>) =>
    Promise.race([removed, new Promise((done) => setTimeout(done, 1000))]).then(() => location.reload());
  const apply = (stored: Stored) => {
    const { granted, version } = stored;
    applied = JSON.stringify(stored);
    active = [...granted];
    const { functional, analytics, marketing } = record();
    gtag('consent', 'update', signals(granted));
    layer.push({ event: 'consent_update', consent: { functional, analytics, marketing }, consent_version: version });
    document.dispatchEvent(new CustomEvent('keksdose:consent', { detail: record() }));
    if ((config!.gtm?.loadWhen ?? ['analytics', 'marketing']).some((category) => granted.includes(category))) loadTagManager();
  };

  /** As soon as the page has a body, not when it has loaded: a slow script further down must not leave the page open meanwhile. */
  const whenReady = (work: () => void) => {
    if (document.body) return work();
    const wait = new MutationObserver(() => {
      if (!document.body) return;
      wait.disconnect();
      work();
    });
    wait.observe(document.documentElement, { childList: true });
  };

  /** The site asks nothing and says so. As soon as one category is asked, the banner has the word. */
  const informs = !!config?.inform && !CATEGORIES.some((category) => config.categories.includes(category));
  /** As `unsaved`: the note stays closed on this page, also when the browser keeps nothing. */
  let closed = false;
  let dialogs: Dialogs | undefined;
  const ui = () =>
    (dialogs ??= new Dialogs(config!, {
      granted: () => current()?.granted ?? [],
      decided: () => !!current(),
      informed() {
        closed = true;
        saveInformed();
      },
      choose(granted) {
        const fresh = withdrawn(granted);
        const stored = { version: config!.version, granted, updatedAt: new Date().toISOString() };
        unsaved = stored;
        save(stored);
        apply(stored);
        // Everything not granted goes, also what an earlier choice, or a time before this banner, left behind.
        const removed = remove(config!.items, CATEGORIES.filter((category) => !granted.includes(category)));
        if (fresh) void reload(removed);
        // Frames of the same site hold a copy of this script. Tell them.
        for (let i = 0; i < window.length; i++) {
          try {
            window[i]!.document.dispatchEvent(new Event(SYNC));
          } catch {
            /* a frame of another site */
          }
        }
      },
    }));

  w.keksdose = {
    version: KEKSDOSE_VERSION,
    getConsent: record,
    open: () => {
      if (config) whenReady(() => (informs ? ui().openInfo() : ui().openSettings()));
    },
    closeInfo: () => {
      if (informs) dialogs?.closeInfo();
    },
  };

  if (!config) {
    console.error('keksdose: window.keksdoseConfig is missing. Nobody is asked, and everything stays denied.');
    return;
  }

  document.addEventListener('click', (event) => {
    // composedPath also finds a link inside a web component.
    const link = event.composedPath().find((target) => target instanceof Element && target.hasAttribute('data-keksdose-open'));
    if (!link) return;
    event.preventDefault();
    w.keksdose!.open();
  });

  /** Inside a frame of the same site the page around it asks. */
  const framed = (() => {
    try {
      return window.top !== window && !!(window.top as KeksdoseWindow).keksdose;
    } catch {
      return false;
    }
  })();
  /** Takes over what was decided in another tab, or in the page around this frame. */
  const sync = () => {
    if (informs) {
      if (closed || informed()) dialogs?.closeAll();
      else if (!framed) ui().showInfo();
      return;
    }
    const stored = current();
    if (!stored) {
      if (!framed) whenReady(() => ui().showBanner());
    } else if (JSON.stringify(stored) !== applied) {
      // The tab where it was withdrawn has removed the items already.
      const fresh = withdrawn(stored.granted);
      dialogs?.closeAll();
      apply(stored);
      if (fresh) void reload();
    }
  };
  // The note holds nothing up, so it waits until the page is there and stands behind it.
  if (informs && document.readyState === 'loading') document.addEventListener('DOMContentLoaded', sync);
  else sync();
  document.addEventListener(SYNC, sync);
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && sync());
  window.addEventListener('pageshow', (event) => event.persisted && sync());
  if (config.mode === 'advanced') loadTagManager();
}

// Included twice, the first one stays.
if (!(window as KeksdoseWindow).keksdose) start(window as KeksdoseWindow);
