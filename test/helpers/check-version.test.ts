// The rule "every change to the package has its own version", tried on small repositories of their own.
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SCRIPT = path.join(REPO, 'scripts/check-version.mjs');

let dir: string;
const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd: dir, encoding: 'utf8' }).trim();
const put = (file: string, text: string) => {
  mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
  writeFileSync(path.join(dir, file), text);
};
function version(value: string, { lock = value, log = value }: { lock?: string; log?: string } = {}) {
  put('package.json', JSON.stringify({ name: 'keksdose', version: value, files: ['dist', 'knowledge', 'LICENSE', 'README.md'] }));
  put('package-lock.json', JSON.stringify({ version: lock, packages: { '': { version: lock } } }));
  put('CHANGELOG.md', `# Change log\n\n## ${log}\n\n- Something.\n`);
}
const commit = () => (git('add', '-A'), git('commit', '-q', '-m', 'x'));
const check = (base = 'HEAD^') => {
  const { status, stdout, stderr } = spawnSync(process.execPath, [SCRIPT, base], { cwd: dir, encoding: 'utf8' });
  return { code: status, text: stdout + stderr };
};

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'keksdose-version-'));
  git('init', '-q');
  version('0.1.0');
  put('src/cli.ts', 'one');
  put('docs/guide.md', 'one');
  commit();
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('check-version', () => {
  it.each(['src/cli.ts', 'src/consent/index.ts', 'knowledge/keksdose.json', 'README.md', 'LICENSE', 'scripts/build-consent.mjs', 'tsconfig.build.json', 'package-lock.json'])(
    'refuses a change to %s under the old version, and names the file',
    (file) => {
      put(file, file === 'package-lock.json' ? JSON.stringify({ version: '0.1.0', packages: { '': { version: '0.1.0' }, other: {} } }) : 'two');
      commit();
      const { code, text } = check();
      expect(code).toBe(1);
      expect(text).toContain(file);
      expect(text).toContain('0.1.0');
    },
  );

  it('refuses a dependency change in package.json under the old version', () => {
    put('package.json', JSON.stringify({ ...JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8')), dependencies: { other: '1.0.0' } }));
    commit();
    expect(check()).toMatchObject({ code: 1, text: expect.stringContaining('needs its own version') });
  });

  it('refuses a file that left the package under the old version', () => {
    git('rm', '-q', 'src/cli.ts');
    commit();
    expect(check()).toMatchObject({ code: 1, text: expect.stringContaining('needs its own version') });
  });

  it('accepts the change with a higher version, compared as numbers', () => {
    version('0.9.0');
    commit();
    put('src/cli.ts', 'two');
    version('0.10.0');
    commit();
    expect(check()).toMatchObject({ code: 0 });
  });

  it('refuses a lower version', () => {
    put('src/cli.ts', 'two');
    version('0.0.9');
    commit();
    expect(check()).toMatchObject({ code: 1, text: expect.stringContaining('needs its own version') });
  });

  it('asks for no version when nothing in the package changed: tests, documents, workflows', () => {
    for (const file of ['src/cli.test.ts', 'docs/guide.md', 'test/a.ts', 'fixtures/a.mjs', '.github/workflows/ci.yml']) put(file, 'two');
    commit();
    expect(check()).toMatchObject({ code: 0 });
  });

  it('refuses a new version that the lockfile or the change log does not have', () => {
    put('src/cli.ts', 'two');
    version('0.2.0', { lock: '0.1.0' });
    commit();
    expect(check()).toMatchObject({ code: 1, text: expect.stringContaining('package-lock.json') });
    version('0.2.0', { log: 'Unreleased' });
    commit();
    expect(check('HEAD~2')).toMatchObject({ code: 1, text: expect.stringContaining('CHANGELOG.md') });
  });

  it('never passes when it cannot compare', () => {
    expect(check('0000000000000000000000000000000000000000')).toMatchObject({ code: 2, text: expect.stringContaining('nothing can be compared') });
    expect(check('no-such-branch')).toMatchObject({ code: 2, text: expect.stringContaining('nothing can be compared') });
  });
});
