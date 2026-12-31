// The draft for the privacy notice: one section per vendor, written from the register with fixed
// sentences. What the register does not hold (an address, a legal basis, a transfer) is marked as open.
import type { Category, Lang, Register, RegisterItem } from '../contract.js';
import { isUntranslated, purposeIn, draftTexts, noticeTexts, type Words } from '../languages.js';
import { categoryInForce, code, escapeText, vendorLabel } from '../register/entries.js';
import { ORDER, lifetimeText } from './table.js';

/** `asks`: the site has the Keksdose banner, so the way to withdraw is known. */
export function privacyDraft(register: Register, lang: Lang, { asks }: { asks: boolean }, words: Words): string {
  const t = draftTexts(lang, words);
  const table = noticeTexts(lang, words);
  const fill = (text: string, value: string) => text.replace(/\{\w+\}/, () => value);
  const open = (question: string) => `**${t.open}** ${question}`;
  const active = register.items.filter((entry) => entry.status !== 'retired');
  const rank = (entry: RegisterItem) => ORDER.indexOf(categoryInForce(entry));

  const vendors = new Map<string, RegisterItem[]>();
  for (const entry of [...active].sort((a, b) => rank(a) - rank(b) || (vendorLabel(a) ?? '~').localeCompare(vendorLabel(b) ?? '~') || a.id.localeCompare(b.id))) {
    const name = vendorLabel(entry) ?? '';
    vendors.set(name, [...(vendors.get(name) ?? []), entry]);
  }

  const stored = (entry: RegisterItem): string => {
    const known = purposeIn(entry, lang, words);
    const other = isUntranslated(entry, lang, words) ? Object.values(entry.purpose).find((text) => text?.trim()) : undefined;
    const purpose = known ? sentence(escapeText(known)) : open(other ? fill(t.purposeMissing, sentence(escapeText(other))) : t.purposeUnknown);
    return `- ${code(entry.pattern)}: ${purpose} ${fill(t.lifetime, escapeText(lifetimeText(entry, lang, words)))}`;
  };
  const consent = (category: Category): string => {
    if (category === 'necessary') return t.necessary;
    if (category === 'unclassified') return open(t.unclassified);
    return asks ? fill(t.asked, table.categories[category]) : open(fill(t.askedOpen, table.categories[category]));
  };
  const source = (entry: RegisterItem): string => {
    const { confidence, evidence } = entry.classification;
    const number = new Intl.NumberFormat(lang).format(confidence);
    return [`> - ${code(entry.pattern)}:`, ...evidence.map(escapeText), fill(t.confidence, number), entry.status === 'confirmed' ? t.confirmed : t.proposed, entry.seen.first && fill(t.firstSeen, entry.seen.first.slice(0, 10))].filter(Boolean).join(' ');
  };

  const sections = [...vendors].map(([name, entries]) => {
    const own = entries.every((entry) => entry.vendor === 'keksdose');
    const categories = [...new Set(entries.map(categoryInForce))];
    return [
      `## ${name ? escapeText(name) : table.unknownVendor}`,
      `**${t.stored}**`,
      entries.map(stored).join('\n'),
      `**${t.vendor}**`,
      own ? t.own : name ? `${escapeText(name)}. ${open(t.vendorOpen)}` : open(t.vendorUnknown),
      `**${t.consent}**`,
      categories.map(consent).join('\n\n'),
      `**${t.basis}**`,
      open(t.basisOpen),
      ...(own ? [] : [`**${t.transfer}**`, open(t.transferOpen)]),
      `> ${t.source}:\n>\n${entries.map(source).join('\n')}`,
    ].join('\n\n');
  });
  return `# ${t.title}\n\n${sections.length ? fill(t.intro, `**${t.open}**`) : t.empty}\n${sections.map((section) => `\n${section}\n`).join('')}`;
}

const sentence = (text: string) => (/[.!?]$/.test(text) ? text : `${text}.`);
