// R · The register and the diff: the cookie database that maintains itself.
// Each test starts from a fresh scan and a fresh register of the leaky shop.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Finding, FindingsFile, Register, StateFile } from '../../src/contract.js';
import { EXIT } from '../../src/contract.js';
import { confirmAll, expectedIds, expectedItems, expectedRegister, fixture, idOf, must, proposedCategory, workdir, type Workdir } from '../helpers/kit.js';

const LEAKY = 'leaky.localhost';
const id = (kind: string, pattern: string, domain = LEAKY) => `${kind}:${pattern}@${domain}`;
const of = (findings: Finding[], kind: Finding['kind']) => findings.filter((f) => f.kind === kind);
const items = (findings: Finding[], kind: Finding['kind']) => of(findings, kind).map((f) => f.item).sort();
const registerBytes = (w: Workdir) => readFileSync(path.join(w.data, 'register.json'), 'utf8');

function start(name: string): Workdir {
  const w = workdir(name, 'leaky');
  must(w.run('scan'));
  must(w.run('init'));
  return w;
}

describe('R · register and diff', () => {
  beforeEach(() => fixture.reset());
  afterEach(() => fixture.reset());

  it('R1 init writes one proposed entry per stored item, classified from the knowledge base', () => {
    const w = start('register-init');
    const register = w.read<Register>('register.json');
    expect(register.schema).toBe('keksdose/register@1');
    expect(register.items.map((item) => item.id).sort()).toEqual(expectedIds('leaky', 'fresh'));
    const byId = new Map(register.items.map((item) => [item.id, item]));
    for (const want of expectedRegister('leaky')) {
      const got = byId.get(idOf(want))!;
      expect(got.category, `category of ${got.id}`).toBe(proposedCategory(want));
      expect(got.classification.suggested, `suggestion for ${got.id}`).toBe(want.category === 'necessary' ? 'necessary' : undefined);
      expect(got.vendor, `vendor of ${got.id}`).toBe(want.vendor);
      expect(got.status, `status of ${got.id}`).toBe('proposed');
    }
    const mystery = byId.get(id('cookie', 'fx_mystery'))!;
    expect(mystery.classification.source).toBe('none');
    expect(mystery.consent).toEqual([]);
    expect(byId.get(id('cookie', '_ga'))!.consent).toEqual(['analytics_storage']);
    expect(byId.get(id('cookie', '_ga'))!.lifetime.declared).toBe('2 years');
    expect(byId.get(id('cookie', '_ga'))!.lifetime.observedDays).toBe(400);
  });

  it('R2 init refuses to overwrite a register, and diff refuses to run without one', () => {
    const w = start('register-guard');
    must(w.run('init'), EXIT.usage);
    const bare = workdir('register-missing', 'leaky');
    must(bare.run('scan'));
    must(bare.run('diff'), EXIT.usage);
  });

  it('R3 the first diff reports every item that is stored without consent, the unknown one, and what a person must confirm', () => {
    const w = start('register-first-diff');
    must(w.run('diff'), EXIT.findings);
    const file = w.read<FindingsFile>('findings.json');
    expect(file.schema).toBe('keksdose/findings@1');
    expect(file.health.ok).toBe(true);

    // LEAK: everything that was there before any choice. The unknown cookie counts, and since 2026-12-31 also
    // what the cookie data calls necessary, as long as no person has confirmed it.
    const leaks = expectedIds('leaky', 'fresh');
    expect(items(file.findings, 'LEAK')).toEqual(leaks);
    for (const leak of of(file.findings, 'LEAK')) expect(leak.severity).toBe('critical');

    expect(items(file.findings, 'UNCLASSIFIED')).toEqual([id('cookie', 'fx_mystery')]);
    const necessary = expectedItems('leaky', 'fresh').filter((item) => item.category === 'necessary').map(idOf).sort();
    expect(items(file.findings, 'UNCONFIRMED')).toEqual(necessary);
    // Every item nobody has decided is one question to the person who reads the pull request.
    const questions = file.findings.filter((f) => f.details?.question).map((f) => f.item).sort();
    expect(questions).toEqual([...necessary, id('cookie', 'fx_mystery')].sort());

    // Once a person has said yes, the necessary ones are neither a leak nor a question.
    confirmAll(w);
    must(w.run('diff'), EXIT.findings);
    const after = w.read<FindingsFile>('findings.json').findings;
    expect(items(after, 'LEAK')).toEqual(expectedItems('leaky', 'fresh').filter((item) => item.category !== 'necessary').map(idOf).sort());
    expect(items(after, 'UNCONFIRMED')).toEqual([]);
    expect(of(file.findings, 'NEW')).toEqual([]);
    expect(of(file.findings, 'GONE')).toEqual([]);
  });

  it('R4 the report is readable, complete, and never calls a site compliant', () => {
    const w = start('register-report');
    must(w.run('diff'), EXIT.findings);
    const report = w.text('report.md');
    for (const name of ['_ga', '_ga_*', '_gcl_au', 'fx_3p', 'fx_mystery', 'fx_embed']) expect(report, `report mentions ${name}`).toContain(name);
    expect(report).toMatch(/LEAK/);
    expect(report).toMatch(/pages/i);
    expect(report).toMatch(/blind spots|not covered/i);
    expect(report).not.toMatch(/compliant|konform/i);
  });

  it('R5 a new cookie is reported as NEW; run does not touch the register, update adds it as proposed', async () => {
    const w = start('register-new');
    const before = registerBytes(w);
    await fixture.set('leaky', { extra: true });
    must(w.run('run'), EXIT.findings);
    expect(items(w.read<FindingsFile>('findings.json').findings, 'NEW')).toEqual([id('cookie', 'fx_new')]);
    expect(registerBytes(w)).toBe(before);

    must(w.run('update'));
    const register = w.read<Register>('register.json');
    const added = register.items.find((item) => item.id === id('cookie', 'fx_new'))!;
    expect(added.status).toBe('proposed');
    expect(added.category).toBe('unclassified');
    expect(register.items.length).toBe(JSON.parse(before).items.length + 1);
    // update never rewrites what was there.
    for (const old of JSON.parse(before).items) {
      const now = register.items.find((item) => item.id === old.id)!;
      expect(now.category).toBe(old.category);
      expect(now.status).toBe(old.status);
    }
  });

  it('R6 a missing cookie is proposed for retirement only after three healthy scans without it', async () => {
    const w = start('register-gone');
    const gone = id('cookie', '_gcl_au');
    await fixture.set('leaky', { drop: ['_gcl_au'] });
    for (const round of [1, 2]) {
      must(w.run('run'), EXIT.findings);
      expect(items(w.read<FindingsFile>('findings.json').findings, 'GONE'), `round ${round}`).toEqual([]);
      expect(w.read<StateFile>('state.json').misses[gone]).toBe(round);
    }
    must(w.run('run'), EXIT.findings);
    expect(items(w.read<FindingsFile>('findings.json').findings, 'GONE')).toEqual([gone]);
    // Nothing is ever deleted by the tool.
    must(w.run('update'));
    const entry = w.read<Register>('register.json').items.find((item) => item.id === gone)!;
    expect(entry.status).toBe('retire-proposed');
    // When it comes back, the count starts again.
    await fixture.reset();
    must(w.run('run'), EXIT.findings);
    expect(w.read<StateFile>('state.json').misses[gone] ?? 0).toBe(0);
  });

  it('R7 an unhealthy scan fails loudly and changes nothing', async () => {
    const w = start('register-unhealthy');
    must(w.run('run'), EXIT.findings);
    const register = registerBytes(w);
    const state = w.read<StateFile>('state.json');
    await fixture.set('leaky', { down: true });
    must(w.run('run'), EXIT.unhealthy);
    const file = w.read<FindingsFile>('findings.json');
    expect(file.health.ok).toBe(false);
    expect(file.findings).toEqual([]);
    expect(w.text('report.md')).toMatch(/unhealthy/i);
    expect(registerBytes(w)).toBe(register);
    const after = w.read<StateFile>('state.json');
    expect(after.misses).toEqual(state.misses);
    expect(after.lastHealthyScan).toBe(state.lastHealthyScan);
  });

  it('R8 a changed lifetime is reported as CHANGED, with the old and the new value', async () => {
    const w = start('register-changed');
    await fixture.set('leaky', { lang: 'short' });
    must(w.run('run'), EXIT.findings);
    const changed = of(w.read<FindingsFile>('findings.json').findings, 'CHANGED');
    expect(changed.map((f) => f.item)).toEqual([id('cookie', 'fx_lang')]);
    expect(changed[0]!.details).toMatchObject({ from: 30, to: 1 });
  });

  it('R9 two runs on an unchanged site report the same findings', () => {
    const w = start('register-stable');
    const signature = () => w.read<FindingsFile>('findings.json').findings.map((f) => `${f.kind} ${f.item ?? f.tag?.id ?? ''}`).sort();
    must(w.run('run'), EXIT.findings);
    const first = signature();
    must(w.run('run'), EXIT.findings);
    expect(signature()).toEqual(first);
  });
});
