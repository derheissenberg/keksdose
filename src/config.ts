import path from 'node:path';
import type { Config, ConsentState, Credit, Journey, Lang, LegalPage, LocalUrl } from './contract.js';
import { UsageError } from './errors.js';
import { DataFolder, readJson } from './files.js';
import { BUILT_IN, isLanguage, readWords, type Words } from './languages.js';

/** The config with its defaults filled in and its paths made absolute. */
export interface Settings {
  /** Origin of the site, without a trailing slash. */
  site: string;
  /**
   * Origin that is visited instead of `site`, without a trailing slash: a local build or a preview,
   * from `--target`. Null when the site itself is scanned.
   */
  target: string | null;
  data: DataFolder;
  languages: Lang[];
  /** The texts of every language, those from the site's own files included. */
  words: Words;
  crawl: { sitemap: boolean; follow: boolean; maxPages: number; delayMs: number; extraUrls: string[]; exclude: string[] };
  journeys: Journey[];
  consent: NonNullable<Config['consent']>;
  states: ConsentState[] | null;
  knowledge: string[];
  gtm: NonNullable<Config['gtm']>;
  noticeUrl: LocalUrl | null;
  /** "Powered by Keksdose 🍪" below the cookie table. Null: no line. */
  noticeCredit: Credit | null;
  goneAfter: number;
  minPageSuccess: number;
}

/** Every address behind a setting that can hold one per language. */
export const localUrls = (value: LocalUrl | null | undefined): Array<{ lang: Lang | null; url: string }> =>
  !value ? [] : typeof value === 'string' ? [{ lang: null, url: value }] : (Object.entries(value) as Array<[Lang, string]>).map(([lang, url]) => ({ lang, url }));

/** The pages a visitor must always be able to read, in every language. */
export const legalUrls = (settings: Pick<Settings, 'noticeUrl' | 'consent'>): Array<Pick<LegalPage, 'what' | 'lang' | 'url'>> => [
  ...localUrls(settings.noticeUrl).map((page) => ({ what: 'privacy' as const, ...page })),
  ...localUrls(settings.consent.imprintUrl).map((page) => ({ what: 'imprint' as const, ...page })),
];

const isLocalUrl = (value: unknown, languages: Lang[]): boolean =>
  (typeof value === 'string' && value !== '') ||
  (!!value && typeof value === 'object' && Object.keys(value).length > 0 && Object.entries(value).every(([lang, url]) => (BUILT_IN.has(lang) || languages.includes(lang)) && typeof url === 'string' && url !== ''));

const STATES = ['fresh', 'reject-all', 'accept-all', 'only:functional', 'only:analytics', 'only:marketing'];

export function loadSettings(file: string): Settings {
  const absolute = path.resolve(file);
  return settingsFrom(readJson<Config>(absolute, 'Config'), path.dirname(absolute));
}

export function settingsFrom(config: Config, base: string): Settings {
  const wrong = (text: string) => new UsageError(`Config: ${text}`);

  let site: URL;
  try {
    site = new URL(config.site);
  } catch {
    throw wrong('"site" has to be a full address, for example "https://example.com".');
  }
  if (!/^https?:$/.test(site.protocol)) throw wrong('"site" has to start with http:// or https://.');

  if (site.pathname !== '/' || site.search) {
    throw wrong(`"site" is the address of the whole site, without a path: "${site.origin}". Name single pages in "crawl.extraUrls".`);
  }

  const languages = config.languages ?? ['de', 'en'];
  if (!Array.isArray(languages) || !languages.length || !languages.every(isLanguage)) throw wrong('"languages" is a list of language codes, for example ["de", "en", "fr"].');

  const consent = config.consent ?? { adapter: 'none' };
  if (!['none', 'keksdose', 'selectors'].includes(consent.adapter)) throw wrong('"consent.adapter" is one of "none", "keksdose" and "selectors".');
  if (consent.mode && !['after-consent', 'advanced'].includes(consent.mode)) throw wrong('"consent.mode" is "after-consent" or "advanced".');
  if (consent.layout && !['dialog', 'bar'].includes(consent.layout)) throw wrong('"consent.layout" is "dialog" or "bar".');
  /**
   * The label is the site's choice, in the banner and below the cookie table: off, text, or a link to a
   * full https address. The address is kept as a browser reads it, not as it was typed: what a browser
   * forgives (blanks around it, a missing "//", a backslash, a line break) would otherwise go into a
   * Markdown link and a config file as it stands. A bare origin gets its slash that way.
   */
  const creditOf = (credit: unknown, key: string): Credit | null => {
    if (credit === undefined || credit === false) return null;
    if (credit === true) return true;
    let url: URL | null = null;
    try {
      const address = typeof credit === 'object' && credit ? (credit as { url?: unknown }).url : null;
      url = typeof address === 'string' ? new URL(address) : null;
    } catch {
      url = null;
    }
    if (!url || url.protocol !== 'https:') throw wrong(`"${key}" is true for the label "Powered by Keksdose" as text, or { "url": "https://…" } for a link.`);
    return { url: url.href };
  };
  const consentCredit = creditOf(consent.credit, 'consent.credit');
  const noticeCredit = creditOf(config.notice?.credit, 'notice.credit');
  if (consent.imprintUrl !== undefined && !isLocalUrl(consent.imprintUrl, languages)) throw wrong('"consent.imprintUrl" is one path, for example "/imprint", or one per language: { "de": "/impressum", "en": "/imprint" }.');
  if (config.notice?.url !== undefined && !isLocalUrl(config.notice.url, languages)) throw wrong('"notice.url" is one path, for example "/privacy", or one per language: { "de": "/datenschutz", "en": "/privacy" }.');
  if (consent.openPages && !(Array.isArray(consent.openPages) && consent.openPages.every((page) => typeof page === 'string'))) throw wrong('"consent.openPages" is a list of paths, for example ["/en/privacy"].');
  if (consent.settingsLink !== undefined && (typeof consent.settingsLink !== 'string' || !consent.settingsLink.trim())) throw wrong('"consent.settingsLink" is a selector, for example "#cookie-settings".');
  if (consent.inform !== undefined && typeof consent.inform !== 'boolean') throw wrong('"consent.inform" is true or false.');
  if (consent.inform && consent.adapter !== 'keksdose') throw wrong('"consent.inform" is shown by the Keksdose script, so it needs "consent.adapter": "keksdose".');
  if (consent.adapter === 'selectors' && !consent.selectors?.acceptAll && !consent.selectors?.rejectAll) {
    throw wrong('the "selectors" adapter needs "consent.selectors.acceptAll", "consent.selectors.rejectAll" or both.');
  }

  const states = config.states ?? null;
  if (states) {
    const unknown = states.find((state) => !STATES.includes(state));
    if (unknown || !states.length) throw wrong(`"states" can hold ${STATES.join(', ')}.`);
    if (consent.adapter === 'none' && states.some((state) => state !== 'fresh')) throw wrong('without a consent adapter only the state "fresh" can be scanned.');
    if (consent.adapter === 'selectors') {
      for (const state of states) {
        const possible = state === 'fresh' || (state === 'accept-all' && consent.selectors?.acceptAll) || (state === 'reject-all' && consent.selectors?.rejectAll);
        if (!possible) throw wrong(`the state "${state}" needs a selector that the config does not name.`);
      }
    }
  }

  const maxPages = config.crawl?.maxPages ?? 50;
  if (!(maxPages >= 1)) throw wrong('"crawl.maxPages" has to be 1 or more.');
  const delayMs = config.crawl?.delayMs ?? 0;
  if (!(delayMs >= 0)) throw wrong('"crawl.delayMs" is a pause in milliseconds, 0 or more.');
  const goneAfter = config.goneAfter ?? 3;
  if (!(goneAfter >= 1)) throw wrong('"goneAfter" has to be 1 or more.');
  const minPageSuccess = config.health?.minPageSuccess ?? 0.9;
  if (!(minPageSuccess > 0 && minPageSuccess <= 1)) throw wrong('"health.minPageSuccess" is a share between 0 and 1, for example 0.9.');

  for (const journey of config.journeys ?? []) {
    if (!journey.name || !journey.url || !Array.isArray(journey.steps)) throw wrong('every journey needs a "name", a "url" and "steps".');
  }

  const data = new DataFolder(path.resolve(base, config.dir ?? '.keksdose'));
  const own = languages.filter((lang) => !BUILT_IN.has(lang)).map((lang) => [lang, readWords(lang, data.has(`language.${lang}.json`) ? data.read(`language.${lang}.json`, '') : null, consent.texts?.[lang])] as const);

  return {
    site: site.origin,
    target: null,
    data,
    languages: [...new Set(languages)],
    words: new Map([...BUILT_IN, ...own]),
    crawl: {
      sitemap: config.crawl?.sitemap ?? true,
      follow: config.crawl?.follow ?? true,
      maxPages,
      delayMs,
      extraUrls: config.crawl?.extraUrls ?? [],
      exclude: config.crawl?.exclude ?? [],
    },
    journeys: config.journeys ?? [],
    // Only an address is rewritten. Without one the object stays what the config said, key for key.
    consent: consentCredit && consentCredit !== true ? { ...consent, credit: consentCredit } : consent,
    states,
    knowledge: (config.knowledge ?? []).map((file) => path.resolve(base, file)),
    gtm: { ...config.gtm, ...(config.gtm?.export ? { export: path.resolve(base, config.gtm.export) } : {}) },
    noticeUrl: config.notice?.url ?? null,
    noticeCredit,
    goneAfter,
    minPageSuccess,
  };
}

/** The settings for a scan of another address than the site: `--target http://localhost:3000`. */
export function withTarget(settings: Settings, value: string): Settings {
  let target: URL;
  try {
    target = new URL(value);
  } catch {
    throw new UsageError(`--target has to be a full address, for example "http://localhost:3000".`);
  }
  if (!/^https?:$/.test(target.protocol)) throw new UsageError('--target has to start with http:// or https://.');
  if (target.pathname !== '/' || target.search) throw new UsageError(`--target is the address of the whole copy, without a path: "${target.origin}".`);
  return { ...settings, target: target.origin === settings.site ? null : target.origin };
}

/**
 * One run that visits more pages, or fewer, or goes slower than the config says:
 * `--max-pages 500 --delay 1000`. The config itself stays as it is.
 */
export function withCrawl(settings: Settings, values: { maxPages?: string; delay?: string }): Settings {
  const count = (value: string, option: string, least: number, example: string): number => {
    const number = /^\d+$/.test(value.trim()) ? Number(value) : NaN;
    if (!(number >= least)) throw new UsageError(`${option} takes a whole number${least ? ` of ${least} or more` : ''}, for example "${option} ${example}".`);
    return number;
  };
  return {
    ...settings,
    crawl: {
      ...settings.crawl,
      ...(values.maxPages !== undefined ? { maxPages: count(values.maxPages, '--max-pages', 1, '500') } : {}),
      ...(values.delay !== undefined ? { delayMs: count(values.delay, '--delay', 0, '1000') } : {}),
    },
  };
}
