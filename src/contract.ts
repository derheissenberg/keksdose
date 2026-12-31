/**
 * The data contract of Keksdose.
 *
 * Every file the tool writes and every option it reads is described here, and the
 * acceptance tests in test/acceptance read exactly these shapes. Add fields when you
 * need them. Do not rename or remove what is here without saying why in the pull
 * request. docs/contracts.md explains the same contract in prose, with the
 * commands and the browser side.
 */

// ---------------------------------------------------------------- vocabulary

export type Category = 'necessary' | 'functional' | 'analytics' | 'marketing' | 'unclassified';
/** The categories a visitor can grant or refuse. */
export type ConsentCategory = 'functional' | 'analytics' | 'marketing';
/** `fresh` = first visit, nothing clicked. `only:x` = exactly one category granted. */
export type ConsentState = 'fresh' | 'reject-all' | 'accept-all' | `only:${ConsentCategory}`;
export type StorageKind = 'cookie' | 'localStorage' | 'sessionStorage' | 'indexedDB' | 'cacheStorage';
export type Party = 'first' | 'third';
/** A language code as pages write it: `de`, `en`, `fr`, `pt-BR`. German and English come with the package, others with a file of the site. */
export type Lang = string;

/** One address for every language, or one per language: `{ "de": "/impressum", "en": "/imprint" }`. */
export type LocalUrl = string | Partial<Record<Lang, string>>;

/** Google Consent Mode v2 consent types. */
export type ConsentType =
  | 'ad_storage'
  | 'ad_user_data'
  | 'ad_personalization'
  | 'analytics_storage'
  | 'functionality_storage'
  | 'personalization_storage'
  | 'security_storage';

/** Which consent types a category stands for. `unclassified` has none: it is never granted. */
export const CONSENT_TYPES: Record<Category, ConsentType[]> = {
  necessary: ['security_storage'],
  functional: ['functionality_storage', 'personalization_storage'],
  analytics: ['analytics_storage'],
  marketing: ['ad_storage', 'ad_user_data', 'ad_personalization'],
  unclassified: [],
};

/** Process exit codes of every command. */
export const EXIT = {
  /** Done, nothing to report. */
  ok: 0,
  /** Done, and there are findings a person should look at. */
  findings: 1,
  /** Wrong usage or a missing precondition, for example `diff` before `init`. */
  usage: 2,
  /** The scan was not healthy. Nothing may be concluded from it and no state is changed. */
  unhealthy: 3,
  notImplemented: 64,
} as const;

/**
 * The identity of a stored item: `<kind>:<pattern>@<domain>`,
 * for example `cookie:_ga_*@example.com` or `localStorage:theme@example.com`.
 * `domain` is the cookie domain without a leading dot, or the host of the origin for
 * the other storage kinds. No port.
 */
export type ItemId = string;

// ---------------------------------------------------------------- config (human-written)

/** `keksdose.config.json`, in the site's repo. Paths are relative to this file. */
export interface Config {
  /** Origin to scan, for example `https://stefanheissenberg.de`. */
  site: string;
  /** Data folder. Default `.keksdose`. */
  dir?: string;
  /** Languages of the site, for the notice and the banner. Default `["de", "en"]`. Any other one needs `<dir>/language.<code>.json`. */
  languages?: Lang[];
  crawl?: {
    /** Read `/sitemap.xml` (through the browser, not through Node's own network stack). Default true. */
    sitemap?: boolean;
    /** Follow same-origin links. Default true. */
    follow?: boolean;
    /** Default 50. `--max-pages` changes it for one run. */
    maxPages?: number;
    /**
     * Pause before each page, in milliseconds, so that a live site is read slowly. Default 0.
     * `--delay` changes it for one run.
     */
    delayMs?: number;
    /** Extra paths or URLs to visit. */
    extraUrls?: string[];
    /** Path prefixes to skip. */
    exclude?: string[];
  };
  /** Scripted interactions, run once per consent state. */
  journeys?: Journey[];
  consent?: {
    /**
     * `none`: the site has no consent dialog, only `fresh` is scanned.
     * `keksdose`: the site runs the Keksdose consent script; the scanner clicks the real
     * buttons through their `data-keksdose` attributes.
     * `selectors`: another banner; the scanner clicks the configured selectors.
     */
    adapter: 'none' | 'keksdose' | 'selectors';
    selectors?: { acceptAll?: string; rejectAll?: string };
    /** Goes into the generated consent config. Default `after-consent`. */
    mode?: 'after-consent' | 'advanced';
    /** Text overrides for the banner, per language. The keys are in docs/contracts.md. */
    texts?: ConsentConfig['texts'];
    /** The label "Powered by Keksdose 🍪" in the dialog. Default off; `true` as text; `{ "url": "https://…" }` with a link. */
    credit?: boolean | { url: string };
    /**
     * How the first layer shows. `dialog`: in the middle of the screen, the page behind it is
     * dimmed and locked until there is a choice. `bar`: at the lower edge, the page stays usable.
     * Not set: the dialog when the config names both the privacy notice (`notice.url`) and the
     * imprint, otherwise the bar. On the privacy notice, the imprint and `openPages` it is
     * always the bar.
     */
    layout?: 'dialog' | 'bar';
    /** The imprint, as a path or an address, or one per language. The banner links it and never locks it. */
    imprintUrl?: LocalUrl;
    /** More pages the banner never locks, as paths. `/terms/*` covers everything below. */
    openPages?: string[];
    /**
     * For a site that asks nothing: a card says once what is stored and why, with one button that
     * closes it. No question and no answer. Default false. Without effect as soon as an entry
     * needs consent: then the banner asks.
     */
    inform?: boolean;
    /** The element that opens the cookie settings, as a selector. Default `[data-keksdose-open]`. Only for a site that opens them in a way of its own. */
    settingsLink?: string;
  };
  /** States to scan. Default: `fresh` without a dialog; with one: fresh, reject-all, accept-all and one `only:` state per category the dialog offers. */
  states?: ConsentState[];
  /** Extra knowledge files (same format as the built-in ones), searched before the built-in knowledge. */
  knowledge?: string[];
  gtm?: {
    /** `GTM-XXXXXXX`. */
    containerId?: string;
    /** Path to a container export (Admin → Export Container). */
    export?: string;
    /** Where the container script is served from, if not from Google (server-side tagging). */
    src?: string;
  };
  notice?: {
    /** Path of the privacy notice on the site, for example `/privacy`, or one per language. */
    url?: LocalUrl;
    /**
     * The line "Powered by Keksdose 🍪" below the cookie table that `notice` writes: the place for the
     * reference on a site whose banner never asks, or that has none. Default off; `true` as text;
     * `{ "url": "https://…" }` with a link.
     */
    credit?: boolean | { url: string };
  };
  /** A registered item is proposed for retirement after this many healthy scans in a row without it. Default 3. */
  goneAfter?: number;
  health?: {
    /** Share of planned pages that must load. Default 0.9. */
    minPageSuccess?: number;
  };
}

export interface Journey {
  name: string;
  /** Path or URL where the journey starts. */
  url: string;
  steps: JourneyStep[];
}
export type JourneyStep = { click: string } | { fill: string; value: string } | { waitMs: number } | { scroll: 'bottom' };

// ---------------------------------------------------------------- observation (one scan)

/** `<dir>/observation.json`. Written by `scan`, also when the scan is unhealthy. */
export interface Observation {
  schema: 'keksdose/observation@1';
  site: string;
  startedAt: string;
  finishedAt: string;
  tool: { name: 'keksdose'; version: string; browser: string };
  /**
   * The address that was visited, when it was not `site`: a local build or a preview, given with
   * `--target`. What was found there is written as if it had been found on `site`, so that it fits
   * the register made for the site. Missing when `site` itself was scanned.
   */
  target?: string;
  health: Health;
  /** The states that were scanned. */
  states: ConsentState[];
  pages: PageResult[];
  items: ObservedItem[];
  hosts: ObservedHost[];
  /** What this scan could not see, in plain words. Never empty. */
  blindSpots: string[];
  /**
   * The privacy notice (`Config.notice.url`) and the imprint (`Config.consent.imprintUrl`), one
   * entry per address. The text of the notice is kept, so that `diff` can look for vendor names
   * without the network. `lang` is null when one address serves every language.
   */
  legalPages?: LegalPage[];
  /**
   * The Keksdose consent script the start page runs, by its own word. `version` is null for a script
   * that does not say it: older than 0.2.0. Missing when the page has none, or another banner.
   */
  consentScript?: { version: string | null };
  /** Where the Keksdose consent script stands on every page that loaded on the first visit. Missing for another banner or none. */
  consentPages?: ConsentPage[];
}

export interface ConsentPage {
  /** As in `pages[].path`. */
  page: string;
  /** `first`: nothing can store anything before it. `late`: something can, see `how` and `before`. */
  script: 'first' | 'late' | 'missing';
  how?: 'defer' | 'async' | 'module' | 'after-load';
  /** Scripts in front of it that belong to somebody else or had stored something. Addresses without their query. */
  before?: string[];
  /** Whether the live config asks for a category that needs consent. */
  asks: boolean;
  /** Whether the page has a link to the cookie settings. */
  link: boolean;
}

export interface LegalPage {
  what: 'privacy' | 'imprint';
  lang: Lang | null;
  url: string;
  ok: boolean;
  status: number | null;
  text: string;
  /** Where the address ended, as a path, when it redirected. */
  endsOn?: string;
  /**
   * True when the site's own banner locked the page on the first visit, so that nobody could read it
   * before answering. Checked for the Keksdose banner only; missing where nobody checked.
   */
  locked?: boolean;
}

export interface Health {
  /** False means: conclude nothing from this scan. */
  ok: boolean;
  pagesPlanned: number;
  pagesLoaded: number;
  pagesFailed: number;
  /** Why the scan is unhealthy. Empty when `ok` is true. */
  reasons: string[];
}

export interface PageResult {
  url: string;
  path: string;
  /** How the page was found. A page in the sitemap counts as `sitemap` even if it is also linked. */
  source: 'sitemap' | 'crawl' | 'config' | 'journey';
  status: number | null;
  ok: boolean;
  error?: string;
  /** Where the page ended up, when that is another address. */
  redirectedTo?: string;
}

export interface ObservedItem {
  id: ItemId;
  kind: StorageKind;
  /** The name as seen, for example `_ga_FX1234567`. One example when several names share a pattern. */
  name: string;
  /** The name with its variable part replaced, for example `_ga_*`. Equal to `name` when the knowledge base has no wildcard entry for it. */
  pattern: string;
  match: 'exact' | 'prefix';
  domain: string;
  party: Party;
  /** Cookies only. */
  path?: string;
  httpOnly?: boolean;
  secure?: boolean;
  sameSite?: 'Strict' | 'Lax' | 'None';
  /** Cookies only: true for a session cookie. */
  session?: boolean;
  /** Cookies only: lifetime as the browser stored it, in whole days. Null for a session cookie. */
  lifetimeDays?: number | null;
  /** The states in which the item was present. */
  states: ConsentState[];
  /** Paths on which it was first seen (at most ten). */
  pages: string[];
  /** Who wrote it: a response header (`http`) or a script (`script`), and from which host. */
  setBy: { via: 'http' | 'script' | 'unknown'; host: string | null; url?: string };
  /** Everyone who wrote it during the scan, when that was more than one. `setBy` is the first of them. */
  writers?: Array<{ via: 'http' | 'script'; host: string | null }>;
}

export interface ObservedHost {
  host: string;
  party: Party;
  states: ConsentState[];
  requests: number;
}

// ---------------------------------------------------------------- knowledge base

/** A knowledge file: the built-in ones in `knowledge/` and any file listed in `Config.knowledge`. */
export interface KnowledgeFile {
  schema: 'keksdose/knowledge@1';
  source: { name: string; license: string; url?: string; commit?: string };
  entries: KnowledgeEntry[];
}

export interface KnowledgeEntry {
  /** Exact name, or the fixed prefix when `match` is `prefix` (`_ga_` matches `_ga_ABC`). */
  name: string;
  match: 'exact' | 'prefix';
  /** Omitted: applies to every storage kind. */
  kind?: StorageKind;
  /** Stable id, a slug of the vendor name: lower case, everything that is not a letter or digit becomes `-`. */
  vendor: string;
  vendorName: string;
  category: Category;
  /** The category label of the source, kept when it differs from ours (Open Cookie Database: "Functional" means strictly necessary). */
  original?: string;
  purpose?: Partial<Record<Lang, string>>;
  /** Lifetime as the vendor declares it, free text. */
  retention?: string;
  /** The host the source lists the name for. Decides between vendors that claim the same name; never excludes a match. */
  domain?: string;
}

/** Output of `keksdose kb lookup <name> --json`. */
export interface KnowledgeMatch {
  name: string;
  match: 'exact' | 'prefix' | 'none';
  /** `<prefix>*` for a prefix match, otherwise the name. */
  pattern: string;
  category: Category;
  vendor: string | null;
  vendorName: string | null;
  original?: string;
  /** True whenever the category is `necessary` or `unclassified`: a person has to confirm it. */
  needsHuman: boolean;
  /** Name of the knowledge file the match came from, or `none`. */
  source: string;
  /** Other vendors that claim the same name in the same file. */
  alternatives?: Array<{ vendor: string | null; vendorName: string | null; category: Category }>;
}

// ---------------------------------------------------------------- register (the cookie database)

/** `<dir>/register.json`. Committed. Changed only by `init`, `update` and people. */
export interface Register {
  schema: 'keksdose/register@1';
  site: string;
  updatedAt: string;
  items: RegisterItem[];
}

export interface RegisterItem {
  id: ItemId;
  kind: StorageKind;
  pattern: string;
  match: 'exact' | 'prefix';
  domain: string;
  party: Party;
  vendor: string | null;
  vendorName: string | null;
  category: Category;
  /** Derived from the category, written out so the file can be read without the tool. */
  consent: ConsentType[];
  purpose: Partial<Record<Lang, string>>;
  lifetime: { declared: string | null; observedDays: number | null; session: boolean };
  setBy: { via: 'http' | 'script' | 'unknown'; host: string | null };
  /** `pages`: where it was first seen. While one of them fails to load, a missing item is not counted as gone. */
  seen: { first: string; last: string; states: ConsentState[]; pages?: string[] };
  classification: {
    source: 'human' | 'knowledge-base' | 'script-host' | 'agent' | 'none';
    confidence: number;
    evidence: string[];
    original?: string;
    /**
     * What the cookie data calls necessary. The tool never writes that as the category: the entry stays
     * `unclassified` until a person sets `necessary` and `confirmed`.
     */
    suggested?: 'necessary';
  };
  /**
   * `proposed`: written by the tool, not yet looked at by a person.
   * `confirmed`: a person agreed. The tool never sets this.
   * `retire-proposed`: gone for `goneAfter` healthy scans; a person decides.
   * `retired`: kept for the record, ignored by the diff.
   */
  status: 'proposed' | 'confirmed' | 'retire-proposed' | 'retired';
  notes?: string;
}

// ---------------------------------------------------------------- findings (one diff)

export type FindingKind =
  /** Observed, not in the register. */
  | 'NEW'
  /** In the register, missing for `goneAfter` healthy scans in a row. */
  | 'GONE'
  /** An attribute differs from the register (lifetime, party, setter). */
  | 'CHANGED'
  /** An item was present in a state that does not grant its category, or Tag Manager was loaded before consent. */
  | 'LEAK'
  /** A tag does not require the consent type of what it stores. */
  | 'MISMATCH'
  /** A tag the knowledge base cannot place and that has no consent requirement. */
  | 'UNKNOWN_TAG'
  /** Nobody knows what this item is. It is treated as needing consent. */
  | 'UNCLASSIFIED'
  /** Somebody takes it for `necessary`, and no person has confirmed that. It counts as needing consent. */
  | 'UNCONFIRMED'
  /** The privacy notice, or the banner's config, has fallen behind the register. */
  | 'NOTICE'
  /** The tag manager is set up to store something that no scan has ever seen. */
  | 'COVERAGE';

export interface Finding {
  kind: FindingKind;
  severity: 'critical' | 'high' | 'review' | 'info';
  /** For findings about a stored item. */
  item?: ItemId;
  /** For findings about a tag. */
  tag?: { id: string; name: string; type: string };
  /** One plain English sentence. States what was observed, never whether a site is lawful. */
  message: string;
  /**
   * NEW: `{ category, suggested?, confidence, evidence }` · UNCLASSIFIED, UNCONFIRMED: `{ question }` ·
   * CHANGED: `{ field, from, to }` · LEAK: `{ states, host? }` · MISMATCH: `{ requires, has }` ·
   * NOTICE: `{ reason: 'vendor-not-named' | 'table-outdated' | 'page-missing' | 'page-locked' | 'banner-outdated' | 'vendor-unnamed' | 'script-outdated' | 'translation-missing' | 'sentence-outdated' | 'question-starts' | 'script-not-first' | 'script-missing' | 'settings-link-missing', page?, endsOn?, vendor?, vendors?, live?, tool?, lang?, texts?, items?, settings?, claim?, sentence?, pages?, how?, before? }` · COVERAGE: `{ expected, tag }`
   */
  details?: Record<string, unknown>;
}

/** `<dir>/findings.json`. Written by `diff` and `run`. */
export interface FindingsFile {
  schema: 'keksdose/findings@1';
  site: string;
  createdAt: string;
  /** `startedAt` of the observation the findings were made from. */
  scan: string;
  health: Health;
  /** Empty when the scan was unhealthy: no conclusions from a broken scan. */
  findings: Finding[];
  blindSpots: string[];
}

/** `<dir>/state.json`. Machine memory between runs. Not committed; the daily job keeps it in its cache. */
export interface StateFile {
  schema: 'keksdose/state@1';
  lastHealthyScan: string | null;
  /** Healthy scans in a row in which a registered item was missing. */
  misses: Record<ItemId, number>;
}

// ---------------------------------------------------------------- tag manager

/** `<dir>/gtm-audit.json`. */
export interface GtmAuditFile {
  schema: 'keksdose/gtm-audit@1';
  source: 'export' | 'public-script' | 'api';
  container: { publicId: string | null; measurementIds: string[]; tags: GtmTag[] };
  findings: Finding[];
  /** What this audit could not see, in plain words. */
  blindSpots: string[];
}

export interface GtmTag {
  id: string;
  name: string;
  /** Tag Manager type, for example `googtag`, `gaawe`, `gclidw`, `html`. */
  type: string;
  vendor: string | null;
  category: Category;
  /** Consent types this tag should require, from the knowledge base. */
  requires: ConsentType[];
  /** Consent types it does require ("additional consent checks"). */
  has: ConsentType[];
  consentStatus: 'NOT_SET' | 'NOT_NEEDED' | 'NEEDED' | 'UNKNOWN';
  /** Items this kind of tag is known to store, as patterns. */
  expects?: string[];
  /** A paused tag never fires. It is listed, but raises no findings. */
  paused?: boolean;
}

// ---------------------------------------------------------------- notice

/** The reference to Keksdose: `true` as plain text, `{ url }` with "Keksdose 🍪" as a link. */
export type Credit = true | { url: string };

/** One row of the privacy-notice table. `keksdose notice --format json` prints `NoticeRow[]`. */
export interface NoticeRow {
  id: ItemId;
  name: string;
  kind: StorageKind;
  category: Category;
  categoryLabel: string;
  vendorName: string | null;
  purpose: string;
  lifetime: string;
  party: Party;
}

// ---------------------------------------------------------------- browser side

/**
 * `window.keksdoseConfig`, generated from the register by `keksdose consent-config`
 * and placed in the page before the consent script.
 */
export interface ConsentConfig {
  schema: 'keksdose/consent-config@1';
  /** Changes when a category gains or loses a vendor. A stored choice for another version is asked again. */
  version: string;
  /**
   * `after-consent` (default): the tag manager is not loaded before a choice that grants
   * one of `gtm.loadWhen`. `advanced`: it loads at once with everything denied.
   */
  mode: 'after-consent' | 'advanced';
  privacyUrl?: LocalUrl;
  imprintUrl?: LocalUrl;
  /** The languages the banner can show. With more than one, a visitor can switch. Default: German and English, no switch. */
  languages?: Lang[];
  /**
   * `dialog`: the first layer locks the page until there is a choice. `bar`: it does not. Not
   * set: the dialog when both `privacyUrl` and `imprintUrl` are there, otherwise the bar. The
   * pages at `privacyUrl`, `imprintUrl` and `openPages` are never locked.
   */
  layout?: 'dialog' | 'bar';
  openPages?: string[];
  /** Nothing is asked, and a card says so once. Never there together with a category that is asked. */
  inform?: true;
  gtm?: {
    id: string;
    /** Default `https://www.googletagmanager.com/gtm.js`. */
    src?: string;
    /** Default `["analytics", "marketing"]`. */
    loadWhen?: ConsentCategory[];
  };
  /** Only categories that have at least one item are offered. */
  categories: Category[];
  /** Shown in the settings dialog and removed again when consent is withdrawn (first-party cookies and storage keys). */
  items: Array<{
    kind: StorageKind;
    pattern: string;
    match: 'exact' | 'prefix';
    category: Category;
    vendor: string | null;
    /** For third-party items. Without it the item belongs to the site itself. */
    domain?: string;
    purpose?: Partial<Record<Lang, string>>;
    lifetime?: Partial<Record<Lang, string>>;
  }>;
  /** Text overrides per language. For a language the script does not bring itself: all of its texts. */
  texts?: Partial<Record<Lang, Record<string, string>>>;
  /**
   * "Powered by Keksdose 🍪" below the answers of the dialog (both views; not in the bar). Missing:
   * no label. `true`: the label as plain text. `{ url }`: "Keksdose 🍪" links there, in a new tab.
   */
  credit?: true | { url: string };
}

/** What `window.keksdose.getConsent()` returns and what the `keksdose:consent` event carries in `detail`. */
export interface ConsentRecord {
  necessary: true;
  functional: boolean;
  analytics: boolean;
  marketing: boolean;
  /** False until the visitor has chosen. */
  decided: boolean;
  version: string | null;
  updatedAt: string | null;
}

export interface KeksdoseApi {
  /** The version of the package this script came with. Since 0.2.0. */
  version: string;
  getConsent(): ConsentRecord;
  /** Opens the settings dialog. On a site that only informs: the card that says what is stored. */
  open(): void;
  /** Closes that card for good, as its button does. It never touches a question: a script must not answer for a visitor. */
  closeInfo(): void;
}
