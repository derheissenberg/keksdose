// K · The knowledge base: what the tool knows about cookies before it has seen a site.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { KnowledgeMatch } from '../../src/contract.js';
import { REPO, cli, must } from '../helpers/kit.js';

function lookup(name: string, kind = 'cookie'): KnowledgeMatch {
  return JSON.parse(must(cli(['kb', 'lookup', name, '--kind', kind, '--json'], REPO)).stdout);
}

describe('K · knowledge base', () => {
  it('K1 knows Google Analytics by its exact name', () => {
    const m = lookup('_ga');
    expect(m.match).toBe('exact');
    expect(m.pattern).toBe('_ga');
    expect(m.category).toBe('analytics');
    expect(m.vendor).toBe('google-analytics');
    expect(m.vendorName).toBe('Google Analytics');
  });

  it('K2 matches names with a variable part and returns the pattern', () => {
    const m = lookup('_ga_ABC123XYZ9');
    expect(m.match).toBe('prefix');
    expect(m.pattern).toBe('_ga_*');
    expect(m.category).toBe('analytics');
    expect(m.vendor).toBe('google-analytics');
  });

  it('K3 knows common marketing cookies', () => {
    expect(lookup('_gcl_au').category).toBe('marketing');
    expect(lookup('_fbp').category).toBe('marketing');
  });

  it('K4 answers "unclassified" for a name it does not know, and never guesses', () => {
    const m = lookup('zz_nobody_knows_this_42');
    expect(m.match).toBe('none');
    expect(m.category).toBe('unclassified');
    expect(m.vendor).toBeNull();
    expect(m.needsHuman).toBe(true);
  });

  it('K5 maps the source label "Functional" to necessary, keeps the label, and asks for a person', () => {
    const m = lookup('PHPSESSID');
    expect(m.category).toBe('necessary');
    expect(m.original).toBe('Functional');
    expect(m.needsHuman).toBe(true);
  });

  it('K6 knows the cookie in which the consent script keeps the choice', () => {
    const m = lookup('keksdose_consent');
    expect(m.match).toBe('exact');
    expect(m.category).toBe('necessary');
    expect(m.vendor).toBe('keksdose');
  });

  it('K7 ships the licence notice and the pinned source of the imported data', () => {
    const notice = path.join(REPO, 'knowledge/NOTICE');
    expect(existsSync(notice), 'knowledge/NOTICE').toBe(true);
    const text = readFileSync(notice, 'utf8');
    expect(text).toMatch(/Open Cookie Database/);
    expect(text).toMatch(/Apache/);
    const source = JSON.parse(readFileSync(path.join(REPO, 'knowledge/source.json'), 'utf8'));
    expect(source.commit).toMatch(/^[0-9a-f]{40}$/);
    expect(source.entries).toBeGreaterThan(2000);
  });
});
