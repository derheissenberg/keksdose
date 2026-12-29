import type { FindingsFile, Observation, ObservedItem, Register } from '../contract.js';
import type { Knowledge } from '../knowledge/index.js';
import { entryFor, isSession, propose } from './entries.js';
import { sortEntries } from './init.js';

export interface UpdateResult {
  register: Register;
  added: string[];
  retireProposed: string[];
  changed: string[];
}

/**
 * Turns the last findings into proposals in the register.
 *
 * It never deletes an entry and never touches a category. The status of an existing entry
 * changes in two cases only: to `retire-proposed` when the item has been gone for long, and
 * from `retired` back to `proposed` when a retired item is seen again.
 */
export function updateRegister(register: Register, findings: FindingsFile, observation: Observation, knowledge: Knowledge): UpdateResult {
  const result: UpdateResult = { register: structuredClone(register), added: [], retireProposed: [], changed: [] };
  const { items } = result.register;
  const observed = new Map(observation.items.map((item) => [item.id, item]));

  for (const { kind, item: id, details } of findings.findings) {
    if (!id) continue;
    const entry = items.find((candidate) => candidate.id === id);
    const item: ObservedItem | undefined = observed.get(id) ?? observation.items.find((candidate) => entryFor(candidate, items)?.id === id);

    if (kind === 'NEW' && item) {
      if (!entry) items.push(propose(item, knowledge, observation.startedAt));
      else if (entry.status === 'retired') {
        entry.status = 'proposed';
        entry.notes = [entry.notes, `Seen again on ${observation.startedAt.slice(0, 10)} after it had been retired.`].filter(Boolean).join(' ');
        entry.seen = { ...entry.seen, last: observation.startedAt, states: item.states };
      } else continue;
      result.added.push(id);
    }
    // Findings can be older than a person's decision on the same branch. `retired` stays retired.
    if (kind === 'GONE' && entry && (entry.status === 'proposed' || entry.status === 'confirmed')) {
      entry.status = 'retire-proposed';
      result.retireProposed.push(id);
    }
    // What was measured is taken over; the pull request shows the old and the new value.
    if (kind === 'CHANGED' && entry && item && details?.field !== 'status') {
      if (details?.field === 'lifetime') entry.lifetime = { ...entry.lifetime, observedDays: item.lifetimeDays ?? null, session: isSession(item) };
      if (details?.field === 'party') entry.party = item.party;
      if (details?.field === 'setBy') entry.setBy = { via: item.setBy.via, host: item.setBy.host };
      entry.seen = { ...entry.seen, last: observation.startedAt, states: item.states };
      if (!result.changed.includes(id)) result.changed.push(id);
    }
  }
  if (result.added.length || result.retireProposed.length || result.changed.length) {
    result.register.updatedAt = observation.startedAt;
    result.register.items = sortEntries(items);
  }
  return result;
}
