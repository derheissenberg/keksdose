// The scan: one browser, one fresh context per consent state, pages one after another.
//
// The rule everything here serves: a scan that did not see the site must say so. Whatever
// fails is counted, and an unhealthy scan carries no items.
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright';
import type { ConsentState, Health, Journey, ConsentPage, LegalPage, Observation, PageResult, Register } from '../contract.js';
import { legalUrls, type Settings } from '../config.js';
import { hostOf, registrableDomain } from '../domains.js';
import { messageOf } from '../errors.js';
import { VERSION } from '../files.js';
import type { Knowledge } from '../knowledge/index.js';
import { consentAdapter, type ConsentAdapter } from './consent.js';
import { PageList } from './pages.js';
import { probe, readLinks, readStorage, readText, type ScriptRecord, type WriteRecord } from './probe.js';
import { Recorder, type Unread } from './recorder.js';
import { parseSitemap } from './sitemap.js';
import { BLOCKED_HITS, isMeasurementHit } from './hits.js';
import { localeOf } from '../languages.js';
import { asSite, toCopy } from './target.js';

const PAGE_TIMEOUT = 30_000;
/** How long a page may keep loading, or keep the network busy, before we look at it anyway. */
const LOAD_TIMEOUT = 15_000;
const IDLE_TIMEOUT = 8_000;
const STEP_TIMEOUT = 10_000;
const MAX_SITEMAPS = 10;
const BINDING = '__keksdoseNote';

type Log = (text: string) => void;

/** The address answered, but there is no page of this site behind it. */
class NotAPage extends Error {}

/** What Chromium makes of an answer without any content. */
const NOTHING = '<html><head></head><body></body></html>';

function within<T>(promise: Promise<T>, ms: number, what: string): Promise<T> {
  let timer: NodeJS.Timeout;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${what} took longer than ${ms / 1000} seconds`)), ms);
  });
  return Promise.race([promise, late]).finally(() => clearTimeout(timer));
}

/** The first line of a browser error, without the call log Playwright adds. */
const short = (error: unknown) => messageOf(error).split('\n')[0]!.replace(/^page\.\w+: /, '');

async function settle(page: Page): Promise<void> {
  await page.waitForLoadState('load', { timeout: LOAD_TIMEOUT }).catch(() => {});
  await page.waitForLoadState('networkidle', { timeout: IDLE_TIMEOUT }).catch(() => {});
}

export async function scan(settings: Settings, knowledge: Knowledge, log: Log = () => {}): Promise<Observation> {
  const run = new Scan(settings, knowledge, log);
  return run.run();
}

class Scan {
  private readonly startedAt = new Date().toISOString();
  /** Where the pages are visited: the site, or a copy of it named with `--target`. */
  private readonly origin: string;
  private readonly siteHost: string;
  private readonly recorder: Recorder;
  private readonly list: PageList;
  private readonly adapter: ConsentAdapter | null;
  /** Links that turned out to lead to another site. */
  private readonly away: string[] = [];
  /** Reasons for "unhealthy" that are not about a single page. */
  private readonly reasons: string[] = [];
  private readonly blindSpots: string[] = [];
  /** Journeys that met the site's own banner locking the page in `fresh`. */
  private readonly lockedJourneys = new Set<string>();
  private readonly states: ConsentState[] = [];
  private readonly linked = new Set<PageResult>();
  /** What was found at each address of the privacy notice and the imprint. */
  private readonly legal = new Map<string, Found>();
  private consentPages: ConsentPage[] = [];
  private consentScript: { version: string | null } | undefined;
  private browserName = 'chromium';
  /** Measurement hits to Google Analytics that were recorded and not sent. */
  private unsent = 0;

  constructor(
    private readonly settings: Settings,
    knowledge: Knowledge,
    private readonly log: Log,
  ) {
    this.origin = settings.target ?? settings.site;
    this.siteHost = new URL(this.origin).hostname;
    this.recorder = new Recorder(this.siteHost, knowledge);
    this.list = new PageList(this.origin, settings.crawl.maxPages, settings.crawl.exclude, settings.target ? [settings.site] : []);
    this.adapter = consentAdapter(settings.consent);
  }

  async run(): Promise<Observation> {
    let browser: Browser | undefined;
    try {
      browser = await chromium.launch();
      this.browserName = `chromium ${browser.version()}`;
      await this.plan(browser);
      const wanted = [...(this.settings.states ?? ['fresh'])];
      for (let i = 0; i < wanted.length; i++) {
        const state = wanted[i]!;
        const offered = await this.scanState(browser, state, i === 0);
        // Without a list in the config, the dialog itself says which states there are.
        if (!this.settings.states && i === 0) wanted.push(...offered);
        if (!browser.isConnected()) throw new Error('the browser crashed');
      }
    } catch (error) {
      const text = short(error);
      this.reasons.push(/Executable doesn't exist/i.test(text) ? 'The browser is not installed. Run: npx playwright install chromium' : `The scan stopped: ${text}.`);
    } finally {
      await browser?.close().catch(() => {});
    }
    return this.observation();
  }

  // -------------------------------------------------------------- which pages

  private async plan(browser: Browser): Promise<void> {
    const { crawl, journeys } = this.settings;
    let addresses: string[] = [];
    if (crawl.sitemap) addresses = await this.readSitemaps(browser);
    // What a person asked for comes first, so that `maxPages` cuts the rest.
    this.list.add('/', 'config');
    for (const { url } of legalUrls(this.settings)) this.list.add(url, 'config');
    for (const url of crawl.extraUrls) this.list.add(url, 'config');
    for (const journey of journeys) this.list.add(journey.url, 'journey');
    this.list.addSitemap(addresses);
  }

  /** Through the browser and in a context of its own, so that nothing it sets counts as an observation. */
  private async readSitemaps(browser: Browser): Promise<string[]> {
    const context = await browser.newContext(this.contextOptions());
    const pages: string[] = [];
    try {
      const page = await context.newPage();
      const queue = [`${this.origin}/sitemap.xml`];
      for (let i = 0; i < queue.length && i < MAX_SITEMAPS; i++) {
        await this.pause();
        const response = await page.goto(queue[i]!, { timeout: PAGE_TIMEOUT, waitUntil: 'commit' });
        const final = new URL(response?.url() ?? queue[i]!);
        if (this.isOurs(final.hostname)) this.list.origin = final.origin;
        const status = response?.status() ?? 0;
        if (status === 404 || status === 410) {
          this.blindSpots.push('The site has no sitemap at /sitemap.xml, so only pages that are linked or named in the config were visited.');
          break;
        }
        if (!response?.ok()) throw new Error(`it answered ${status}`);
        const found = parseSitemap(await within(response.text(), PAGE_TIMEOUT, 'Reading the sitemap'));
        pages.push(...found.pages);
        queue.push(...found.sitemaps.map((address) => this.onCopy(address)).filter((address) => this.isOurs(hostOf(address) ?? '')));
      }
      if (queue.length > MAX_SITEMAPS) this.blindSpots.push(`Only the first ${MAX_SITEMAPS} sitemaps were read.`);
    } catch (error) {
      this.blindSpots.push(`The sitemap could not be read (${short(error)}), so pages that only the sitemap lists were not visited.`);
    } finally {
      await context.close().catch(() => {});
    }
    return pages;
  }

  private isOurs(host: string): boolean {
    return registrableDomain(host) === registrableDomain(this.siteHost);
  }

  /** An address of the site itself, moved to the copy that is scanned. A build's sitemap names the live address. */
  private onCopy(address: string): string {
    const { target, site } = this.settings;
    return target ? toCopy(address, { target, site }) : address;
  }

  /** `crawl.delayMs` before every page the scanner opens, so that a live site is read slowly. */
  private pause(): Promise<void> {
    const { delayMs } = this.settings.crawl;
    return delayMs > 0 ? new Promise((done) => setTimeout(done, delayMs)) : Promise.resolve();
  }

  private contextOptions() {
    return { locale: localeOf(this.settings.languages[0]!), viewport: { width: 1280, height: 800 }, acceptDownloads: false };
  }

  // -------------------------------------------------------------- one consent state

  /** Returns the further states the site's dialog offers. Only asked for in `fresh`. */
  private async scanState(browser: Browser, state: ConsentState, first: boolean): Promise<ConsentState[]> {
    this.log(`${state}: ${first ? 'finding and visiting pages' : `visiting ${this.list.pages.length} pages`}`);
    this.states.push(state);
    const visitor = await Visitor.open(browser, this.contextOptions(), this.recorder, state, () => this.unsent++);
    try {
      if (state !== 'fresh') {
        try {
          await this.choose(visitor, state);
        } catch (error) {
          this.reasons.push(`The choice "${state}" could not be made on the site: ${short(error)}.`);
          return [];
        }
      }
      for (let i = 0; i < this.list.pages.length; i++) {
        const target = this.list.pages[i]!;
        try {
          await this.visit(visitor, target, state, first);
        } catch (error) {
          if (!(error instanceof NotAPage)) throw error;
          this.list.drop(target);
          i--;
        }
      }
      for (const journey of this.settings.journeys) await this.journey(visitor, journey, state);
      return state === 'fresh' && this.adapter && !this.settings.states ? await this.offered(visitor) : [];
    } finally {
      await visitor.close();
    }
  }

  private async choose(visitor: Visitor, state: ConsentState): Promise<void> {
    const home = this.list.pages.find((page) => page.path === '/') ?? this.list.pages[0];
    if (!home) throw new Error('there is no page to make it on');
    const page = await visitor.page();
    await this.pause();
    await page.goto(home.url, { waitUntil: 'domcontentloaded', timeout: PAGE_TIMEOUT });
    await settle(page);
    await this.adapter!.choose(page, state);
    await settle(page);
    await visitor.snapshot(home.path, (host) => this.isOurs(host));
  }

  private async offered(visitor: Visitor): Promise<ConsentState[]> {
    try {
      return await this.adapter!.offeredStates(await visitor.page());
    } catch (error) {
      // Pages that did not load are reason enough. A missing dialog on pages that did load is one of its own.
      if (this.list.pages.some((page) => page.ok)) this.reasons.push(`The consent dialog could not be opened on the site: ${short(error)}.`);
      return [];
    }
  }

  private async visit(visitor: Visitor, target: PageResult, state: ConsentState, first: boolean): Promise<void> {
    let error: string | undefined;
    let status: number | null = null;
    // One more try for a page that gave no answer at all. An answer, good or bad, is final.
    for (let attempt = 0; attempt < 2; attempt++) {
      error = undefined;
      try {
        const page = await visitor.page();
        await this.pause();
        visitor.consentScript = undefined;
        const response = await page.goto(target.url, { waitUntil: 'domcontentloaded', timeout: PAGE_TIMEOUT });
        status = response?.status() ?? null;
        const landed = new URL(page.url());
        if (!this.isOurs(landed.hostname)) {
          await visitor.leave(target.path, (host) => this.isOurs(host));
          // A link may lead away. A page the sitemap or the config names was expected here, so it was not seen.
          if (target.source === 'crawl') {
            this.away.push(target.path);
            throw new NotAPage();
          }
          error = `redirected to another site, ${landed.hostname}`;
          break;
        }
        const address = landed.pathname + landed.search;
        if (first && withoutSlash(address) !== withoutSlash(target.path)) target.redirectedTo = address;
        if (this.isMissingLegalPage(target, status)) {
          this.keepLegal(target, { url: target.url, ok: false, status, text: '' });
          throw new NotAPage();
        }
        const type = response?.headers()['content-type'];
        if (response?.ok() && type && !/html/i.test(type)) throw new NotAPage();
        if (status !== null && status >= 400) {
          error = `answered ${status}`;
          // Whatever its source, a legal page that does not answer is kept with its status, so that
          // diff can report it. A failed page alone would only weigh on the health of the scan.
          if (first) this.keepLegal(target, { url: target.url, ok: false, status, text: '' });
        } else {
          await settle(page);
          await visitor.snapshot(target.path, (host) => this.isOurs(host));
          if ((await within(page.content(), STEP_TIMEOUT, 'Reading the page')).replace(/<!doctype[^>]*>/i, '') === NOTHING) error = 'answered with an empty page';
          else if (first) await this.read(visitor, page, target, status, state);
        }
        break;
      } catch (caught) {
        // A download starts instead of a page.
        if (caught instanceof NotAPage || /Download is starting/i.test(messageOf(caught))) throw new NotAPage();
        error = short(caught);
        await visitor.newTab();
      }
    }
    if (first) {
      target.ok = !error;
      target.status = status;
      if (error) target.error = error;
    } else if (error && target.ok) {
      // A page counts as loaded only when it loaded in every state.
      target.ok = false;
      target.status = status;
      target.error = `${error} (in the state ${state})`;
    }
  }

  /**
   * The privacy page or the imprint the config names does not exist. That is an answer, not a failed scan: it
   * becomes a finding, and it must not hide what the other pages store. Only when nothing but
   * the config knows the page; a page from the sitemap or a link that is missing counts as failed.
   */
  private isMissingLegalPage(target: PageResult, status: number | null): boolean {
    return (status === 404 || status === 410) && target.source === 'config' && target.path !== '/' && this.legalAt(target).length > 0 && !this.linked.has(target);
  }

  /** The addresses from the config that lead to this page. One page can serve both languages. */
  private legalAt(target: PageResult): Array<Pick<LegalPage, 'what' | 'url'>> {
    return legalUrls(this.settings).filter(({ url }) => this.list.find(url) === target);
  }

  private keepLegal(target: PageResult, found: Found): void {
    for (const { url } of this.legalAt(target)) this.legal.set(url, found);
  }

  /** What only has to be read once: links to follow, the text of the privacy notice, and whether the banner locks a legal page. */
  private async read(visitor: Visitor, page: Page, target: PageResult, status: number | null, state: ConsentState): Promise<void> {
    const here = new URL(page.url()).origin;
    if (target.path === '/' && here !== this.list.origin) this.list.origin = here;
    if (target.path === '/' && this.adapter?.scriptVersion) {
      const version = await within(this.adapter.scriptVersion(page), STEP_TIMEOUT, 'Reading the version of the consent script');
      if (version !== undefined) this.consentScript = { version };
    }
    if (this.adapter?.offers) await this.readConsentPage(visitor, page, target);
    if (this.settings.crawl.follow) {
      const links = await within(page.evaluate(readLinks), STEP_TIMEOUT, 'Reading the links');
      for (const link of links) {
        this.list.add(link, 'crawl');
        const page = this.list.find(link);
        if (page) this.linked.add(page);
      }
    }
    const legal = this.legalAt(target);
    if (legal.length) {
      // Only the notice is searched for vendors. The imprint holds a name and an address, which nobody needs here.
      const text = legal.some(({ what }) => what === 'privacy') ? await within(page.evaluate(readText), STEP_TIMEOUT, 'Reading the privacy notice') : '';
      // Looked at where the address ended: a page that moved is locked there if the banner does not know the new address.
      const locked = state === 'fresh' && this.adapter?.locksPage ? await within(this.adapter.locksPage(page), STEP_TIMEOUT, 'Looking for the banner') : undefined;
      this.keepLegal(target, {
        url: target.url,
        ok: true,
        status,
        text,
        ...(target.redirectedTo ? { endsOn: target.redirectedTo } : {}),
        ...(locked === undefined ? {} : { locked }),
      });
    }
  }

  /** Does the consent script run before everything else here, and does the page offer the way back? */
  private async readConsentPage(visitor: Visitor, page: Page, target: PageResult): Promise<void> {
    const { asks, link } = await within(this.adapter!.offers!(page, this.settings.consent.settingsLink), STEP_TIMEOUT, 'Looking for the link to the settings');
    const record = visitor.consentScript;
    if (!record) return void this.consentPages.push({ page: target.path, script: 'missing', asks, link });
    // The page names these addresses, so only what is one goes into a file, and never its query.
    const addresses = (list: string[], wanted: (host: string) => boolean) =>
      list.flatMap((address) => {
        const host = hostOf(address);
        return host && wanted(host) ? [address.split(/[?#]/)[0]!.slice(0, 200)] : [];
      });
    const before = [...new Set([...addresses(record.front, (host) => !this.isOurs(host)), ...addresses(record.wrote, () => true)])].slice(0, 20);
    this.consentPages.push({
      page: target.path,
      script: record.how || before.length ? 'late' : 'first',
      ...(record.how ? { how: record.how } : {}),
      ...(before.length ? { before } : {}),
      asks,
      link,
    });
  }

  private async journey(visitor: Visitor, journey: Journey, state: ConsentState): Promise<void> {
    // An absolute address of the site itself is visited on the copy, like everything else.
    const start = new URL(this.onCopy(new URL(journey.url, this.settings.site).href), this.list.origin);
    /** The start page itself failed. That is never the banner's doing, even where a 404 page carries it. */
    let missing = false;
    try {
      const page = await visitor.page();
      await this.pause();
      const response = await page.goto(start.href, { waitUntil: 'domcontentloaded', timeout: PAGE_TIMEOUT });
      if ((response?.status() ?? 0) >= 400) {
        missing = true;
        throw new Error(`the start page answered ${response!.status()}`);
      }
      await settle(page);
      // The site's own banner may lock this page until there is a choice. A visitor can wait
      // there and nothing else, so only the waiting is done; the rest runs after a choice.
      const locked = state === 'fresh' && !!(await this.adapter?.locksPage?.(page));
      if (locked) this.lockedJourneys.add(journey.name);
      for (const step of journey.steps) {
        if (locked && !('waitMs' in step)) continue;
        if ('click' in step) await page.locator(step.click).first().click({ timeout: STEP_TIMEOUT });
        else if ('fill' in step) await page.locator(step.fill).first().fill(step.value, { timeout: STEP_TIMEOUT });
        else if ('waitMs' in step) await page.waitForTimeout(Math.min(step.waitMs, 60_000));
        else await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      }
      await settle(page);
      await visitor.snapshot(start.pathname + start.search, (host) => this.isOurs(host));
    } catch (error) {
      const text = `The journey "${journey.name}" did not finish in the state ${state}: ${short(error)}.`;
      // Before a choice a dialog may cover the page: a foreign one, or the site's own that came
      // up while the journey ran. A visitor could not click there either.
      const ownLock = async () => state === 'fresh' && !!(await this.adapter?.locksPage?.(await visitor.page()));
      if (missing) this.reasons.push(text);
      else if (state === 'fresh' && this.settings.consent.adapter === 'selectors') this.blindSpots.push(text);
      else if (await ownLock().catch(() => false)) this.lockedJourneys.add(journey.name);
      else this.reasons.push(text);
      await visitor.newTab().catch(() => {});
    }
  }

  // -------------------------------------------------------------- the result

  private observation(): Observation {
    failDetours(this.list.pages);
    const health = judge(this.list.pages, this.reasons, this.settings.minPageSuccess);
    const found = health.ok ? this.recorder.result() : { items: [], hosts: [], vanished: [], unread: [] };
    const { items, hosts, vanished } = this.settings.target
      ? asSite(found.items, found.hosts, { target: this.settings.target, site: this.settings.site, register: this.register() }, found.vanished)
      : found;
    const legalPages = legalUrls(this.settings).map(({ what, lang, url }): LegalPage => ({
      what,
      lang,
      ...(this.legal.get(url) ?? { url: new URL(url, this.list.origin).href, ok: false, status: null, text: '' }),
    }));
    return {
      schema: 'keksdose/observation@1',
      site: this.settings.site,
      startedAt: this.startedAt,
      finishedAt: new Date().toISOString(),
      tool: { name: 'keksdose', version: VERSION, browser: this.browserName },
      ...(this.settings.target ? { target: this.settings.target } : {}),
      health,
      states: this.states,
      pages: this.list.pages,
      items,
      hosts,
      blindSpots: this.describeBlindSpots(vanished, found.unread),
      ...(legalPages.length ? { legalPages } : {}),
      ...(this.consentScript ? { consentScript: this.consentScript } : {}),
      ...(this.adapter?.offers ? { consentPages: this.consentPages } : {}),
    };
  }

  /** The register, when there is one: it says on which of the site's names an item of a copy belongs. */
  private register(): Register | null {
    const { data } = this.settings;
    try {
      return data.has('register.json') ? data.read<Register>('register.json', '') : null;
    } catch {
      return null;
    }
  }

  private describeBlindSpots(vanished: string[], unread: Unread[]): string[] {
    const { journeys, consent, crawl, target, site } = this.settings;
    const { skipped } = this.list;
    return [
      ...(target
        ? [`This scan visited ${target}, not ${site}. What was found there is written as if it had been found on ${site}. What only the real address does, its own server and domain, was not seen.`]
        : []),
      ...this.blindSpots,
      ...(consent.adapter === 'selectors' && legalUrls(this.settings).length
        ? ['Whether the banner locks the privacy notice or the imprint: this is only checked for the Keksdose banner.']
        : []),
      ...(this.lockedJourneys.size
        ? [
            `Before a choice the banner locks the page, so the scripted journeys (${[...this.lockedJourneys].join(', ')}) only waited there and clicked nothing. A visitor cannot click there either. ${
              this.states.some((state) => state !== 'fresh') ? 'They ran in full in every state after a choice.' : 'No state after a choice was scanned, so they never ran in full.'
            }`,
          ]
        : []),
      ...(this.away.length ? [`${this.away.length} links lead to another site and were not followed there: ${some(this.away)}.`] : []),
      // An empty list from a page that could not look is not "nothing stored".
      ...unread.map(({ kind, reason, pages }) => `${UNREAD[kind]} could not be listed on ${pages.length === 1 ? 'the page' : `${pages.length} pages:`} ${some(pages)} (${reason}). What is stored there was not seen.`),
      ...(vanished.length ? [`Written during the scan, but not there any more when the page was read: ${some(foldNames(vanished))}.`] : []),
      ...(skipped.size ? [`${skipped.size} more pages were found but not visited, because maxPages is ${crawl.maxPages}.`] : []),
      ...(this.adapter ? [] : ['What the site stores after a choice: no consent dialog is configured, so only the first visit was scanned.']),
      ...(consent.adapter === 'selectors' && !consent.selectors?.rejectAll ? ['What the site stores after "reject all": no selector for that button is configured.'] : []),
      'Pages behind a login.',
      'Storage inside frames of other sites. Their cookies are listed, their local storage and databases are not.',
      journeys.length
        ? `Anything that only happens after an interaction, apart from the scripted ones (${journeys.map((journey) => journey.name).join(', ')}).`
        : 'Anything that only happens after an interaction: no scripted journey is configured.',
      'Anything a page stores later than a few seconds after it has loaded.',
      ...(this.unsent ? [`What Google's servers answer to a measurement hit: ${this.unsent} hits to Google Analytics were recorded as contacted but not sent, so the scan does not count as a visit.`] : []),
      'Other browsers, devices and countries. This was one headless Chromium on one machine.',
    ];
  }
}

const withoutSlash = (path: string) => path.replace(/\/(?=$|\?)/, '');

/** What was found at an address of the privacy notice or the imprint. */
type Found = Pick<LegalPage, 'url' | 'ok' | 'status' | 'text' | 'endsOn' | 'locked'>;
const some = (list: string[]) => list.slice(0, 10).join(', ') + (list.length > 10 ? ` and ${list.length - 10} more` : '');

const UNREAD: Record<Unread['kind'], string> = {
  localStorage: 'Local storage',
  sessionStorage: 'Session storage',
  indexedDB: 'The databases (IndexedDB)',
  cacheStorage: 'The caches',
};

/** A number somebody made up for the occasion: a time stamp, a random fraction. A version, a step or an account is shorter. */
const LONG_NUMBER = /\d[\d.]{8,}\d/g;

/**
 * Names that differ only in a long number are listed once, with their count. A library that tries
 * the storage with a random key on every page (`lswt-0.123…`) would otherwise fill the report with
 * names that are new on every scan.
 *
 * Only the name is looked at, never the kind in front of it or the host behind it, and only a
 * number of ten characters or more: `sid` on two shops, `_gat_UA-1-1` and `_gat_UA-2-1`, or
 * `step1` and `step2` are different things and keep their names. A name that stands alone stays
 * as it is. The keys are `<kind>:<name>@<host>`. Exported for the unit tests.
 */
export function foldNames(keys: string[]): string[] {
  const groups = new Map<string, string[]>();
  for (const key of keys) {
    const from = key.indexOf(':') + 1;
    const to = key.lastIndexOf('@') > from ? key.lastIndexOf('@') : key.length;
    const shape = key.slice(0, from) + key.slice(from, to).replace(LONG_NUMBER, '…') + key.slice(to);
    groups.set(shape, [...(groups.get(shape) ?? []), key]);
  }
  return [...groups].map(([shape, group]) => (group.length > 1 ? `${shape} (${group.length} names that differ only in their digits)` : group[0]!));
}

/**
 * One page that redirects to another is normal. Several that end on the same address were not
 * seen: that is what a login wall or a "we'll be back" page looks like. Exported for the unit tests.
 */
export function failDetours(pages: PageResult[]): void {
  const byTarget = new Map<string, PageResult[]>();
  for (const page of pages) if (page.ok && page.redirectedTo) byTarget.set(page.redirectedTo, [...(byTarget.get(page.redirectedTo) ?? []), page]);
  for (const [target, group] of byTarget) {
    if (group.length < 2) continue;
    for (const page of group) {
      page.ok = false;
      page.error = `ended on ${target}, like ${group.length - 1} other ${group.length === 2 ? 'page' : 'pages'}`;
    }
  }
}

/** Exported for the unit tests: this decides whether anything may be concluded from a scan. */
export function judge(pages: PageResult[], reasons: string[], minPageSuccess: number): Health {
  const loaded = pages.filter((page) => page.ok).length;
  const failed = pages.length - loaded;
  const all = [...reasons];
  const failures = pages.filter((page) => !page.ok).slice(0, 5).map((page) => `${page.path} (${page.error ?? 'not visited'})`).join(', ');
  if (!pages.length) all.unshift('No page was visited.');
  else if (!loaded) all.unshift(`None of the ${pages.length} planned pages loaded: ${failures}.`);
  else if (loaded / pages.length < minPageSuccess) all.unshift(`Only ${loaded} of ${pages.length} planned pages loaded: ${failures}. At least ${Math.round(minPageSuccess * 100)} % are needed.`);
  return { ok: all.length === 0, pagesPlanned: pages.length, pagesLoaded: loaded, pagesFailed: failed, reasons: all };
}

/** One visitor: a browser context with nothing in it, one tab, and everything it causes written down. */
class Visitor {
  private tab: Page | undefined;
  private pending: Promise<void>[] = [];
  /** What the consent script of the last page said about its place. */
  consentScript: ScriptRecord | undefined;
  /** Buffered per visit, so that what happened on a foreign site can be left out. */
  private noted: Array<{ host: string | null; write: () => void }> = [];

  private constructor(
    private readonly context: BrowserContext,
    private readonly recorder: Recorder,
    private readonly state: ConsentState,
  ) {}

  static async open(browser: Browser, options: object, recorder: Recorder, state: ConsentState, unsent: () => void): Promise<Visitor> {
    const context = await browser.newContext(options);
    const visitor = new Visitor(context, recorder, state);
    // A hit that counts a visit in Google Analytics is recorded as contacted (the request event comes
    // first) and then blocked in the tab (see page()): the scan is not a visitor of the site. Chromium
    // names a request blocked this way "inspector".
    context.on('requestfailed', (request) => {
      if (isMeasurementHit(request.url()) && /BLOCKED_BY_CLIENT|^inspector$/i.test(request.failure()?.errorText ?? '')) unsent();
    });
    await context.exposeBinding(BINDING, ({ frame }, record: WriteRecord | ScriptRecord) => {
      if (record.kind === 'consent-script') {
        if (!frame.parentFrame()) visitor.consentScript = record;
        return;
      }
      visitor.noted.push({ host: record.domain, write: () => recorder.scriptWrite(record) });
    });
    await context.addInitScript(probe, BINDING);
    context.on('request', (request) => {
      const url = request.url();
      visitor.noted.push({ host: hostOf(url), write: () => recorder.request(url, state) });
    });
    context.on('response', (response) => {
      visitor.pending.push(
        response.headersArray().then(
          (headers) => {
            const url = response.url();
            const set = headers.filter((header) => header.name.toLowerCase() === 'set-cookie');
            if (set.length) visitor.noted.push({ host: hostOf(url), write: () => set.forEach((header) => recorder.setCookieHeader(header.value, url)) });
          },
          () => {},
        ),
      );
    });
    return visitor;
  }

  async page(): Promise<Page> {
    if (!this.tab || this.tab.isClosed()) {
      const tab = await this.context.newPage();
      // Chromium's own blocking, not Playwright's routing: routing would switch off the cache, and every
      // page would load all its files again.
      try {
        const cdp = await this.context.newCDPSession(tab);
        await cdp.send('Network.enable');
        await cdp.send('Network.setBlockedURLs', { urls: BLOCKED_HITS });
      } catch {
        // Not Chromium: the hits go through. The scan still works.
      }
      this.tab = tab;
    }
    return this.tab;
  }

  /** After a crash or a page that hangs. The context, and with it the cookies, stays. */
  async newTab(): Promise<void> {
    const old = this.tab;
    this.tab = undefined;
    if (old) await within(old.close(), 5_000, 'Closing the tab').catch(() => {});
  }

  /** Writes down what is stored right now, in the page and in the frames of the same site. */
  async snapshot(path: string, isOurs: (host: string) => boolean): Promise<void> {
    await this.flush();
    const page = await this.page();
    this.recorder.storage(await within(page.evaluate(readStorage), STEP_TIMEOUT, 'Reading the storage'), this.state, path);
    for (const frame of page.frames()) {
      if (frame === page.mainFrame() || !isOurs(hostOf(frame.url()) ?? '')) continue;
      // A frame can disappear while we look at it. Then there is nothing left to read.
      const storage = await within(frame.evaluate(readStorage), STEP_TIMEOUT, 'Reading a frame').catch(() => null);
      if (storage) this.recorder.storage(storage, this.state, path);
    }
    this.recorder.cookies(await this.context.cookies(), this.state, path);
  }

  private async flush(): Promise<void> {
    await within(Promise.all(this.pending.splice(0)), 5_000, 'Reading the response headers').catch(() => {});
    for (const { write } of this.noted.splice(0)) write();
  }

  /**
   * The last visit ended on a foreign site. What our own site did on the way counts, a click
   * cookie for example. What the other site did does not.
   */
  async leave(path: string, isOurs: (host: string) => boolean): Promise<void> {
    await within(Promise.all(this.pending.splice(0)), 5_000, 'Reading the response headers').catch(() => {});
    for (const { host, write } of this.noted.splice(0)) if (host && isOurs(host)) write();
    const ours = [];
    for (const cookie of await this.context.cookies()) {
      const { name, domain, path: cookiePath } = cookie;
      if (isOurs(domain.replace(/^\./, ''))) ours.push(cookie);
      else if (!this.recorder.knows(cookie)) await this.context.clearCookies({ name, domain, path: cookiePath });
    }
    this.recorder.cookies(ours, this.state, path);
  }

  async close(): Promise<void> {
    await this.flush().catch(() => {});
    await within(this.context.close(), 10_000, 'Closing the browser context').catch(() => {});
  }
}
