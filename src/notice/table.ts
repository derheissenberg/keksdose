// The cookie table of the privacy notice, made from the register.
import { createHash } from 'node:crypto';
import type { Category, Credit, Lang, NoticeRow, Register, RegisterItem } from '../contract.js';
import { BUILT_IN, isUntranslated, noticeTexts, purposeIn, type Words } from '../languages.js';
import { categoryInForce, code, vendorLabel } from '../register/entries.js';
import type { NoticeTexts, Unit } from './texts.js';

export const ORDER: Category[] = ['necessary', 'functional', 'analytics', 'marketing', 'unclassified'];

/** The reference line below the table. The same words as the banner's label, in every language. */
const CREDIT = { label: 'Powered by', brand: 'Keksdose', cookie: '🍪' } as const;

const UNIT_DAYS: Record<string, number> = { year: 365, month: 30, week: 7, day: 1, hour: 1 / 24, minute: 1 / 1440, second: 1 / 86_400 };

/** "2 years", "90 Days", "1 month": the only free text that can be translated and compared safely. */
export function span(text: string): { count: number; unit: Unit } | null {
  const match = /^(\d+)\s*(year|month|week|day|hour|minute|second)s?$/i.exec(text.trim());
  return match ? { count: Number(match[1]), unit: match[2]!.toLowerCase() as Unit } : null;
}

export function lifetimeText(entry: Pick<RegisterItem, 'lifetime' | 'kind'>, lang: Lang, words: Words = BUILT_IN): string {
  const t = noticeTexts(lang, words);
  const { declared, observedDays, session } = entry.lifetime;
  const measured = observedDays === null ? null : observedDays === 0 ? t.underADay : t.span(observedDays, 'day');

  const ended = entry.kind === 'sessionStorage' ? t.tab : t.session;
  if (session || (!declared && entry.kind === 'sessionStorage')) return ended;
  if (!declared) return measured ?? (entry.kind === 'cookie' ? t.unknownLifetime : t.untilDeleted);
  if (/^sessions?$/i.test(declared)) return measured ?? ended;
  if (/^(until deleted|persistent|permanent|never|unlimited)$/i.test(declared)) return measured ?? t.untilDeleted;
  const parsed = span(declared);
  // The vendor's own sentence, and it is English. In another language what was measured says more.
  if (!parsed && lang !== 'en') return measured ?? t.untranslated;
  if (!parsed) return [declared, measured && `(${t.measured(measured)})`].filter(Boolean).join(' ');
  const text = t.span(parsed.count, parsed.unit);
  if (observedDays === null) return text;
  // Months have 28 to 31 days, so only a real difference is worth a remark.
  const days = parsed.count * UNIT_DAYS[parsed.unit]!;
  return Math.abs(days - observedDays) <= Math.max(1, days * 0.1) ? text : `${text} (${t.measured(measured!)})`;
}

export function noticeRows(register: Register, lang: Lang, words: Words = BUILT_IN): NoticeRow[] {
  const t = noticeTexts(lang, words);
  return register.items
    .filter((entry) => entry.status !== 'retired')
    .map((entry) => ({
      id: entry.id,
      name: entry.pattern,
      kind: entry.kind,
      category: categoryInForce(entry),
      categoryLabel: t.categories[categoryInForce(entry)],
      vendorName: vendorLabel(entry),
      purpose: purposeIn(entry, lang, words) ?? (isUntranslated(entry, lang, words) ? t.untranslated : t.unknownPurpose),
      lifetime: lifetimeText(entry, lang, words),
      party: entry.party,
    }))
    .sort((a, b) => ORDER.indexOf(a.category) - ORDER.indexOf(b.category) || (a.vendorName ?? '~').localeCompare(b.vendorName ?? '~') || a.name.localeCompare(b.name));
}

const grouped = (rows: NoticeRow[]) => ORDER.map((category) => rows.filter((row) => row.category === category)).filter((group) => group.length);
const kindText = (row: NoticeRow, t: NoticeTexts) => `${t.kinds[row.kind]}, ${t.parties[row.party]}`;

const urlOf = (credit: Credit): string | null => (credit === true ? null : credit.url);

export function noticeMarkdown(rows: NoticeRow[], lang: Lang, credit: Credit | null = null, words: Words = BUILT_IN): string {
  const t = noticeTexts(lang, words);
  const cell = (text: string) => text.replaceAll('\\', '\\\\').replaceAll('|', '\\|').replace(/([*_<])/g, '\\$1').replace(/\s+/g, ' ');
  const { name, vendor, purpose, lifetime, kind } = t.columns;
  const parts = grouped(rows).map((group) =>
    [
      `### ${group[0]!.categoryLabel}`,
      '',
      `| ${name} | ${vendor} | ${purpose} | ${lifetime} | ${kind} |`,
      '|---|---|---|---|---|',
      ...group.map((row) => `| ${code(row.name).replaceAll('|', '\\|')} | ${cell(row.vendorName ?? t.unknownVendor)} | ${cell(row.purpose)} | ${cell(row.lifetime)} | ${kindText(row, t)} |`),
    ].join('\n'),
  );
  const brand = `${CREDIT.brand} ${CREDIT.cookie}`;
  // A bracket or a space in the address would end the link early.
  const address = credit && urlOf(credit)?.replace(/[()\s]/g, (c) => encodeURIComponent(c).replace('(', '%28').replace(')', '%29'));
  const line = credit ? `\n${CREDIT.label} ${address ? `[${brand}](${address})` : brand}\n` : '';
  return `## ${t.title}\n\n${rows.length ? t.intro : t.empty}\n${parts.map((part) => `\n${part}\n`).join('')}${line}`;
}

export function noticeHtml(rows: NoticeRow[], lang: Lang, credit: Credit | null = null, words: Words = BUILT_IN): string {
  const t = noticeTexts(lang, words);
  const text = (value: string) => value.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
  const { name, vendor, purpose, lifetime, kind } = t.columns;
  const parts = grouped(rows).map(
    (group) => `  <h3>${group[0]!.categoryLabel}</h3>
  <table>
    <thead>
      <tr>${[name, vendor, purpose, lifetime, kind].map((column) => `<th scope="col">${column}</th>`).join('')}</tr>
    </thead>
    <tbody>
${group
  .map((row) => `      <tr><td><code>${text(row.name)}</code></td>${[row.vendorName ?? t.unknownVendor, row.purpose, row.lifetime, kindText(row, t)].map((value) => `<td>${text(value)}</td>`).join('')}</tr>`)
  .join('\n')}
    </tbody>
  </table>
`,
  );
  // The cookie is decoration: a screen reader hears the name, and of a link that it opens a new tab.
  const brand = `${CREDIT.brand} <span aria-hidden="true">${CREDIT.cookie}</span>`;
  const address = credit && urlOf(credit);
  const line = !credit
    ? ''
    : `  <p class="keksdose-credit">${CREDIT.label} ${address ? `<a href="${text(address)}" target="_blank" rel="noopener noreferrer" aria-label="${CREDIT.brand} (${t.newTab})">${brand}</a>` : brand}</p>\n`;
  return `<section lang="${lang}" class="keksdose-notice">\n  <h2>${t.title}</h2>\n  <p>${rows.length ? t.intro : t.empty}</p>\n${parts.join('')}${line}</section>\n`;
}

/** `notice.json`: the rows for a site that renders the table itself, and what they were made from. */
export interface NoticeFile {
  schema: 'keksdose/notice@1';
  registerUpdatedAt: string;
  builtFrom: string;
  rows: Partial<Record<Lang, NoticeRow[]>>;
  /**
   * The reference line for a site that renders the table itself, when the config has `notice.credit`:
   * `label`, then `name`, which links `url` when there is one. Missing: no line.
   */
  credit?: { label: string; name: string; url?: string };
}

/**
 * A fingerprint of everything the table shows. Changes in the register that a reader of the
 * notice would not see (a status, a date) leave it as it is.
 */
export const noticeFingerprint = (register: Register, languages: Lang[], credit: Credit | null = null, words: Words = BUILT_IN): string => {
  const shown: unknown[] = [...languages].sort().map((lang) => [lang, noticeRows(register, lang, words)]);
  // Only a site that has the line: without it the fingerprint is what it always was, and no table written before is called outdated.
  if (credit) shown.push(['credit', urlOf(credit)]);
  return createHash('sha256').update(JSON.stringify(shown)).digest('hex').slice(0, 16);
};

export const noticeFile = (register: Register, languages: Lang[], credit: Credit | null = null, words: Words = BUILT_IN): NoticeFile => ({
  schema: 'keksdose/notice@1',
  registerUpdatedAt: register.updatedAt,
  builtFrom: noticeFingerprint(register, languages, credit, words),
  rows: Object.fromEntries(languages.map((lang) => [lang, noticeRows(register, lang, words)])),
  ...(credit ? { credit: { label: CREDIT.label, name: `${CREDIT.brand} ${CREDIT.cookie}`, ...(urlOf(credit) ? { url: urlOf(credit)! } : {}) } } : {}),
});
