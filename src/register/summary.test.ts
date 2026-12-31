import { describe, expect, it } from 'vitest';
import type { ConsentConfig, Finding, Register, RegisterItem } from '../contract.js';
import { summary, type Files } from './summary.js';

const entry = (pattern: string, more: Partial<RegisterItem> = {}): RegisterItem => ({
  id: `cookie:${pattern}@example.com`,
  kind: 'cookie',
  pattern,
  match: 'exact',
  domain: 'example.com',
  party: 'first',
  vendor: 'acme',
  vendorName: 'Acme',
  category: 'analytics',
  consent: [],
  purpose: { en: 'Counts visits.' },
  lifetime: { declared: null, observedDays: 1, session: false },
  setBy: { via: 'script', host: 'cdn.acme.example' },
  seen: { first: '', last: '', states: ['fresh'] },
  classification: { source: 'knowledge-base', confidence: 0.9, evidence: ['test: "_stat" belongs to Acme.'] },
  status: 'proposed',
  ...more,
});
const old = entry('session', { category: 'necessary', status: 'confirmed', vendorName: 'Shop' });
const files = (items: RegisterItem[], more: Partial<Files> = {}): Files => ({ register: { schema: 'keksdose/register@1', site: 'https://example.com', updatedAt: '', items } as Register, consentConfig: null, texts: {}, ...more });
const config = (categories: string[], more: object = {}) => ({ version: categories.join(), categories, items: [], ...more }) as unknown as ConsentConfig;
const leak: Finding = { kind: 'LEAK', severity: 'critical', item: 'cookie:_stat@example.com', message: 'The cookie `_stat` on example.com was stored on the first visit.', details: { states: ['fresh'] } };
const write = (before: Files, after: Files, findings: Finding[] = []) => summary({ site: 'https://example.com', before, after, findings, languages: ['de', 'en'] });
const part = (text: string, title: string) => text.split(`\n## ${title}\n`)[1]?.split('\n## ')[0] ?? '';

describe('the top of the pull request', () => {
  it('says what is new, from whom, what for, and whether it is stored without asking', () => {
    const text = write(files([old]), files([old, entry('_stat')]), [leak]);
    expect(text).toMatch(/^# Cookies on example\.com: 1 new, 1 decision for you\n/);
    const fresh = part(text, 'What is new');
    expect(fresh).toMatch(/`_stat`.*cookie.*Acme.*analytics.*Counts visits\./);
    expect(fresh).toMatch(/without asking/);
    expect(fresh).toMatch(/test: "\\?_stat.*0\.9 of 1/);
    expect(fresh).not.toContain('session');
  });

  it('says what the pull request changed, file by file, and how the banner changes', () => {
    const before = files([old], { consentConfig: config(['necessary'], { inform: true }), texts: { 'notice.de.md': 'a', 'notice.en.md': 'a', 'privacy-draft.de.md': 'a' } });
    const after = files([old, entry('_stat')], { consentConfig: config(['necessary', 'analytics']), texts: { 'notice.de.md': 'b', 'notice.en.md': 'a', 'privacy-draft.de.md': 'b', 'privacy-draft.en.md': 'b' } });
    const changed = part(write(before, after), 'What this pull request changes');
    expect(changed).toMatch(/register.*1 new entry/);
    expect(changed).toMatch(/banner.*note.*question.*analytics/);
    expect(changed).toMatch(/cookie table.*German(?!.*English)/);
    expect(changed).toMatch(/draft.*privacy notice.*German and English/);
    // A new vendor asks everybody again. That is said before somebody merges.
    const more = files([old], { consentConfig: config(['necessary', 'analytics', 'marketing']) });
    expect(part(write(files([old], { consentConfig: config(['necessary', 'analytics']) }), more), 'What this pull request changes')).toMatch(/marketing.*asked again/s);
    expect(part(write(files([old]), files([old])), 'What this pull request changes')).toMatch(/No file/);
  });

  it('lists what a person decides: open questions, proposals and what is gone, and what is to do on the site', () => {
    const odd = entry('odd', { vendor: null, vendorName: null, category: 'unclassified', purpose: {}, classification: { source: 'none', confidence: 0, evidence: [] } });
    const gone = entry('gone', { status: 'confirmed' });
    const question: Finding = { kind: 'UNCLASSIFIED', severity: 'high', item: odd.id, message: 'x', details: { question: 'What is `odd` for?' } };
    const notice: Finding = { kind: 'NOTICE', severity: 'review', message: 'Acme is not named on the privacy page.', details: { reason: 'vendor-not-named' } };
    const text = write(files([old, gone]), files([old, { ...gone, status: 'retire-proposed' }, entry('_stat'), odd]), [leak, question, notice]);
    expect(text).toMatch(/^# Cookies on example\.com: 2 new, 3 decisions for you\n/);
    const decide = part(text, 'What you decide').split('\n').filter((line) => /^\d+\. /.test(line));
    expect(decide.length).toBe(3);
    expect(decide[0]).toContain('What is `odd` for?');
    expect(decide[1]).toMatch(/`_stat`.*analytics.*Acme/);
    expect(decide[2]).toMatch(/`gone`.*use/);
    const todo = part(text, 'What is left to do on the site');
    expect(todo).toMatch(/until a visitor has agreed.*`_stat`/);
    expect(todo).toContain('Acme is not named on the privacy page.');
    expect(todo).not.toContain('What is `odd` for?');
    expect(text).toMatch(/Merging.*confirms nothing/);
    // GitHub holds the site's own checks back on a pull request a workflow has opened.
    expect(text).toContain('"Approve workflows to run"');
    expect(text).not.toMatch(/compliant|konform/i);
  });

  it('goes by the merged state, so an entry stays new until it is merged, also after a person has decided it', () => {
    const decided = entry('_stat', { status: 'confirmed' });
    const text = write(files([old]), files([old, decided]));
    expect(part(text, 'What is new')).toMatch(/`_stat`.*confirmed by a person/i);
    expect(part(text, 'What you decide')).toMatch(/Nothing/);
    expect(write(files([old, decided]), files([old, decided]), [leak])).toMatch(/^# Cookies on example\.com: nothing new\n[\s\S]*## What is new\n\nNothing/);
  });

  it('lets no name write Markdown, and stays short with many entries', () => {
    const evil = entry('x`\n## y', { vendorName: '[a](https://evil.example)', purpose: { en: '![b](https://evil.example)' } });
    const text = write(files([]), files([evil]));
    expect(text).not.toMatch(/^## y/m);
    expect(text.replace(/\\./g, '').replace(/`[^`]*`/g, '')).not.toMatch(/\[a\]|!\[b\]/);
    const many = write(files([]), files(Array.from({ length: 80 }, (_, i) => entry(`c${i}`))));
    expect(part(many, 'What is new').split('\n').filter((line) => line.startsWith('- ')).length).toBeLessThan(35);
    expect(many).toMatch(/50 more/);
  });
});
