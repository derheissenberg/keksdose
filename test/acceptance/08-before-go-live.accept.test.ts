// G · Before the go-live: the check for the site's own pull requests. It visits a local build, and it
// fails for exactly one reason: something is stored without the consent it needs.
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { FindingsFile } from '../../src/contract.js';
import { EXIT } from '../../src/contract.js';
import { COPY, REPO, confirmAll, fixture, must, workdir, type Workdir } from '../helpers/kit.js';

const WORKFLOW = readFileSync(path.join(REPO, 'action/keksdose.yml'), 'utf8');

/** One job of the workflow as text. The file has two spaces per level, which is all this reads. */
const job = (name: string) => new RegExp(`^  ${name}:\\n((?:    .*\\n|\\n)+)`, 'm').exec(WORKFLOW)?.[1] ?? '';
/** The script of the named step. */
const script = (text: string, step: string) => {
  const found = new RegExp(`- name: ${step}\\n(?:        .*\\n)*?        run: \\|\\n((?:          .*\\n|\\n)+)`).exec(text);
  if (!found) throw new Error(`action/keksdose.yml has no step "${step}"`);
  return found[1]!.replace(/^ {10}/gm, '');
};

describe('G · the check before the go-live', () => {
  let w: Workdir;

  beforeAll(async () => {
    await fixture.reset();
    // Three pages are enough here. E1 to E3 look at all of them.
    w = workdir('before-go-live', 'gated', { crawl: { sitemap: true, follow: false, maxPages: 3 } });
    must(w.run('scan'));
    must(w.run('init'));
    confirmAll(w);
  });
  afterEach(() => fixture.reset());

  it('G1 passes when nothing is stored without consent, and names the other findings without failing for them', async () => {
    await fixture.set('gated', { lang: 'short' });
    const result = must(w.run('check', '--target', COPY));
    const { findings } = w.read<FindingsFile>('findings.json');
    expect(findings.map((f) => f.kind)).toContain('CHANGED');
    expect(findings.map((f) => f.kind)).not.toContain('LEAK');
    expect(result.stdout).toMatch(/Nothing was stored without consent/);
    expect(result.stdout).toMatch(/do not fail this check/);
    expect(result.stdout).not.toMatch(/compliant|konform/i);
    // A copy says nothing about the site itself, so nothing counts towards GONE.
    expect(w.has('state.json')).toBe(false);
  });

  it('G2 fails when the build stores something without consent, and names it', async () => {
    await fixture.set('gated', { plant: 'fx_too_early' });
    const result = w.run('check', '--target', COPY);
    expect(result.code).toBe(EXIT.findings);
    expect(result.stdout).toMatch(/Stored without consent/);
    expect(result.stdout).toContain('fx_too_early');
  });

  it('G3 a build it cannot see is no pass', async () => {
    await fixture.set('gated', { down: true });
    expect(w.run('check', '--target', COPY).code).toBe(EXIT.unhealthy);
  });

  it('G4 wants a copy and a register: the site itself is what "run" is for', () => {
    const site = w.run('check');
    expect(site.code).toBe(EXIT.usage);
    expect(site.stderr).toMatch(/--target/);
    const empty = workdir('before-go-live-empty', 'gated');
    const none = empty.run('check', '--target', COPY);
    expect(none.code).toBe(EXIT.usage);
    expect(none.stderr).toMatch(/init/);
  });

  describe('the job in action/keksdose.yml', () => {
    const run = (env: Record<string, string>) => {
      // Stands in for the installed package: "npx keksdose ..." is the CLI built here.
      const bin = path.join(w.dir, 'bin');
      mkdirSync(bin, { recursive: true });
      writeFileSync(path.join(bin, 'npx'), `#!/bin/bash\nshift\nexec "${process.execPath}" "${path.join(REPO, 'dist/cli.js')}" "$@"\n`);
      chmodSync(path.join(bin, 'npx'), 0o755);
      const summary = path.join(w.dir, 'summary.md');
      writeFileSync(summary, '');
      const result = spawnSync('bash', ['-e', '-c', script(job('before-go-live'), 'Start the site and check it')], {
        cwd: w.dir,
        encoding: 'utf8',
        env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, START: 'sleep 1', ADDRESS: COPY, WAIT: '3', GITHUB_STEP_SUMMARY: summary, ...env },
      });
      return { code: result.status, text: result.stdout + result.stderr, summary: readFileSync(summary, 'utf8') };
    };

    it('G5 fails with the report in its summary when the build stores something too early, and passes otherwise', async () => {
      expect(run({}).code).toBe(0);
      await fixture.set('gated', { plant: 'fx_too_early' });
      const failed = run({});
      expect(failed.code).toBe(1);
      expect(failed.summary).toContain('fx_too_early');
    });

    it('G6 fails and shows what the site said when the site does not start', () => {
      const dead = run({ START: 'echo "port is taken"; exit 1', ADDRESS: 'http://127.0.0.1:9' });
      expect(dead.code).not.toBe(0);
      expect(dead.text).toMatch(/did not answer/);
      expect(dead.text).toContain('port is taken');
    });

    it('G7 may only read, and neither job runs for the event of the other', () => {
      const check = job('before-go-live');
      const daily = job('cookies');
      expect(WORKFLOW).toMatch(/^ {2}pull_request:/m);
      expect(WORKFLOW).not.toMatch(/pull_request_target/);
      expect(check).toMatch(/if: github\.event_name == 'pull_request'/);
      expect(check).toMatch(/permissions:\n {6}contents: read\n/);
      expect(check).not.toMatch(/: write|github\.token|secrets\./);
      expect(daily).toMatch(/if: github\.event_name != 'pull_request'/);
      expect(daily).toMatch(/contents: write\n {6}pull-requests: write/);
      // Rights are given per job, so that the check never inherits those of the daily run.
      expect(WORKFLOW).not.toMatch(/^permissions:/m);
    });
  });
});
