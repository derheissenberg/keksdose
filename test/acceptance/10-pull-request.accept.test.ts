// P · The daily pull request. The step of action/keksdose.yml runs as it is, against a git repository
// on this machine. GitHub's command line and the installed package have stand-ins.
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ConsentConfig, Register } from '../../src/contract.js';
import { REPO, confirmAll, fixture, must, workdir, type Workdir } from '../helpers/kit.js';

const WORKFLOW = readFileSync(path.join(REPO, 'action/keksdose.yml'), 'utf8');
const STEP = /- name: Propose the changes\n(?:        .*\n)*?        run: \|\n((?:          .*\n|\n)+)/.exec(WORKFLOW)![1]!.replace(/^ {10}/gm, '');
const COOKIE = 'cookie:_clck@gated.localhost';

describe('P · one pull request with everything in it', () => {
  let w: Workdir;
  let bin: string;
  const gitEnv = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null' };
  const git = (...args: string[]) => {
    const r = spawnSync('git', ['-c', 'user.name=Site', '-c', 'user.email=site@example.com', ...args], { cwd: w.dir, encoding: 'utf8', env: gitEnv });
    if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
    return r.stdout;
  };
  const body = () => readFileSync(path.join(bin, 'body.md'), 'utf8');
  /** One day: a fresh checkout of main, the scan, and the step that proposes. */
  const day = () => {
    git('switch', '-q', 'main');
    must(w.run('run'), 1);
    const r = spawnSync('bash', ['-e', '-c', STEP], { cwd: w.dir, encoding: 'utf8', env: { ...gitEnv, PATH: `${bin}:${process.env.PATH}`, BRANCH: 'keksdose/findings', RUNNER_TEMP: path.join(w.dir, '..', 'pull-request-temp') } });
    if (r.status !== 0) throw new Error(`the step failed:\n${r.stdout}\n${r.stderr}`);
  };
  const part = (title: string) => body().split(`\n## ${title}\n`)[1]?.split('\n## ')[0] ?? '';

  beforeAll(async () => {
    await fixture.reset();
    await fixture.set('gated', { note: true });
    // A shop that stores only what is necessary, says so, and speaks three languages.
    w = workdir('pull-request', 'gated', { languages: ['de', 'en', 'fr'], consent: { adapter: 'keksdose', inform: true, imprintUrl: '/imprint' } });
    must(w.run('scan'));
    must(w.run('init'));
    const register = confirmAll(w);
    for (const item of register.items) if (item.purpose.en) item.purpose.fr = `FR ${item.purpose.en}`;
    w.write('register.json', register);
    must(w.run('language', 'fr'));
    const french = w.read<{ texts: Record<string, { en: string; text: string }> }>('language.fr.json');
    for (const text of Object.values(french.texts)) text.text ||= `FR ${text.en}`;
    w.write('language.fr.json', french);
    must(w.run('notice', '--write'));
    must(w.run('consent-config'));
    must(w.run('run'));

    bin = path.join(w.dir, '..', 'pull-request-bin');
    const remote = path.join(w.dir, '..', 'pull-request-remote.git');
    for (const dir of [bin, remote, path.join(w.dir, '..', 'pull-request-temp')]) rmSync(dir, { recursive: true, force: true });
    mkdirSync(bin, { recursive: true });
    mkdirSync(path.join(w.dir, '..', 'pull-request-temp'));
    writeFileSync(path.join(bin, 'npx'), `#!/bin/bash\nshift\nexec "${process.execPath}" "${path.join(REPO, 'dist/cli.js')}" "$@"\n`);
    // Notes every call, keeps the text of the pull request, and knows whether one is open.
    writeFileSync(path.join(bin, 'gh'), `#!/bin/bash\necho "$1 $2" >> "${bin}/calls"\nif [ "$2" = list ]; then cat "${bin}/open" 2>/dev/null; exit 0; fi\nwhile [ $# -gt 0 ]; do if [ "$1" = --body-file ]; then cp "$2" "${bin}/body.md"; fi; shift; done\necho 7 > "${bin}/open"\n`);
    for (const file of ['npx', 'gh']) chmodSync(path.join(bin, file), 0o755);
    spawnSync('git', ['init', '-q', '--bare', remote], { env: gitEnv });
    git('init', '-q', '-b', 'main');
    git('add', '.');
    git('commit', '-q', '-m', 'The site');
    git('remote', 'add', 'origin', remote);
    git('push', '-q', '-u', 'origin', 'main');
  });
  afterAll(() => fixture.reset());

  it('P1 a new analytics cookie: register, banner, table and a draft in every language, in one pull request', async () => {
    await fixture.set('gated', { plant: '_clck' });
    day();
    expect(readFileSync(path.join(bin, 'calls'), 'utf8')).toBe('pr list\npr create\n');
    const changed = git('diff', '--name-only', 'origin/main', 'origin/keksdose/findings').trim().split('\n');
    expect(changed).toEqual([
      '.keksdose/consent-config.json',
      ...['de', 'en', 'fr'].map((lang) => `.keksdose/notice.${lang}.md`),
      '.keksdose/notice.json',
      ...['de', 'en', 'fr'].map((lang) => `.keksdose/privacy-draft.${lang}.md`),
      '.keksdose/register.json',
    ]);
    const entry = w.read<Register>('register.json').items.find((item) => item.id === COOKIE)!;
    expect(entry).toMatchObject({ category: 'analytics', vendorName: 'Microsoft', status: 'proposed' });
    const config = w.read<ConsentConfig>('consent-config.json');
    expect(config.categories).toEqual(['necessary', 'analytics']);
    expect(config).not.toHaveProperty('inform');
    for (const [lang, open] of [['de', 'OFFEN:'], ['en', 'OPEN:'], ['fr', 'FR OPEN:']]) {
      const draft = w.text(`privacy-draft.${lang}.md`).split('\n## ').find((section) => section.startsWith('Microsoft'))!;
      expect(draft, lang).toContain('`_clck`');
      expect(draft, lang).toContain(`**${open}**`);
    }
  });

  it('P2 its text starts with what is new, from whom, what was changed and what to decide', () => {
    expect(body()).toMatch(/^# Cookies on gated\.localhost:\d+: 1 new, 1 decision for you\n/);
    expect(part('What is new')).toMatch(/`_clck`.*Microsoft.*analytics/);
    expect(part('What this pull request changes')).toMatch(/note.*question/);
    expect(part('What this pull request changes')).toMatch(/German, English and French/);
    expect(part('What you decide')).toMatch(/1\. .*`_clck`/);
    expect(part('What is left to do on the site')).toMatch(/`_clck`[\s\S]*consent script does not run first/);
    // What the pull request has done already is not asked for again.
    expect(body()).not.toMatch(/### NEW|Run `keksdose update`|table was written|shows an older state/);
    expect(body()).toContain('## Blind spots');
    expect(body()).not.toMatch(/compliant|konform/i);
  });

  it('P3 the next day it keeps what a person has decided on it, and still says what is new', () => {
    git('switch', '-q', 'keksdose/findings');
    const register = w.read<Register>('register.json');
    Object.assign(register.items.find((item) => item.id === COOKIE)!, { status: 'confirmed', purpose: { de: 'Zählt.', en: 'Counts.', fr: 'Compte.' } });
    w.write('register.json', register);
    git('commit', '-qam', 'A person decides');
    git('push', '-q', 'origin', 'keksdose/findings');
    day();
    expect(readFileSync(path.join(bin, 'calls'), 'utf8')).toBe('pr list\npr create\npr list\npr edit\n');
    expect(w.read<Register>('register.json').items.find((item) => item.id === COOKIE)).toMatchObject({ status: 'confirmed', purpose: { fr: 'Compte.' } });
    expect(body()).toMatch(/^# Cookies on gated\.localhost:\d+: 1 new\n/);
    expect(part('What is new')).toMatch(/`_clck`.*Counts\./);
    expect(w.text('privacy-draft.fr.md')).toContain('Compte.');
    // Nothing goes to main without a person.
    expect(git('log', '--oneline', 'origin/main').trim().split('\n').length).toBe(1);
    expect(existsSync(path.join(w.dir, 'pull-request.md'))).toBe(false);
  });
});
