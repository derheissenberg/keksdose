// The parts of the banner that the acceptance tests do not look at, in a real browser. Every
// request is answered here, so the pages can live on any host name and nothing leaves the machine.
import { build } from 'esbuild';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, firefox, webkit, type Browser, type Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ConsentConfig, ConsentRecord } from '../contract.js';
import { ownerOf, parentDomains, parentPaths } from './store.js';
import { TEXTS, langOf } from './texts.js';

const CONFIG: ConsentConfig = {
  schema: 'keksdose/consent-config@1',
  version: 'one',
  mode: 'after-consent',
  privacyUrl: '/privacy',
  imprintUrl: '/imprint',
  gtm: { id: 'GTM-TEST' },
  categories: ['necessary', 'analytics'],
  items: [
    { kind: 'cookie', pattern: 'keksdose_consent', match: 'exact', category: 'necessary', vendor: 'Keksdose' },
    { kind: 'cookie', pattern: 'stat_*', match: 'prefix', category: 'analytics', vendor: 'Stats' },
    { kind: 'indexedDB', pattern: 'stat_db', match: 'exact', category: 'analytics', vendor: 'Stats' },
  ],
};
const part = (name: string) => `[data-keksdose="${name}"]`;

let browser: Browser;
let script: string;
/** `KEKSDOSE_BROWSER=firefox` or `webkit` runs these tests in that browser. Every request is answered here, so no proxy is needed. */
const browserType = { chromium, firefox, webkit }[(process.env.KEKSDOSE_BROWSER ?? 'chromium') as 'chromium' | 'firefox' | 'webkit'];

beforeAll(async () => {
  const entry = path.join(path.dirname(fileURLToPath(import.meta.url)), 'index.ts');
  const [bundle, launched] = await Promise.all([build({ entryPoints: [entry], bundle: true, format: 'iife', target: 'es2019', define: { KEKSDOSE_VERSION: '"test"' }, write: false }), browserType.launch()]);
  script = bundle.outputFiles[0]!.text;
  browser = launched;
}, 60_000);
afterAll(() => browser?.close());

interface Options {
  csp?: string;
  body?: string;
  viewport?: { width: number; height: number };
  /** Runs in the page before anything else. */
  init?: string;
  /** Do not wait for the page to finish loading. */
  early?: boolean;
  /** The language the page declares for its content, on `<main>`. `<html>` always says `en`. */
  mainLang?: string;
}

async function open(config: ConsentConfig | null, { csp, body = '', viewport = { width: 1000, height: 700 }, init, early, mainLang }: Options = {}) {
  const context = await browser.newContext({ viewport });
  if (init) await context.addInitScript(init);
  const requests: string[] = [];
  const errors: string[] = [];
  await context.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    requests.push(url.href);
    if (url.hostname !== 'www.shop.example.com') return route.fulfill({ contentType: 'text/javascript', body: 'window.tagManagerRan = true' });
    if (url.pathname === '/consent.js') return route.fulfill({ contentType: 'text/javascript', body: script });
    if (url.pathname === '/slow.js') {
      await new Promise((done) => setTimeout(done, 2500));
      return route.fulfill({ contentType: 'text/javascript', body: 'window.slowScriptRan = true' }).catch(() => {});
    }
    return route.fulfill({
      contentType: 'text/html; charset=utf-8',
      headers: csp ? { 'content-security-policy': csp } : {},
      body: `<!doctype html><html lang="en"><head><script nonce="n1">window.keksdoseConfig=${JSON.stringify(config)}</script><script nonce="n1" src="/consent.js"></script></head>
        <body><main${mainLang ? ` lang="${mainLang}"` : ''}><button id="page">Page</button><a href="#" data-keksdose-open id="footer">Cookies</a>${body}</main></body></html>`,
    });
  });
  const page = await context.newPage();
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text()));
  // An exception that nobody catches is no console message, but it is an error all the same.
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('https://www.shop.example.com/', early ? { waitUntil: 'commit' } : {});
  return { context, page, requests, errors };
}
const consent = (page: Page) => page.evaluate(() => (window as never as { keksdose: { getConsent(): ConsentRecord } }).keksdose.getConsent());
const focused = (page: Page) =>
  page.evaluate(() => {
    const inner = document.activeElement?.shadowRoot?.activeElement;
    return inner ? (inner.getAttribute('data-keksdose') ?? inner.getAttribute('aria-label') ?? inner.tagName) : document.activeElement?.id || document.activeElement?.tagName;
  });

describe('settings and keyboard', () => {
  it('keeps the focus inside, closes on Escape without an answer, and gives the focus back', async () => {
    const { context, page } = await open(CONFIG);
    await page.locator(part('settings')).press('Enter');
    expect(await focused(page)).toBe('H2');
    const stops: unknown[] = [];
    for (let i = 0; i < 10; i++) {
      await page.keyboard.press('Tab');
      stops.push(await focused(page));
    }
    // Close, the two legal links, two lists, one checkbox, three answers, and around again.
    expect(stops).toEqual(['Close', 'A', 'A', 'SUMMARY', 'INPUT', 'SUMMARY', 'reject-all', 'accept-all', 'save', 'Close']);
    await page.keyboard.press('Shift+Tab');
    expect(await focused(page)).toBe('save');
    await page.keyboard.press('Escape');
    expect(await page.locator(part('dialog')).count()).toBe(0);
    expect((await consent(page)).decided).toBe(false);
    expect(await page.locator(part('banner')).isVisible()).toBe(true);
    expect(await focused(page)).toBe('settings');
    await context.close();
  });

  it('opens from the page, shows what is granted, and returns to the link', async () => {
    const { context, page } = await open(CONFIG);
    await page.click(part('accept-all'));
    await page.focus('#footer');
    await page.keyboard.press('Enter');
    expect(await page.locator('input[data-keksdose-category="analytics"]').isChecked()).toBe(true);
    await page.keyboard.press('Escape');
    expect(await focused(page)).toBe('footer');
    expect((await consent(page)).analytics).toBe(true);
    await context.close();
  });

  it('as a bar, leaves the end of the page reachable while it shows, also on a small phone', async () => {
    const { context, page } = await open({ ...CONFIG, layout: 'bar' }, { body: '<div style="height:1200px"></div><a href="#" id="imprint">Imprint</a>', viewport: { width: 320, height: 568 } });
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    const imprint = (await page.locator('#imprint').boundingBox())!;
    const banner = (await page.locator(part('banner')).boundingBox())!;
    expect(imprint.y + imprint.height).toBeLessThanOrEqual(banner.y);
    for (const name of ['reject-all', 'accept-all']) {
      const button = (await page.locator(part(name)).boundingBox())!;
      expect(button.y + button.height, name).toBeLessThanOrEqual(568);
    }
    // The bar never takes the whole screen: the page stays readable above it.
    expect(banner.y).toBeGreaterThanOrEqual(568 * 0.35);
    await page.click(part('reject-all'));
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).paddingBottom)).toBe('0px');
    await context.close();
  });
});

describe('the dialog that locks the page', () => {
  const modal = (page: Page) => page.locator(part('banner')).evaluate((banner) => banner.matches(':modal'));
  const scrolls = (page: Page) => page.evaluate(() => getComputedStyle(document.documentElement).overflowY);

  it('fits a small phone with both answers on the screen, stops the page from scrolling, and frees it after the answer', async () => {
    const { context, page } = await open(CONFIG, { body: '<div style="height:1200px"></div>', viewport: { width: 320, height: 568 } });
    expect(await modal(page)).toBe(true);
    expect(await focused(page)).toBe('H2');
    for (const name of ['banner', 'reject-all', 'accept-all', 'settings']) {
      const box = (await page.locator(part(name)).boundingBox())!;
      expect(box.x, name).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width, name).toBeLessThanOrEqual(320);
      expect(box.y, name).toBeGreaterThanOrEqual(0);
      expect(box.y + box.height, name).toBeLessThanOrEqual(568);
    }
    expect(await scrolls(page)).toBe('hidden');
    await page.click(part('accept-all'));
    expect(await scrolls(page)).toBe('visible');
    expect(await page.evaluate(() => document.adoptedStyleSheets.every((sheet) => !sheet.cssRules.length))).toBe(true);
    await context.close();
  });

  it('comes back when something closes it without an answer', async () => {
    const { context, page } = await open(CONFIG);
    await page.locator(part('banner')).evaluate((banner) => (banner as HTMLDialogElement).close());
    await expect.poll(() => modal(page)).toBe(true);
    expect((await consent(page)).decided).toBe(false);
    await page.click(part('reject-all'));
    expect(await page.locator(part('banner')).count()).toBe(0);
    await context.close();
  });

  it('keeps the page locked while the settings are open, and after leaving them', async () => {
    const { context, page } = await open(CONFIG);
    await page.click(part('settings'));
    expect(await scrolls(page)).toBe('hidden');
    await page.locator('[aria-label="Close"]').click();
    expect(await modal(page)).toBe(true);
    expect(await scrolls(page)).toBe('hidden');
    await context.close();
  });

  it('leaves the privacy notice, the imprint and the pages the config names free, also when the site changes pages without loading', async () => {
    // The imprint is named with another host, as a config written for the address without "www" would.
    const { context, page } = await open({ ...CONFIG, imprintUrl: 'https://shop.example.com/imprint/', openPages: ['/en/privacy', 'en/legal', '/terms/*'] });
    const role = () => page.locator(part('banner')).getAttribute('role');
    expect(await role()).toBe('dialog');
    const free = ['/privacy', '/privacy/', '/Privacy', '/privacy.html', '/privacy/index.html', '/imprint', '/en/privacy?from=banner#top', '/en/legal', '/terms/returns'];
    for (const address of free) {
      await page.evaluate((to) => history.pushState({}, '', to), address);
      expect(await role(), address).toBe('region');
      expect(await scrolls(page), address).toBe('visible');
      await page.click('#page');
      await page.evaluate(() => history.pushState({}, '', '/shop'));
      expect(await role(), `/shop after ${address}`).toBe('dialog');
    }
    // A page that only starts like a free one is not free.
    for (const address of ['/privacy-shop', '/en', '/imprint/team']) {
      await page.evaluate((to) => history.replaceState({}, '', to), address);
      expect(await role(), address).toBe('dialog');
    }
    expect((await consent(page)).decided).toBe(false);
    await context.close();
  });

  it('follows a page change in a browser that does not announce one', async () => {
    const { context, page } = await open(CONFIG, { init: 'delete window.navigation' });
    expect(await page.evaluate(() => 'navigation' in window)).toBe(false);
    const role = () => page.locator(part('banner')).getAttribute('role');
    expect(await role()).toBe('dialog');
    await page.evaluate(() => history.pushState({}, '', '/privacy'));
    expect(await role()).toBe('region');
    await page.evaluate(() => history.replaceState({}, '', '/shop'));
    expect(await role()).toBe('dialog');
    await context.close();
  });

  it('locks nothing as long as the config does not name both pages that must stay free, unless the site insists', async () => {
    const { imprintUrl: _imprint, ...withoutImprint } = CONFIG;
    const first = await open(withoutImprint);
    expect(await first.page.locator(part('banner')).getAttribute('role')).toBe('region');
    await first.page.click('#page');
    await first.context.close();
    const second = await open({ ...withoutImprint, layout: 'dialog' });
    expect(await modal(second.page)).toBe(true);
    await second.context.close();
  });

  it('is a bar in a browser that has no dialog to lock a page with', async () => {
    const { context, page, errors } = await open(CONFIG, { init: 'delete HTMLDialogElement.prototype.showModal' });
    expect(await page.locator(part('banner')).getAttribute('role')).toBe('region');
    await page.click(part('reject-all'));
    expect((await consent(page)).decided).toBe(true);
    expect(errors).toEqual([]);
    await context.close();
  });

  // Added after the go-live review (2026-12-25).
  it('works in a browser that has no dialog element at all: a bar, the settings, and every answer', async () => {
    const old = 'for (const name of ["showModal", "show", "close"]) delete HTMLDialogElement.prototype[name]; delete window.HTMLDialogElement;';
    const first = await open(CONFIG, { init: old });
    expect(await first.page.locator(part('banner')).getAttribute('role')).toBe('region');
    await first.page.click(part('reject-all'));
    expect((await consent(first.page)).decided).toBe(true);
    expect(first.errors).toEqual([]);
    await first.context.close();
    const second = await open(CONFIG, { init: old });
    await second.page.click(part('settings'));
    expect(await second.page.locator(part('dialog')).isVisible()).toBe(true);
    await second.page.locator('input[data-keksdose-category="analytics"]').check();
    await second.page.click(`${part('dialog')} ${part('save')}`);
    expect(await consent(second.page)).toMatchObject({ decided: true, analytics: true });
    expect(await second.page.locator(part('dialog')).count()).toBe(0);
    expect(second.errors).toEqual([]);
    await second.context.close();
  });

  // Added after the go-live review (2026-12-25): a banner remover, or a framework that guards its body.
  it('gives up after a few tries when a script keeps taking it out, and leaves the page free with nothing granted', async () => {
    const remover =
      'window.removed = 0; new MutationObserver(() => { const host = document.querySelector("keksdose-consent"); if (host) { host.remove(); window.removed++; } }).observe(document, { childList: true, subtree: true });';
    const { context, page, errors } = await open(CONFIG, { init: remover, body: '<div style="height:1200px"></div>' });
    await page.waitForTimeout(500);
    expect(await page.evaluate(() => (window as never as { removed: number }).removed)).toBeLessThanOrEqual(4);
    expect(await page.locator(part('banner')).count()).toBe(0);
    expect(await scrolls(page)).toBe('visible');
    expect((await consent(page)).decided).toBe(false);
    await page.click('#page');
    expect(errors).toEqual([]);
    await context.close();
  });

  it('never takes the second click of a double click on the settings for an answer', async () => {
    // At these sizes an answer of the settings lands exactly where the visitor clicked.
    for (const viewport of [{ width: 344, height: 700 }, { width: 375, height: 667 }, { width: 320, height: 256 }]) {
      for (const pause of [0, 120]) {
        const { context, page } = await open(CONFIG, { viewport });
        const box = (await page.locator(part('settings')).boundingBox())!;
        const at = [box.x + box.width / 2, box.y + box.height / 2] as const;
        if (pause) {
          await page.mouse.click(...at);
          await page.waitForTimeout(pause);
          await page.mouse.click(...at);
        } else await page.mouse.dblclick(...at);
        await page.waitForTimeout(100);
        expect((await consent(page)).decided, `${viewport.width}x${viewport.height}, ${pause} ms`).toBe(false);
        await context.close();
      }
    }
  });

  it('comes back when the site swaps its body, and lets the page go after the answer', async () => {
    const { context, page } = await open(CONFIG, { body: '<div style="height:1200px"></div>' });
    await page.evaluate(() => {
      const fresh = document.createElement('body');
      fresh.innerHTML = '<main><button id="page">Page</button><div style="height:1200px"></div></main>';
      document.body.replaceWith(fresh);
    });
    await expect.poll(() => page.locator(part('banner')).count()).toBe(1);
    expect(await modal(page)).toBe(true);
    await page.click(part('reject-all'));
    expect(await scrolls(page)).toBe('visible');
    await page.click('#page');
    await context.close();
  });

  it('lets the page go when something hides the dialog, as a content blocker would', async () => {
    const { context, page } = await open(CONFIG, { body: '<div style="height:1200px"></div>' });
    await page.click(part('reject-all'));
    await page.evaluate(() => {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync('dialog{display:none!important}');
      const root = document.querySelector('keksdose-consent')!.shadowRoot!;
      root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet];
      (window as never as { keksdose: { open(): void } }).keksdose.open();
    });
    await expect.poll(() => scrolls(page)).toBe('visible');
    expect(await page.locator(part('dialog')).count()).toBe(0);
    await page.click('#page');
    await context.close();
  });

  it('is there as soon as the page has a body, not only when a slow script further down has loaded', async () => {
    const { context, page } = await open(CONFIG, { body: '<script src="/slow.js"></script>', early: true });
    await expect.poll(() => page.locator(part('banner')).count(), { timeout: 2000 }).toBe(1);
    expect(await modal(page)).toBe(true);
    expect(await page.evaluate(() => (window as never as { slowScriptRan?: boolean }).slowScriptRan)).toBeUndefined();
    await context.close();
  });

  it('keeps both answers the same size when one label is long, and scrolls as a whole on a very low screen', async () => {
    const texts = { en: { reject: 'Continue with strictly necessary cookies only', accept: 'OK' } };
    for (const viewport of [{ width: 320, height: 568 }, { width: 344, height: 700 }, { width: 1000, height: 700 }]) {
      const { context, page } = await open({ ...CONFIG, texts }, { viewport });
      await page.waitForTimeout(400); // the card has slid in and has its final size
      // Equal to half a pixel: Firefox lays one out at 60.49997 and the other at 60.5 pixels.
      const same = async (label: string) => {
        const [a, b] = [(await page.locator(part('reject-all')).boundingBox())!, (await page.locator(part('accept-all')).boundingBox())!];
        expect(a.width, `${label} width`).toBeCloseTo(b.width, 0);
        expect(a.height, `${label} height`).toBeCloseTo(b.height, 0);
      };
      await same(`${viewport.width}`);
      await page.click(part('settings'));
      await same(`settings ${viewport.width}`);
      await context.close();
    }
    // The size of a phone at four times zoom: everything can still be reached by scrolling the card.
    const { context, page } = await open(CONFIG, { viewport: { width: 320, height: 256 } });
    for (const name of ['reject-all', 'accept-all', 'settings']) {
      await page.locator(part(name)).scrollIntoViewIfNeeded();
      const box = (await page.locator(part(name)).boundingBox())!;
      expect(box.y, name).toBeGreaterThanOrEqual(0);
      expect(box.y + box.height, name).toBeLessThanOrEqual(256);
    }
    await context.close();
  });

  // Added after the go-live review (2026-12-25).
  it('links a bare address of a legal page from the root of the site, where it is left free', async () => {
    const { context, page } = await open({ ...CONFIG, privacyUrl: 'datenschutz', imprintUrl: 'impressum' });
    await page.goto('https://www.shop.example.com/blog/post');
    const paths = await page.locator(part('banner')).locator('a').evaluateAll((links) => links.map((link) => new URL((link as HTMLAnchorElement).href).pathname));
    expect(paths).toEqual(['/datenschutz', '/impressum']);
    await context.close();
  });

  it('links the privacy notice and the imprint from the first layer', async () => {
    const { context, page } = await open({ ...CONFIG, imprintUrl: '/imprint' });
    expect(await page.locator(part('banner')).locator('a').evaluateAll((links) => links.map((link) => `${link.textContent} ${link.getAttribute('href')}`))).toEqual(['Privacy notice /privacy', 'Legal notice /imprint']);
    await context.close();
  });
});

describe('the choice', () => {
  it('grants only what was offered, and stores no id', async () => {
    const { context, page } = await open(CONFIG);
    await page.click(part('accept-all'));
    expect(await consent(page)).toMatchObject({ decided: true, functional: false, analytics: true, marketing: false });
    const cookie = (await context.cookies()).find((c) => c.name === 'keksdose_consent')!;
    expect(decodeURIComponent(cookie.value)).toMatch(/^one\|analytics\|\d{4}-\d\d-\d\dT[\d:.]+Z$/);
    expect(cookie).toMatchObject({ secure: true, sameSite: 'Lax' });
    await context.close();
  });

  it('removes items on parent domains and in databases, and leaves everything else', async () => {
    const { context, page } = await open(CONFIG);
    await page.evaluate(() => {
      document.cookie = 'stat_1=1; Domain=.example.com; Path=/; Max-Age=999';
      document.cookie = 'stat_2=1; Path=/; Max-Age=999';
      document.cookie = 'mine=1; Path=/';
      return new Promise<void>((done) => (indexedDB.open('stat_db').onsuccess = (event) => ((event.target as IDBOpenDBRequest).result.close(), done())));
    });
    await page.click(part('reject-all'));
    expect((await context.cookies()).map((c) => c.name).sort()).toEqual(['keksdose_consent', 'mine']);
    await expect.poll(() => page.evaluate(async () => (await indexedDB.databases()).length)).toBe(0);
    await context.close();
  });

  it('follows a choice made in another tab', async () => {
    const { context, page } = await open(CONFIG);
    await page.click(part('accept-all'));
    const other = await context.newPage();
    await other.goto('https://www.shop.example.com/');
    await page.click('#footer');
    await page.locator(part('dialog')).locator(part('reject-all')).click();
    expect((await consent(other)).analytics).toBe(false);
    await other.click('#footer');
    expect(await other.locator('input[data-keksdose-category="analytics"]').isChecked()).toBe(false);
    await expect.poll(() => other.evaluate(() => (window as never as { tagManagerRan?: boolean }).tagManagerRan)).toBe(true);
    // Coming back to the tab: it takes the withdrawal over and loads a new page, without Tag Manager.
    await Promise.all([other.waitForEvent('load'), other.evaluate(() => void setTimeout(() => document.dispatchEvent(new Event('visibilitychange'))))]);
    expect(await other.evaluate(() => (window as never as { tagManagerRan?: boolean }).tagManagerRan)).toBeUndefined();
    const last = await other.evaluate(() => (window as never as { dataLayer: unknown[] }).dataLayer.filter((entry) => (entry as unknown[])[1] === 'update').map((entry) => (entry as Array<Record<string, string>>)[2]!.analytics_storage).at(-1));
    expect(last).toBe('denied');
    await context.close();
  });

  it('loads a new page after a withdrawal, once the removal is done, and only then', async () => {
    const { context, page, errors } = await open(CONFIG);
    let loads = 0;
    page.on('load', () => loads++);
    const ran = () => page.evaluate(() => (window as never as { tagManagerRan?: boolean }).tagManagerRan);
    // A first "no", and a "yes" after it, take nothing back.
    await page.click(part('reject-all'));
    await page.click('#footer');
    await page.locator(part('dialog')).locator(part('accept-all')).click();
    await expect.poll(ran).toBe(true);
    await page.evaluate(() => {
      document.cookie = 'stat_1=1; Path=/; Max-Age=999';
      return new Promise<void>((done) => (indexedDB.open('stat_db').onsuccess = (event) => ((event.target as IDBOpenDBRequest).result.close(), done())));
    });
    expect(loads).toBe(0);
    // Taking analytics back: everything of it goes, then the page loads again, once.
    await page.click('#footer');
    await Promise.all([page.waitForEvent('load'), page.locator(part('dialog')).locator(part('reject-all')).click()]);
    expect(await ran()).toBeUndefined();
    expect((await context.cookies()).map((c) => c.name)).toEqual(['keksdose_consent']);
    expect(await page.evaluate(async () => (await indexedDB.databases()).map((db) => db.name))).toEqual([]);
    expect(await consent(page)).toMatchObject({ decided: true, analytics: false });
    expect(await page.locator(part('banner')).count()).toBe(0);
    await page.waitForTimeout(1500);
    expect(loads).toBe(1);
    expect(errors).toEqual([]);
    await context.close();
  });

  it('asks once for the page and its frames, and tells the frames', async () => {
    const { context, page } = await open(CONFIG, { body: '<script>if (top === window) document.write("<iframe src=/frame></iframe>")</script>' });
    const frame = page.frames()[1]!;
    await frame.waitForLoadState();
    expect(await frame.locator(part('banner')).count()).toBe(0);
    await page.locator(part('accept-all')).first().click();
    expect(await frame.evaluate(() => (window as never as { dataLayer: Array<{ event?: string }> }).dataLayer.some((entry) => entry.event === 'consent_update'))).toBe(true);
    await context.close();
  });

  it('stays quiet and denied in a sandboxed frame', async () => {
    const { context, page } = await open(CONFIG, { body: '<script>if (top === window) document.write("<iframe sandbox=allow-scripts src=/frame></iframe>")</script>' });
    const frame = page.frames()[1]!;
    await frame.waitForLoadState();
    expect(await frame.evaluate(() => (window as never as { keksdose: { getConsent(): ConsentRecord } }).keksdose.getConsent())).toMatchObject({ decided: false, analytics: false });
    await context.close();
  });

  it('ignores a cookie somebody tampered with', async () => {
    const { context, page } = await open(CONFIG);
    for (const value of ['one', '%', 'one|analytics', '|analytics|x', 'other|analytics|2026']) {
      await context.addCookies([{ name: 'keksdose_consent', value, url: 'https://www.shop.example.com' }]);
      await page.reload();
      expect((await consent(page)).decided, value).toBe(false);
    }
    await context.close();
  });
});

describe('two languages', () => {
  it('reads German from every way a page writes it', () => {
    for (const value of ['de', 'DE', 'de-DE', 'de_DE', 'de-AT']) expect(langOf(value), value).toBe('de');
    for (const value of ['en', 'en-GB', '', 'fr', 'dex']) expect(langOf(value), value).toBe('en');
    for (const [value, lang] of [['fr', 'fr'], ['pt-BR', 'pt-BR'], ['pt', 'pt-BR'], ['PT_pt', 'pt-BR'], ['it', 'de']] as const) expect(langOf(value, ['de', 'fr', 'pt-BR']), value).toBe(lang);
  });

  const both = { ...CONFIG, languages: ['de' as const, 'en' as const], privacyUrl: { de: '/datenschutz', en: '/privacy' }, imprintUrl: { de: '/impressum', en: '/imprint' } };
  const links = (page: Page, where: string) => page.locator(part(where)).locator('a').evaluateAll((all) => all.map((a) => `${a.textContent} ${a.getAttribute('href')}`));

  it('starts in the language of the page and switches text and links, without storing anything', async () => {
    const { context, page } = await open(both);
    expect(await links(page, 'banner')).toEqual(['Privacy notice /privacy', 'Legal notice /imprint']);
    await page.click(part('language'));
    expect((await page.locator(part('reject-all')).innerText()).trim()).toBe('Alle ablehnen');
    expect(await links(page, 'banner')).toEqual(['Datenschutz /datenschutz', 'Impressum /impressum']);
    expect(await focused(page)).toBe('language');
    expect(await context.cookies()).toEqual([]);
    expect(await page.evaluate(() => localStorage.length + sessionStorage.length)).toBe(0);
    expect((await consent(page)).decided).toBe(false);
    // Still one dialog that locks the page.
    expect(await page.locator(`${part('banner')}:modal`).count()).toBe(1);
    await context.close();
  });

  it('keeps the ticks when the settings change language', async () => {
    const { context, page } = await open(both);
    await page.click(part('settings'));
    await page.locator('input[data-keksdose-category="analytics"]').check();
    await page.click(part('language'));
    expect(await page.locator('input[data-keksdose-category="analytics"]').isChecked()).toBe(true);
    expect((await page.locator(part('save')).innerText()).trim()).toBe('Auswahl speichern');
    expect((await consent(page)).decided).toBe(false);
    await page.keyboard.press('Escape');
    expect(await focused(page)).toBe('settings');
    await page.click(part('settings'));
    expect(await page.locator('input[data-keksdose-category="analytics"]').isChecked()).toBe(false);
    await context.close();
  });

  it('speaks any language whose texts the config brings, and offers every other one', async () => {
    const texts = { fr: { ...TEXTS.en, language: 'Français', reject: 'Tout refuser' } };
    const { context, page, errors } = await open({ ...both, languages: ['de', 'en', 'fr'], texts, items: [...CONFIG.items, { kind: 'cookie', pattern: 'only_en', match: 'exact', category: 'analytics', vendor: 'Stats', purpose: { en: 'English words.' } }] }, { mainLang: 'fr-CA' });
    expect(await label(page)).toBe('Tout refuser');
    const others = page.locator(`${part('banner')} ${part('language')}`);
    expect(await others.allInnerTexts()).toEqual(['Deutsch', 'English']);
    // A purpose that is missing in the language is left out. It is not shown in another one.
    await page.click(part('settings'));
    expect(await page.locator(part('dialog')).textContent()).not.toContain('English words.');
    await page.locator(part('language')).first().click();
    expect(await label(page)).toBe('Alle ablehnen');
    await page.locator(`${part('dialog')} ${part('language')}`).last().click();
    expect(await label(page)).toBe('Tout refuser');
    expect(errors).toEqual([]);
    await context.close();
  });

  it('locks the legal pages in neither language', async () => {
    const { context, page } = await open(both);
    for (const [address, locked] of [['/impressum', 0], ['/imprint', 0], ['/datenschutz', 0], ['/privacy', 0], ['/other', 1]] as const) {
      await page.goto(`https://www.shop.example.com${address}`);
      await page.locator(part('banner')).waitFor();
      expect(await page.locator(`${part('banner')}:modal`).count(), address).toBe(locked);
    }
    await context.close();
  });

  // A site in one root layout says lang="en" on <html> for every page; its German pages say so
  // on their content (stefanheissenberg.de: <main lang="de"> on /datenschutz and /impressum).
  const label = (page: Page) => page.locator(part('reject-all')).innerText().then((text) => text.trim());
  const goWithoutLoading = (page: Page, address: string, mainLang: string) =>
    page.evaluate(
      ([address, mainLang]) => {
        document.querySelector('main')!.setAttribute('lang', mainLang!);
        history.pushState({}, '', address);
      },
      [address, mainLang],
    );

  it('speaks the language the page declares for its content, when <html> says another', async () => {
    const { context, page, errors } = await open(both, { mainLang: 'de' });
    expect(await label(page)).toBe('Alle ablehnen');
    expect(await links(page, 'banner')).toEqual(['Datenschutz /datenschutz', 'Impressum /impressum']);
    expect(await page.locator('keksdose-consent').getAttribute('lang')).toBe('de');
    expect(errors).toEqual([]);
    await context.close();
  });

  it('follows the page when it changes without loading, until the visitor switches', async () => {
    const { context, page } = await open(both);
    expect(await label(page)).toBe('Reject all');
    // To a German legal page: the first layer becomes the bar and speaks German.
    await goWithoutLoading(page, '/datenschutz', 'de');
    await expect.poll(() => page.locator(`${part('banner')}:modal`).count()).toBe(0);
    expect(await label(page)).toBe('Alle ablehnen');
    // The visitor's own choice holds for this visit, also on the next page.
    await page.click(part('language'));
    expect(await label(page)).toBe('Reject all');
    await goWithoutLoading(page, '/other', 'de');
    await expect.poll(() => page.locator(`${part('banner')}:modal`).count()).toBe(1);
    expect(await label(page)).toBe('Reject all');
    await context.close();
  });

  it('opens the settings in the language of the page they are opened on', async () => {
    const { context, page } = await open(both);
    await page.click(part('reject-all'));
    await goWithoutLoading(page, '/impressum', 'de');
    await page.click('#footer');
    await page.locator(part('dialog')).waitFor();
    expect(await label(page)).toBe('Alle ablehnen');
    expect((await page.locator(part('save')).innerText()).trim()).toBe('Auswahl speichern');
    await context.close();
  });

  it('shows the one language a site has, and then no switch', async () => {
    const { context, page } = await open({ ...both, languages: ['de'] });
    expect((await page.locator(part('reject-all')).innerText()).trim()).toBe('Alle ablehnen');
    expect(await page.locator(part('language')).count()).toBe(0);
    await context.close();
  });
});

describe('the credit', () => {
  // Stefan, 2026-12-28: "a small label on the bottom of the modal "Powered by Keksdose 🍪" and have
  // "Keksdose 🍪" linked to the public github open source project." The site chooses: off by default.
  const credit = (page: Page) => page.locator(part('credit'));

  it('shows nothing unless the site asks for it', async () => {
    const { context, page } = await open(CONFIG);
    expect(await credit(page).count()).toBe(0);
    await page.click(part('settings'));
    await page.locator(part('dialog')).waitFor();
    expect(await credit(page).count()).toBe(0);
    await context.close();
  });

  it('says "Powered by Keksdose 🍪" below the answers, in both views of the dialog, and not in the bar', async () => {
    const { context, page } = await open({ ...CONFIG, credit: true });
    expect((await credit(page).innerText()).trim()).toBe('Powered by Keksdose 🍪');
    expect(await credit(page).locator('a').count(), 'no address, no link').toBe(0);
    // Below the answers, so that it never stands between a visitor and the choice.
    const below = (view: string) =>
      page.evaluate((view) => {
        const root = document.querySelector('keksdose-consent')!.shadowRoot!;
        const card = root.querySelector(`[data-keksdose="${view}"]`)!;
        const answers = [...card.querySelectorAll('[data-keksdose="reject-all"], [data-keksdose="accept-all"]')].map((b) => b.getBoundingClientRect().bottom);
        return card.querySelector('[data-keksdose="credit"]')!.getBoundingClientRect().top >= Math.max(...answers);
      }, view);
    expect(await below('banner')).toBe(true);
    await page.click(part('settings'));
    await page.locator(part('dialog')).waitFor();
    expect((await credit(page).innerText()).trim()).toBe('Powered by Keksdose 🍪');
    expect(await below('dialog')).toBe(true);
    // The privacy notice gets the bar, which is small already.
    await page.goto('https://www.shop.example.com/privacy');
    await page.locator(part('banner')).waitFor();
    expect(await page.locator(`${part('banner')}:modal`).count()).toBe(0);
    expect(await credit(page).count()).toBe(0);
    await context.close();
  });

  it('links "Keksdose 🍪" to the address the site names, in a new tab, by keyboard, without an answer', async () => {
    const { context, page } = await open({ ...CONFIG, credit: { url: 'https://example.org/keksdose' } });
    await page.click(part('settings'));
    await page.locator(part('dialog')).waitFor();
    const link = credit(page).locator('a');
    expect(await link.getAttribute('href')).toBe('https://example.org/keksdose');
    expect(await link.getAttribute('target')).toBe('_blank');
    expect((await link.getAttribute('rel'))?.split(' ').sort()).toEqual(['noopener', 'noreferrer']);
    // The cookie is decoration: a screen reader says "Keksdose", and that the link opens a new tab.
    expect(await link.locator('[aria-hidden="true"]').innerText()).toBe('🍪');
    expect(await link.evaluate((a) => a.textContent)).toContain('Keksdose');
    expect(await link.locator('.sr').innerText()).toBe('(opens in a new tab)');
    // The keyboard reaches it inside the dialog, after the answers, and goes round to the top again.
    const stops: unknown[] = [];
    for (let i = 0; i < 12; i++) {
      await page.keyboard.press('Tab');
      stops.push(await focused(page));
    }
    const at = stops.indexOf('A', stops.indexOf('save'));
    expect(at, `stops: ${stops.join(', ')}`).toBeGreaterThan(stops.indexOf('save'));
    expect(stops[at + 1]).toBe('Close');
    // Following it records no answer and leaves the dialog where it was.
    const [opened] = await Promise.all([context.waitForEvent('page'), link.click()]);
    await opened.close();
    expect((await consent(page)).decided).toBe(false);
    expect(await page.locator(part('dialog')).isVisible()).toBe(true);
    await context.close();
  });

  it('reads the same in German, with its own word for the new tab', async () => {
    const both = { ...CONFIG, languages: ['de' as const, 'en' as const], credit: { url: 'https://example.org/keksdose' } };
    const { context, page } = await open(both, { mainLang: 'de' });
    // What is seen: the words for screen readers are left out.
    const seen = await credit(page).evaluate((line) => {
      const copy = line.cloneNode(true) as HTMLElement;
      copy.querySelectorAll('.sr').forEach((hidden) => hidden.remove());
      return copy.textContent!.replace(/\s+/g, ' ').trim();
    });
    expect(seen).toBe('Powered by Keksdose 🍪');
    expect(await credit(page).locator('.sr').innerText()).toBe('(öffnet einen neuen Tab)');
    await context.close();
  });
});

describe('the page around it', () => {
  it('works under a strict content security policy', async () => {
    const { context, page, requests, errors } = await open(CONFIG, { csp: "default-src 'self'; script-src 'nonce-n1'; style-src 'self'" });
    expect(await page.locator(part('reject-all')).evaluate((el) => getComputedStyle(el).fontWeight)).toBe('600');
    await page.click(part('accept-all'));
    await expect.poll(() => page.evaluate(() => (window as never as { tagManagerRan?: boolean }).tagManagerRan)).toBe(true);
    expect(requests.filter((url) => url.includes('googletagmanager'))).toEqual(['https://www.googletagmanager.com/gtm.js?id=GTM-TEST']);
    expect(errors).toEqual([]);
    await context.close();
  });

  it('wears the font the page names for it, and its own everywhere else', async () => {
    const family = (page: Page) => page.locator(part('reject-all')).evaluate((el) => getComputedStyle(el).fontFamily);
    const page1 = await open(CONFIG, { body: '<style>body,body *{font:italic 700 30px/3 "Courier New";letter-spacing:.5em;text-transform:uppercase;--fg:red;--bg:red}</style>' });
    expect(await family(page1.page)).toContain('system-ui');
    expect(await page1.page.locator(part('banner')).evaluate((el) => [getComputedStyle(el).fontStyle, getComputedStyle(el).letterSpacing, getComputedStyle(el).textTransform, getComputedStyle(el).fontSize, getComputedStyle(el).backgroundColor])).toEqual(['normal', 'normal', 'none', '16px', 'rgb(255, 255, 255)']);
    await page1.context.close();
    const page2 = await open(CONFIG, { body: '<style>:root{--brand:"Courier New";--keksdose-font:var(--brand)}</style>' });
    // Chromium writes the name in quotes, Firefox and WebKit without.
    expect((await family(page2.page)).replaceAll('"', '')).toBe('Courier New');
    await page2.context.close();
  });

  it('loads Tag Manager at once in advanced mode, after the denied defaults', async () => {
    const { context, page, requests } = await open({ ...CONFIG, mode: 'advanced' });
    expect(requests.some((url) => url.includes('googletagmanager'))).toBe(true);
    const layer = await page.evaluate(() => (window as never as { dataLayer: Array<Record<string, unknown>> }).dataLayer.map((entry) => entry.event ?? `${entry[0]} ${entry[1]}`));
    expect(layer).toEqual(['consent default', 'gtm.js']);
    expect((await consent(page)).decided).toBe(false);
    await context.close();
  });

  it('shows no banner when there is nothing to ask', async () => {
    const { context, page } = await open({ ...CONFIG, categories: ['necessary'] });
    expect(await page.locator(part('banner')).count()).toBe(0);
    await context.close();
  });

  it('keeps everything denied when the config is missing, and says so', async () => {
    const { context, page, errors } = await open(null);
    expect((await consent(page)).decided).toBe(false);
    expect(errors[0]).toContain('keksdoseConfig is missing');
    await context.close();
  });
});

describe('a site that asks nothing and says so', () => {
  const INFORM: ConsentConfig = {
    ...CONFIG,
    gtm: undefined,
    inform: true,
    categories: ['necessary'],
    items: [
      { kind: 'indexedDB', pattern: 'shop_basket', match: 'exact', category: 'necessary', vendor: 'Shop', purpose: { de: 'Merkt sich den Warenkorb.', en: 'Remembers your basket.' } },
      { kind: 'localStorage', pattern: 'keksdose_info', match: 'exact', category: 'necessary', vendor: 'Keksdose', purpose: { de: 'Merkt sich, dass Sie den Hinweis geschlossen haben.', en: 'Remembers that you closed this note.' } },
    ],
  };
  const info = part('info');
  const close = part('close-info');
  const call = (page: Page, name: 'open' | 'closeInfo') => page.evaluate((method) => (window as never as Record<'keksdose', Record<string, () => void>>).keksdose[method]!(), name);

  it('says what is stored and why, with one button and no question', async () => {
    const { context, page, errors } = await open(INFORM);
    await page.locator(info).waitFor();
    // The single items are folded, so that the card covers little of a phone.
    expect(await page.getByText('Remembers your basket.').isVisible()).toBe(false);
    await page.locator(`${info} summary`).click();
    expect(await page.getByText('Remembers your basket.').isVisible()).toBe(true);
    const text = await page.locator(info).innerText();
    expect(await page.locator(`${info} button`).count()).toBe(1);
    for (const name of ['reject-all', 'accept-all', 'settings', 'save', 'banner']) expect(await page.locator(part(name)).count(), name).toBe(0);
    // What the browser calls it is for the cookie table.
    expect(text).not.toContain('shop_basket');
    expect(await page.locator(`${info} a`).evaluateAll((links) => links.map((link) => link.getAttribute('href')))).toEqual(['/privacy', '/imprint']);
    expect(errors).toEqual([]);
    await context.close();
  });

  it('never locks the page and does not take the focus, also when the config wants a dialog', async () => {
    const { context, page } = await open({ ...INFORM, layout: 'dialog' }, { body: '<div style="height:1200px"></div><a href="#" id="imprint">Imprint</a>', viewport: { width: 320, height: 568 } });
    await page.locator(info).waitFor();
    expect(await page.locator(info).evaluate((card) => card.matches(':modal'))).toBe(false);
    expect(await focused(page)).toBe('BODY');
    await page.click('#page', { timeout: 2000 });
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    const imprint = (await page.locator('#imprint').boundingBox())!;
    expect(imprint.y + imprint.height).toBeLessThanOrEqual((await page.locator(info).boundingBox())!.y);
    await context.close();
  });

  it('comes after the page for the keyboard, and Enter on its button closes it', async () => {
    const { context, page } = await open(INFORM);
    await page.locator(info).waitFor();
    const stops: unknown[] = [];
    for (let i = 0; i < 6; i++) {
      await page.keyboard.press('Tab');
      stops.push(await focused(page));
    }
    expect(stops).toEqual(['page', 'footer', 'SUMMARY', 'close-info', 'A', 'A']);
    await page.locator(close).press('Enter');
    expect(await page.locator(info).count()).toBe(0);
    await context.close();
  });

  it('steps aside while the keyboard is on something it covers, and is still reached with Tab', async () => {
    // A link that no scrolling frees, as at the foot of a fixed sidebar.
    const { context, page } = await open(INFORM, { body: '<a href="#" id="top">Top</a><a href="#" id="under" style="position:fixed;left:40px;bottom:40px">Account</a>' });
    await page.locator(info).waitFor();
    const opacity = () => page.locator(info).evaluate((card) => getComputedStyle(card).opacity);
    const onTop = () => page.locator('#under').evaluate((link) => { const { x, y } = link.getBoundingClientRect(); return document.elementFromPoint(x + 5, y + 5) === link; });
    await page.locator('#top').focus();
    // It fades in.
    await expect.poll(opacity).toBe('1');
    expect(await onTop()).toBe(false);
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => document.activeElement?.id)).toBe('under');
    expect(await opacity()).toBe('0');
    expect(await onTop()).toBe(true);
    // The next stop is the card itself, and it is there again.
    for (let i = 0; i < 6 && (await focused(page)) !== 'close-info'; i++) await page.keyboard.press('Tab');
    expect(await focused(page)).toBe('close-info');
    // It fades in.
    await expect.poll(opacity).toBe('1');
    await context.close();
  });

  it('leaves the room a site keeps below a focused element as the site set it', async () => {
    const { context, page } = await open(INFORM, { body: '<style>html{scroll-padding-bottom:400px}</style><p>Text</p>' });
    await page.locator(info).waitFor();
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).scrollPaddingBottom)).toBe('400px');
    await context.close();
  });

  it('is shown once: closing it stores one item and no cookie, and is no answer', async () => {
    const { context, page } = await open(INFORM);
    expect(await page.evaluate(() => Object.keys(localStorage))).toEqual([]);
    await page.click(close);
    expect(await page.evaluate(() => Object.keys(localStorage))).toEqual(['keksdose_info']);
    expect(await context.cookies()).toEqual([]);
    expect((await consent(page)).decided).toBe(false);
    await page.reload();
    expect(await page.locator(info).count()).toBe(0);
    await context.close();
  });

  it('closes with Escape from inside, and leaves an Escape elsewhere to the page', async () => {
    const { context, page } = await open(INFORM);
    await page.locator('#page').press('Escape');
    expect(await page.locator(info).count()).toBe(1);
    await page.locator(close).press('Escape');
    expect(await page.locator(info).count()).toBe(0);
    await context.close();
  });

  it('comes back from the link in the footer, takes the focus there and gives it back', async () => {
    const { context, page } = await open(INFORM);
    await page.click(close);
    await page.focus('#footer');
    await page.keyboard.press('Enter');
    expect(await focused(page)).toBe('H2');
    await page.locator(close).press('Enter');
    expect(await focused(page)).toBe('footer');
    await context.close();
  });

  it('can be closed by the page, which is how a site worked by voice does it', async () => {
    const { context, page } = await open(INFORM);
    await page.locator(info).waitFor();
    await call(page, 'closeInfo');
    expect(await page.locator(info).count()).toBe(0);
    await page.reload();
    expect(await page.locator(info).count()).toBe(0);
    await context.close();
  });

  it('follows the language of a page that changes it without loading', async () => {
    const { context, page } = await open(INFORM);
    expect(await page.locator(info).textContent()).toContain('Remembers your basket.');
    await page.evaluate(() => (document.documentElement.lang = 'de'));
    await expect.poll(() => page.locator(info).textContent()).toContain('Merkt sich den Warenkorb.');
    expect(await page.locator(info).count()).toBe(1);
    await context.close();
  });

  it('gives way to the question as soon as there is one, and a closed note is no answer to it', async () => {
    const { context, page } = await open({ ...CONFIG, inform: true }, { init: "localStorage.setItem('keksdose_info', 'closed')" });
    expect(await page.locator(info).count()).toBe(0);
    expect(await page.locator(part('banner')).count()).toBe(1);
    await call(page, 'closeInfo');
    expect(await page.locator(part('banner')).count()).toBe(1);
    expect((await consent(page)).decided).toBe(false);
    await context.close();
  });
});

it('removes by the most specific item, so that refusing marketing leaves a necessary cookie alone', () => {
  const items = [{ pattern: 'id_*', match: 'prefix' as const, category: 'marketing' }, { pattern: 'id_login', match: 'exact' as const, category: 'necessary' }, { pattern: 'id_ses_*', match: 'prefix' as const, category: 'necessary' }];
  expect(['id_1', 'id_login', 'id_ses_4'].map((name) => ownerOf(items, name)?.category)).toEqual(['marketing', 'necessary', 'necessary']);
  expect(ownerOf(items, 'other')).toBeUndefined();
});

it('finds every path a visible cookie can sit on', () => {
  expect(parentPaths('/')).toEqual(['/']);
  expect(parentPaths('/shop/item')).toEqual(['/', '/shop', '/shop/', '/shop/item', '/shop/item/']);
});

it('finds every parent domain a cookie can sit on', () => {
  expect(parentDomains('www.shop.example.com')).toEqual(['www.shop.example.com', 'shop.example.com', 'example.com']);
  expect(parentDomains('localhost')).toEqual([]);
});
