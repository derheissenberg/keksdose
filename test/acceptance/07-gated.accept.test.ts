// E · End to end on the gated shop: scanner, register, notice, tag manager audit and
// consent script together. This is the picture of a site that is in order: every consent
// state stores exactly what it should, and the daily run has nothing to say.
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import type { ConsentConfig, FindingsFile, Observation, Register } from '../../src/contract.js';
import { COPY, FIXTURES, REPO, confirmAll, expectedIds, expectedRegister, expectedStates, expectedThirdPartyHosts, fixture, idOf, idsInState, must, origin, proposedCategory, workdir, type Workdir } from '../helpers/kit.js';

describe('E · the gated shop, end to end', () => {
  let w: Workdir;
  let obs: Observation;

  beforeAll(async () => {
    await fixture.reset();
    w = workdir('gated', 'gated', { gtm: { containerId: 'GTM-FXGATED', export: path.join(FIXTURES, 'gtm/export-gated.json') } });
    must(w.run('scan'));
    obs = w.read<Observation>('observation.json');
  });

  it('E1 scans every consent state by clicking the real banner', () => {
    expect(obs.health.ok).toBe(true);
    expect([...obs.states].sort()).toEqual([...expectedStates('gated')].sort());
  });

  it('E2 each state stores exactly what it should, and nothing else', () => {
    for (const state of expectedStates('gated')) {
      expect(idsInState(obs.items, state), `items in ${state}`).toEqual(expectedIds('gated', state));
    }
  });

  it('E3 third parties are contacted only in the states that allow them', () => {
    for (const state of expectedStates('gated')) {
      const third = obs.hosts.filter((h) => h.party === 'third' && h.states.includes(state)).map((h) => h.host).sort();
      expect(third, `third-party hosts in ${state}`).toEqual(expectedThirdPartyHosts('gated', state));
    }
  });

  it('E4 the register classifies every item, including the consent cookie itself', () => {
    must(w.run('init'));
    const register = w.read<Register>('register.json');
    const byId = new Map(register.items.map((item) => [item.id, item]));
    const want = expectedRegister('gated');
    expect([...byId.keys()].sort()).toEqual(want.map(idOf).sort());
    for (const item of want) {
      expect(byId.get(idOf(item))!.category, `category of ${idOf(item)}`).toBe(proposedCategory(item));
      expect(byId.get(idOf(item))!.vendor, `vendor of ${idOf(item)}`).toBe(item.vendor);
    }
  });

  it('E5 the consent config is generated from the register and matches what the page runs on', () => {
    // What nobody has confirmed as necessary is not shown as necessary. Only the script's own cookie is, which the script itself writes.
    must(w.run('consent-config'));
    expect(w.read<ConsentConfig>('consent-config.json').items.filter((item) => item.category === 'necessary').map((item) => item.pattern)).toEqual(['keksdose_consent']);
    confirmAll(w);
    must(w.run('consent-config'));
    const made = w.read<ConsentConfig>('consent-config.json');
    const page = JSON.parse(readFileSync(path.join(FIXTURES, 'site/consent-config.gated.json'), 'utf8')) as ConsentConfig;
    const key = (item: { kind: string; pattern: string; category: string }) => `${item.category} ${item.kind}:${item.pattern}`;
    expect(made.schema).toBe('keksdose/consent-config@1');
    expect(made.mode).toBe('after-consent');
    expect([...made.categories].sort()).toEqual([...page.categories].sort());
    expect(made.items.map(key).sort()).toEqual(page.items.map(key).sort());
    expect(made.gtm?.id).toBe('GTM-FXGATED');
    expect(made.version).toBeTruthy();
    must(w.run('consent-config'));
    expect(w.read<ConsentConfig>('consent-config.json').version).toBe(made.version);
  });

  it('E6 once a person has confirmed the register, the daily run is silent: exit 0, no findings', () => {
    // What the review of the first pull request does: a person confirms every entry.
    confirmAll(w);
    must(w.run('notice', '--write'));

    must(w.run('run'));
    const file = w.read<FindingsFile>('findings.json');
    expect(file.health.ok).toBe(true);
    expect(file.findings).toEqual([]);
    must(w.run('gtm', 'audit'));
  });

  it('E7 and it speaks up the day the site changes', async () => {
    await fixture.set('gated', { extra: true });
    must(w.run('run'), 1);
    const kinds = w.read<FindingsFile>('findings.json').findings.map((f) => `${f.kind} ${f.item}`).sort();
    // A new cookie that nobody knows, stored before any choice.
    expect(kinds).toEqual(['LEAK cookie:fx_new@gated.localhost', 'NEW cookie:fx_new@gated.localhost', 'UNCLASSIFIED cookie:fx_new@gated.localhost']);
    await fixture.reset();
  });

  // Added 2026-12-31. The cookie data labels this tracking cookie of Hotjar "Functional", which there means necessary.
  it('E13 does not take a new tracking cookie for necessary because the cookie data says so', async () => {
    const register = w.text('register.json');
    const hotjar = 'cookie:_hjSessionUser_*@gated.localhost';
    await fixture.set('gated', { plant: '_hjSessionUser_1234' });
    try {
      must(w.run('run'), 1);
      const { findings } = w.read<FindingsFile>('findings.json');
      // Its German purpose is missing as well, and that is said on the same day.
      expect(findings.map((f) => `${f.kind} ${f.item ?? String(f.details?.reason)}`).sort()).toEqual([`LEAK ${hotjar}`, `NEW ${hotjar}`, 'NOTICE translation-missing', `UNCONFIRMED ${hotjar}`]);
      const report = w.text('report.md');
      expect(report).toContain('## Questions for you');
      expect(report).toMatch(/Hotjar[\s\S]*open-cookie-database[\s\S]*confidence/);

      must(w.run('update'));
      expect(w.read<Register>('register.json').items.find((item) => item.id === hotjar)).toMatchObject({ category: 'unclassified', status: 'proposed', vendorName: 'Hotjar', consent: [], classification: { suggested: 'necessary' } });
      must(w.run('consent-config'));
      expect(w.text('consent-config.json')).not.toContain('_hjSessionUser_');
      const rows = JSON.parse(must(w.run('notice', '--lang', 'de', '--format', 'json')).stdout) as Array<{ name: string; categoryLabel: string }>;
      expect(rows.find((row) => row.name === '_hjSessionUser_*')!.categoryLabel).toBe('Nicht eingeordnet');
    } finally {
      await fixture.reset();
      w.write('register.json', JSON.parse(register));
      must(w.run('consent-config'));
    }
  });

  // Added for the go-live: the site is tried out on a local build and on a
  // preview before it is released. What is found there has to fit the register made for the real address.
  it('E8 reads a copy of the site under another address (a local build, a preview) as the site itself', () => {
    const counters = w.text('state.json');
    must(w.run('run', '--target', COPY));
    const copy = w.read<Observation>('observation.json');
    expect(copy.health.ok).toBe(true);
    expect(copy.site).toBe(origin('gated'));
    expect(copy.target).toBe(COPY);
    // The copy's sitemap names the other address, as a build names the live one. Its pages are visited on the copy.
    expect(copy.pages.map((page) => page.path).sort()).toEqual(obs.pages.map((page) => page.path).sort());
    expect(copy.pages.every((page) => page.url.startsWith(COPY))).toBe(true);
    for (const state of expectedStates('gated')) {
      expect(idsInState(copy.items, state), `items in ${state}`).toEqual(expectedIds('gated', state));
    }
    expect(copy.hosts.map((host) => host.host)).not.toContain('copy.localhost');
    expect(copy.items.every((item) => item.setBy.host !== 'copy.localhost')).toBe(true);
    expect(w.read<FindingsFile>('findings.json').findings).toEqual([]);
    // Another address says nothing about what the site itself still stores: nothing counts towards GONE.
    expect(w.text('state.json')).toBe(counters);
    // Nor can it found a register: on the copy, a cookie for the whole domain and one for the host look alike.
    const init = w.run('init', '--force');
    expect(init.code).toBe(2);
    expect(init.stderr).toMatch(/--target/);
  });

  // Added for the go-live: a legal page that moved is locked by the banner there.
  it('E9 reports a privacy notice that the banner locks, here because it moved to an address the banner does not set free', async () => {
    await fixture.set('gated', { moved: true });
    try {
      must(w.run('run'), 1);
      const findings = w.read<FindingsFile>('findings.json').findings;
      expect(findings.map((f) => `${f.kind} ${String(f.details?.reason)}`)).toEqual(['NOTICE page-locked']);
      expect(findings[0]!.severity).toBe('high');
      expect(findings[0]!.details).toMatchObject({ page: '/privacy', endsOn: '/legal/privacy' });
      expect(findings[0]!.message).toMatch(/\/legal\/privacy/);
      const privacy = w.read<Observation>('observation.json').legalPages!.find((page) => page.what === 'privacy')!;
      expect(privacy.locked).toBe(true);
    } finally {
      await fixture.reset();
    }
  });

  // Added after the go-live review (2026-12-25): on stefanheissenberg.de the legal pages are in the
  // sitemap and linked from every page, and with 14 pages one that fails still leaves the scan healthy.
  it('E10 reports a linked legal page that answers 404, also when the scan stays healthy without it', async () => {
    const big = workdir('gated-imprint-gone', 'gated', {
      consent: { adapter: 'keksdose', imprintUrl: '/imprint' },
      health: { minPageSuccess: 0.8 },
      gtm: { containerId: 'GTM-FXGATED', export: path.join(FIXTURES, 'gtm/export-gated.json') },
    });
    must(big.run('scan'));
    must(big.run('init'));
    await fixture.set('gated', { missing: ['/imprint'] });
    try {
      must(big.run('run'), 1);
      const file = big.read<FindingsFile>('findings.json');
      expect(file.health.ok).toBe(true);
      const missing = file.findings.filter((f) => f.kind === 'NOTICE' && f.details?.reason === 'page-missing');
      expect(missing.map((f) => f.details?.page)).toEqual(['/imprint']);
      expect(big.read<Observation>('observation.json').legalPages!.find((page) => page.what === 'imprint')).toMatchObject({ ok: false, status: 404 });
    } finally {
      await fixture.reset();
    }
  });

  // Added after the go-live review (2026-12-25): a 404 page of the site carries the banner too.
  it('E11 does not take a journey whose start page is missing for one the banner locked', () => {
    const lost = workdir('gated-journey-gone', 'gated', {
      states: ['fresh'],
      journeys: [{ name: 'gone', url: '/no-such-page', steps: [{ click: '#add-to-cart' }] }],
    });
    const result = lost.run('scan');
    expect(result.code).toBe(3);
    const obs = lost.read<Observation>('observation.json');
    expect(obs.health.ok).toBe(false);
    expect(obs.health.reasons.join(' ')).toMatch(/"gone".*404/);
    expect(obs.blindSpots.join(' ')).not.toMatch(/ran in full/);
  });

  // Added 2026-12-31: a host that installs from its cache can put an old consent script live.
  it('E12 reports a consent script of another version than the tool, and one too old to say its version', async () => {
    const { version } = JSON.parse(readFileSync(path.join(REPO, 'package.json'), 'utf8')) as { version: string };
    expect(obs.consentScript).toEqual({ version });
    const old = workdir('gated-old-script', 'gated', { states: ['fresh'], gtm: { containerId: 'GTM-FXGATED', export: path.join(FIXTURES, 'gtm/export-gated.json') } });
    must(old.run('scan'));
    must(old.run('init'));
    try {
      for (const [script, seen] of [['0.0.1', '0.0.1'], ['none', null]] as const) {
        await fixture.set('gated', { script });
        must(old.run('run'), 1);
        expect(old.read<Observation>('observation.json').consentScript).toEqual({ version: seen });
        const found = old.read<FindingsFile>('findings.json').findings.filter((f) => f.details?.reason === 'script-outdated');
        expect(found).toMatchObject([{ kind: 'NOTICE', severity: 'high', details: { live: seen, tool: version } }]);
        expect(old.text('report.md')).toContain(found[0]!.message);
      }
    } finally {
      await fixture.reset();
    }
  });

  // Added 2026-12-31: the day a site that only informs gets its first entry that needs consent.
  it('E14 says that the note has to become a question, and what has to change in the page for it', async () => {
    const quiet = { consent: { adapter: 'keksdose', inform: true, imprintUrl: '/imprint' } } as const;
    const n = workdir('gated-note', 'gated', quiet);
    await fixture.set('gated', { note: true, unlinked: true });
    try {
      must(n.run('scan'));
      must(n.run('init'));
      confirmAll(n);
      must(n.run('consent-config'));
      must(n.run('notice', '--write'));
      expect(n.read<ConsentConfig>('consent-config.json')).toMatchObject({ inform: true, categories: ['necessary'] });
      // Nothing needs consent, so neither "defer" nor the missing link is anybody's problem.
      must(n.run('run'));

      await fixture.set('gated', { plant: '_clck' });
      must(n.run('run'), 1);
      const { findings } = n.read<FindingsFile>('findings.json');
      const switched = ['question-starts', 'script-not-first', 'settings-link-missing'].flatMap((reason) => findings.filter((f) => f.details?.reason === reason));
      const pages = n.read<Observation>('observation.json').pages.map((page) => page.path).sort();
      expect(switched.map((f) => f.details!.reason)).toEqual(['question-starts', 'script-not-first', 'settings-link-missing']);
      expect(switched[1]!.details).toMatchObject({ how: 'defer' });
      for (const finding of switched.slice(1)) expect([...(finding.details!.pages as string[])].sort()).toEqual(pages);
      for (const finding of switched) expect(n.text('report.md')).toContain(finding.message);

      must(n.run('update'));
      must(n.run('consent-config'));
      const asks = n.read<ConsentConfig>('consent-config.json');
      expect(asks).not.toHaveProperty('inform');
      expect(asks.categories).toEqual(['necessary', 'analytics']);
      // The change is in the register now and not yet live. The report keeps saying so.
      must(n.run('diff'), 1);
      expect(n.read<FindingsFile>('findings.json').findings.some((f) => f.details?.reason === 'question-starts')).toBe(true);
    } finally {
      await fixture.reset();
    }
  });

  it('E15 sees a file of somebody else in front of the consent script', async () => {
    const n = workdir('gated-behind', 'gated', { states: ['fresh'] });
    await fixture.set('gated', { place: 'behind' });
    try {
      must(n.run('scan'));
      expect(n.read<Observation>('observation.json').consentPages![0]).toMatchObject({ script: 'late', before: [expect.stringContaining('//tracker.localhost')], asks: true, link: true });
    } finally {
      await fixture.reset();
    }
  });
});
