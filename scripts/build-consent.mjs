#!/usr/bin/env node
// Bundles the browser part (consent script and banner) into one file:
// src/consent/index.ts -> dist/consent/keksdose-consent.js
import { existsSync, mkdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { readFileSync } from 'node:fs';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const entry = path.join(repo, 'src/consent/index.ts');
const outfile = path.join(repo, 'dist/consent/keksdose-consent.js');

if (!existsSync(entry)) {
  console.log('build-consent: src/consent/index.ts does not exist yet, nothing to bundle.');
  process.exit(0);
}

const { version } = JSON.parse(readFileSync(path.join(repo, 'package.json'), 'utf8'));
const { build } = await import('esbuild');
mkdirSync(path.dirname(outfile), { recursive: true });
await build({
  entryPoints: [entry],
  outfile,
  bundle: true,
  minify: true,
  format: 'iife',
  target: ['es2019'],
  legalComments: 'none',
  define: { KEKSDOSE_VERSION: JSON.stringify(version) },
});

const raw = statSync(outfile).size;
const gzip = gzipSync(readFileSync(outfile)).length;
console.log(`build-consent: ${path.relative(repo, outfile)} ${raw} bytes, ${gzip} bytes gzip (budget: 10240)`);
