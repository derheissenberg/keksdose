#!/usr/bin/env node
// Every change to the package has its own version. CI runs this on every pull request and on main.
//
//   node scripts/check-version.mjs <commit to compare with>
//
// Why: package managers and hosts recognise the package by its file name and version. New content
// under an old version stays on the shelf: npm goes on using the copy it knows, and an old consent
// script goes live (2026-12-30). docs/updates.md has what each package manager does.
//
// Exit codes: 0 fine, 1 a version is missing, 2 there is nothing to compare with.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const git = (...args) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024 });
const stop = (code, text) => {
  console.error(`check-version: ${text}`);
  process.exit(code);
};

const base = process.argv[2];
if (!base) stop(2, 'name the commit to compare with, for example "origin/main".');

let before;
let changed;
try {
  before = JSON.parse(git('show', `${base}:package.json`)).version;
  // Without rename detection, so that a file that moved out of the package is named too.
  changed = git('diff', '--name-only', '--no-renames', '-z', base, 'HEAD').split('\0').filter(Boolean);
} catch {
  stop(2, `"${base}" cannot be read here, so nothing can be compared. In CI the checkout needs "fetch-depth: 0".`);
}

const { version, files = [] } = JSON.parse(readFileSync('package.json', 'utf8'));

/** What `dist` is built from. The lockfile holds the version of esbuild and TypeScript, which write it. */
const BUILT_FROM = ['src', 'scripts/build-consent.mjs', 'tsconfig.json', 'tsconfig.build.json', 'package.json', 'package-lock.json'];
/** npm packs these whether or not "files" names them. */
const ALWAYS = ['README.md', 'LICENSE'];
const shipped = [...BUILT_FROM, ...ALWAYS, ...files.filter((file) => file !== 'dist')];
const inPackage = (file) => !file.endsWith('.test.ts') && shipped.some((entry) => file === entry || file.startsWith(`${entry}/`));

const numbers = (text) => {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(text);
  if (!match) stop(1, `"${text}" is not a version of three numbers, for example 0.2.0.`);
  return match.slice(1).map(Number);
};
const higher = (a, b) => {
  const at = a.findIndex((number, i) => number !== b[i]);
  return at >= 0 && a[at] > b[at];
};

const reasons = changed.filter(inPackage);
if (reasons.length && !higher(numbers(version), numbers(before))) {
  const list = reasons.slice(0, 10).join(', ') + (reasons.length > 10 ? ` and ${reasons.length - 10} more` : '');
  stop(1, `the package changed and needs its own version, higher than ${before}. It says ${version}. Changed: ${list}. Run "npm version <new version> --no-git-tag-version" and add it to CHANGELOG.md.`);
}

const lock = JSON.parse(readFileSync('package-lock.json', 'utf8'));
if (lock.version !== version || lock.packages?.['']?.version !== version) stop(1, `package.json says ${version}, package-lock.json says something else. Run "npm install --package-lock-only".`);
if (!readFileSync('CHANGELOG.md', 'utf8').split('\n').some((line) => line.trim() === `## ${version}`)) stop(1, `CHANGELOG.md has no heading "## ${version}".`);

console.log(reasons.length ? `check-version: ${before} -> ${version}, ${reasons.length} files of the package changed.` : `check-version: nothing in the package changed, ${version} stays.`);
