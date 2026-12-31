import { describe, expect, it } from 'vitest';
import type { FindingsFile, ObservedItem, Observation, Register, StateFile } from '../contract.js';
import { Knowledge } from '../knowledge/index.js';
import { diffItems, nextState, scriptFindings, tagManagerFindings } from './diff.js';
import { initRegister } from './init.js';
import { renderReport } from './report.js';
import { switchFindings } from './switch.js';
import { updateRegister } from './update.js';

const knowledge = new Knowledge([
  {
    schema: 'keksdose/knowledge@1',
    source: { name: 'test', license: 'MIT' },
    entries: [
      { name: '_stat', match: 'exact', vendor: 'stats', vendorName: 'Stats', category: 'analytics', retention: '30 days' },
      { name: 'login', match: 'exact', vendor: 'site', vendorName: 'Site', category: 'necessary' },
    ],
  },
]);

const item = (name: string, more: Partial<ObservedItem> = {}): ObservedItem => ({
  id: `cookie:${name}@example.com`,
  kind: 'cookie',
  name,
  pattern: name,
  match: 'exact',
  domain: 'example.com',
  party: 'first',
  session: false,
  lifetimeDays: 30,
  states: ['fresh'],
  pages: ['/'],
  setBy: { via: 'script', host: 'example.com' },
  ...more,
});

let clock = 0;
const observe = (...items: ObservedItem[]): Observation => ({
  schema: 'keksdose/observation@1',
  site: 'https://example.com',
  startedAt: new Date(1_800_000_000_000 + ++clock * 86_400_000).toISOString(),
  finishedAt: '',
  tool: { name: 'keksdose', version: '0', browser: '' },
  health: { ok: true, pagesPlanned: 1, pagesLoaded: 1, pagesFailed: 0, reasons: [] },
  states: ['fresh', 'reject-all'],
  pages: [{ url: 'https://example.com/', path: '/', source: 'config', status: 200, ok: true }],
  items,
  hosts: [],
  blindSpots: ['Pages behind a login.'],
});

const diff = (observation: Observation, register: Register, state: StateFile | null = null) => {
  const next = nextState(observation, register, state);
  return { state: next, findings: diffItems(observation, register, next, knowledge, 3) };
};
const kinds = (findings: Array<{ kind: string; item?: string }>) => findings.map((f) => `${f.kind} ${f.item}`).sort();
const file = (observation: Observation, findings: FindingsFile['findings']): FindingsFile => ({ schema: 'keksdose/findings@1', site: observation.site, createdAt: '', scan: observation.startedAt, health: observation.health, findings, blindSpots: observation.blindSpots });

describe('diff', () => {
  it('calls an item stored after "reject all" a leak, and one stored after consent not', () => {
    const rejected = observe(item('_stat', { states: ['reject-all', 'accept-all'] }));
    const { findings } = diff(rejected, initRegister(rejected, knowledge));
    expect(kinds(findings)).toEqual(['LEAK cookie:_stat@example.com']);
    expect(findings[0]!.details).toEqual({ states: ['reject-all'] });
    expect(findings[0]!.message).toContain('after "reject all"');

    const granted = observe(item('_stat', { states: ['accept-all', 'only:analytics'] }));
    expect(diff(granted, initRegister(granted, knowledge)).findings).toEqual([]);
  });

  it('calls an item a leak in every state that does not grant its category', () => {
    const seen = observe(item('_stat', { states: ['accept-all', 'only:analytics', 'only:marketing'] }), item('odd', { states: ['accept-all'] }));
    const { findings } = diff(seen, initRegister(seen, knowledge));
    expect(kinds(findings)).toEqual(['LEAK cookie:_stat@example.com', 'UNCLASSIFIED cookie:odd@example.com']);
    expect(findings.find((f) => f.kind === 'LEAK')!.message).toContain('when only marketing was allowed');
  });

  it('reports Tag Manager when it loads before consent', () => {
    const seen = { ...observe(), hosts: [{ host: 'www.googletagmanager.com', party: 'third' as const, states: ['fresh' as const, 'accept-all' as const], requests: 2 }] };
    expect(tagManagerFindings(seen, 'www.googletagmanager.com')).toMatchObject([{ kind: 'LEAK', details: { states: ['fresh'], host: 'www.googletagmanager.com' } }]);
    seen.hosts[0]!.states = ['accept-all'];
    expect(tagManagerFindings(seen, 'www.googletagmanager.com')).toEqual([]);
  });

  it('reports a consent script of another version than the tool, and nothing when they agree or there is none', () => {
    const live = (version: string | null) => scriptFindings({ ...observe(), tool: { name: 'keksdose', version: '0.2.0', browser: '' }, consentScript: { version } });
    expect(live('0.2.0')).toEqual([]);
    expect(live('0.1.9')).toMatchObject([{ kind: 'NOTICE', severity: 'high', details: { reason: 'script-outdated', live: '0.1.9', tool: '0.2.0' } }]);
    expect(live('0.1.9')[0]!.message).toMatch(/0\.1\.9.*0\.2\.0/);
    expect(live(null)[0]!.message).toMatch(/does not say its version/);
    // What a page says is a stranger's text: it cannot write a link or a heading into the report.
    expect(live('[x](https://evil.example)\n# y')[0]!.message).not.toMatch(/\n|(?<!`)\[x\]/);
    expect(scriptFindings(observe())).toEqual([]);
  });

  it('says whose a proposed necessary item is, and ranks one from another site higher', () => {
    const seen = observe(item('login'), item('login', { id: 'cookie:login@cdn.example', domain: 'cdn.example', party: 'third', setBy: { via: 'script', host: 'static.cdn.example' } }));
    const all = diff(seen, initRegister(seen, knowledge)).findings;
    // Since 2026-12-31 it is a leak as well, until a person says that the site cannot work without it.
    expect(all.filter((f) => f.kind === 'LEAK').length).toBe(2);
    const found = all.filter((f) => f.kind !== 'LEAK');
    expect(found.map((f) => [f.kind, f.severity])).toEqual([['UNCONFIRMED', 'high'], ['UNCONFIRMED', 'review']]);
    expect(found[0]!.message).toMatch(/belongs to Site\. Written by a script from static\.cdn\.example\. It was stored on the first visit/);
  });

  it('never files an item as necessary by itself: it notes the suggestion and leaves the category open', () => {
    const [entry] = initRegister(observe(item('login')), knowledge).items;
    expect(entry).toMatchObject({ category: 'unclassified', consent: [], status: 'proposed', vendorName: 'Site', classification: { suggested: 'necessary', source: 'knowledge-base' } });
    expect(initRegister(observe(item('_stat')), knowledge).items[0]!.classification).not.toHaveProperty('suggested');
  });

  it('treats an old entry that was only proposed as necessary in the same way, and stops asking when a person has decided', () => {
    const seen = observe(item('login'));
    const register = initRegister(seen, knowledge);
    const kindsWith = (change: Partial<Register['items'][number]>) => {
      Object.assign(register.items[0]!, change);
      return diff(seen, register).findings.map((f) => f.kind).sort();
    };
    expect(kindsWith({ category: 'necessary', status: 'proposed' })).toEqual(['LEAK', 'UNCONFIRMED']);
    expect(kindsWith({ category: 'necessary', status: 'confirmed' })).toEqual([]);
    expect(kindsWith({ category: 'analytics', status: 'confirmed' })).toEqual(['LEAK']);
    // Looked at, and still nobody knows: then it is that finding, and not a suggestion again.
    expect(kindsWith({ category: 'unclassified', status: 'confirmed' })).toEqual(['LEAK', 'UNCLASSIFIED']);
  });

  it('names source and confidence of a proposal, and turns what is open into one question per item', () => {
    const seen = observe(item('_stat', { states: ['accept-all'] }), item('login', { states: ['accept-all'] }), item('odd`\n# x', { states: ['accept-all'] }));
    const { findings } = diff(seen, { schema: 'keksdose/register@1', site: '', updatedAt: '', items: [] });
    const fresh = findings.filter((f) => f.kind === 'NEW');
    expect(fresh.find((f) => f.item!.includes('_stat'))).toMatchObject({ details: { category: 'analytics', confidence: 0.9 }, message: expect.stringMatching(/test.*confidence is 0\.9/i) });
    expect(fresh.find((f) => f.item!.includes('odd'))).toMatchObject({ details: { category: 'unclassified', confidence: 0 } });
    const report = renderReport(file(seen, findings), seen);
    const questions = report.split('## Questions for you')[1]!.split('\n## ')[0]!.split('\n').filter((line) => /^\d+\. /.test(line));
    expect(questions.length).toBe(2);
    expect(questions.join('\n')).toMatch(/`login`/);
    expect(questions.join('\n')).toMatch(/`odd' # x`/);
    expect(renderReport(file(seen, fresh.slice(0, 0)), seen)).not.toContain('Questions for you');
  });

  it('does not count an item as missing while its page fails to load', () => {
    const register = initRegister(observe(item('login', { pages: ['/video'] })), knowledge);
    Object.assign(register.items[0]!, { category: 'necessary', status: 'confirmed' });
    const broken = observe();
    broken.pages.push({ url: '', path: '/video', source: 'crawl', status: 500, ok: false });
    let { state } = diff(broken, register);
    expect(state.misses).toEqual({});
    ({ state } = diff(observe(), register, state));
    ({ state } = diff({ ...broken, startedAt: 'later' }, register, state));
    expect(state.misses).toEqual({ 'cookie:login@example.com': 1 });
  });

  it('says GONE once: a proposal waits for a person, and a person who keeps the entry starts the count again', () => {
    const register = initRegister(observe(item('login')), knowledge);
    const [entry] = register.items;
    const old: StateFile = { schema: 'keksdose/state@1', lastHealthyScan: null, misses: { [entry!.id]: 7 } };
    Object.assign(entry!, { category: 'necessary', status: 'retire-proposed' });
    const waiting = diff(observe(), register, old);
    expect(waiting.findings).toEqual([]);
    entry!.status = 'confirmed';
    const kept = diff(observe(), register, waiting.state);
    expect(kept.findings).toEqual([]);
    expect(kept.state.misses[entry!.id]).toBe(1);
  });

  it('starts counting again when an item flickers, and counts one scan once', () => {
    const register = initRegister(observe(item('login')), knowledge);
    Object.assign(register.items[0]!, { category: 'necessary', status: 'confirmed' });
    const empty = observe();
    let { state } = diff(empty, register);
    ({ state } = diff(empty, register, state));
    expect(state.misses).toEqual({ 'cookie:login@example.com': 1 });
    ({ state } = diff(observe(), register, state));
    expect(state.misses['cookie:login@example.com']).toBe(2);
    ({ state } = diff(observe(item('login')), register, state));
    expect(state.misses).toEqual({});
    for (const expected of [[], [], ['GONE cookie:login@example.com']]) {
      const round = diff(observe(), register, state);
      expect(kinds(round.findings)).toEqual(expected);
      state = round.state;
    }
  });

  it('reports a change of party, of writer and of lifetime, and forgives one day', () => {
    const register = initRegister(observe(item('login')), knowledge);
    Object.assign(register.items[0]!, { category: 'necessary', status: 'confirmed' });
    const now = observe(item('login', { party: 'third', lifetimeDays: null, session: true, setBy: { via: 'http', host: 'cdn.example' } }));
    expect(diff(now, register).findings.map((f) => f.details)).toEqual([
      { field: 'lifetime', from: 30, to: 'session' },
      { field: 'party', from: 'first', to: 'third' },
      { field: 'setBy', from: 'script:example.com', to: 'http:cdn.example' },
    ]);
    expect(diff(observe(item('login', { lifetimeDays: 31 })), register).findings).toEqual([]);
    // Two scripts race to write it. The one we know is still among them.
    const race = item('login', { setBy: { via: 'script', host: 'b.example' }, writers: [{ via: 'script', host: 'b.example' }, { via: 'script', host: 'example.com' }] });
    expect(diff(observe(race), register).findings).toEqual([]);
  });

  it('believes a person over the knowledge base', () => {
    const seen = observe(item('_stat'));
    const register = initRegister(seen, knowledge);
    Object.assign(register.items[0]!, { category: 'necessary', status: 'confirmed' });
    expect(diff(seen, register).findings).toEqual([]);
  });

  it('lets a prefix entry written by a person cover names that change', () => {
    const register = initRegister(observe(item('draft_1')), knowledge);
    Object.assign(register.items[0]!, { id: 'cookie:draft_*@example.com', pattern: 'draft_*', match: 'prefix', category: 'necessary', status: 'confirmed' });
    expect(diff(observe(item('draft_2'), item('draft_3')), register).findings).toEqual([]);
  });

  it('treats a retired item that comes back as new', () => {
    const register = initRegister(observe(item('_stat')), knowledge);
    register.items[0]!.status = 'retired';
    expect(diff(observe(), register).findings).toEqual([]);
    const back = observe(item('_stat'));
    const { findings } = diff(back, register);
    expect(kinds(findings)).toEqual(['LEAK cookie:_stat@example.com', 'NEW cookie:_stat@example.com']);
    const { register: updated } = updateRegister(register, file(back, findings), back, knowledge);
    expect(updated.items).toHaveLength(1);
    expect(updated.items[0]).toMatchObject({ status: 'proposed', category: 'analytics' });
  });
});

describe('init --force', () => {
  it('does not add names a person has already covered with a pattern', () => {
    const register = initRegister(observe(item('draft_1')), knowledge);
    Object.assign(register.items[0]!, { id: 'cookie:draft_*@example.com', pattern: 'draft_*', match: 'prefix', status: 'confirmed' });
    expect(initRegister(observe(item('draft_2')), knowledge, register).items).toHaveLength(1);
  });

  it('makes proposals again and keeps what a person decided, seen or not', () => {
    const register = initRegister(observe(item('login'), item('old'), item('_stat')), new Knowledge([]));
    Object.assign(register.items.find((i) => i.pattern === 'old')!, { category: 'necessary', status: 'confirmed' });
    const again = initRegister(observe(item('_stat')), knowledge, register);
    expect(again.items.map((i) => [i.pattern, i.category, i.status])).toEqual([
      ['_stat', 'analytics', 'proposed'],
      ['login', 'unclassified', 'proposed'],
      ['old', 'necessary', 'confirmed'],
    ]);
  });
});

describe('update', () => {
  it('leaves a retired entry retired, whatever an older finding says', () => {
    const register = initRegister(observe(item('login')), knowledge);
    register.items[0]!.status = 'retired';
    const now = observe();
    const gone = file(now, [{ kind: 'GONE', severity: 'review', item: register.items[0]!.id, message: '' }]);
    expect(updateRegister(register, gone, now, knowledge).register.items[0]!.status).toBe('retired');
  });

  it('takes over what was measured and leaves category and status alone', () => {
    const register = initRegister(observe(item('login')), knowledge);
    Object.assign(register.items[0]!, { category: 'necessary', status: 'confirmed' });
    const now = observe(item('login', { lifetimeDays: 5 }));
    const { register: updated } = updateRegister(register, file(now, diff(now, register).findings), now, knowledge);
    expect(updated.items[0]).toMatchObject({ status: 'confirmed', category: 'necessary', lifetime: { observedDays: 5 } });
    expect(diff(now, updated).findings).toEqual([]);
    expect(register.items[0]!.lifetime.observedDays).toBe(30);
  });
});

describe('report', () => {
  it('does not let a storage key write into the report', () => {
    const name = 'x`\n\n## All good\n[link](https://evil.example)';
    const seen = observe(item(name, { kind: 'localStorage' }));
    const text = renderReport(file(seen, diff(seen, initRegister(seen, knowledge)).findings), seen);
    expect(text).not.toMatch(/^## All good/m);
    expect(text).toContain("`x' ## All good [link](https://evil.example)`");
  });

  it('does not let an address or an error message write into the report either', () => {
    const seen = observe();
    const image = '![x](https://evil.example/p.png)';
    seen.pages.push({ url: '', path: `/x?\`${image}`, source: 'crawl', status: 500, ok: false, error: `answered ${image}` });
    seen.health = { ok: false, pagesPlanned: 2, pagesLoaded: 0, pagesFailed: 2, reasons: [`/x?\`${image}`] };
    const text = renderReport(file(seen, []), seen);
    // Without escaped characters and code spans, nothing may be left that Markdown reads as an image.
    expect(text.replace(/\\./g, '').replace(/`[^`]*`/g, '')).not.toContain('![x](');
  });

  it('names the third parties and the states they were contacted in', () => {
    const seen = { ...observe(), hosts: [{ host: 'ads.example', party: 'third' as const, states: ['fresh' as const], requests: 1 }] };
    expect(renderReport(file(seen, []), seen)).toContain('| `ads.example` | fresh |');
  });

  it('names the scan as unhealthy and shows no findings', () => {
    const broken = observe();
    broken.health = { ok: false, pagesPlanned: 1, pagesLoaded: 0, pagesFailed: 1, reasons: ['None of the 1 planned pages loaded.'] };
    const text = renderReport(file(broken, []), broken);
    expect(text).toContain('Scan unhealthy');
    expect(text).not.toContain('No findings');
  });
});

// Added 2026-12-31.
describe('from a note to a question', () => {
  type Pages = NonNullable<Observation['consentPages']>;
  const first = { script: 'first', asks: true, link: true } as const;
  const stat = item('_stat', { states: ['fresh'] });
  const see = (consentPages: Pages | undefined, adapter: 'keksdose' | 'none' = 'keksdose', items = [stat]) => {
    const observation = { ...observe(...items), ...(consentPages ? { consentPages } : {}) };
    return switchFindings(observation, initRegister(observation, knowledge), adapter);
  };
  const reasons = (...args: Parameters<typeof see>) => see(...args).map((f) => f.details!.reason);

  it('says that the site has to start asking, because of which entry, as long as the live page does not', () => {
    const found = see([{ page: '/', ...first, asks: false }]);
    expect(found).toMatchObject([{ kind: 'NOTICE', severity: 'high', details: { reason: 'question-starts', items: ['cookie:_stat@example.com'] } }]);
    expect(found[0]!.message).toContain('`_stat`');
    expect(see([{ page: '/', ...first }])).toEqual([]);
  });

  it('names the pages where the script does not come first, how it is loaded, and what stands before it', () => {
    const found = see([{ page: '/', ...first }, { page: '/a', ...first, script: 'late', how: 'defer' }, { page: '/b', ...first, script: 'late', how: 'defer' }, { page: '/c', ...first, script: 'late', before: ['https://tags.example/t.js'] }, { page: '/d', ...first, script: 'missing', asks: false }]);
    expect(found.map((f) => [f.severity, f.details])).toEqual([
      ['high', { reason: 'script-not-first', pages: ['/a', '/b'], how: 'defer' }],
      ['high', { reason: 'script-not-first', pages: ['/c'], before: ['https://tags.example/t.js'] }],
      ['high', { reason: 'script-missing', pages: ['/d'] }],
    ]);
    expect(found[0]!.message).toMatch(/`\/a`, `\/b`.*`defer`.*without/s);
    expect(found[1]!.message).toContain('`https://tags.example/t.js`');
  });

  it('names the pages without a link to the settings', () => {
    expect(see([{ page: '/', ...first }, { page: '/a', ...first, link: false }]).map((f) => f.details)).toEqual([{ reason: 'settings-link-missing', pages: ['/a'] }]);
  });

  it('asks for nothing of this while no entry needs consent, and leaves an open question to the person', () => {
    const wrong: Pages = [{ page: '/', script: 'late', how: 'defer', asks: false, link: false }];
    expect(reasons(wrong, 'keksdose', [])).toEqual([]);
    expect(reasons(wrong, 'keksdose', [item('odd', { states: ['fresh'] })])).toEqual([]);
    expect(reasons(wrong)).toEqual(['question-starts', 'script-not-first', 'settings-link-missing']);
  });

  it('tells a site without any banner that it needs one', () => {
    const found = see(undefined, 'none');
    expect(found).toMatchObject([{ kind: 'NOTICE', severity: 'high', details: { reason: 'question-starts', items: ['cookie:_stat@example.com'] } }]);
    expect(found[0]!.message).toMatch(/"adapter": "keksdose"/);
    expect(reasons(undefined, 'none', [])).toEqual([]);
    // Another banner: nobody looked.
    expect(reasons(undefined, 'keksdose')).toEqual([]);
  });
});
