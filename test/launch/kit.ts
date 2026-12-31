// Shared tools for the launch tests: the site's profile, a visitor in a real browser, and what
// that visitor's browser holds. The launch tests run against the live site after a release, or
// against a local build of it before one (LAUNCH_TARGET). They read, they never change the site.
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { chromium, devices, firefox, webkit, type BrowserContext, type BrowserContextOptions, type BrowserType, type Page } from 'playwright';
import type { Config, Register, RegisterItem, StorageKind } from '../../src/contract.js';
import { CLI, REPO, type CliResult } from '../helpers/kit.js';
import { consentKind, storageOf } from '../helpers/launch-checks.js';

/** The languages the launch tests know the words of. A site can have others. */
export type Lang = 'de' | 'en';

// ---------------------------------------------------------------- the site

/** What the launch of one site has to show. One file per site in test/launch/sites. */
export interface Profile {
  /** The live address, as in the site's keksdose.config.json. */
  site: string;
  /** The site's repository on GitHub, `owner/name`, for the daily check. */
  github: string;
  /**
   * How the site asks. "banner" (the default): the Keksdose dialog asks before anything that needs
   * consent. "none": the register holds nothing that needs consent, so the site loads no consent
   * script and asks nobody; the tests then check that nobody is asked and that nothing is stored
   * beyond what a person confirmed as necessary.
   */
  consent?: 'banner' | 'none';
  /** Null: the site loads no Tag Manager. */
  gtm: { containerId: string; measurementId: string } | null;
  /**
   * The legal pages by language; a page that serves one language, or both on one address, is named
   * once. `text`: the element that holds a legal page's own text, whose language is checked
   * (default "h1"; a site whose heading belongs to its frame names the text below it).
   */
  legal: { privacy: Partial<Record<Lang, string>>; imprint: Partial<Record<Lang, string>>; text?: string };
  /**
   * Where the reference to Keksdose shows on a site without a dialog: the page, the element and the
   * words it starts with. Missing: the reference is the banner's label, or the site has none.
   */
  credit?: { path: string; selector: string; text: string };
  /** Cookies that "accept all" must bring, as register patterns. */
  analyticsCookies: string[];
  /** Vendors the privacy notice must name. */
  noticeNames: string[];
  /** Text the imprint must show. */
  imprintShows: string[];
  /** What the imprint shows when the address is not set. It must never be there. */
  addressMissing: string[];
  /** A regular expression the postal address must match, for example a German postcode. */
  addressPattern: string;
  /** Below this width a menu replaces the navigation: how to open it, and the dialog it is. Null: the site has none. */
  menu: { below: number; open: string; dialog: string } | null;
  /**
   * Requests no test may send, because they cost money or send mail: a host, or a path on the site.
   * They are blocked and counted. The chat is the one exception, once, with LAUNCH_CHAT_QUESTION.
   */
  neverSend: Array<{ what: string; host?: string; path?: string }>;
  /** The chat on the site, for the one question per full run that the site's owner allows. */
  chat: { host: string; input: string; send: string } | null;
  /** The language the site starts in: the banner on a page without another declared language speaks it. */
  language: Lang;
  /** The banner's two answers as a visitor reads them, per language. */
  labels: Record<Lang, { reject: string; accept: string }>;
  /** The widths every page is tested at, in pixels. */
  widths: number[];
  /**
   * Pages that need not link the privacy notice and the imprint, with the reason. Only a decision of
   * the site's owner goes in here, in their words. Empty means: every page links both. The key "404"
   * stands for the page of an address that does not exist (L5).
   */
  withoutLegalLinks: Record<string, string>;
  /**
   * Pages without the banner, with the reason: pages outside the site's layout, such as plain HTML
   * files. Only a decision of the site's owner goes in here. Such a page must still load nothing
   * that needs consent; the tests check that on it in every state.
   */
  withoutBanner: Record<string, string>;
}

const name = process.env.LAUNCH_SITE ?? 'stefanheissenberg.de';
const profileFile = path.join(REPO, 'test/launch/sites', `${name}.json`);
if (!existsSync(profileFile)) throw new Error(`No launch profile for "${name}": ${profileFile} is missing.`);
export const profile: Profile = JSON.parse(readFileSync(profileFile, 'utf8'));
/** Whether the site has the dialog that asks. A value nobody knows stops the run here, before any test is chosen. */
export const asks = (() => {
  try {
    return consentKind(profile.consent) === 'banner';
  } catch (error) {
    throw new Error(`${profileFile}: ${(error as Error).message}`);
  }
})();

/** A local build or another copy to test instead of the live site. Null: the live site itself. */
export const target = process.env.LAUNCH_TARGET ? new URL(process.env.LAUNCH_TARGET).origin : null;
/** Where the browser goes. */
export const origin = target ?? profile.site;
export const isLocal = /^(localhost|127\.0\.0\.1|\[::1\]|.+\.localhost)$/.test(new URL(origin).hostname);
/** The pause before every page. A live site is read slowly. */
export const delayMs = Number(process.env.LAUNCH_DELAY ?? (isLocal ? 0 : 1000));
export const pause = () => (delayMs > 0 ? new Promise((done) => setTimeout(done, delayMs)) : Promise.resolve());

/** The site's repository on this machine: its keksdose.config.json and .keksdose/register.json. */
export function siteRepo(): string {
  const dir = process.env.LAUNCH_REPO;
  if (!dir) throw new Error('LAUNCH_REPO is not set: the folder of the site repository, with keksdose.config.json and .keksdose/register.json.');
  if (!existsSync(path.join(dir, 'keksdose.config.json'))) throw new Error(`${dir} has no keksdose.config.json.`);
  return path.resolve(dir);
}

/**
 * The tests judge the live site by the register and the config in LAUNCH_REPO. Those must be the
 * ones that went live: committed, and equal to the site's `main` (for a local build: to the commit
 * that was built). Returns what differs; empty when they match.
 */
export function repoDiffers(): string[] {
  const repo = siteRepo();
  const git = (...args: string[]) => spawnSync('git', ['-C', repo, ...args], { encoding: 'utf8' });
  const files = ['.keksdose', 'keksdose.config.json'];
  const uncommitted = git('status', '--porcelain', '--', ...files).stdout.trim();
  if (!target) git('fetch', '--quiet', 'origin', 'main');
  const reference = target ? 'HEAD' : 'origin/main';
  const changed = git('diff', '--name-only', reference, '--', ...files).stdout.trim();
  return [...(uncommitted ? [`not committed: ${uncommitted.replace(/\n/g, ', ')}`] : []), ...(changed ? [`different from ${reference}: ${changed.replace(/\n/g, ', ')}`] : [])];
}

/** The site's own config, as committed. */
export function siteConfig(): Config {
  return JSON.parse(readFileSync(path.join(siteRepo(), 'keksdose.config.json'), 'utf8')) as Config;
}

export function register(): Register {
  return JSON.parse(readFileSync(path.join(siteRepo(), '.keksdose/register.json'), 'utf8')) as Register;
}

/** Register entries that count: everything a person has not retired. */
export const liveEntries = (reg: Register): RegisterItem[] => reg.items.filter((item) => item.status !== 'retired');

const escape = (text: string) => text.replace(/[.+?^${}()|[\]\\]/g, '\\$&');
export const matches = (pattern: string, name: string) => new RegExp(`^${pattern.split('*').map(escape).join('.*')}$`).test(name);

export const paths = (urls: Partial<Record<Lang, string>>) => [...new Set(Object.values(urls))];
export const withoutSlash = (pathname: string) => (pathname.length > 1 ? pathname.replace(/\/$/, '') : pathname);

// ---------------------------------------------------------------- keksdose run, in a copy of the site's data folder

export interface RunResult extends CliResult {
  dir: string;
}

/**
 * `keksdose run` with the site's config and register, but writing into a folder of its own, so that
 * the site's repository stays as it is. With LAUNCH_TARGET the copy is scanned instead.
 */
export function keksdoseRun(): RunResult {
  const repo = siteRepo();
  const config = JSON.parse(readFileSync(path.join(repo, 'keksdose.config.json'), 'utf8')) as Config;
  const dir = path.join(REPO, '.tmp/launch', name);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const data = path.resolve(repo, config.dir ?? '.keksdose');
  cpSync(data, path.join(dir, 'data'), { recursive: true, filter: (file) => !/observation\.json$|findings\.json$|report\.md$/.test(file) });
  const copy: Config = {
    ...config,
    dir: 'data',
    ...(config.knowledge ? { knowledge: config.knowledge.map((file) => path.resolve(repo, file)) } : {}),
    ...(config.gtm?.export ? { gtm: { ...config.gtm, export: path.resolve(repo, config.gtm.export) } } : {}),
  };
  writeFileSync(path.join(dir, 'keksdose.config.json'), JSON.stringify(copy, null, 2));
  const args = ['run', '--config', 'keksdose.config.json', '--max-pages', '500', '--delay', String(delayMs), ...(target ? ['--target', target] : [])];
  const r = spawnSync(process.execPath, [CLI, ...args], { cwd: dir, encoding: 'utf8', timeout: 45 * 60_000, maxBuffer: 64 * 1024 * 1024, env: { ...process.env, NO_COLOR: '1' } });
  return { code: r.status ?? -1, stdout: r.stdout ?? '', stderr: r.stderr ?? '', dir: path.join(dir, 'data') };
}

// ---------------------------------------------------------------- a visitor

export interface Setup {
  name: string;
  type: BrowserType;
  options: BrowserContextOptions;
}

/** Three visitors: a desktop Chrome, an iPhone's Safari, a desktop Firefox. */
export const SETUPS: Setup[] = [
  { name: 'Chromium, desktop', type: chromium, options: { viewport: { width: 1280, height: 800 } } },
  { name: 'WebKit, iPhone', type: webkit, options: { ...devices['iPhone 13'] } },
  { name: 'Firefox, desktop', type: firefox, options: { viewport: { width: 1280, height: 800 } } },
];

/** Chromium at one of the profile's widths: a phone below 860 pixels, a desktop above. */
export const atWidth = (width: number): Setup => ({
  name: `Chromium, ${width} px`,
  type: chromium,
  options: width < 860 ? { viewport: { width, height: 844 }, isMobile: true, hasTouch: true } : { viewport: { width, height: 800 } },
});

/** Requests that were blocked because no test may send them. Checked at the end of a run (G1). */
export const forbidden: string[] = [];
/** Questions that reached the chat. At most one per run, and only with LAUNCH_CHAT_QUESTION. */
export const chatQuestions: string[] = [];

const neverSend = (url: URL) =>
  profile.neverSend.find((rule) => (rule.host ? url.hostname === rule.host : true) && (rule.path ? url.pathname.startsWith(rule.path) && url.origin === new URL(origin).origin : true));

/** A measurement hit to Google Analytics. It is blocked: a test is no visit. */
const isMeasurement = (url: URL) =>
  (url.hostname.endsWith('google-analytics.com') || url.hostname === 'analytics.google.com' || url.hostname.endsWith('doubleclick.net')) && /collect/.test(url.pathname);

export interface Visitor {
  page: Page;
  context: BrowserContext;
  /** Every request, in order. */
  requests: URL[];
  /** Where in `requests` each new document of the tab was asked for: a load or a reload. */
  documents: number[];
  /** Measurement hits that were blocked. */
  blocked: URL[];
  errors: string[];
  close(): Promise<void>;
}

export async function visitor(setup: Setup, { allowChat = false }: { allowChat?: boolean } = {}): Promise<Visitor> {
  const browser = await setup.type.launch();
  const context = await browser.newContext({ locale: 'de-DE', ...setup.options });
  const requests: URL[] = [];
  const documents: number[] = [];
  const blocked: URL[] = [];
  await context.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (route.request().isNavigationRequest() && !route.request().frame().parentFrame()) documents.push(requests.length);
    requests.push(url);
    const rule = neverSend(url);
    if (rule) {
      const method = route.request().method();
      const isChat = profile.chat && url.hostname === profile.chat.host;
      // The one question Stefan allows: its preflight and the question itself, nothing more.
      if (isChat && allowChat && method === 'OPTIONS') return route.continue();
      if (isChat && allowChat && method === 'POST' && chatQuestions.length === 0) {
        chatQuestions.push(`${method} ${url.href}`);
        return route.continue();
      }
      forbidden.push(`${rule.what}: ${method} ${url.href}`);
      return route.abort();
    }
    if (isMeasurement(url)) {
      blocked.push(url);
      return route.abort();
    }
    return route.continue();
  });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  return { page, context, requests, documents, blocked, errors, close: () => browser.close() };
}

/** Opens a page of the site, slowly, and waits until it has settled. */
export async function open(v: Visitor, pathname: string): Promise<number | null> {
  await pause();
  const response = await v.page.goto(origin + pathname, { waitUntil: 'domcontentloaded', timeout: 60_000 });
  await settle(v.page);
  return response?.status() ?? null;
}

export async function settle(page: Page): Promise<void> {
  await page.waitForLoadState('load', { timeout: 30_000 }).catch(() => {});
  await page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => {});
  await page.waitForTimeout(1500);
}

export const part = (name: string) => `[data-keksdose="${name}"]`;

/**
 * The links of the page itself, as full addresses. Not the banner's: it sits in a shadow root and
 * links the privacy notice and the imprint on every page, so counting its links would prove nothing
 * about the site's own footer. Playwright's locators reach into shadow roots; querySelectorAll does not.
 */
export function pageLinks(page: Page): Promise<string[]> {
  return page.evaluate(() => [...document.querySelectorAll('a[href]')].map((a) => (a as HTMLAnchorElement).href));
}

const bare = (host: string) => host.replace(/^www\./, '');
/** Whether one of the links leads to one of these paths on this site (or on the live site, from a copy). */
export function linksTo(links: string[], pathnames: string[]): boolean {
  const hosts = new Set([bare(new URL(origin).host), bare(new URL(profile.site).host)]);
  return links.some((link) => {
    const url = new URL(link);
    return hosts.has(bare(url.host)) && pathnames.includes(withoutSlash(url.pathname));
  });
}

export const tagManagerRequests = (v: Visitor, from = 0) => v.requests.slice(from).filter((url) => url.hostname === 'www.googletagmanager.com');

/** Consent Mode as the page told Google: every `gtag('consent', …)` in order. */
export function consentCalls(page: Page): Promise<Array<{ type: string; analytics?: string; ads?: string }>> {
  return page.evaluate(() =>
    ((window as unknown as { dataLayer?: unknown[] }).dataLayer ?? [])
      .filter((entry): entry is ArrayLike<unknown> => !!entry && typeof entry === 'object' && (entry as ArrayLike<unknown>)[0] === 'consent')
      .map((entry) => {
        const values = (entry[2] ?? {}) as Record<string, string>;
        return { type: String(entry[1]), analytics: values.analytics_storage, ads: values.ad_storage };
      }),
  );
}

export function recordedChoice(page: Page): Promise<{ decided?: boolean; analytics?: boolean } | null> {
  return page.evaluate(() => (window as unknown as { keksdose?: { getConsent(): { decided?: boolean; analytics?: boolean } } }).keksdose?.getConsent() ?? null);
}

/** Whether the banner keeps everything else on the page out of reach right now. */
export function bannerLocks(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    try {
      return !!document.querySelector('keksdose-consent')?.shadowRoot?.querySelector('[data-keksdose="banner"]:modal');
    } catch {
      return false;
    }
  });
}

export interface Held {
  kind: StorageKind;
  name: string;
  domain: string;
}

/**
 * What the browser holds: cookies of every site, and this page's local and session storage, its
 * databases and its caches. Throws when the page could not list one of them: an empty list from a
 * page that cannot look would pass every test that expects nothing.
 */
export async function held(v: Visitor): Promise<Held[]> {
  const host = new URL(v.page.url()).hostname;
  const cookies = (await v.context.cookies()).map((cookie) => ({ kind: 'cookie' as const, name: cookie.name, domain: cookie.domain.replace(/^\./, '') }));
  const storage = await storageOf(v.page);
  return [
    ...cookies,
    ...(['localStorage', 'sessionStorage', 'indexedDB', 'cacheStorage'] as const).flatMap((kind) => storage[kind].map((name) => ({ kind, name, domain: host }))),
  ];
}

/** Everything held that no confirmed, necessary register entry covers. That needs consent, or nobody knows what it is. */
export function needsConsent(items: Held[], reg: Register): Held[] {
  const necessary = liveEntries(reg).filter((entry) => entry.category === 'necessary' && entry.status === 'confirmed');
  return items.filter((item) => !necessary.some((entry) => entry.kind === item.kind && matches(entry.pattern, item.name)));
}

export const describeHeld = (items: Held[]) => items.map((item) => `${item.kind} ${item.name} (${item.domain})`).join(', ') || 'nothing';
