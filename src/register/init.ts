import type { Observation, Register, RegisterItem } from '../contract.js';
import { CONSENT_TYPES } from '../contract.js';
import { UsageError } from '../errors.js';
import type { Knowledge } from '../knowledge/index.js';
import { entryFor, propose } from './entries.js';

export const sortEntries = (items: RegisterItem[]): RegisterItem[] => [...items].sort((a, b) => a.id.localeCompare(b.id));

/**
 * The first register: every observed item as a proposal.
 *
 * `previous` is the register that `--force` starts over from. Nothing in it gets lost:
 * proposals are made again, whatever a person decided stays as it is.
 */
export function initRegister(observation: Observation, knowledge: Knowledge, previous?: Register): Register {
  const entries = new Map((previous?.items ?? []).map((entry) => [entry.id, entry]));
  const decided = (previous?.items ?? []).filter((entry) => entry.status !== 'proposed');
  for (const item of observation.items) {
    const known = entries.get(item.id);
    // Also covered: a name that belongs to an entry a person has widened to a pattern.
    if ((known && known.status !== 'proposed') || entryFor(item, decided)) continue;
    const entry = propose(item, knowledge, observation.startedAt);
    if (known) entry.seen.first = known.seen.first;
    if (known?.notes) entry.notes = known.notes;
    entries.set(item.id, entry);
  }
  return { schema: 'keksdose/register@1', site: observation.site, updatedAt: observation.startedAt, items: sortEntries([...entries.values()]) };
}

/** Which files of the data folder stay out of the site's repository. */
export const GITIGNORE = `# Written by keksdose. The register, the consent config and the notice are committed; these are not.
observation.json
findings.json
report.md
state.json
gtm-audit.json
gtm-recipe.json
gtm-checklist.md
`;

const STATUSES: RegisterItem['status'][] = ['proposed', 'confirmed', 'retire-proposed', 'retired'];

/** People edit the register by hand. A typo in a category must not make an entry disappear from the banner. */
export function checkRegister(register: Register): Register {
  if (register.schema !== 'keksdose/register@1' || !Array.isArray(register.items)) throw new UsageError('register.json is not a register: "schema" or "items" is wrong.');
  const ids = new Set<string>();
  for (const { id, category, status } of register.items) {
    if (!Object.hasOwn(CONSENT_TYPES, category)) throw new UsageError(`register.json: "${id}" has the category "${category}". Possible are ${Object.keys(CONSENT_TYPES).join(', ')}.`);
    if (!STATUSES.includes(status)) throw new UsageError(`register.json: "${id}" has the status "${status}". Possible are ${STATUSES.join(', ')}.`);
    if (ids.has(id)) throw new UsageError(`register.json: "${id}" is listed twice.`);
    ids.add(id);
  }
  return register;
}
