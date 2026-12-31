// B · The consent script and its banner, in a real browser on the gated shop.
// The page contract (data attributes, window.keksdose, dataLayer) is in docs/contracts.md.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import type { Browser, BrowserContext, Page } from 'playwright';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { ConsentRecord } from '../../src/contract.js';
import { BROWSER, CONSENT_BUNDLE, REPO, fixture, launchBrowser, origin } from '../helpers/kit.js';

const part = (name: string) => `[data-keksdose="${name}"]`;
/**
 * WebKit stores no cookie of another site, whatever the page allows (Safari's tracking prevention),
 * and no `Secure` cookie over plain http. There the third parties are checked by their requests alone.
 */
const THIRD_PARTY_COOKIES = BROWSER === 'webkit' ? [] : ['fx_3p', 'fx_embed'];
const NON_NECESSARY_COOKIES = ['_ga', '_ga_FX1234567', '_gcl_au', 'fx_lang', ...THIRD_PARTY_COOKIES];

describe('B · consent script and banner', () => {
  let browser: Browser;
  const open: BrowserContext[] = [];

  beforeAll(async () => {
    if (!existsSync(CONSENT_BUNDLE)) throw new Error('dist/consent/keksdose-consent.js is missing. Build it first: npm run build.');
    await fixture.reset();
    browser = await launchBrowser();
  });
  afterEach(async () => {
    await Promise.all(open.splice(0).map((context) => context.close()));
    await fixture.reset();
  });
  afterAll(async () => {
    await browser?.close();
  });

  async function visit(pathname = '/') {
    const context = await browser.newContext({ locale: 'de-DE', viewport: { width: 1280, height: 800 } });
    open.push(context);
    const hosts = new Set<string>();
    context.on('request', (request) => hosts.add(new URL(request.url()).hostname));
    const page = await context.newPage();
    await page.goto(origin('gated') + pathname, { waitUntil: 'networkidle' });
    return { context, page, hosts };
  }
  const cookieNames = async (context: BrowserContext) => (await context.cookies()).map((c) => c.name).sort();
  const consent = (page: Page) => page.evaluate(() => (window as any).keksdose.getConsent()) as Promise<ConsentRecord>;
  /** The dataLayer with gtag's `arguments` objects turned into arrays. */
  const layer = (page: Page) =>
    page.evaluate(() =>
      ((window as any).dataLayer ?? []).map((entry: any) =>
        entry && typeof entry === 'object' && typeof entry.length === 'number' && !Array.isArray(entry) ? Array.from(entry) : entry,
      ),
    ) as Promise<any[]>;
  const settle = (page: Page) => page.waitForLoadState('networkidle');

  it('B1 shows the first layer with "reject all" and "accept all" as two real buttons, and a way to the settings', async () => {
    const { page } = await visit();
    await expect.poll(() => page.locator(part('banner')).isVisible()).toBe(true);
    const reject = page.locator(part('reject-all'));
    const accept = page.locator(part('accept-all'));
    expect(await reject.evaluate((el) => el.tagName)).toBe('BUTTON');
    expect(await accept.evaluate((el) => el.tagName)).toBe('BUTTON');
    expect((await reject.innerText()).trim()).toBe('Alle ablehnen');
    expect((await accept.innerText()).trim()).toBe('Alle akzeptieren');
    expect(await page.locator(part('settings')).isVisible()).toBe(true);
  });

  it('B2 gives both buttons the same weight: same size, same colours, same type', async () => {
    const { page } = await visit();
    const look = (name: string) =>
      page.locator(part(name)).evaluate((el) => {
        const s = getComputedStyle(el);
        const box = el.getBoundingClientRect();
        return {
          width: Math.round(box.width),
          height: Math.round(box.height),
          background: s.backgroundColor,
          color: s.color,
          fontSize: s.fontSize,
          fontWeight: s.fontWeight,
          border: `${s.borderTopWidth} ${s.borderTopStyle} ${s.borderTopColor}`,
        };
      });
    const reject = await look('reject-all');
    const accept = await look('accept-all');
    expect(Math.abs(reject.width - accept.width)).toBeLessThanOrEqual(2);
    expect(reject.height).toBe(accept.height);
    expect({ ...reject, width: 0 }).toEqual({ ...accept, width: 0 });
  });

  it('B3 stores nothing that needs consent and contacts no third party before a choice, and locks the page behind it until there is one', async () => {
    const { context, page, hosts } = await visit();
    expect((await consent(page)).decided).toBe(false);
    expect(await cookieNames(context)).toEqual(['fx_session']);
    expect(await page.evaluate(() => Object.keys(localStorage))).toEqual([]);
    expect([...hosts]).toEqual(['gated.localhost']);

    // The default first layer is a dialog in the middle of the screen. The page behind it cannot be used.
    const banner = page.locator(part('banner'));
    expect(await banner.getAttribute('role')).toBe('dialog');
    expect(await banner.getAttribute('aria-modal')).toBe('true');
    const cart = (await page.locator('#add-to-cart').boundingBox())!;
    await page.mouse.click(cart.x + cart.width / 2, cart.y + cart.height / 2);
    expect(await page.getAttribute('#add-to-cart', 'data-added')).toBeNull();
    expect((await consent(page)).decided).toBe(false);
    expect(await banner.isVisible()).toBe(true);

    // In the middle, and all of it on the screen.
    const box = (await banner.boundingBox())!;
    expect(Math.abs(box.x + box.width / 2 - 640)).toBeLessThanOrEqual(2);
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height).toBeLessThanOrEqual(800);

    // One click on "reject all" frees it again.
    await page.click(part('reject-all'));
    await page.click('#add-to-cart');
    expect(await page.getAttribute('#add-to-cart', 'data-added')).toBe('1');
    expect(await fixture.hits()).toEqual([]);
  });

  it('B4 "reject all" closes the banner, remembers the choice, and still loads no tag manager', async () => {
    const { context, page, hosts } = await visit();
    await page.click(part('reject-all'));
    await settle(page);
    expect(await page.locator(part('banner')).isVisible()).toBe(false);
    expect(await cookieNames(context)).toEqual(['fx_session', 'keksdose_consent']);
    expect(await consent(page)).toMatchObject({ decided: true, functional: false, analytics: false, marketing: false, version: 'fx-1' });
    await page.reload({ waitUntil: 'networkidle' });
    expect(await page.locator(part('banner')).isVisible()).toBe(false);
    expect([...hosts]).toEqual(['gated.localhost']);
    expect(await fixture.hits()).toEqual([]);
  });

  it('B5 "accept all" sets the denied defaults first, then the update, then loads the tag manager', async () => {
    const { context, page, hosts } = await visit();
    await page.click(part('accept-all'));
    await expect.poll(() => cookieNames(context), { timeout: 10_000 }).toEqual(expect.arrayContaining(['_ga', '_ga_FX1234567', '_gcl_au', 'fx_lang', 'keksdose_consent', ...THIRD_PARTY_COOKIES.filter((name) => name === 'fx_3p')]));
    expect(hosts.has('tracker.localhost')).toBe(true);
    expect(await consent(page)).toMatchObject({ decided: true, functional: true, analytics: true, marketing: true });

    const entries = await layer(page);
    const index = (test: (entry: any) => boolean) => entries.findIndex(test);
    const def = index((e) => Array.isArray(e) && e[0] === 'consent' && e[1] === 'default');
    const upd = index((e) => Array.isArray(e) && e[0] === 'consent' && e[1] === 'update');
    const gtm = index((e) => e && e.event === 'gtm.js');
    const evt = index((e) => e && e.event === 'consent_update');
    expect(def).toBeGreaterThanOrEqual(0);
    expect(entries[def][2]).toMatchObject({ ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied', analytics_storage: 'denied', functionality_storage: 'denied', security_storage: 'granted' });
    expect(upd).toBeGreaterThan(def);
    expect(entries[upd][2]).toMatchObject({ ad_storage: 'granted', ad_user_data: 'granted', ad_personalization: 'granted', analytics_storage: 'granted', functionality_storage: 'granted' });
    expect(gtm).toBeGreaterThan(upd);
    expect(evt).toBeGreaterThan(def);
    expect(entries[evt]).toMatchObject({ consent: { functional: true, analytics: true, marketing: true }, consent_version: 'fx-1' });
  });

  it('B6 the settings offer every category unticked, keep "necessary" fixed, and apply exactly what was chosen', async () => {
    const { context, page, hosts } = await visit();
    await page.click(part('settings'));
    const dialog = page.locator(part('dialog'));
    await expect.poll(() => dialog.isVisible()).toBe(true);
    expect(await dialog.getAttribute('role')).toBe('dialog');
    expect(await dialog.getAttribute('aria-modal')).toBe('true');
    const box = (category: string) => page.locator(`input[data-keksdose-category="${category}"]`);
    expect(await box('necessary').isChecked()).toBe(true);
    expect(await box('necessary').isDisabled()).toBe(true);
    for (const category of ['functional', 'analytics', 'marketing']) expect(await box(category).isChecked(), category).toBe(false);
    await box('analytics').check();
    await page.click(part('save'));
    await expect.poll(() => cookieNames(context), { timeout: 10_000 }).toEqual(expect.arrayContaining(['_ga', '_ga_FX1234567']));
    await settle(page);
    const names = await cookieNames(context);
    for (const name of ['_gcl_au', 'fx_3p', 'fx_lang', 'fx_embed']) expect(names).not.toContain(name);
    expect(await consent(page)).toMatchObject({ decided: true, functional: false, analytics: true, marketing: false });
    expect(hosts.has('media.localhost')).toBe(false);
  });

  it('B7 consent can be withdrawn as easily as it was given, and the first-party items go away', async () => {
    const { context, page } = await visit();
    await page.click(part('accept-all'));
    await expect.poll(() => cookieNames(context), { timeout: 10_000 }).toEqual(expect.arrayContaining(['_ga', '_gcl_au', 'fx_lang']));
    await page.click('[data-keksdose-open]');
    await expect.poll(() => page.locator(part('dialog')).isVisible()).toBe(true);
    // The page loads again, so nothing the consent let in keeps running in it.
    await Promise.all([page.waitForEvent('load'), page.locator(part('dialog')).locator(part('reject-all')).click()]);
    await settle(page);
    expect(await page.locator('script[src*="/gtm.js"]').count(), 'Tag Manager gone from the page').toBe(0);
    const names = await cookieNames(context);
    for (const name of ['_ga', '_ga_FX1234567', '_gcl_au', 'fx_lang']) expect(names, `${name} removed`).not.toContain(name);
    expect(await page.evaluate(() => localStorage.getItem('fx_theme'))).toBeNull();
    expect(await consent(page)).toMatchObject({ decided: true, functional: false, analytics: false, marketing: false });
    const updates = (await layer(page)).filter((e) => Array.isArray(e) && e[0] === 'consent' && e[1] === 'update');
    expect(updates.at(-1)[2]).toMatchObject({ ad_storage: 'denied', analytics_storage: 'denied' });
  });

  it('B8 asks again when the register gained a vendor (a new config version), and not before', async () => {
    const { page } = await visit();
    await page.click(part('reject-all'));
    await page.reload({ waitUntil: 'networkidle' });
    expect(await page.locator(part('banner')).isVisible()).toBe(false);
    await fixture.set('gated', { version: 'fx-2' });
    await page.reload({ waitUntil: 'networkidle' });
    await expect.poll(() => page.locator(part('banner')).isVisible()).toBe(true);
    expect((await consent(page)).decided).toBe(false);
  });

  it('B9 works with the keyboard, has a name for screen readers, and never takes Escape for an answer', async () => {
    const { context, page } = await visit();
    const banner = page.locator(part('banner'));
    expect(['dialog', 'region']).toContain(await banner.getAttribute('role'));
    expect((await banner.getAttribute('aria-label')) ?? (await banner.getAttribute('aria-labelledby'))).toBeTruthy();

    // Escape is no answer and no way around the question, however often it is pressed.
    for (let i = 0; i < 3; i++) await page.keyboard.press('Escape');
    expect((await consent(page)).decided).toBe(false);
    expect(await cookieNames(context)).toEqual(['fx_session']);
    expect(await banner.isVisible()).toBe(true);
    expect(await banner.getAttribute('aria-modal')).toBe('true');

    /** The name of the focused part, and whether the focus is inside the banner. */
    const focused = () =>
      page.evaluate(() => {
        let el: Element | null = document.activeElement;
        while (el && el.shadowRoot && el.shadowRoot.activeElement) el = el.shadowRoot.activeElement;
        return { name: el?.getAttribute('data-keksdose') ?? null, inside: !!el?.closest('[data-keksdose="banner"]') };
      });
    const reached = new Set<string>();
    for (let i = 0; i < 15; i++) {
      await page.keyboard.press('Tab');
      const { name, inside } = await focused();
      // While the page is locked, the keyboard stays in the banner too.
      expect(inside, `focus after ${i + 1} tabs`).toBe(true);
      if (name) reached.add(name);
    }
    expect(reached.has('reject-all')).toBe(true);
    expect(reached.has('accept-all')).toBe(true);
    expect(reached.has('settings')).toBe(true);

    await page.locator(part('reject-all')).focus();
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await consent(page)).decided).toBe(true);
    expect((await consent(page)).analytics).toBe(false);
  });

  it('B10 speaks the language of the page', async () => {
    const { page } = await visit('/?lang=en');
    expect((await page.locator(part('reject-all')).innerText()).trim()).toBe('Reject all');
    expect((await page.locator(part('accept-all')).innerText()).trim()).toBe('Accept all');
  });

  it('B11 is one small file that talks to nobody but the tag manager', () => {
    const bundle = readFileSync(CONSENT_BUNDLE);
    expect(gzipSync(bundle).length).toBeLessThanOrEqual(10 * 1024);
    const hostsInCode = new Set([...bundle.toString('utf8').matchAll(/https?:\/\/([a-z0-9.-]+)/gi)].map((m) => m[1]!.toLowerCase()));
    for (const host of hostsInCode) expect(['www.googletagmanager.com', 'www.w3.org']).toContain(host);
  });

  // Added 2026-12-31, after an old script had gone live unnoticed.
  it('B15 says which version it is, the one of the package it came with', async () => {
    const { page } = await visit();
    const { version } = JSON.parse(readFileSync(path.join(REPO, 'package.json'), 'utf8')) as { version: string };
    expect(await page.evaluate(() => (window as any).keksdose.version)).toBe(version);
  });

  it('B12 keeps third-party cookies out until their category is granted', async () => {
    const { context, page, hosts } = await visit('/video');
    expect(await cookieNames(context)).not.toContain('fx_embed');
    // Also by request, which holds in every browser: nobody else is contacted before the choice, both after it.
    expect(hosts.has('media.localhost') || hosts.has('tracker.localhost')).toBe(false);
    await page.click(part('accept-all'));
    await expect.poll(() => cookieNames(context), { timeout: 10_000 }).toEqual(expect.arrayContaining(NON_NECESSARY_COOKIES));
    await expect.poll(() => hosts.has('media.localhost') && hosts.has('tracker.localhost'), { timeout: 10_000 }).toBe(true);
  });

  it('B13 never locks the privacy notice or the imprint: the banner links both, and asks there without covering the page', async () => {
    const { page } = await visit();
    const banner = page.locator(part('banner'));
    await expect.poll(() => banner.isVisible()).toBe(true);
    const links = await banner.locator('a[href]').evaluateAll((all) => all.map((a) => new URL((a as HTMLAnchorElement).href).pathname));
    expect(links).toContain('/privacy');
    expect(links).toContain('/imprint');

    for (const legal of ['/privacy', '/imprint']) {
      const there = await visit(legal);
      const asked = there.page.locator(part('banner'));
      await expect.poll(() => asked.isVisible(), { message: legal }).toBe(true);
      expect(await asked.getAttribute('aria-modal'), legal).not.toBe('true');
      expect(await there.page.locator(part('reject-all')).isVisible(), legal).toBe(true);
      expect(await there.page.locator(part('accept-all')).isVisible(), legal).toBe(true);
      // The text of the page is not under the banner, and the page can be used.
      const heading = (await there.page.locator('main h1').boundingBox())!;
      const box = (await asked.boundingBox())!;
      expect(heading.y + heading.height, legal).toBeLessThanOrEqual(box.y);
      await there.page.click('header nav a[href="/about"]');
      await there.page.waitForURL('**/about');
      expect((await consent(there.page)).decided, legal).toBe(false);
    }
  });

  it('B14 can be set to a bar at the lower edge that leaves the whole site usable', async () => {
    await fixture.set('gated', { layout: 'bar' });
    const { context, page } = await visit();
    const banner = page.locator(part('banner'));
    await expect.poll(() => banner.isVisible()).toBe(true);
    expect(await banner.getAttribute('role')).toBe('region');
    expect(await banner.getAttribute('aria-modal')).not.toBe('true');
    await page.click('#add-to-cart');
    expect(await page.getAttribute('#add-to-cart', 'data-added')).toBe('1');
    expect((await consent(page)).decided).toBe(false);
    expect(await cookieNames(context)).toEqual(['fx_cart', 'fx_session']);
    await page.click(part('reject-all'));
    await expect.poll(async () => (await consent(page)).decided).toBe(true);
  });
});
