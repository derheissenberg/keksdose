// Sentences on the privacy page that the register contradicts, such as "There are no cookies".
// Only common ways to write them are known, in German and English. A finding asks a person to look;
// it does not say what the page has to say.
import type { Finding, Observation, Register, RegisterItem } from '../contract.js';
import { BUILT_IN, languageName } from '../languages.js';
import { categoryInForce, code, escapeText, vendorLabel } from '../register/entries.js';

type Claim = 'no-cookies' | 'no-tracking' | 'no-advertising' | 'no-third-party' | 'only-necessary' | 'no-storage' | 'not-before-consent' | 'no-vendor';

const WORD = '[\\wäöüß-]+';
/** Up to `n` words in between. A comma ends the thought, so it is no word. */
const upTo = (n: number) => `(?:${WORD}\\s+){0,${n}}?`;
const NOT = "(?<![\\wäöüß])(?:kein\\w*|ohne|verzicht\\w*\\s+auf|no|without|never|not|\\w+n't)";
const any = (...sources: string[]) => new RegExp(sources.join('|'));

const NO_COOKIES = any(`${NOT}\\s+${upTo(5)}[\\wäöüß-]*cookies?(?!\\w)`, 'cookie-?frei', 'cookie-free', 'free of cookies');
const NO_TRACKING = any(`${NOT}\\s+${upTo(2)}(?:track|analyse|analytics|statisti|nachverfolg)\\w*`, `(?:tracken|verfolgen)\\s+${upTo(2)}nicht`);
const NO_STORAGE = any(`(?:speicher\\w*|legen|legt)\\s+${upTo(2)}nichts`, 'nichts\\s+gespeichert', `kein\\w*\\s+daten\\s+auf\\s+${upTo(1)}\\w*gerät`, 'stores?\\s+nothing', 'nothing\\s+is\\s+stored', "(?:not|n't)\\s+store\\s+any(?:thing|\\s+data)");
const ONLY_NECESSARY = any(`(?:nur|ausschließlich|lediglich|only|solely|exclusively)\\s+${upTo(3)}(?:notwendig|erforderlich|essenziell|essentiell|necessary|essential|required)\\w*\\s+${upTo(2)}[\\wäöüß-]*cookies?`);
/** The sentence speaks of the time before an answer. It is true as long as nothing is stored without one. */
const CONSENT = /einwillig|zustimm|consent|agree|permission|erlaubnis/;
/** Advice about the visitor's browser, or a sentence about refusing cookies: no statement about the site. */
const ADVICE = /browser|pflicht|oblig|zulassen|annehmen|annimmt|akzeptier|accept|if you (?:do not|don't)|wenn sie kein/;

const isAsked = (entry: RegisterItem, ...categories: string[]) => categories.includes(categoryInForce(entry));

/** What the sentence says, and which entries speak against it. */
function read(sentence: string, items: RegisterItem[], leaks: string[]): { claim: Claim; against: RegisterItem[] } | null {
  const text = sentence.toLowerCase().replace(/[’´`]/g, "'").replace(/\s+/g, ' ');
  if (ADVICE.test(text)) return null;
  const cookies = items.filter((entry) => entry.kind === 'cookie');

  for (const vendor of new Set(items.flatMap((entry) => vendorLabel(entry) ?? []))) {
    const name = vendor.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (vendor.length > 2 && any(`${NOT}\\s+${upTo(2)}${name}(?!\\w)`, `(?:nutzen|verwenden|benutzen)\\s+${name}\\s+nicht`).test(text) && !CONSENT.test(text)) {
      return { claim: 'no-vendor', against: items.filter((entry) => vendorLabel(entry) === vendor) };
    }
  }
  if (ONLY_NECESSARY.test(text)) {
    if (CONSENT.test(text)) return { claim: 'not-before-consent', against: items.filter((entry) => leaks.includes(entry.id)) };
    return { claim: 'only-necessary', against: cookies.filter((entry) => !isAsked(entry, 'necessary')) };
  }
  const found = NO_COOKIES.exec(text) ?? NO_TRACKING.exec(text) ?? NO_STORAGE.exec(text);
  if (!found) return null;
  if (CONSENT.test(text)) return { claim: 'not-before-consent', against: items.filter((entry) => leaks.includes(entry.id)) };
  // "keine Cookies von Drittanbietern": what they are about can stand behind them, up to the next comma.
  const about = text.slice(found.index).split(/[,;:]/)[0]!;
  const aboutCookies = /cookie/.test(about);
  const pool = aboutCookies ? cookies : items;
  if (/dritt|third/.test(about)) return { claim: 'no-third-party', against: pool.filter((entry) => entry.party === 'third') };
  if (/werb|marketing|advertis/.test(about)) return { claim: 'no-advertising', against: pool.filter((entry) => isAsked(entry, 'marketing')) };
  if (/track|analy|statisti|nachverfolg|verfolgen/.test(about)) return { claim: 'no-tracking', against: pool.filter((entry) => isAsked(entry, 'analytics', 'marketing')) };
  return aboutCookies ? { claim: 'no-cookies', against: cookies } : { claim: 'no-storage', against: items };
}

/** `leaks`: the ids of what was stored without consent. */
export function claimFindings(observation: Pick<Observation, 'legalPages'>, register: Register, leaks: string[]): { findings: Finding[]; blindSpots: string[] } {
  const items = register.items.filter((entry) => entry.status !== 'retired');
  const findings: Finding[] = [];
  const blindSpots: string[] = [];
  const seen = new Set<string>();
  for (const page of observation.legalPages ?? []) {
    if (page.what !== 'privacy' || !page.ok || seen.has(page.url)) continue;
    seen.add(page.url);
    if (page.lang && !BUILT_IN.has(page.lang)) {
      blindSpots.push(`The ${languageName(page.lang)} privacy page: nobody checked it for sentences that are no longer true. The tool only knows how they are written in German and English.`);
      continue;
    }
    const { pathname } = new URL(page.url);
    for (const sentence of new Set(page.text.split(/(?<=[.!?])\s+|\n+/).map((part) => part.trim()).filter(Boolean))) {
      const says = read(sentence, items, leaks);
      if (!says?.against.length) continue;
      const { claim, against } = says;
      const names = against.slice(0, 5).map((entry) => code(entry.pattern)).join(', ') + (against.length > 5 ? ` and ${against.length - 5} more` : '');
      const quote = sentence.length > 200 ? `${sentence.slice(0, 200)} …` : sentence;
      findings.push({
        kind: 'NOTICE',
        severity: 'high',
        message: `The ${page.lang ? `${languageName(page.lang)} ` : ''}privacy page ${pathname} says: "${escapeText(quote)}" ${claim === 'not-before-consent' ? 'The scan found this stored without consent' : 'Against that stands what the site stores'}: ${names}. Check whether the sentence is still true.`,
        details: { reason: 'sentence-outdated', page: pathname, claim, sentence: quote, items: against.map((entry) => entry.id) },
      });
    }
  }
  if (seen.size) blindSpots.push('The text of the privacy page: only common sentences such as "no cookies" or "only necessary cookies" were compared with what the site stores. Nobody judged the rest of the text.');
  return { findings, blindSpots };
}
