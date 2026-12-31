// Brings a page into one consent state by using the site's own dialog, the way a visitor does.
import type { Page } from 'playwright';
import type { ConsentCategory, ConsentRecord, ConsentState } from '../contract.js';
import type { Settings } from '../config.js';

const CATEGORIES: ConsentCategory[] = ['functional', 'analytics', 'marketing'];
const WAIT = 10_000;
const part = (name: string) => `[data-keksdose="${name}"]`;

export interface ConsentAdapter {
  /** The states to scan after `fresh`. Called on a page of the `fresh` state, after everything was recorded. */
  offeredStates(page: Page): Promise<ConsentState[]>;
  /** Makes the choice. Throws when the dialog is not there or the choice did not take effect. */
  choose(page: Page, state: ConsentState): Promise<void>;
  /** Whether the site's own dialog locks this page right now, so that nobody can use what is behind it. */
  locksPage?(page: Page): Promise<boolean>;
  /** Whether the live config asks for anything, and whether the page has a link to the settings. */
  offers?(page: Page, settingsLink?: string): Promise<{ asks: boolean; link: boolean }>;
  /** The version the site's own consent script says it has, null when it says none. Undefined: no such script on this page. */
  scriptVersion?(page: Page): Promise<string | null | undefined>;
}

const configured = (page: Page) =>
  page.evaluate(() => (window as unknown as { keksdoseConfig?: { categories?: string[] } }).keksdoseConfig?.categories ?? null);

const keksdose: ConsentAdapter = {
  async offers(page, settingsLink = '[data-keksdose-open]') {
    const categories = await configured(page);
    return { asks: Array.isArray(categories) && CATEGORIES.some((category) => categories.includes(category)), link: (await page.locator(settingsLink).count()) > 0 };
  },

  async scriptVersion(page) {
    const said = await page.evaluate(() => {
      const api = (window as unknown as { keksdose?: { version?: unknown } }).keksdose;
      return api ? { version: typeof api.version === 'string' ? api.version : null } : undefined;
    });
    // The page can say anything here. Only what looks like a version goes into a file.
    return said && (said.version && /^[\w.+-]{1,40}$/.test(said.version) ? said.version : null);
  },

  locksPage(page) {
    // ":modal" is the browser's own word for it: everything outside this element is out of reach.
    return page.evaluate(() => {
      try {
        return !!document.querySelector('keksdose-consent')?.shadowRoot?.querySelector('[data-keksdose="banner"]:modal');
      } catch {
        return false;
      }
    });
  },

  async offeredStates(page) {
    // A site that stores only what is necessary asks nothing, so there is no choice to scan.
    const categories = await configured(page);
    if (categories && !CATEGORIES.some((category) => categories.includes(category))) return [];
    await page.locator(part('settings')).click({ timeout: WAIT });
    const boxes = page.locator('input[data-keksdose-category]');
    await boxes.first().waitFor({ timeout: WAIT });
    const offered = await boxes.evaluateAll((all) => all.filter((box) => !(box as HTMLInputElement).disabled).map((box) => box.getAttribute('data-keksdose-category')));
    return ['reject-all', 'accept-all', ...CATEGORIES.filter((category) => offered.includes(category)).map((category) => `only:${category}` as const)];
  },

  async choose(page, state) {
    await page.locator(part('banner')).waitFor({ timeout: WAIT });
    if (state === 'reject-all' || state === 'accept-all') {
      await page.locator(part('banner')).locator(part(state)).click({ timeout: WAIT });
    } else {
      await page.locator(part('settings')).click({ timeout: WAIT });
      await page.locator(`input[data-keksdose-category="${state.slice('only:'.length)}"]`).check({ timeout: WAIT });
      await page.locator(part('save')).click({ timeout: WAIT });
    }
    // The click alone proves nothing. Ask the page what it recorded.
    const record = await page.evaluate(() => (window as unknown as { keksdose?: { getConsent(): unknown } }).keksdose?.getConsent() ?? null) as ConsentRecord | null;
    if (!record?.decided) throw new Error('the page did not record a choice');
    const categories = (await configured(page)) ?? [];
    for (const category of CATEGORIES) {
      if (!categories.includes(category)) continue;
      const expected = state === 'accept-all' || state === `only:${category}`;
      if (record[category] !== expected) throw new Error(`the page recorded "${category}" as ${record[category] ? 'granted' : 'refused'}`);
    }
  },
};

const selectors = (accept?: string, reject?: string): ConsentAdapter => ({
  async offeredStates() {
    return [...(reject ? ['reject-all' as const] : []), ...(accept ? ['accept-all' as const] : [])];
  },
  async choose(page, state) {
    const selector = state === 'accept-all' ? accept : state === 'reject-all' ? reject : undefined;
    if (!selector) throw new Error('no selector is configured for this state');
    const button = page.locator(selector).first();
    await button.click({ timeout: WAIT });
    await button.waitFor({ state: 'hidden', timeout: WAIT }).catch(() => {
      throw new Error('the dialog stayed open after the click');
    });
  },
});

export function consentAdapter(consent: Settings['consent']): ConsentAdapter | null {
  if (consent.adapter === 'keksdose') return keksdose;
  if (consent.adapter === 'selectors') return selectors(consent.selectors?.acceptAll, consent.selectors?.rejectAll);
  return null;
}
