// The launch of a site, end to end: points 1 to 4 of the finish line (docs/acceptance.md, level 3).
// Point 5, the daily check on GitHub, is in daily.launch.test.ts.
//
// Against the live site after the release:   LAUNCH_REPO=<site repo> npm run launch:test
// Against a local build before it:           LAUNCH_TARGET=http://localhost:3100 LAUNCH_REPO=<site repo> npm run launch:test
//
// Read-only. Pages are opened one at a time with a pause (LAUNCH_DELAY, 1000 ms on a live site),
// and every measurement hit to Google Analytics is blocked, so that the test is no visit.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Locator } from 'playwright';
import type { FindingsFile, Observation, Register } from '../../src/contract.js';
import { EXIT } from '../../src/contract.js';
import { contentProblems, statusProblems } from '../helpers/launch-checks.js';
import {
  SETUPS,
  asks,
  atWidth,
  bannerLocks,
  chatQuestions,
  consentCalls,
  describeHeld,
  forbidden,
  held,
  keksdoseRun,
  linksTo,
  liveEntries,
  matches,
  needsConsent,
  open,
  origin,
  pageLinks,
  pause,
  part,
  paths,
  profile,
  recordedChoice,
  register,
  repoDiffers,
  siteConfig,
  settle,
  tagManagerRequests,
  visitor,
  withoutSlash,
  type RunResult,
  type Visitor,
  type Lang,
} from './kit.js';

const WAIT = 15_000;
const until = async (check: () => Promise<boolean> | boolean, ms = WAIT) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await check()) return true;
    await new Promise((done) => setTimeout(done, 250));
  }
  return check();
};

/** The crawl of point 4. Point 3 visits the same pages. */
let observation: Observation | null = null;

describe(`Point 4 · "keksdose run" against ${origin} reports nothing`, () => {
  let run: RunResult;
  let findings: FindingsFile | null = null;

  beforeAll(() => {
    run = keksdoseRun();
    const read = <T>(file: string): T | null => (existsSync(path.join(run.dir, file)) ? (JSON.parse(readFileSync(path.join(run.dir, file), 'utf8')) as T) : null);
    observation = read<Observation>('observation.json');
    findings = read<FindingsFile>('findings.json');
  });

  it('K0 the register and the config the tests read are the ones that went live', () => {
    expect(repoDiffers()).toEqual([]);
  });

  it('K1 the scan is healthy: every page loaded, in every state the banner offers', () => {
    expect(observation, `no observation was written\n${run.stdout}\n${run.stderr}`).not.toBeNull();
    expect(observation!.health.ok, observation!.health.reasons.join('\n')).toBe(true);
    expect(observation!.pages.filter((page) => !page.ok).map((page) => `${page.path}: ${page.error}`)).toEqual([]);
    // A site that asks nobody has no answer to give: the first visit is every state there is.
    expect(observation!.states).toEqual(asks ? expect.arrayContaining(['fresh', 'reject-all', 'accept-all']) : ['fresh']);
  });

  it('K2 the crawl reached the whole site: it left nothing out, the four legal pages among it', () => {
    expect(observation!.blindSpots.filter((spot) => /found but not visited/.test(spot))).toEqual([]);
    // The test crawls with a limit of 500. The daily check uses the config's own: it must reach as far.
    const limit = siteConfig().crawl?.maxPages ?? 50;
    expect(limit, `crawl.maxPages is ${limit}, the site has ${observation!.pages.length} pages`).toBeGreaterThanOrEqual(observation!.pages.length);
    const crawled = new Set(observation!.pages.map((page) => withoutSlash(page.path)));
    for (const legal of [...paths(profile.legal.privacy), ...paths(profile.legal.imprint)]) expect(crawled.has(legal), legal).toBe(true);
  });

  it('K3 it reports nothing: no finding, exit code 0', () => {
    expect(findings, 'no findings.json was written').not.toBeNull();
    expect(findings!.findings.map((finding) => `${finding.kind} ${finding.item ?? finding.tag?.name ?? ''}: ${finding.message}`)).toEqual([]);
    expect(run.code, `${run.stdout}\n${run.stderr}`).toBe(EXIT.ok);
  });
});

/** Whether the consent script runs in the page. A site that asks nobody loads none. */
const runsKeksdose = (v: Visitor) => v.page.evaluate(() => typeof (window as unknown as { keksdose?: { getConsent?: unknown } }).keksdose?.getConsent === 'function');
const measurementHosts = (v: Visitor, from = 0) => [...tagManagerRequests(v, from), ...v.blocked].map(String);

if (asks) {
  describe.each(SETUPS)('Points 1 and 2 · a visitor in $name', (setup) => {
    let reg: Register;
    beforeAll(() => {
      reg = register();
    });

    describe('first visit, then "Alle ablehnen"', () => {
      let v: Visitor;
      beforeAll(async () => {
        v = await visitor(setup);
        await open(v, '/');
      });
      afterAll(() => v?.close());

      it('V1 the banner asks first, with both answers in view', async () => {
        const banner = v.page.locator(part('banner'));
        await banner.waitFor({ state: 'visible', timeout: WAIT });
        expect((await banner.locator(part('reject-all')).innerText()).trim(), `the banner does not start in "${profile.language}"`).toBe(profile.labels[profile.language].reject);
        const view = v.page.viewportSize()!;
        for (const answer of ['accept-all', 'reject-all']) {
          const box = await banner.locator(part(answer)).boundingBox();
          expect(box, `${answer} is not shown`).not.toBeNull();
          expect(box!.y >= 0 && box!.y + box!.height <= view.height && box!.x >= 0 && box!.x + box!.width <= view.width, `${answer} lies outside the screen`).toBe(true);
        }
      });

      it('V2 before an answer, Tag Manager is not loaded, and Consent Mode says no', async () => {
        expect(tagManagerRequests(v).map(String)).toEqual([]);
        const calls = await consentCalls(v.page);
        const first = calls.find((call) => call.type === 'default');
        expect(first, 'no Consent Mode default was set').toBeDefined();
        expect(first!.analytics).toBe('denied');
        expect(first!.ads).toBe('denied');
      });

      it('V3 before an answer, nothing is stored that needs consent', async () => {
        expect(describeHeld(needsConsent(await held(v), reg))).toBe('nothing');
      });

      it('V4 "Alle ablehnen" records the answer, and still nothing loads or is stored that needs consent', async () => {
        await v.page.locator(part('banner')).locator(part('reject-all')).click({ timeout: WAIT });
        await settle(v.page);
        const choice = await recordedChoice(v.page);
        expect(choice?.decided).toBe(true);
        expect(choice?.analytics).toBe(false);
        expect(await v.page.locator(part('banner')).isVisible()).toBe(false);
        expect(tagManagerRequests(v).map(String)).toEqual([]);
        expect(describeHeld(needsConsent(await held(v), reg))).toBe('nothing');
      });

      it('V5 the answer holds on the next pages, reached by a link and loaded in full', async () => {
        const legal = new Set([...paths(profile.legal.privacy), ...paths(profile.legal.imprint)]);
        // A link to another page, opened in this tab: no file (the home page links certificates as PDF), no new tab.
        const crawled = observation ? new Set(observation.pages.map((page) => withoutSlash(page.path))) : null;
        const links = await v.page
          .locator('a[href^="/"]:visible:not([target]), a[href^="/"]:visible[target="_self"]')
          .evaluateAll((all) => all.map((a) => (a as HTMLAnchorElement).getAttribute('href')!));
        const next = links.find((href) => {
          const pathname = withoutSlash(href.split(/[?#]/)[0]!);
          return pathname !== '/' && !legal.has(pathname) && !/\.[a-z0-9]{2,5}$/i.test(pathname) && (!crawled || crawled.has(pathname));
        });
        expect(next, `the home page links no other page of the site in this tab: ${links.join(', ')}`).toBeDefined();
        await v.page.locator(`a[href="${next}"]:visible`).first().click({ timeout: WAIT });
        // A page change without a load (a client-side link) or with one: the address is what counts.
        await v.page.waitForURL((url) => withoutSlash(url.pathname) === withoutSlash(next!.split(/[?#]/)[0]!), { timeout: WAIT, waitUntil: 'commit' });
        await settle(v.page);
        expect(await v.page.locator(part('banner')).isVisible()).toBe(false);
        await open(v, paths(profile.legal.privacy)[0]!);
        expect(await v.page.locator(part('banner')).isVisible()).toBe(false);
        expect(tagManagerRequests(v).map(String)).toEqual([]);
        expect(describeHeld(needsConsent(await held(v), reg))).toBe('nothing');
      });
    });

    describe('"Alle akzeptieren", then the withdrawal in the footer', () => {
      let v: Visitor;
      beforeAll(async () => {
        v = await visitor(setup);
        await open(v, '/');
      });
      afterAll(() => v?.close());

      const analyticsCookies = async () => (await held(v)).filter((item) => item.kind === 'cookie' && profile.analyticsCookies.some((pattern) => matches(pattern, item.name)));

      it('V6 "Alle akzeptieren" loads Tag Manager and Google Analytics, and only then', async () => {
        expect(profile.gtm, 'the profile names no Tag Manager container').not.toBeNull();
        const gtm = profile.gtm!;
        // This visitor has seen nothing of either before the click, so what follows is the click's doing.
        expect(tagManagerRequests(v).map(String)).toEqual([]);
        expect(describeHeld(await analyticsCookies())).toBe('nothing');
        const from = v.requests.length;
        await v.page.locator(part('banner')).locator(part('accept-all')).click({ timeout: WAIT });
        const loaded = (file: string, id: string) => v.requests.slice(from).some((url) => url.hostname === 'www.googletagmanager.com' && url.pathname === file && url.searchParams.get('id') === id);
        expect(await until(() => loaded('/gtm.js', gtm.containerId)), `Tag Manager ${gtm.containerId} was not loaded`).toBe(true);
        expect(await until(() => loaded('/gtag/js', gtm.measurementId)), `the Google tag ${gtm.measurementId} was not loaded`).toBe(true);
        const calls = await consentCalls(v.page);
        expect(calls.filter((call) => call.type === 'update').at(-1)?.analytics).toBe('granted');
      });

      it('V7 the Analytics cookies are written', async () => {
        const all = async () => {
          const names = (await analyticsCookies()).map((item) => item.name);
          return profile.analyticsCookies.every((pattern) => names.some((name) => matches(pattern, name)));
        };
        await until(all);
        const names = (await analyticsCookies()).map((item) => item.name);
        for (const pattern of profile.analyticsCookies) expect(names.some((name) => matches(pattern, name)), `${pattern} among ${names.join(', ') || 'nothing'}`).toBe(true);
      });

      it('V8 withdrawing in the footer removes them, and Tag Manager with them', async () => {
        const link = v.page.locator('[data-keksdose-open]:visible').first();
        await link.scrollIntoViewIfNeeded({ timeout: WAIT });
        await link.click({ timeout: WAIT });
        const dialog = v.page.locator(part('dialog'));
        await dialog.waitFor({ state: 'visible', timeout: WAIT });
        const before = v.documents.length;
        await Promise.all([v.page.waitForEvent('load', { timeout: 30_000 }), dialog.locator(part('reject-all')).click({ timeout: WAIT })]);
        await settle(v.page);
        await v.page.waitForTimeout(3000);
        expect(v.documents.length, 'the page was not loaded again').toBeGreaterThan(before);
        // Everything from the new document on: the reloaded page must not ask for Tag Manager at all.
        const from = v.documents.at(-1)!;
        expect(describeHeld(await analyticsCookies())).toBe('nothing');
        expect(await v.page.locator('script[src*="googletagmanager.com"]').count()).toBe(0);
        expect(tagManagerRequests(v, from).map(String)).toEqual([]);
        const choice = await recordedChoice(v.page);
        expect(choice?.decided).toBe(true);
        expect(choice?.analytics).toBe(false);
        expect(await v.page.locator(part('banner')).isVisible()).toBe(false);
      });
    });
  });
} else {
  // The register holds nothing that needs consent, so there is no dialog and nothing to answer.
  // What V1 to V5 show of a site that asks, these show of a site that has no reason to.
  describe.each(SETUPS)('Points 1 and 2 · a visitor in $name, on a site that asks nobody', (setup) => {
    let reg: Register;
    let v: Visitor;
    /** What the home page answered with. Without it, a site that is down behind its frame would pass every test below. */
    let home: number | null = null;
    beforeAll(async () => {
      reg = register();
      v = await visitor(setup);
      home = await open(v, '/');
    });
    afterAll(() => v?.close());

    it('Q0 the register holds nothing that needs consent, or the site would have to ask', () => {
      expect(liveEntries(reg).filter((entry) => entry.category !== 'necessary' || entry.status !== 'confirmed').map((entry) => `${entry.id}: ${entry.category}, ${entry.status}`)).toEqual([]);
    });

    it('Q1 first visit: the home page answered 200 and shows its content, nobody is asked, and no consent script runs', async () => {
      // A site that asks has its banner as the sign that the page is there. This one needs a sign of its own.
      expect([...statusProblems(home), ...(await contentProblems(v.page))], 'the home page').toEqual([]);
      expect(await v.page.locator(part('banner')).count(), 'a banner is in the page').toBe(0);
      expect(await runsKeksdose(v), 'the consent script runs although the profile says the site asks nobody').toBe(false);
    });

    it('Q2 no Tag Manager is loaded, and no measurement hit to Google Analytics or DoubleClick is attempted', () => {
      // What is looked at: requests to www.googletagmanager.com, and hits the test browser blocked. Another counter would not be seen here; the scan lists every host a page contacts.
      expect(measurementHosts(v)).toEqual([]);
    });

    it('Q3 nothing is stored that a confirmed necessary register entry does not cover', async () => {
      expect(describeHeld(needsConsent(await held(v), reg))).toBe('nothing');
    });

    it('Q4 the same holds on the next pages, reached by a link and loaded in full', async () => {
      const legal = new Set([...paths(profile.legal.privacy), ...paths(profile.legal.imprint)]);
      const crawled = observation ? new Set(observation.pages.map((page) => withoutSlash(page.path))) : null;
      const links = await v.page
        .locator('a[href^="/"]:visible:not([target]), a[href^="/"]:visible[target="_self"]')
        .evaluateAll((all) => all.map((a) => (a as HTMLAnchorElement).getAttribute('href')!));
      const next = links.find((href) => {
        const pathname = withoutSlash(href.split(/[?#]/)[0]!);
        return pathname !== '/' && !legal.has(pathname) && !/\.[a-z0-9]{2,5}$/i.test(pathname) && (!crawled || crawled.has(pathname));
      });
      expect(next, `the home page links no other page of the site in this tab: ${links.join(', ')}`).toBeDefined();
      await v.page.locator(`a[href="${next}"]:visible`).first().click({ timeout: WAIT });
      await v.page.waitForURL((url) => withoutSlash(url.pathname) === withoutSlash(next!.split(/[?#]/)[0]!), { timeout: WAIT, waitUntil: 'commit' });
      await settle(v.page);
      // A link can change the page without a load, and then there is no answer to read. So the address is asked once more, by itself.
      await pause();
      const answered = (await v.page.request.get(v.page.url(), { timeout: 60_000 })).status();
      expect([...statusProblems(answered), ...(await contentProblems(v.page))], `the page behind the link ${next}`).toEqual([]);
      expect(await v.page.locator(part('banner')).count()).toBe(0);
      const privacy = paths(profile.legal.privacy)[0]!;
      const status = await open(v, privacy);
      expect([...statusProblems(status), ...(await contentProblems(v.page))], privacy).toEqual([]);
      expect(await v.page.locator(part('banner')).count()).toBe(0);
      expect(measurementHosts(v)).toEqual([]);
      expect(describeHeld(needsConsent(await held(v), reg))).toBe('nothing');
    });
  });
}

describe('Point 3 · the privacy notice and the imprint', () => {
  let v: Visitor;
  let reg: Register;
  beforeAll(async () => {
    reg = register();
    v = await visitor(SETUPS[0]!);
  });
  afterAll(() => v?.close());

  const legal = [
    ...Object.entries(profile.legal.privacy).map(([lang, pathname]) => ({ what: 'privacy' as const, lang, pathname })),
    ...Object.entries(profile.legal.imprint).map(([lang, pathname]) => ({ what: 'imprint' as const, lang, pathname })),
  ];

  it.each(legal)('L1 $pathname ($what, $lang) answers on the site itself, in its language, and is not locked', async ({ lang, pathname }) => {
    // No answer is given anywhere in this block: every page is a first visit.
    expect(await open(v, pathname)).toBe(200);
    expect(withoutSlash(new URL(v.page.url()).pathname)).toBe(pathname);
    // The language that holds for the page's heading, and so for its text: a German page in a site that says lang="en" marks its own content.
    // On a site whose heading belongs to its frame, the profile names the element that holds the legal text.
    const holds = profile.legal.text ?? 'h1';
    const marked = await v.page.evaluate((selector) => document.querySelector(selector)?.closest('[lang]')?.getAttribute('lang') ?? null, holds);
    expect(marked ?? `no "${holds}", or no lang above it`, `the text of ${pathname}`).toMatch(new RegExp(`^${lang}\\b`));
    expect(await bannerLocks(v.page), 'the banner locks the page').toBe(false);
    if (asks) {
      // The banner speaks the page's language, also where <html lang> says another.
      const banner = v.page.locator(part('banner'));
      await banner.waitFor({ state: 'visible', timeout: WAIT });
      expect((await banner.locator(part('reject-all')).innerText()).trim(), `the banner on ${pathname} is not in "${lang}"`).toBe(profile.labels[lang as Lang].reject);
    } else expect(await v.page.locator(part('banner')).count(), `a banner asks on ${pathname}`).toBe(0);
    const covered = await v.page.evaluate(() => {
      const heading = document.querySelector('h1');
      if (!heading) return 'no h1';
      heading.scrollIntoView({ block: 'center' });
      const box = heading.getBoundingClientRect();
      const top = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
      return top && heading.contains(top) ? null : `covered by <${top?.tagName.toLowerCase()}>`;
    });
    expect(covered).toBeNull();
  });

  it.each(legal.filter(({ what }) => what === 'privacy'))('L2 $pathname ($lang) names the vendors and shows the cookie table', async ({ pathname }) => {
    await open(v, pathname);
    const text = await v.page.locator('body').innerText();
    for (const vendor of profile.noticeNames) expect(text, vendor).toContain(vendor);
    for (const entry of liveEntries(reg)) expect(text, `the table lacks ${entry.pattern}`).toContain(entry.pattern);
    // A site without a dialog has no place for the banner's label: its reference to Keksdose stands where the profile says.
    if (profile.credit && withoutSlash(pathname) === withoutSlash(profile.credit.path)) {
      const credit = v.page.locator(profile.credit.selector);
      expect(await credit.count(), `no reference to Keksdose at ${profile.credit.selector}`).toBeGreaterThan(0);
      expect((await credit.first().innerText()).trim()).toContain(profile.credit.text);
    }
  });

  it.each(legal.filter(({ what }) => what === 'imprint'))('L3 $pathname shows the name, the e-mail and the postal address', async ({ pathname }) => {
    await open(v, pathname);
    const text = await v.page.locator('body').innerText();
    for (const shown of profile.imprintShows) expect(text, shown).toContain(shown);
    for (const missing of profile.addressMissing) expect(text, `the imprint says "${missing}": IMPRESSUM_STRASSE and IMPRESSUM_ORT are not set`).not.toContain(missing);
    expect(text, `no postal address on ${pathname}`).toMatch(new RegExp(profile.addressPattern));
  });

  it('L4 every page the crawl found links the privacy notice and the imprint', async () => {
    expect(observation, 'point 4 found no pages').not.toBeNull();
    const privacy = paths(profile.legal.privacy);
    const imprint = paths(profile.legal.imprint);
    const missing: string[] = [];
    for (const page of observation!.pages.filter((page) => page.ok)) {
      if (profile.withoutLegalLinks[withoutSlash(page.path)]) continue;
      // An error page's frame links the legal pages too. The page itself has to be there.
      for (const problem of statusProblems(await open(v, page.path))) missing.push(`${page.path} ${problem}`);
      const linked = await pageLinks(v.page);
      const lacks = [...(linksTo(linked, privacy) ? [] : ['privacy notice']), ...(linksTo(linked, imprint) ? [] : ['imprint'])];
      if (lacks.length) missing.push(`${page.path} links no ${lacks.join(' and no ')}`);
    }
    expect(missing).toEqual([]);
  });

  it('L5 an address that does not exist answers 404, and its page links both too, unless the owner named it', async () => {
    expect(await open(v, '/keksdose-launch-check-does-not-exist')).toBe(404);
    // The owner's decision, with his reason, in the profile; the 404 status is still checked.
    if (profile.withoutLegalLinks['404']) return;
    const linked = await pageLinks(v.page);
    expect(linksTo(linked, paths(profile.legal.privacy)), 'the 404 page links no privacy notice').toBe(true);
    expect(linksTo(linked, paths(profile.legal.imprint)), 'the 404 page links no imprint').toBe(true);
  });
});

if (asks) {
  // ---------------------------------------------------------------- the burger menu

  /** The answers in the given language, switching the banner or the dialog over if it shows the other one. */
  async function showIn(card: Locator, lang: Lang): Promise<void> {
    await card.waitFor({ state: 'visible', timeout: WAIT });
    const label = async () => (await card.locator(part('reject-all')).innerText()).trim();
    if ((await label()) !== profile.labels[lang].reject) await card.locator(part('language')).click({ timeout: WAIT });
    expect(await label(), `the answers are not in "${lang}"`).toBe(profile.labels[lang].reject);
    expect((await card.locator(part('accept-all')).innerText()).trim()).toBe(profile.labels[lang].accept);
  }

  /** Opens the cookie settings the way a visitor at this width does: from the menu on a phone, from the footer on a desktop. */
  async function openSettings(v: Visitor, width: number): Promise<Locator> {
    if (profile.menu && width < profile.menu.below) {
      await v.page.locator(`${profile.menu.open}:visible`).first().click({ timeout: WAIT });
      const menu = v.page.locator(profile.menu.dialog);
      await menu.waitFor({ state: 'visible', timeout: WAIT });
      await menu.locator('[data-keksdose-open]').first().click({ timeout: WAIT });
    } else {
      const link = v.page.locator('[data-keksdose-open]:visible').first();
      await link.scrollIntoViewIfNeeded({ timeout: WAIT });
      await link.click({ timeout: WAIT });
    }
    const dialog = v.page.locator(part('dialog'));
    await dialog.waitFor({ state: 'visible', timeout: WAIT });
    return dialog;
  }

  const NARROW = [atWidth(390), SETUPS[1]!];

  describe.each(NARROW)('Point 2 · the cookie settings in the menu, $name', (setup) => {
    let v: Visitor;
    beforeAll(async () => {
      v = await visitor(setup);
      await open(v, '/');
    });
    afterAll(() => v?.close());

    it('V9 the menu closes, and the cookie settings open above everything and hold the keyboard focus', async () => {
      expect(profile.menu, 'the profile names no menu').not.toBeNull();
      await v.page.locator(part('banner')).locator(part('reject-all')).click({ timeout: WAIT });
      await settle(v.page);
      const dialog = await openSettings(v, v.page.viewportSize()!.width);
      await v.page.waitForTimeout(500);
      expect(await v.page.locator(`${profile.menu!.dialog}[open]`).count(), 'the menu is still open').toBe(0);
      const where = () =>
        v.page.evaluate(() => {
          const host = document.querySelector('keksdose-consent');
          const card = host?.shadowRoot?.querySelector('[data-keksdose="dialog"]');
          const box = card?.getBoundingClientRect();
          const top = box ? document.elementFromPoint(box.left + box.width / 2, box.top + Math.min(box.height / 2, 60)) : null;
          const inside = !!host && document.activeElement === host && !!card?.contains(host.shadowRoot!.activeElement);
          return { onTop: !!host && top === host, focus: inside };
        });
      expect(await where(), 'right after it opened').toEqual({ onTop: true, focus: true });
      for (let i = 0; i < 4; i++) {
        await v.page.keyboard.press('Tab');
        expect((await where()).focus, `the focus left the cookie settings after ${i + 1} Tab`).toBe(true);
      }
      await expect(dialog.isVisible()).resolves.toBe(true);
    });
  });

  // ---------------------------------------------------------------- every page, every state, both widths, both languages

  const combos = profile.widths.flatMap((width) => (['en', 'de'] as const).map((lang) => ({ width, lang })));

  describe.each(combos)('Matrix · every page at $width px, answered in "$lang"', ({ width, lang }) => {
    let reg: Register;
    let pathsToVisit: string[] = [];
    let v: Visitor | undefined;
    beforeAll(() => {
      reg = register();
      pathsToVisit = observation ? observation.pages.filter((page) => page.ok).map((page) => page.path) : [];
    });
    afterAll(() => v?.close());

    const fresh = async () => {
      await v?.close();
      v = await visitor(atWidth(width));
      return v;
    };
    /** Opens every page the crawl found and collects what is wrong on each. */
    const everyPage = async (check: (w: Visitor, path: string) => Promise<string[]>) => {
      expect(pathsToVisit.length, 'point 4 found no pages').toBeGreaterThan(0);
      const problems: string[] = [];
      for (const path of pathsToVisit) {
        await open(v!, path);
        for (const problem of await check(v!, path)) problems.push(`${path}: ${problem}`);
      }
      return problems;
    };
    const sinceThisPage = (w: Visitor) => tagManagerRequests(w, w.documents.at(-1) ?? 0);
    const analytics = async (w: Visitor) => (await held(w)).filter((item) => item.kind === 'cookie' && profile.analyticsCookies.some((pattern) => matches(pattern, item.name)));
    const nothingThatNeedsConsent = async (w: Visitor) => {
      const extra = needsConsent(await held(w), reg);
      return extra.length ? [`stores ${describeHeld(extra)}`] : [];
    };
    // Whether the consent script runs on the page. After an answer the banner itself is gone, the script is not.
    const runsKeksdose = (w: Visitor) => w.page.evaluate(() => typeof (window as unknown as { keksdose?: { getConsent?: unknown } }).keksdose?.getConsent === 'function');
    const loadedWithAnalytics = async (w: Visitor) => {
      // A page without the banner cannot ask, so it must load nothing that needs consent, answer or not.
      if (!(await runsKeksdose(w))) return sinceThisPage(w).length ? ['loads Tag Manager without the banner'] : [];
      const problems: string[] = [];
      await until(() => sinceThisPage(w).some((url) => url.pathname === '/gtm.js'), 10_000);
      if (!sinceThisPage(w).some((url) => url.pathname === '/gtm.js')) problems.push('Tag Manager not loaded');
      await until(async () => (await analytics(w)).length >= profile.analyticsCookies.length, 10_000);
      const names = (await analytics(w)).map((item) => item.name);
      for (const pattern of profile.analyticsCookies) if (!names.some((name) => matches(pattern, name))) problems.push(`no ${pattern}`);
      return problems;
    };

    it('M1 no answer: every page asks first, in either language, and loads and stores nothing that needs consent', async () => {
      await fresh();
      expect(
        await everyPage(async (w, path) => {
          const banner = w.page.locator(part('banner'));
          const problems: string[] = [];
          if (await banner.isVisible()) await showIn(banner, lang).catch((error: Error) => problems.push(error.message.split('\n')[0]!));
          else if (!profile.withoutBanner[withoutSlash(path)]) problems.push('no banner');
          if (sinceThisPage(w).length) problems.push('Tag Manager loaded');
          problems.push(...(await nothingThatNeedsConsent(w)));
          const links = await pageLinks(w.page);
          if (!profile.withoutLegalLinks[withoutSlash(path)]) {
            if (!linksTo(links, paths(profile.legal.privacy))) problems.push('no link to the privacy notice');
            if (!linksTo(links, paths(profile.legal.imprint))) problems.push('no link to the imprint');
            if (!(await w.page.evaluate(() => document.querySelectorAll('[data-keksdose-open]').length))) problems.push('no way to open the cookie settings');
          }
          return problems;
        }),
      ).toEqual([]);
    });

    it('M2 refused: every page loads and stores nothing that needs consent, and asks no more', async () => {
      const w = v!;
      await open(w, '/');
      const banner = w.page.locator(part('banner'));
      await showIn(banner, lang);
      await banner.locator(part('reject-all')).click({ timeout: WAIT });
      await settle(w.page);
      expect((await recordedChoice(w.page))?.analytics).toBe(false);
      expect(
        await everyPage(async (page) => [
          ...((await page.page.locator(part('banner')).isVisible()) ? ['asks again'] : []),
          ...(sinceThisPage(page).length ? ['Tag Manager loaded'] : []),
          ...(await nothingThatNeedsConsent(page)),
        ]),
      ).toEqual([]);
    });

    it('M3 statistics only: every page loads Tag Manager and writes the Analytics cookies', async () => {
      const w = await fresh();
      await open(w, '/');
      const banner = w.page.locator(part('banner'));
      await showIn(banner, lang);
      await banner.locator(part('settings')).click({ timeout: WAIT });
      await w.page.locator('input[data-keksdose-category="analytics"]').check({ timeout: WAIT });
      await w.page.locator(part('save')).click({ timeout: WAIT });
      await settle(w.page);
      const choice = await recordedChoice(w.page);
      expect(choice?.decided && choice.analytics).toBe(true);
      expect(await everyPage(async (page) => loadedWithAnalytics(page))).toEqual([]);
    });

    it('M4 all accepted: every page loads Tag Manager and writes the Analytics cookies', async () => {
      const w = await fresh();
      await open(w, '/');
      const banner = w.page.locator(part('banner'));
      await showIn(banner, lang);
      await banner.locator(part('accept-all')).click({ timeout: WAIT });
      await settle(w.page);
      expect(await everyPage(async (page) => loadedWithAnalytics(page))).toEqual([]);
    });

    it('M5 withdrawn: after "reject all" in the cookie settings, no page loads Tag Manager or keeps the Analytics cookies', async () => {
      const w = v!;
      await open(w, '/');
      const dialog = await openSettings(w, width);
      await showIn(dialog, lang);
      await Promise.all([w.page.waitForEvent('load', { timeout: 30_000 }), dialog.locator(part('reject-all')).click({ timeout: WAIT })]);
      await settle(w.page);
      expect((await recordedChoice(w.page))?.analytics).toBe(false);
      expect(
        await everyPage(async (page) => [
          ...((await page.page.locator(part('banner')).isVisible()) ? ['asks again'] : []),
          ...(sinceThisPage(page).length ? ['Tag Manager loaded'] : []),
          ...((await analytics(page)).length ? [`still holds ${describeHeld(await analytics(page))}`] : []),
          ...(await nothingThatNeedsConsent(page)),
        ]),
      ).toEqual([]);
    });
  });

  // ---------------------------------------------------------------- the chat, and what no test may send

  describe('The chat · one question, only with the site owner\'s yes (LAUNCH_CHAT_QUESTION)', () => {
    const question = process.env.LAUNCH_CHAT_QUESTION;

    it.skipIf(!question)('C1 after "reject all", one question to the chat stores nothing that needs consent and loads no Tag Manager', async () => {
      expect(profile.chat, 'the profile names no chat').not.toBeNull();
      const reg = register();
      const v = await visitor(SETUPS[0]!, { allowChat: true });
      try {
        await open(v, '/');
        await v.page.locator(part('banner')).locator(part('reject-all')).click({ timeout: WAIT });
        await settle(v.page);
        const input = v.page.locator(profile.chat!.input);
        await input.scrollIntoViewIfNeeded({ timeout: WAIT });
        await input.fill(question!);
        const answered = v.page.waitForResponse((response) => new URL(response.url()).hostname === profile.chat!.host && response.request().method() === 'POST', { timeout: 60_000 });
        await v.page.locator(profile.chat!.send).click({ timeout: WAIT });
        expect((await answered).ok(), 'the chat did not answer').toBe(true);
        await v.page.waitForTimeout(5000);
        expect(chatQuestions).toHaveLength(1);
        expect(describeHeld(needsConsent(await held(v), reg))).toBe('nothing');
        expect(tagManagerRequests(v).map(String)).toEqual([]);
      } finally {
        await v.close();
      }
    });
  });
} else {
  // ---------------------------------------------------------------- every page, both widths, on a site that asks nobody

  describe.each(profile.widths.map((width) => ({ width })))('Matrix · every page at $width px, on a site that asks nobody', ({ width }) => {
    let reg: Register;
    let v: Visitor | undefined;
    beforeAll(async () => {
      reg = register();
      v = await visitor(atWidth(width));
    });
    afterAll(() => v?.close());

    it('QM every page answers 200 and shows its content, asks nobody, loads no Tag Manager, stores nothing that needs consent, and links the privacy notice and the imprint', async () => {
      const pathsToVisit = observation ? observation.pages.filter((page) => page.ok).map((page) => page.path) : [];
      expect(pathsToVisit.length, 'point 4 found no pages').toBeGreaterThan(0);
      const problems: string[] = [];
      for (const path of pathsToVisit) {
        const found: string[] = [...statusProblems(await open(v!, path)), ...(await contentProblems(v!.page))];
        if (await v!.page.locator(part('banner')).count()) found.push('a banner asks');
        if (tagManagerRequests(v!, v!.documents.at(-1) ?? 0).length) found.push('Tag Manager loaded');
        const extra = needsConsent(await held(v!), reg);
        if (extra.length) found.push(`stores ${describeHeld(extra)}`);
        if (!profile.withoutLegalLinks[withoutSlash(path)]) {
          const links = await pageLinks(v!.page);
          if (!linksTo(links, paths(profile.legal.privacy))) found.push('no link to the privacy notice');
          if (!linksTo(links, paths(profile.legal.imprint))) found.push('no link to the imprint');
        }
        for (const problem of found) problems.push(`${path}: ${problem}`);
      }
      expect(problems).toEqual([]);
    });
  });
}

describe('Nothing was sent', () => {
  it('G1 no test sent the letter form or reached the chat, apart from the one allowed question', () => {
    expect(forbidden).toEqual([]);
    expect(chatQuestions.length).toBeLessThanOrEqual(process.env.LAUNCH_CHAT_QUESTION ? 1 : 0);
  });
});

