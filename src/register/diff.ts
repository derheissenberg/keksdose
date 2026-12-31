// What the last scan means for the register. Pure functions: no files, no network.
import type { Category, ConsentState, Finding, ObservedItem, Observation, Register, RegisterItem, StateFile } from '../contract.js';
import type { Knowledge } from '../knowledge/index.js';
import { partyOf, hostOf } from '../domains.js';
import { KIND_NAME, awaitsNecessary, categoryInForce, code, entryFor, escapeText, isSession, propose, vendorLabel, writerText } from './entries.js';

/** States in which nobody has agreed to anything. */
const WITHOUT_CONSENT: ConsentState[] = ['fresh', 'reject-all'];
const ORDER_OF_STATES: ConsentState[] = [...WITHOUT_CONSENT, 'only:functional', 'only:analytics', 'only:marketing'];

/**
 * Has the visitor agreed to this category in this state? After "accept all" an unclassified
 * item is not called a leak: that it has no category is a finding of its own.
 */
const isGranted = (category: Category, state: ConsentState): boolean =>
  category === 'necessary' || state === 'accept-all' || state === `only:${category}`;
/** A cookie that ends at midnight reads one day more or less, depending on the hour of the scan. */
const LIFETIME_TOLERANCE_DAYS = 1;

export const SEVERITY: Record<Finding['kind'], Finding['severity']> = {
  LEAK: 'critical',
  MISMATCH: 'high',
  UNKNOWN_TAG: 'high',
  UNCLASSIFIED: 'high',
  NEW: 'review',
  CHANGED: 'review',
  GONE: 'review',
  UNCONFIRMED: 'review',
  NOTICE: 'review',
  COVERAGE: 'info',
};

const ORDER = Object.keys(SEVERITY);
const RANK = ['critical', 'high', 'review', 'info'];

export const sortFindings = (findings: Finding[]): Finding[] =>
  [...findings].sort(
    (a, b) =>
      RANK.indexOf(a.severity) - RANK.indexOf(b.severity) ||
      ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind) ||
      (a.item ?? a.tag?.name ?? a.message).localeCompare(b.item ?? b.tag?.name ?? b.message),
  );

const finding = (kind: Finding['kind'], item: string, message: string, details?: Finding['details']): Finding => ({
  kind,
  severity: SEVERITY[kind],
  item,
  message,
  ...(details ? { details } : {}),
});

/**
 * Healthy scans in a row without an item. The same scan is counted once, however often
 * `diff` looks at it. A scan says nothing about an item whose page did not load. An entry that
 * is proposed for retirement already waits for a person, so nothing is counted; when the person
 * keeps it, the count starts from zero.
 */
export function nextState(observation: Observation, register: Register, previous: StateFile | null): StateFile {
  const counted = previous?.lastHealthyScan === observation.startedAt;
  const misses: StateFile['misses'] = {};
  const failed = new Set(observation.pages.filter((page) => !page.ok).map((page) => page.path));
  const seen = new Set(observation.items.map((item) => entryFor(item, register.items)?.id));
  for (const entry of register.items) {
    if (entry.status === 'retired' || entry.status === 'retire-proposed' || seen.has(entry.id)) continue;
    const before = previous?.misses[entry.id] ?? 0;
    const unseen = entry.seen.pages ? entry.seen.pages.some((path) => failed.has(path)) : failed.size > 0;
    if (unseen) {
      if (before) misses[entry.id] = before;
    } else misses[entry.id] = counted ? Math.max(before, 1) : before + 1;
  }
  return { schema: 'keksdose/state@1', lastHealthyScan: observation.startedAt, misses };
}

const label = (item: { kind: ObservedItem['kind']; pattern: string; domain: string }) => `The ${KIND_NAME[item.kind]} ${code(item.pattern)} on ${item.domain}`;

const belongsTo = (category: Category, vendorName: string | null) =>
  category === 'unclassified'
    ? `${vendorName ? `It is said to belong to ${vendorName}. ` : ''}Nobody has classified it, so it counts as needing consent`
    : `It belongs to ${vendorName ?? 'an unnamed vendor'} and is filed as ${category}`;

const stateText = (state: ConsentState) =>
  state === 'fresh' ? 'on the first visit, before any choice' : state === 'reject-all' ? 'after "reject all"' : `when only ${state.slice('only:'.length)} was allowed`;
const stateList = (states: ConsentState[]) => states.map(stateText).join(' and ');

const lifetimeText = (session: boolean, days: number | null) => (session ? 'session' : days);

function changes(item: ObservedItem, entry: RegisterItem): Finding[] {
  const found: Finding[] = [];
  const add = (field: string, from: unknown, to: unknown, text: string) => found.push(finding('CHANGED', entry.id, `${label(entry)} ${text}`, { field, from, to }));

  if (item.kind === 'cookie') {
    const { session, observedDays } = entry.lifetime;
    const now = item.lifetimeDays ?? null;
    const differs = session !== isSession(item) || (observedDays !== null && now !== null && Math.abs(observedDays - now) > LIFETIME_TOLERANCE_DAYS);
    if (differs) {
      const [from, to] = [lifetimeText(session, observedDays), lifetimeText(isSession(item), now)];
      const words = (value: typeof from) => (value === 'session' ? 'until the browser closes' : `${value} days`);
      add('lifetime', from, to, `now lasts ${words(to)}. The register says ${words(from)}.`);
    }
  }
  if (item.party !== entry.party) add('party', entry.party, item.party, `is now ${item.party} party. The register says ${entry.party} party.`);

  const writers = item.writers ?? [item.setBy];
  const known = entry.setBy;
  if (known.host && item.setBy.host && !writers.some((writer) => writer.via === known.via && writer.host === known.host)) {
    const words = (by: { via: string; host: string | null }) => `${by.via === 'http' ? 'a response header' : 'a script'} from ${by.host}`;
    add('setBy', `${known.via}:${known.host}`, `${item.setBy.via}:${item.setBy.host}`, `is now written by ${words(item.setBy)}. The register says ${words(known)}.`);
  }
  if (entry.status === 'retire-proposed') add('status', 'retire-proposed', 'seen again', 'was proposed for retirement and has been seen again. Set its status back if it is still in use.');
  return found;
}

export function diffItems(observation: Observation, register: Register, state: StateFile, knowledge: Knowledge, goneAfter: number): Finding[] {
  const found: Finding[] = [];
  const leaks = new Map<string, { target: ObservedItem | RegisterItem; category: Category; vendorName: string | null; states: Set<ConsentState> }>();

  for (const item of observation.items) {
    const entry = entryFor(item, register.items);
    const known = entry ?? propose(item, knowledge, observation.startedAt);
    const category = categoryInForce(known);
    const vendorName = vendorLabel(known);
    const target = entry ?? item;

    if (!entry) {
      const retired = register.items.some((old) => old.id === item.id);
      found.push(finding('NEW', item.id, `${label(item)} ${retired ? 'is back. It was retired in the register' : 'is not in the register'}. ${belongsTo(category, vendorName)}.${proposalText(known)}`, {
        category,
        ...(known.classification.suggested ? { suggested: known.classification.suggested } : {}),
        confidence: known.classification.confidence,
        evidence: known.classification.evidence,
      }));
      if (category === 'unclassified') found.push(undecided(known, observation));
    } else found.push(...changes(item, entry));

    const early = item.states.filter((s) => !isGranted(category, s));
    if (early.length) {
      const leak = leaks.get(target.id) ?? { target, category, vendorName, states: new Set() };
      for (const s of early) leak.states.add(s);
      leaks.set(target.id, leak);
    }
  }

  for (const [id, { target, category, vendorName, states }] of leaks) {
    const where = ORDER_OF_STATES.filter((s) => states.has(s));
    const by = writerText(target.setBy);
    found.push(finding('LEAK', id, `${label(target)} was stored ${stateList(where)}. ${belongsTo(category, vendorName)}.${by ? ` ${by}` : ''}`, { states: where }));
  }

  for (const entry of register.items) {
    if (entry.status === 'retired') continue;
    const misses = state.misses[entry.id] ?? 0;
    if (misses >= goneAfter) found.push(finding('GONE', entry.id, `${label(entry)} was not seen in the last ${misses} healthy scans.`, { misses }));
    if (categoryInForce(entry) === 'unclassified') found.push(undecided(entry, observation));
  }
  // Several observed names can share one entry. One finding is enough.
  const unique = new Map(found.map((f) => [JSON.stringify([f.kind, f.item, f.details?.field]), f]));
  return [...unique.values()];
}

/** Where a proposal comes from and how sure it is. The evidence quotes the cookie data, so it is escaped. */
function proposalText({ classification: { source, confidence, evidence, suggested } }: RegisterItem): string {
  if (source === 'none') return '';
  return ` ${suggested ? `The cookie data takes it for ${suggested}, which only a person can say.` : 'That is a proposal.'} Source: ${escapeText(evidence[0] ?? source)} The confidence is ${confidence} of 1.`;
}

/** What nobody has decided is one finding, and one question to the person who reads the report. */
function undecided(entry: RegisterItem, observation: Observation): Finding {
  if (awaitsNecessary(entry)) return unconfirmed(entry, observation);
  const where = entry.seen.pages?.length ? `, first seen on ${entry.seen.pages.slice(0, 3).map(code).join(', ')}` : '';
  const by = entry.setBy.host ? `It is written by ${entry.setBy.host}${where}.` : where ? `It was${where.slice(1)}.` : '';
  return finding('UNCLASSIFIED', entry.id, unclassified(entry), { question: [`What is ${code(entry.pattern)} on ${entry.domain} for, and whose is it?`, by].filter(Boolean).join(' ') });
}

/**
 * The cookie data calls some tracking cookies "functional". So the message says whose the item
 * is and who writes it, and an item that comes from another site ranks higher.
 */
function unconfirmed(entry: RegisterItem, observation: Observation): Finding {
  const site = hostOf(observation.site) ?? '';
  const early = WITHOUT_CONSENT.filter((s) => observation.items.some((item) => entryFor(item, [entry]) && item.states.includes(s)));
  const foreign = entry.party === 'third' || (entry.setBy.host !== null && partyOf(entry.setBy.host, site) === 'third');
  const parts = [
    `${label(entry)} is only proposed as necessary, so it counts as needing consent. It belongs to ${vendorLabel(entry) ?? 'an unnamed vendor'}.`,
    writerText(entry.setBy),
    early.length ? `It was stored ${stateList(early)}.` : null,
    foreign ? 'It comes from another site, which strictly necessary items rarely do.' : null,
    'A person has to confirm that the site cannot work without it.',
  ];
  const question = `Does what the visitor came for work without ${code(entry.pattern)} on ${entry.domain} (${vendorLabel(entry) ?? 'vendor not known'})?`;
  return { ...finding('UNCONFIRMED', entry.id, parts.filter(Boolean).join(' '), { question }), severity: foreign ? 'high' : 'review' };
}

/** Loading Tag Manager needs consent itself, whether or not a tag in it stores anything. */
export function tagManagerFindings(observation: Observation, tagManagerHost: string): Finding[] {
  const host = observation.hosts.find((candidate) => candidate.host === tagManagerHost);
  const states = WITHOUT_CONSENT.filter((s) => host?.states.includes(s));
  if (!states.length) return [];
  return [{ kind: 'LEAK', severity: SEVERITY.LEAK, message: `Tag Manager was loaded from ${tagManagerHost} ${stateList(states)}. The config says it loads after consent.`, details: { states, host: tagManagerHost } }];
}

/**
 * The script in the page and the tool come from one package. Two versions mean that the site was built
 * from an old copy: a host that installs from its cache, or a copied file nobody made new.
 */
export function scriptFindings({ consentScript, tool }: Observation): Finding[] {
  if (!consentScript || consentScript.version === tool.version) return [];
  const live = consentScript.version;
  const says = live === null ? 'does not say its version, so it is older than 0.2.0' : `is version ${code(live)}`;
  return [
    {
      kind: 'NOTICE',
      severity: 'high',
      message: `The consent script on the start page ${says}. The installed tool is version ${code(tool.version)}. Install the package again, copy the script from it, clear the build cache of your host and deploy.`,
      details: { reason: 'script-outdated', live, tool: tool.version },
    },
  ];
}

const unclassified = (item: RegisterItem) =>
  `Nobody knows what ${label(item).replace('The', 'the')} is for${item.setBy.host ? `. It was written by ${item.setBy.host}` : ''}. It counts as needing consent until a person decides.`;
