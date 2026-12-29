// A scan of another address than the site: a local build or a preview. What is found there is
// written as if it had been found on the site, so that it fits the register made for the site.
//
// On the other address the site's own items sit on that address's host: `_ga@localhost`,
// `keksdose_consent@localhost`. On the real site they may sit on two different names:
// `_ga@example.com` (Google writes it for the whole domain) and `keksdose_consent@www.example.com`
// (written for the host). Which one is not visible on the copy, so the register decides: an item
// the register knows gets the domain of its entry; any other gets the host of `site`.
import type { ObservedHost, ObservedItem, Register } from '../contract.js';
import { partyOf, registrableDomain } from '../domains.js';

export interface Rebase {
  /** The origin that was visited, for example `http://localhost:3000`. */
  target: string;
  /** The origin of the site, from the config. */
  site: string;
  register: Register | null;
}

const MAX_PATHS = 10;
const bare = (host: string) => host.replace(/^www\./, '');

/**
 * An address of the site itself, moved to the copy that is scanned: a build's sitemap names the live
 * address, and so may a journey. Any other address is left as it is.
 */
export function toCopy(address: string, { site, target }: Pick<Rebase, 'site' | 'target'>): string {
  try {
    const url = new URL(address);
    return bare(url.host) === bare(new URL(site).host) ? target + url.pathname + url.search : address;
  } catch {
    return address;
  }
}

/**
 * Exported for the unit tests and the scanner. `vanished` are `<kind>:<name>@<domain>` keys of
 * what was written but never found stored; they are named on the site too.
 */
export function asSite(
  items: ObservedItem[],
  hosts: ObservedHost[],
  { target, site, register }: Rebase,
  vanished: string[] = [],
): { items: ObservedItem[]; hosts: ObservedHost[]; vanished: string[] } {
  const targetHost = new URL(target).hostname;
  const siteHost = new URL(site).hostname;
  const onTarget = (host: string | null | undefined): host is string => !!host && registrableDomain(host) === registrableDomain(targetHost);
  const host = (name: string | null): string | null => (onTarget(name) ? siteHost : name);
  const url = (address: string | undefined) => (address && address.startsWith(`${target}/`) ? site + address.slice(target.length) : address);

  const entries = (register?.items ?? []).filter((entry) => entry.status !== 'retired' && partyOf(entry.domain, siteHost) === 'first');
  const domainFor = (item: ObservedItem): string => {
    const same = entries.filter((entry) => entry.kind === item.kind && entry.pattern === item.pattern);
    // Two entries for one name on two of the site's names: the one on the site's own host is the safer guess.
    return (same.find((entry) => entry.domain === siteHost) ?? same[0])?.domain ?? siteHost;
  };

  const byId = new Map<string, ObservedItem>();
  for (const item of items) {
    const domain = onTarget(item.domain) ? domainFor(item) : item.domain;
    const moved: ObservedItem = {
      ...item,
      id: `${item.kind}:${item.pattern}@${domain}`,
      domain,
      party: partyOf(domain, siteHost),
      setBy: { ...item.setBy, host: host(item.setBy.host), ...(item.setBy.url ? { url: url(item.setBy.url)! } : {}) },
      ...(item.writers ? { writers: item.writers.map((writer) => ({ ...writer, host: host(writer.host) })) } : {}),
    };
    const known = byId.get(moved.id);
    if (!known) {
      byId.set(moved.id, moved);
      continue;
    }
    // Two names of the copy that are one name on the site: one item, seen in every state of both.
    for (const state of moved.states) if (!known.states.includes(state)) known.states.push(state);
    for (const path of moved.pages) if (!known.pages.includes(path) && known.pages.length < MAX_PATHS) known.pages.push(path);
    if (typeof moved.lifetimeDays === 'number') known.lifetimeDays = Math.max(moved.lifetimeDays, known.lifetimeDays ?? 0);
  }

  const byHost = new Map<string, ObservedHost>();
  for (const seen of hosts) {
    const name = host(seen.host)!;
    const known = byHost.get(name);
    if (!known) {
      byHost.set(name, { ...seen, host: name, party: partyOf(name, siteHost), states: [...seen.states] });
      continue;
    }
    known.requests += seen.requests;
    for (const state of seen.states) if (!known.states.includes(state)) known.states.push(state);
  }

  return {
    items: [...byId.values()].sort((a, b) => a.id.localeCompare(b.id)),
    hosts: [...byHost.values()].sort((a, b) => a.host.localeCompare(b.host)),
    vanished: [...new Set(vanished.map((key) => key.replace(/@([^@]+)$/, (whole, domain: string) => (onTarget(domain) ? `@${siteHost}` : whole))))],
  };
}
