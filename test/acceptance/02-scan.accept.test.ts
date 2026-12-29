// S · The scanner: does it find everything the fixture site stores, say who wrote it,
// and tell "nothing stored" apart from "scan failed"?
import { beforeAll, describe, expect, it } from 'vitest';
import type { Observation } from '../../src/contract.js';
import { EXIT } from '../../src/contract.js';
import { expectedIds, expectedItems, expectedPages, expectedThirdPartyHosts, fixture, idOf, idsInState, must, workdir, type Workdir } from '../helpers/kit.js';

describe('S · scan of the leaky shop', () => {
  let w: Workdir;
  let obs: Observation;

  beforeAll(async () => {
    await fixture.reset();
    w = workdir('scan-leaky', 'leaky');
    must(w.run('scan'));
    obs = w.read<Observation>('observation.json');
  });

  it('S1 reports a healthy scan and every page, found through the sitemap and through links', () => {
    expect(obs.schema).toBe('keksdose/observation@1');
    expect(obs.health.ok).toBe(true);
    expect(obs.health.pagesFailed).toBe(0);
    expect(obs.health.reasons).toEqual([]);
    const pages = new Map(obs.pages.map((p) => [p.path, p]));
    for (const [path, source] of Object.entries(expectedPages('leaky'))) {
      expect(pages.get(path)?.ok, `page ${path}`).toBe(true);
      expect(pages.get(path)?.source, `source of ${path}`).toBe(source);
    }
    expect(obs.health.pagesLoaded).toBeGreaterThanOrEqual(Object.keys(expectedPages('leaky')).length);
  });

  it('S2 finds exactly what the site stores: nothing missing, nothing invented', () => {
    expect(obs.states).toEqual(['fresh']);
    expect(idsInState(obs.items, 'fresh')).toEqual(expectedIds('leaky', 'fresh'));
  });

  it('S3 records kind, party and the cookie attributes as the browser stored them', () => {
    const byId = new Map(obs.items.map((item) => [item.id, item]));
    for (const want of expectedItems('leaky', 'fresh')) {
      const got = byId.get(idOf(want))!;
      expect(got, idOf(want)).toBeDefined();
      expect(got.kind).toBe(want.kind);
      expect(got.party, `party of ${got.id}`).toBe(want.party);
      expect(got.domain).toBe(want.domain);
      if (want.kind !== 'cookie') continue;
      if (want.httpOnly !== undefined) expect(got.httpOnly, `httpOnly of ${got.id}`).toBe(want.httpOnly);
      if (want.secure !== undefined) expect(got.secure, `secure of ${got.id}`).toBe(want.secure);
      if (want.sameSite !== undefined) expect(got.sameSite, `sameSite of ${got.id}`).toBe(want.sameSite);
      expect(got.session, `session of ${got.id}`).toBe(want.session);
      if (want.lifetimeDays === null) expect(got.lifetimeDays ?? null).toBeNull();
      // Whole days; a scan that takes a moment may see one day less.
      else expect(Math.abs((got.lifetimeDays ?? -99) - want.lifetimeDays!), `lifetime of ${got.id}`).toBeLessThanOrEqual(1);
    }
  });

  it('S4 keeps the seen name next to the pattern', () => {
    const ga = obs.items.find((item) => item.pattern === '_ga_*')!;
    expect(ga.name).toBe('_ga_FX1234567');
    expect(ga.match).toBe('prefix');
    expect(obs.items.find((item) => item.pattern === '_ga')?.match).toBe('exact');
  });

  it('S5 says who wrote each cookie: a response header or a script, and from which host', () => {
    const byId = new Map(obs.items.map((item) => [item.id, item]));
    for (const want of expectedItems('leaky', 'fresh')) {
      if (!want.setBy) continue;
      const got = byId.get(idOf(want))!;
      expect(got.setBy.via, `via of ${got.id}`).toBe(want.setBy.via);
      expect(got.setBy.host, `host of ${got.id}`).toBe(want.setBy.host);
    }
  });

  it('S6 lists the third-party hosts the pages contacted', () => {
    const third = obs.hosts.filter((h) => h.party === 'third' && h.states.includes('fresh')).map((h) => h.host).sort();
    expect(third).toEqual(expectedThirdPartyHosts('leaky', 'fresh'));
  });

  it('S7 names its blind spots in every observation', () => {
    expect(obs.blindSpots.length).toBeGreaterThan(0);
  });

  it('S8 sees the cookie behind a click only because the journey ran', () => {
    expect(obs.items.some((item) => item.pattern === 'fx_cart')).toBe(true);
    const plain = workdir('scan-leaky-no-journey', 'leaky', { journeys: [] });
    must(plain.run('scan'));
    const without = plain.read<Observation>('observation.json');
    expect(without.items.some((item) => item.pattern === 'fx_cart')).toBe(false);
  });
});

describe('S · empty is not the same as broken', () => {
  beforeAll(() => fixture.reset());

  it('S9 a site that stores nothing is healthy and empty, with proof that the pages loaded', () => {
    const w = workdir('scan-empty', 'empty');
    must(w.run('scan'));
    const obs = w.read<Observation>('observation.json');
    expect(obs.health.ok).toBe(true);
    expect(obs.health.pagesLoaded).toBe(2);
    expect(obs.items).toEqual([]);
    expect(obs.hosts.filter((h) => h.party === 'third')).toEqual([]);
  });

  it('S10 a site whose pages fail is unhealthy: exit code 3, reasons given, nothing concluded', () => {
    const w = workdir('scan-broken', 'broken');
    must(w.run('scan'), EXIT.unhealthy);
    const obs = w.read<Observation>('observation.json');
    expect(obs.health.ok).toBe(false);
    expect(obs.health.pagesLoaded).toBe(0);
    expect(obs.health.reasons.length).toBeGreaterThan(0);
    expect(obs.items).toEqual([]);
  });

  it('S11 a site that cannot be reached at all is unhealthy too', () => {
    const w = workdir('scan-unreachable', 'leaky', { site: 'http://leaky.localhost:9' });
    must(w.run('scan'), EXIT.unhealthy);
    expect(w.read<Observation>('observation.json').health.ok).toBe(false);
  });
});

describe('S · the crawl can be made wider and slower for one run', () => {
  beforeAll(() => fixture.reset());

  it('S12 --max-pages caps the pages of one run and says what it left out', () => {
    const w = workdir('scan-capped', 'leaky');
    must(w.run('scan', '--max-pages', '2'));
    const obs = w.read<Observation>('observation.json');
    expect(obs.health.ok).toBe(true);
    expect(obs.pages).toHaveLength(2);
    expect(obs.blindSpots.some((spot) => /more pages were found but not visited, because maxPages is 2\./.test(spot)), obs.blindSpots.join('\n')).toBe(true);
  });

  it('S13 --delay pauses before every page, so that a live site is read slowly', () => {
    const w = workdir('scan-slow', 'empty');
    const took = (delay: string) => {
      must(w.run('scan', '--delay', delay));
      const obs = w.read<Observation>('observation.json');
      expect(obs.health.ok).toBe(true);
      expect(obs.pages).toHaveLength(2);
      return Date.parse(obs.finishedAt) - Date.parse(obs.startedAt);
    };
    const fast = took('0');
    const slow = took('1000');
    // Two pages, a pause of a second before each. The browser's own start varies by far less.
    expect(slow - fast, `without a pause ${fast} ms, with one ${slow} ms`).toBeGreaterThanOrEqual(1800);
  });

  it('S14 the two options belong to scan and run only', () => {
    const w = workdir('scan-options', 'empty');
    must(w.run('diff', '--max-pages', '5'), EXIT.usage);
    must(w.run('init', '--delay', '100'), EXIT.usage);
  });
});
