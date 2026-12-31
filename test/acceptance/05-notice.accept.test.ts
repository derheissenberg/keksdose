// N · The privacy notice: the cookie table comes from the register, and the tool says
// when the notice on the site has fallen behind.
import { beforeAll, describe, expect, it } from 'vitest';
import type { Finding, FindingsFile, NoticeRow, Register } from '../../src/contract.js';
import { EXIT } from '../../src/contract.js';
import { confirmAll, fixture, must, workdir, type Workdir } from '../helpers/kit.js';

const notices = (findings: Finding[]) => findings.filter((f) => f.kind === 'NOTICE');

describe('N · privacy notice', () => {
  let w: Workdir;
  let register: Register;

  beforeAll(async () => {
    await fixture.reset();
    w = workdir('notice', 'leaky');
    must(w.run('scan'));
    must(w.run('init'));
    register = w.read<Register>('register.json');
  });

  it('N1 prints a German table with every registered item, grouped by category', () => {
    // Until a person has confirmed it, nothing is called necessary to a visitor (2026-12-31).
    const before = must(w.run('notice', '--lang', 'de', '--format', 'md')).stdout;
    expect(before).toContain('fx_session');
    expect(before).not.toContain('Notwendig');
    register = confirmAll(w);
    const md = must(w.run('notice', '--lang', 'de', '--format', 'md')).stdout;
    for (const item of register.items) expect(md, `table contains ${item.pattern}`).toContain(item.pattern);
    for (const heading of ['Notwendig', 'Funktional', 'Statistik', 'Marketing']) expect(md).toContain(heading);
    for (const vendor of ['Google Analytics', 'Fixture Ads', 'Fixture Media']) expect(md).toContain(vendor);
    expect(md).toContain('Merkt sich die Sprache.');
    expect(md).not.toMatch(/compliant|konform/i);
  });

  it('N2 an item nobody could classify is listed under its own heading, never left out', () => {
    const md = must(w.run('notice', '--lang', 'de', '--format', 'md')).stdout;
    expect(md).toContain('Nicht eingeordnet');
    expect(md).toContain('fx_mystery');
  });

  it('N3 prints the same rows as data, in English', () => {
    const rows = JSON.parse(must(w.run('notice', '--lang', 'en', '--format', 'json')).stdout) as NoticeRow[];
    expect(rows.length).toBe(register.items.length);
    const ga = rows.find((row) => row.name === '_ga')!;
    expect(ga.categoryLabel).toBe('Analytics');
    expect(ga.vendorName).toBe('Google Analytics');
    expect(ga.lifetime).toMatch(/2 years/);
    expect(rows.find((row) => row.name === 'fx_lang')!.purpose).toBe('Remembers the language.');
  });

  it('N4 reports a vendor that needs consent and is not named on the privacy page', () => {
    must(w.run('diff'), EXIT.findings);
    const missing = notices(w.read<FindingsFile>('findings.json').findings).filter((f) => f.details?.reason === 'vendor-not-named');
    const vendors = missing.map((f) => f.details?.vendor).sort();
    expect(vendors).toContain('Google Analytics');
    expect(vendors).toContain('Fixture Media');
    // The page does name this one.
    expect(vendors).not.toContain('Fixture Ads');
  });

  it('N5 reports an outdated table after the register changed, until the notice is written again', async () => {
    const n = workdir('notice-outdated', 'leaky');
    must(n.run('scan'));
    must(n.run('init'));
    must(n.run('notice', '--write'));
    for (const file of ['notice.de.md', 'notice.en.md', 'notice.json']) expect(n.has(file), file).toBe(true);
    const outdated = () => notices(n.read<FindingsFile>('findings.json').findings).filter((f) => f.details?.reason === 'table-outdated');

    must(n.run('diff'), EXIT.findings);
    expect(outdated()).toEqual([]);

    await fixture.set('leaky', { extra: true });
    must(n.run('run'), EXIT.findings);
    must(n.run('update'));
    must(n.run('diff'), EXIT.findings);
    expect(outdated().length).toBe(1);

    must(n.run('notice', '--write'));
    must(n.run('diff'), EXIT.findings);
    expect(outdated()).toEqual([]);
    await fixture.reset();
  });

  // Added 2026-12-31.
  it('N6 writes a draft for the privacy notice in every language of the site, with what is unknown marked as open', () => {
    const n = workdir('notice-draft', 'leaky');
    must(n.run('scan'));
    must(n.run('init'));
    must(n.run('notice', '--write'));
    const [de, en] = ['de', 'en'].map((lang) => n.text(`privacy-draft.${lang}.md`)) as [string, string];
    expect(de).toContain('## Fixture Media');
    expect(de).toContain('**OFFEN:**');
    expect(en).toContain('## Fixture Media');
    expect(en).toContain('**OPEN:**');
    expect(de + en).not.toMatch(/compliant|konform/i);
  });

  it('N7 warns about a sentence on the privacy page that is no longer true', async () => {
    await fixture.set('leaky', { says: 'Es gibt keine Cookies.' });
    try {
      const n = workdir('notice-sentence', 'leaky', { crawl: { sitemap: false, follow: false, maxPages: 2 } });
      must(n.run('scan'));
      must(n.run('init'));
      must(n.run('diff'), EXIT.findings);
      const found = notices(n.read<FindingsFile>('findings.json').findings).filter((f) => f.details?.reason === 'sentence-outdated');
      expect(found).toHaveLength(1);
      expect(found[0]!.message).toContain('Es gibt keine Cookies.');
      expect(found[0]!.details!.items).toContain('cookie:fx_session@leaky.localhost');
      expect(n.text('report.md')).toContain('Es gibt keine Cookies.');
    } finally {
      await fixture.reset();
    }
  });
});
