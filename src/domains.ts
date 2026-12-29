import { getDomain } from 'tldts';
import type { Party } from './contract.js';

const bare = (host: string) => host.toLowerCase().replace(/^\./, '').replace(/\.$/, '');

/**
 * The part of a host name that somebody registered: `www.shop.example.co.uk` -> `example.co.uk`.
 * Uses the public suffix list, private section included, because that is what a browser
 * calls a site. A name without a registrable part (an IP address, `localhost`) stands for itself.
 */
export function registrableDomain(host: string): string {
  const name = bare(host);
  return getDomain(name, { allowPrivateDomains: true }) ?? name;
}

export const partyOf = (host: string, siteHost: string): Party => (registrableDomain(host) === registrableDomain(siteHost) ? 'first' : 'third');

/** Host name without port, or null for addresses that have none (`data:`, `about:`). */
export function hostOf(url: string): string | null {
  try {
    return new URL(url).hostname || null;
  } catch {
    return null;
  }
}

export const cookieDomain = (domain: string): string => bare(domain);

/** True when `domain` is `parent` or a name below it. */
export const isWithin = (domain: string, parent: string): boolean => domain === parent || domain.endsWith(`.${parent}`);
