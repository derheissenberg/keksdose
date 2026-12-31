// The languages of a site. German and English come with the package. Any other one is a file in the
// site's own repository, `.keksdose/language.<code>.json`, and what is missing there is a finding:
// nothing is filled up with English in silence.
import type { Finding, Lang, Register, RegisterItem } from './contract.js';
import type { Settings } from './config.js';
import { TEXTS as BANNER, type TextKey } from './consent/texts.js';
import { UsageError } from './errors.js';
import { DRAFT_TEXTS, type DraftTexts } from './notice/draft-texts.js';
import { NOTICE_TEXTS, type NoticeTexts, type Unit } from './notice/texts.js';
import { span } from './notice/table.js';
import { code } from './register/entries.js';

/** What the tool says in one language. `banner`, `notice` and `draft` are null as long as one of their texts is missing. */
export interface Language {
  lang: Lang;
  banner: Record<TextKey, string> | null;
  notice: NoticeTexts | null;
  draft: DraftTexts | null;
  /** What the consent script's own two entries are for. */
  own: Record<string, string>;
  missing: string[];
}
export type Words = ReadonlyMap<Lang, Language>;

/** `.keksdose/language.<code>.json`: every text with the English one beside it. An empty `text` is a gap. */
export interface LanguageFile {
  schema: 'keksdose/language@1';
  lang: Lang;
  texts: Record<string, { en: string; text: string }>;
}

const OWN: Record<'de' | 'en', Record<string, string>> = {
  de: { keksdose_consent: 'Merkt sich Ihre Auswahl zu Cookies.', keksdose_info: 'Merkt sich, dass Sie den Hinweis zu gespeicherten Daten geschlossen haben.' },
  en: { keksdose_consent: 'Remembers your cookie choice.', keksdose_info: 'Remembers that you closed the note about stored data.' },
};

const builtIn = (lang: 'de' | 'en'): [Lang, Language] => [lang, { lang, banner: BANNER[lang], notice: NOTICE_TEXTS[lang], draft: DRAFT_TEXTS[lang], own: OWN[lang], missing: [] }];
export const BUILT_IN: Words = new Map([builtIn('de'), builtIn('en')]);

/** Part of a file name, so it is checked before anything is read. */
export const isLanguage = (value: unknown): value is Lang => typeof value === 'string' && /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(value);

const nameIn = (lang: Lang, reader: Lang): string => new Intl.DisplayNames([reader], { type: 'language' }).of(lang) ?? lang;
/** "French". For the reports, which are in English. */
export const languageName = (lang: Lang): string => nameIn(lang, 'en');

/** The locale of a visitor who reads the language: `de` is `de-DE`, `en` is `en-US`. */
export function localeOf(lang: Lang): string {
  const { language, region } = new Intl.Locale(lang).maximize();
  return region ? `${language}-${region}` : language;
}

/** Texts a site may leave as they are: its own sentence, which is empty until it writes one, and a brand line. */
const OPTIONAL: Partial<Record<TextKey, string>> = { note: '', credit: BANNER.en.credit };

/** Every text to translate, by its key in the file, in English. */
function originals(): Map<string, string> {
  const all = new Map<string, string>();
  for (const [key, text] of Object.entries(BANNER.en)) if (!(key in OPTIONAL)) all.set(`banner.${key}`, text);
  const walk = (value: object, prefix: string) => {
    for (const [key, text] of Object.entries(value)) {
      if (typeof text === 'string') all.set(`${prefix}.${key}`, text);
      else if (typeof text === 'object') walk(text, `${prefix}.${key}`);
    }
  };
  walk(NOTICE_TEXTS.en, 'notice');
  walk(DRAFT_TEXTS.en, 'draft');
  all.set('notice.measured', NOTICE_TEXTS.en.measured('{value}'));
  for (const [key, text] of Object.entries(OWN.en)) all.set(`own.${key}`, text);
  return all;
}

/** The file to fill in. What an older one already says stays. */
export function languageFile(lang: Lang, old: LanguageFile | null = null): LanguageFile {
  const texts: LanguageFile['texts'] = {};
  for (const [key, en] of originals()) texts[key] = { en, text: old?.texts[key]?.text ?? '' };
  // How a language calls itself is known to every browser. "français" stands alone on a button, so it gets a capital.
  const own = nameIn(lang, lang);
  texts['banner.language']!.text ||= own.charAt(0).toLocaleUpperCase(lang) + own.slice(1);
  return { schema: 'keksdose/language@1', lang, texts };
}

/** `fromConfig`: banner texts the config sets itself, in `consent.texts`. */
export function readWords(lang: Lang, file: LanguageFile | null, fromConfig: Record<string, string> = {}): Language {
  if (file && (file.schema !== 'keksdose/language@1' || file.lang !== lang || typeof file.texts !== 'object' || !file.texts)) {
    throw new UsageError(`language.${lang}.json is not a language file for "${lang}". "keksdose language ${lang}" writes one.`);
  }
  const text = (key: string): string => {
    const own = key.startsWith('banner.') ? fromConfig[key.slice(7)] : undefined;
    const value = own ?? file?.texts[key]?.text;
    return typeof value === 'string' ? value.trim() : '';
  };
  const all = originals();
  // A text that lost its placeholder would show a sentence without its number.
  const missing = [...all].filter(([key, en]) => !text(key) || (en.match(/\{\w+\}/g) ?? []).some((slot) => !text(key).includes(slot))).map(([key]) => key);
  const lacks = (group: string) => missing.some((key) => key.startsWith(group) || key.startsWith('own.'));
  const group = (prefix: string) => Object.fromEntries([...all.keys()].filter((key) => key.startsWith(prefix)).map((key) => [key.slice(prefix.length), text(key)]));

  const notice = (): NoticeTexts => {
    const nested = structuredClone({ ...NOTICE_TEXTS.en, measured: null, span: null }) as unknown as Record<string, unknown>;
    for (const [key, value] of Object.entries(group('notice.'))) {
      const [first, second] = key.split('.') as [string, string?];
      if (second) (nested[first] as Record<string, string>)[second] = value;
      else nested[first] = value;
    }
    const measured = nested.measured as string;
    return {
      ...(nested as unknown as NoticeTexts),
      measured: (value) => measured.replace('{value}', () => value),
      span: (count: number, unit: Unit) => new Intl.NumberFormat(lang, { style: 'unit', unit, unitDisplay: 'long' }).format(count).replace(/[\u00a0\u202f]/g, ' '),
    };
  };
  return {
    lang,
    banner: lacks('banner.') ? null : ({ ...OPTIONAL, ...group('banner.') } as Record<TextKey, string>),
    notice: lacks('notice.') ? null : notice(),
    draft: lacks('draft.') || lacks('notice.') ? null : (group('draft.') as unknown as DraftTexts),
    own: group('own.'),
    missing,
  };
}

const gaps = (keys: string[]) => `${keys.slice(0, 5).join(', ')}${keys.length > 5 ? ` and ${keys.length - 5} more` : ''}`;
const incomplete = (lang: Lang, words: Words): string => {
  const missing = words.get(lang)?.missing ?? [];
  return `${languageName(lang)} is not complete: ${missing.length ? `${missing.length} texts are missing (${gaps(missing)}). ` : ''}"keksdose language ${lang}" writes the file to fill in, .keksdose/language.${lang}.json.`;
};

export function noticeTexts(lang: Lang, words: Words): NoticeTexts {
  const texts = words.get(lang)?.notice;
  if (!texts) throw new UsageError(incomplete(lang, words));
  return texts;
}

export function draftTexts(lang: Lang, words: Words): DraftTexts {
  const texts = words.get(lang)?.draft;
  if (!texts) throw new UsageError(incomplete(lang, words));
  return texts;
}

/** The languages that can be shown. Without any there is nothing to show, and that is an error. */
export function spoken({ languages, words }: Pick<Settings, 'languages' | 'words'>, what: 'banner' | 'notice' = 'banner'): Lang[] {
  const complete = languages.filter((lang) => words.get(lang)?.[what]);
  if (!complete.length) throw new UsageError(languages.map((lang) => incomplete(lang, words)).join(' '));
  return complete;
}

/** The purpose in this language, from the register, or from the tool for the consent script's own entries. */
export const purposeIn = (entry: Pick<RegisterItem, 'purpose' | 'pattern' | 'vendor'>, lang: Lang, words: Words): string | null =>
  entry.purpose[lang]?.trim() || (entry.vendor === 'keksdose' ? words.get(lang)?.own[entry.pattern] : null) || null;

/** Somebody has written what it is for, but not in this language. */
export const isUntranslated = (entry: Pick<RegisterItem, 'purpose' | 'pattern' | 'vendor'>, lang: Lang, words: Words): boolean =>
  !purposeIn(entry, lang, words) && Object.values(entry.purpose).some((text) => text?.trim());

/** A lifetime the vendor states in a sentence of its own, and nothing was measured that could stand in its place. */
const wordsOnly = ({ lifetime: { declared, observedDays, session } }: RegisterItem): boolean =>
  !!declared && observedDays === null && !session && !span(declared) && !/^(sessions?|until deleted|persistent|permanent|never|unlimited)$/i.test(declared);

/** What a visitor who reads one of the site's languages does not get, one finding per language. */
export function translationFindings(register: Register, settings: Pick<Settings, 'languages' | 'words' | 'consent' | 'noticeUrl'>): Finding[] {
  const active = register.items.filter((entry) => entry.status !== 'retired');
  const notes = settings.consent.texts ?? {};
  return settings.languages.flatMap((lang): Finding[] => {
    const texts = settings.words.get(lang)?.missing ?? [];
    const open = active.filter((entry) => isUntranslated(entry, lang, settings.words) || (lang !== 'en' && wordsOnly(entry)));
    const lacks = (value: unknown) => !!value && typeof value === 'object' && !(lang in value);
    const missing = [
      ...(lacks(settings.noticeUrl) ? ['notice.url'] : []),
      ...(lacks(settings.consent.imprintUrl) ? ['consent.imprintUrl'] : []),
      ...(!notes[lang]?.note && Object.values(notes).some((own) => own?.note) ? [`consent.texts.${lang}.note`] : []),
    ];
    if (!texts.length && !open.length && !missing.length) return [];
    const message = [
      texts.length ? `${incomplete(lang, settings.words)} Until then neither the banner nor the cookie table is in this language.` : '',
      open.length ? `The purpose or the lifetime is not written in ${languageName(lang)} for ${open.length === 1 ? 'one entry' : `${open.length} entries`} of the register: ${open.map((entry) => code(entry.pattern)).join(', ')}. Visitors read that it is not translated yet.` : '',
      missing.length ? `The config has no ${languageName(lang)} version of ${missing.map((key) => `"${key}"`).join(', ')}, and has one for another language.` : '',
    ];
    return [
      {
        kind: 'NOTICE',
        severity: 'review',
        message: message.filter(Boolean).join(' '),
        details: { reason: 'translation-missing', lang, ...(texts.length ? { texts } : {}), ...(open.length ? { items: open.map((entry) => entry.id) } : {}), ...(missing.length ? { settings: missing } : {}) },
      },
    ];
  });
}
