// What the launch tests check on any site, kept apart from a site's profile so that each check
// has unit tests of its own (launch-checks.test.ts). The launch tests themselves need a live site.
import type { Page } from 'playwright';
import { readStorage, type PageStorage, type StoredKind } from '../../src/scanner/probe.js';

export type ConsentKind = 'banner' | 'none';

/**
 * How a site asks, from its launch profile: "banner" when the key is missing. Any other value stops
 * the run. A site that asks nobody gets other tests, so a typo must never choose them.
 */
export function consentKind(value: unknown): ConsentKind {
  if (value === undefined || value === 'banner') return 'banner';
  if (value === 'none') return 'none';
  throw new Error(
    `The launch profile's "consent" is ${JSON.stringify(value)}. It is "banner", which is also what a profile without the key means (the Keksdose dialog asks), or "none" (the site asks nobody). The site's own config calls the banner "keksdose"; here it is "banner".`,
  );
}

/**
 * A page that was loaded in full has to answer 200. A frame with its navigation also renders on an
 * error page, so links and the absence of a banner prove nothing without this.
 */
export function statusProblems(status: number | null): string[] {
  return status === 200 ? [] : [status === null ? 'gave no answer' : `answered ${status}, not 200`];
}

/**
 * Whether the page shows content of its own: text a visitor could read in its main part, or in its
 * body when it has no main part. An empty answer, and a frame whose page did not render, have none.
 */
export async function contentProblems(page: Page): Promise<string[]> {
  const text = await page.evaluate(() => {
    const main = document.querySelector<HTMLElement>('main, [role="main"]') ?? document.body;
    // innerText leaves out what is not shown.
    return main ? main.innerText : '';
  });
  return text.trim() ? [] : ['shows no content: there is no text a visitor could read in its main part'];
}

const KIND: Record<StoredKind, string> = {
  localStorage: 'the local storage',
  sessionStorage: 'the session storage',
  indexedDB: 'the databases (IndexedDB)',
  cacheStorage: 'the caches',
};

/**
 * The names of what the page holds, read with the scanner's own function. A kind that could not be
 * listed is an error, never an empty list: a test that cannot look must not say "nothing stored".
 */
export async function storageOf(page: Page): Promise<PageStorage> {
  const storage = await page.evaluate(readStorage);
  if (storage.unread.length) {
    throw new Error(
      `The browser could not list ${storage.unread.map(({ kind, reason }) => `${KIND[kind]} of ${page.url()}: ${reason}`).join('; and not ')}. So nobody knows what is stored there, and no test may say "nothing". Test the site over https or on localhost, in a browser that can list them.`,
    );
  }
  return storage;
}
