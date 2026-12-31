// L · Languages: a site can have more than German and English, and a missing translation is a finding.
import { beforeAll, describe, expect, it } from 'vitest';
import type { ConsentConfig, FindingsFile } from '../../src/contract.js';
import { EXIT } from '../../src/contract.js';
import { confirmAll, fixture, must, workdir, type Workdir } from '../helpers/kit.js';

describe('L · a third language', () => {
  let w: Workdir;
  const missing = () => {
    w.run('diff');
    return w.read<FindingsFile>('findings.json').findings.filter((f) => f.details?.reason === 'translation-missing');
  };

  beforeAll(async () => {
    await fixture.reset();
    w = workdir('languages', 'leaky', { languages: ['de', 'en', 'fr'], consent: { adapter: 'none' }, crawl: { sitemap: true, follow: false, maxPages: 2 } });
    must(w.run('scan'));
    must(w.run('init'));
    confirmAll(w);
  });

  it('L1 without its texts it is a finding, and neither the table nor the banner pretends to speak it', () => {
    expect(missing().map((f) => f.details!.lang)).toContain('fr');
    must(w.run('notice', '--write'));
    expect([w.has('notice.de.md'), w.has('notice.en.md'), w.has('notice.fr.md')]).toEqual([true, true, false]);
    const config = must(w.run('consent-config'));
    expect(config.stderr).toMatch(/French/);
    expect(w.read<ConsentConfig>('consent-config.json').languages).toEqual(['de', 'en']);
    const print = w.run('notice', '--lang', 'fr');
    expect(print.code).toBe(EXIT.usage);
    expect(print.stderr).toMatch(/keksdose language fr/);
  });

  it('L2 one file makes it a language like the others, and the purposes stay a finding until somebody writes them', () => {
    must(w.run('language', 'fr'));
    const file = w.read<{ texts: Record<string, { en: string; text: string }> }>('language.fr.json');
    for (const text of Object.values(file.texts)) text.text ||= `¡${text.en}`;
    w.write('language.fr.json', file);
    // Again: what is written stays.
    must(w.run('language', 'fr'));
    expect(w.read<typeof file>('language.fr.json')).toEqual(file);

    must(w.run('notice', '--write'));
    must(w.run('consent-config'));
    expect(w.read<ConsentConfig>('consent-config.json').languages).toEqual(['de', 'en', 'fr']);
    expect(w.text('notice.fr.md')).not.toContain('Remembers the language.');
    const open = missing();
    expect(open.map((f) => f.details!.lang)).toEqual(['fr']);
    expect(open[0]!.details!.items).toContain('cookie:fx_lang@leaky.localhost');
    expect(w.text('report.md')).toMatch(/French/);

    const register = w.read('register.json');
    for (const item of register.items) if (item.purpose.en) item.purpose.fr = `¡${item.purpose.en}`;
    w.write('register.json', register);
    expect(missing()).toEqual([]);
    must(w.run('notice', '--write'));
    expect(w.text('notice.fr.md')).toContain('¡Remembers the language.');
  });
});
