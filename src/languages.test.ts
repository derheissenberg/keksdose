import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { settingsFrom } from './config.js';
import { makeConsentConfig } from './consent-config.js';
import type { Config, Register, RegisterItem } from './contract.js';
import { UsageError } from './errors.js';
import { BUILT_IN, languageFile, languageName, readWords, translationFindings, type LanguageFile } from './languages.js';
import { lifetimeText, noticeMarkdown, noticeRows } from './notice/table.js';

const entry = (pattern: string, purpose: RegisterItem['purpose'], more: Partial<RegisterItem> = {}): RegisterItem => ({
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
  purpose,
  lifetime: { declared: '2 years', observedDays: 730, session: false },
  setBy: { via: 'unknown', host: null },
  seen: { first: '', last: '', states: [] },
  classification: { source: 'human', confidence: 1, evidence: [] },
  status: 'confirmed',
  ...more,
});
const register = (...items: RegisterItem[]): Register => ({ schema: 'keksdose/register@1', site: '', updatedAt: '', items });

/** Every text of a language file, "translated": the English one with a mark in front. */
const filled = (lang: string): LanguageFile => {
  const file = languageFile(lang);
  for (const text of Object.values(file.texts)) text.text ||= `¡${text.en}`;
  return file;
};
const settings = (languages: string[], files: LanguageFile[] = [], more: Partial<Config> = {}) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'keksdose-lang-'));
  for (const file of files) writeFileSync(path.join(dir, `language.${file.lang}.json`), JSON.stringify(file));
  return settingsFrom({ site: 'https://example.com', dir: '.', languages, consent: { adapter: 'keksdose' }, ...more }, dir);
};

describe('a language of the site', () => {
  it('German and English are complete, and carry the same texts', () => {
    for (const lang of ['de', 'en']) expect(BUILT_IN.get(lang)).toMatchObject({ lang, missing: [] });
  });

  it('is refused when it is no language code: it becomes part of a file name', () => {
    for (const lang of ['', '../x', 'french', 'f', 'fr/x', 5]) expect(() => settings([lang as string]), String(lang)).toThrow(UsageError);
    expect(settings(['fr', 'pt-BR']).languages).toEqual(['fr', 'pt-BR']);
    expect(languageName('fr')).toBe('French');
  });

  it('gets a file to fill in, with the English text beside every gap, and keeps what is filled', () => {
    const file = languageFile('fr');
    expect(file).toMatchObject({ schema: 'keksdose/language@1', lang: 'fr' });
    expect(file.texts['banner.reject']).toEqual({ en: 'Reject all', text: '' });
    // The language's own name is no translation, the browser knows it.
    expect(file.texts['banner.language']!.text).toBe('Français');
    file.texts['banner.reject']!.text = 'Tout refuser';
    delete file.texts['banner.accept'];
    const again = languageFile('fr', file);
    expect(again.texts['banner.reject']!.text).toBe('Tout refuser');
    expect(again.texts['banner.accept']).toEqual({ en: 'Accept all', text: '' });
  });

  it('counts a text that lost its number as missing', () => {
    const file = filled('fr');
    file.texts['banner.vendors']!.text = 'Fournisseurs.';
    expect(readWords('fr', file).missing).toEqual(['banner.vendors']);
  });

  it('is a finding as long as a text is missing, and is not shown in part', () => {
    const file = filled('fr');
    file.texts['banner.accept']!.text = ' ';
    const now = settings(['de', 'fr'], [file]);
    expect(translationFindings(register(), now)).toMatchObject([{ kind: 'NOTICE', details: { reason: 'translation-missing', lang: 'fr', texts: ['banner.accept'] }, message: expect.stringMatching(/French.*banner\.accept/) }]);
    expect(makeConsentConfig(register(entry('a', { de: 'x', fr: 'y' })), now).config.languages).toEqual(['de']);
    expect(translationFindings(register(), settings(['de', 'fr'], [filled('fr')]))).toEqual([]);
  });

  it('is refused by name when no language of the site has its texts', () => {
    expect(() => makeConsentConfig(register(), settings(['fr']))).toThrow(/French.*keksdose language fr/);
    expect(() => noticeRows(register(), 'fr', settings(['fr']).words)).toThrow(UsageError);
  });

  it('speaks in the table and in the banner once its file is filled', () => {
    const now = settings(['de', 'fr'], [filled('fr')]);
    const seen = register(entry('a', { de: 'Zählt.', fr: 'Compte.' }));
    const table = noticeMarkdown(noticeRows(seen, 'fr', now.words), 'fr', null, now.words);
    expect(table).toContain('## ¡Cookies and similar storage');
    expect(table).toContain('Compte.');
    // Numbers with units come from the language data of Node, plurals included.
    expect(table).toContain('| 2 ans |');
    expect(lifetimeText({ kind: 'cookie', lifetime: { declared: '1 month', observedDays: null, session: false } }, 'fr', now.words)).toBe('1 mois');
    const { config } = makeConsentConfig(seen, now);
    expect(config.languages).toEqual(['de', 'fr']);
    expect(config.texts!.fr).toMatchObject({ reject: '¡Reject all', credit: 'Powered by' });
    expect(config.items.find((item) => item.pattern === 'a')).toMatchObject({ purpose: { fr: 'Compte.' }, lifetime: { fr: '2 ans' } });
    // The banner's own cookie speaks it too.
    expect(config.items[0]).toMatchObject({ pattern: 'keksdose_consent', purpose: { fr: '¡Remembers your cookie choice.' }, lifetime: { fr: '180 jours' } });
  });

  it('leaves the config of a German and English site as it was', () => {
    const { config } = makeConsentConfig(register(entry('a', { de: 'Zählt.', en: 'Counts.' })), settings(['de', 'en']));
    expect(config).not.toHaveProperty('texts');
    expect(config.items[0]!.purpose).toEqual({ de: 'Merkt sich Ihre Auswahl zu Cookies.', en: 'Remembers your cookie choice.' });
    expect(config.items[1]!.purpose).toEqual({ de: 'Zählt.', en: 'Counts.' });
  });
});

describe('a purpose that is missing in one language', () => {
  const half = register(entry('a', { en: 'Counts visits.' }), entry('b', { en: 'Counts.', de: 'Zählt.' }), entry('gone', { en: 'x' }, { status: 'retired' }), entry('open', {}));

  it('is one finding for the language, with every item it is missing for', () => {
    const [finding, ...more] = translationFindings(half, settings(['de', 'en']));
    expect(more).toEqual([]);
    expect(finding).toMatchObject({ kind: 'NOTICE', severity: 'review', details: { reason: 'translation-missing', lang: 'de', items: ['cookie:a@example.com'] } });
    expect(finding!.message).toMatch(/German.*`a`/);
  });

  it('is said to be missing, in the table and in the banner, and is not filled with English', () => {
    const table = noticeMarkdown(noticeRows(half, 'de'), 'de');
    expect(table).not.toContain('Counts');
    expect(table).toContain('Noch nicht übersetzt');
    // Nobody has written that one in any language, which is another matter.
    expect(noticeRows(half, 'de').find((row) => row.name === 'open')!.purpose).toBe('Noch nicht geklärt');
    const item = makeConsentConfig(half, settings(['de', 'en'])).config.items.find(({ pattern }) => pattern === 'a')!;
    expect(item.purpose).toEqual({ en: 'Counts visits.', de: 'Noch nicht übersetzt' });
  });

  it('also covers a lifetime the vendor states in words, the address of a legal page, and the site\'s own note', () => {
    const words = register(entry('a', { de: 'x', en: 'x' }, { lifetime: { declared: 'until the campaign ends', observedDays: null, session: false } }));
    expect(noticeRows(words, 'de')[0]!.lifetime).toBe('Noch nicht übersetzt');
    expect(translationFindings(words, settings(['de', 'en']))).toMatchObject([{ details: { lang: 'de', items: ['cookie:a@example.com'] } }]);
    const now = settings(['de', 'en'], [], { notice: { url: { de: '/datenschutz' } }, consent: { adapter: 'keksdose', texts: { de: { note: 'Daten gehen in die USA.' } } } });
    expect(translationFindings(register(), now)).toMatchObject([{ details: { lang: 'en', settings: ['notice.url', 'consent.texts.en.note'] } }]);
  });
});

describe('the package', () => {
  it('names no language in the text of the command that prints the table', () => {
    expect(readFileSync(new URL('./cli.ts', import.meta.url), 'utf8')).not.toMatch(/--lang de\|en/);
  });
});
