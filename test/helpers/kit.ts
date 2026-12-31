// Shared tools for the acceptance tests: run the built CLI as a black box, give every
// test its own working folder, flip the fixture server's switches, read the ground truth.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, firefox, webkit, type Browser } from 'playwright';
import type { Category, Config, ConsentState, ItemId, Register, StorageKind } from '../../src/contract.js';

export const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const PORT = Number(process.env.KEKSDOSE_FIXTURE_PORT ?? 4810);
export const CONTROL = `http://127.0.0.1:${PORT}/__fixture`;
export const CLI = path.join(REPO, 'dist/cli.js');
export const CONSENT_BUNDLE = path.join(REPO, 'dist/consent/keksdose-consent.js');
export const FIXTURES = path.join(REPO, 'fixtures');

export type Site = 'leaky' | 'gated' | 'empty' | 'broken';
export const origin = (site: Site) => `http://${site}.localhost:${PORT}`;
/** The gated shop under a second name, like a local build or a preview of it. */
export const COPY = `http://copy.localhost:${PORT}`;

// ---------------------------------------------------------------- browser

/** The browser the banner's tests run in: `KEKSDOSE_BROWSER=firefox` or `webkit`. Default Chromium. */
export const BROWSER = (process.env.KEKSDOSE_BROWSER ?? 'chromium') as 'chromium' | 'firefox' | 'webkit';
if (!['chromium', 'firefox', 'webkit'].includes(BROWSER)) throw new Error(`KEKSDOSE_BROWSER is chromium, firefox or webkit, not "${BROWSER}".`);

/**
 * WebKit on macOS cannot resolve `*.localhost` names. It is sent through the fixture server, which
 * answers a proxy request like any other, because it reads the host from the request.
 */
export const launchBrowser = (): Promise<Browser> =>
  ({ chromium, firefox, webkit })[BROWSER].launch(BROWSER === 'webkit' ? { proxy: { server: `http://127.0.0.1:${PORT}` } } : {});

// ---------------------------------------------------------------- CLI

export interface CliResult {
  code: number;
  stdout: string;
  stderr: string;
}

export function cli(args: string[], cwd: string): CliResult {
  if (!existsSync(CLI)) throw new Error('dist/cli.js is missing. Run "npm run build" first.');
  const r = spawnSync(process.execPath, [CLI, ...args], {
    cwd,
    encoding: 'utf8',
    timeout: 600_000,
    maxBuffer: 64 * 1024 * 1024,
    env: { ...process.env, NO_COLOR: '1' },
  });
  return { code: r.status ?? -1, stdout: r.stdout ?? '', stderr: r.stderr ?? '' };
}

/** Fails with the command's own output when the exit code is not the expected one. */
export function must(r: CliResult, code = 0): CliResult {
  if (r.code !== code) {
    throw new Error(`expected exit code ${code}, got ${r.code}\n--- stdout\n${r.stdout}\n--- stderr\n${r.stderr}`);
  }
  return r;
}

// ---------------------------------------------------------------- working folders

export function baseConfig(site: Site): Config {
  const shop = site === 'leaky' || site === 'gated';
  return {
    site: origin(site),
    dir: '.keksdose',
    languages: ['de', 'en'],
    crawl: { sitemap: true, follow: true, maxPages: 20 },
    journeys: shop ? [{ name: 'add-to-cart', url: '/', steps: [{ click: '#add-to-cart' }] }] : [],
    consent: { adapter: site === 'gated' ? 'keksdose' : 'none' },
    knowledge: [path.join(FIXTURES, 'kb/fixture-kb.json')],
    notice: shop ? { url: '/privacy' } : {},
    goneAfter: 3,
  };
}

export interface Workdir {
  dir: string;
  /** The data folder, `<dir>/.keksdose`. */
  data: string;
  /** Runs `keksdose <args> --config keksdose.config.json` in the working folder. */
  run(...args: string[]): CliResult;
  has(file: string): boolean;
  text(file: string): string;
  read<T = any>(file: string): T;
  write(file: string, value: unknown): void;
}

/** A clean folder under `.tmp/accept/<name>` with a config for one fixture site. */
export function workdir(name: string, site: Site, overrides: Partial<Config> = {}): Workdir {
  const dir = path.join(REPO, '.tmp/accept', name);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, 'keksdose.config.json'), JSON.stringify({ ...baseConfig(site), ...overrides }, null, 2));
  const data = path.join(dir, '.keksdose');
  return {
    dir,
    data,
    run: (...args) => cli([...args, '--config', 'keksdose.config.json'], dir),
    has: (file) => existsSync(path.join(data, file)),
    text: (file) => readFileSync(path.join(data, file), 'utf8'),
    read: (file) => JSON.parse(readFileSync(path.join(data, file), 'utf8')),
    write: (file, value) => writeFileSync(path.join(data, file), JSON.stringify(value, null, 2)),
  };
}

// ---------------------------------------------------------------- fixture switches

async function control(pathAndQuery: string): Promise<any> {
  // A connection of its own for every call. cli() blocks this process for seconds, the server
  // closes idle connections after five, and a reused one then fails with ECONNRESET.
  const response = await fetch(`${CONTROL}${pathAndQuery}`, { headers: { connection: 'close' } });
  if (!response.ok) throw new Error(`fixture control ${pathAndQuery} answered ${response.status}`);
  return response.json();
}

export const fixture = {
  reset: () => control('/reset'),
  /**
   * drop: names the site stops storing · extra: the shop starts storing `fx_new` ·
   * down: every page answers 500 · lang: "short" cuts fx_lang to one day ·
   * version: the consent config's version on the gated site ·
   * layout: how the gated site's banner shows; without it the script's default decides ·
   * moved: the gated site's /privacy sends visitors to /legal/privacy, which its banner does not set free ·
   * missing: paths of the gated site that answer 404, with its own page and the banner ·
   * script: the version the gated site's consent script says it is; "none" for one that says nothing ·
   * plant: a cookie of this name that the shop stores on every page without asking anybody; empty for none ·
   * says: a sentence that stands on the privacy page as well; empty for none ·
   * note: the gated shop asks nothing and says so, its consent script with `defer` · place: where that script stands ·
   * unlinked: no link to the cookie settings.
   */
  set(site: Site, flags: { drop?: string[]; extra?: boolean; down?: boolean; lang?: 'short' | 'long'; version?: string; layout?: 'dialog' | 'bar'; moved?: boolean; missing?: string[]; script?: string; plant?: string; says?: string; note?: boolean; place?: 'defer' | 'behind'; unlinked?: boolean }) {
    const q = new URLSearchParams({ site });
    if (flags.drop) q.set('drop', flags.drop.join(','));
    if (flags.extra !== undefined) q.set('extra', flags.extra ? '1' : '0');
    if (flags.down !== undefined) q.set('down', flags.down ? '1' : '0');
    if (flags.lang) q.set('lang', flags.lang);
    if (flags.version !== undefined) q.set('version', flags.version);
    if (flags.layout) q.set('layout', flags.layout);
    if (flags.moved !== undefined) q.set('moved', flags.moved ? '1' : '0');
    if (flags.missing) q.set('missing', flags.missing.join(','));
    if (flags.script) q.set('script', flags.script);
    if (flags.note !== undefined) q.set('note', flags.note ? '1' : '0');
    if (flags.place) q.set('place', flags.place);
    if (flags.unlinked !== undefined) q.set('unlinked', flags.unlinked ? '1' : '0');
    if (flags.says !== undefined) q.set('says', flags.says);
    if (flags.plant !== undefined) q.set('plant', flags.plant);
    return control(`/set?${q}`);
  },
  /** Requests the third-party hosts have received: `{ host, path, site }[]`. */
  hits: (clear = false): Promise<Array<{ host: string; path: string; site: string }>> => control(`/hits${clear ? '?clear=1' : ''}`),
};

// ---------------------------------------------------------------- ground truth

export interface ExpectedItem {
  kind: StorageKind;
  name: string;
  pattern: string;
  domain: string;
  party: 'first' | 'third';
  category: Category;
  vendor: string | null;
  httpOnly?: boolean;
  secure?: boolean;
  sameSite?: string;
  session?: boolean;
  lifetimeDays?: number | null;
  setBy?: { via: string; host: string };
  journey?: string;
}

const truth = JSON.parse(readFileSync(path.join(FIXTURES, 'site/expected.json'), 'utf8'));

export const idOf = (item: { kind: string; pattern: string; domain: string }): ItemId => `${item.kind}:${item.pattern}@${item.domain}`;

/** One expected item, with `{site}` filled in. */
export function expectedItem(site: Site, key: string): ExpectedItem {
  const raw = truth.items[key];
  if (!raw) throw new Error(`expected.json has no item "${key}"`);
  return JSON.parse(JSON.stringify(raw).replaceAll('{site}', site));
}

/** What the fixture stores on a site in one consent state. */
export function expectedItems(site: Site, state: ConsentState): ExpectedItem[] {
  const entry = truth.sites[site]?.states?.[state];
  if (!entry) throw new Error(`expected.json has no state "${state}" for site "${site}"`);
  return (entry.items as string[]).map((key) => expectedItem(site, key));
}

export const expectedIds = (site: Site, state: ConsentState): ItemId[] => expectedItems(site, state).map(idOf).sort();
export const expectedThirdPartyHosts = (site: Site, state: ConsentState): string[] => [...(truth.sites[site].states[state].thirdPartyHosts as string[])].sort();
export const expectedPages = (site: Site): Record<string, 'sitemap' | 'crawl'> => truth.sites[site].pages;
export const expectedStates = (site: Site): ConsentState[] => Object.keys(truth.sites[site].states) as ConsentState[];

/** The category the tool may write by itself: what the cookie data calls necessary waits for a person (2026-12-31). */
export const proposedCategory = (item: { category: Category }): Category => (item.category === 'necessary' ? 'unclassified' : item.category);

/**
 * What the review of a first register does: a person says yes to every suggestion, "necessary" included, and
 * writes the German purpose where the cookie data has only an English one (a finding since 2026-12-31).
 */
export function confirmAll(w: Workdir): Register {
  const register = w.read<Register>('register.json');
  for (const item of register.items) {
    if (item.category === 'unclassified' && item.classification.suggested) item.category = item.classification.suggested;
    if (item.purpose.en) item.purpose.de ??= `Übersetzt: ${item.purpose.en}`;
    item.status = 'confirmed';
  }
  w.write('register.json', register);
  return register;
}

/** Every expected item of a site across all its states, once. */
export function expectedRegister(site: Site): ExpectedItem[] {
  const seen = new Map<ItemId, ExpectedItem>();
  for (const state of expectedStates(site)) for (const item of expectedItems(site, state)) seen.set(idOf(item), item);
  return [...seen.values()];
}

/** Ids of the observed items that were present in one state. */
export function idsInState(items: Array<{ id: ItemId; states: ConsentState[] }>, state: ConsentState): ItemId[] {
  return items.filter((item) => item.states.includes(state)).map((item) => item.id).sort();
}
