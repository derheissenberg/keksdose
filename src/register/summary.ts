// The top of the daily pull request: what is new, from whom, what the pull request changes, and what is
// left for a person. It compares the data folder with the merged state, not with the day before, so it
// says the same on every day the pull request is open.
import type { ConsentConfig, Finding, Lang, Register, RegisterItem } from '../contract.js';
import { languageName } from '../languages.js';
import { KIND_NAME, categoryInForce, code, escapeText, vendorLabel } from './entries.js';

/** What the data folder holds, before and after. `texts`: the written notices and drafts by file name. */
export interface Files {
  register: Register | null;
  consentConfig: ConsentConfig | null;
  texts: Record<string, string>;
}

const MOST = 30;
const and = (words: string[]) => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`);
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const list = (lines: string[], none: string) => (lines.length ? [...lines.slice(0, MOST), ...(lines.length > MOST ? [`- … and ${lines.length - MOST} more, in the detailed report and the register.`] : [])] : [none]);
const vendor = (entry: RegisterItem) => (vendorLabel(entry) ? escapeText(vendorLabel(entry)!) : null);

export function summary({ site, before, after, findings, languages }: { site: string; before: Files; after: Files; findings: Finding[]; languages: Lang[] }): string {
  const old = new Map((before.register?.items ?? []).map((entry) => [entry.id, entry]));
  const now = after.register?.items ?? [];
  const isNew = (entry: RegisterItem) => entry.status !== 'retired' && (!old.has(entry.id) || old.get(entry.id)!.status === 'retired');
  const fresh = now.filter(isNew);
  const leaks = findings.filter((finding) => finding.kind === 'LEAK');
  const leaked = new Set(leaks.map((finding) => finding.item));

  const news = fresh.map((entry) => {
    const { classification: c, status } = entry;
    const category = categoryInForce(entry);
    const purpose = entry.purpose.en ?? Object.values(entry.purpose).find(Boolean);
    const from = vendor(entry) ? `from ${vendor(entry)}` : `from an unknown vendor${entry.setBy.host ? `, written by ${code(entry.setBy.host)}` : ''}`;
    const filed = category === 'unclassified' ? 'Not classified yet, so it counts as needing consent.' : category === 'necessary' ? 'Filed as necessary.' : `It is for ${category} and needs consent.`;
    const source = status === 'confirmed' ? 'Confirmed by a person.' : c.source === 'none' ? '' : `Source: ${escapeText(c.evidence[0] ?? c.source)} Confidence ${c.confidence} of 1.`;
    return ['-', `${code(entry.pattern)}, a ${KIND_NAME[entry.kind]} ${from}.`, filed, purpose ? `What it does: ${escapeText(purpose)}` : '', leaked.has(entry.id) ? '**Today it is stored without asking.**' : '', source].filter(Boolean).join(' ');
  });

  const changes: string[] = [];
  const touched = now.filter((entry) => !isNew(entry) && JSON.stringify(entry) !== JSON.stringify(old.get(entry.id)));
  const register = [fresh.length && count(fresh.length, 'new entry', 'new entries'), touched.length && `${count(touched.length, 'entry', 'entries')} changed (${touched.slice(0, 5).map((entry) => code(entry.pattern)).join(', ')}${touched.length > 5 ? ', …' : ''})`].filter((text): text is string => !!text);
  if (register.length) changes.push(`- The register: ${and(register)}.`);
  const banner = bannerChange(before.consentConfig, after.consentConfig);
  if (banner) changes.push(`- The banner: ${banner}`);
  const written = (prefix: string) => languages.filter((lang) => after.texts[`${prefix}.${lang}.md`] !== undefined && after.texts[`${prefix}.${lang}.md`] !== before.texts[`${prefix}.${lang}.md`]).map(languageName);
  const [tables, drafts] = [written('notice'), written('privacy-draft')];
  if (tables.length) changes.push(`- The cookie table, in ${and(tables)}.`);
  if (drafts.length) changes.push(`- The draft for the privacy notice, in ${and(drafts)}. What nobody knows is marked as open there. Your privacy page itself is not changed: copy what you need.`);

  const asked = new Set<string | undefined>();
  const decisions = findings.flatMap((finding) => {
    if (typeof finding.details?.question !== 'string') return [];
    asked.add(finding.item);
    return [`${finding.details.question}${finding.kind === 'UNCONFIRMED' ? ' If not, it is `necessary`. If it does, say what it is for: `functional`, `analytics` or `marketing`.' : ''}`];
  });
  for (const entry of fresh) {
    if (entry.status === 'proposed' && !asked.has(entry.id)) decisions.push(`Is this right: ${code(entry.pattern)} is for ${categoryInForce(entry)} and comes from ${vendor(entry) ?? 'a vendor nobody has named'}?`);
  }
  for (const entry of now) if (entry.status === 'retire-proposed') decisions.push(`${code(entry.pattern)} has not been seen for some time. Is it out of use? If so, set its \`status\` to \`retired\`, otherwise back to \`confirmed\`.`);

  // What no file here can do. An outdated table or banner is not in this list: this pull request writes both.
  const work = findings.filter(({ kind, details }) => ['LEAK', 'MISMATCH', 'UNKNOWN_TAG', 'NOTICE'].includes(kind) && !['table-outdated', 'banner-outdated'].includes(String(details?.reason)));
  const todo = work.map((finding) => {
    if (finding.kind !== 'LEAK') return `- ${finding.message}`;
    return `- Hold back what stores this until a visitor has agreed${asked.has(finding.item) ? ', unless you decide above that it is necessary' : ''}. ${finding.message}`;
  });

  const title = [fresh.length ? `${fresh.length} new` : 'nothing new', decisions.length && `${count(decisions.length, 'decision')} for you`].filter(Boolean).join(', ');
  return [
    `# Cookies on ${site.replace(/^https?:\/\//, '')}: ${title}`,
    '',
    '## What is new',
    '',
    ...list(news, 'Nothing. This pull request is here because of what is left to do below.'),
    '',
    '## What this pull request changes',
    '',
    ...(changes.length ? changes : ['No file. It is here so that the findings are seen.']),
    '',
    '## What you decide',
    '',
    ...(decisions.length
      ? [...decisions.slice(0, MOST).map((text, index) => `${index + 1}. ${text}`), ...(decisions.length > MOST ? ['', `And ${decisions.length - MOST} more, in the detailed report and the register.`] : []), '', 'Write the answer into `.keksdose/register.json` on this branch: correct `category`, `vendorName` and `purpose` where they are wrong, then set `status` to `confirmed`. The next daily run keeps it and writes the other files again.']
      : ['Nothing is open.']),
    '',
    '## What is left to do on the site',
    '',
    ...list(todo, 'Nothing that this scan could see.'),
    '',
    'Merging puts these files into the repository. It confirms nothing by itself, and visitors see a change only after the site is deployed.',
    '',
    'If GitHub shows "Approve workflows to run" at the bottom, look at the changed files and click it. Before that, the checks of the site have not run on this pull request.',
    '',
  ].join('\n');
}

function bannerChange(before: ConsentConfig | null, after: ConsentConfig | null): string | null {
  if (!after || JSON.stringify(before) === JSON.stringify(after)) return null;
  const asks = (config: ConsentConfig | null) => (config?.categories ?? []).filter((category) => category !== 'necessary');
  const [old, now] = [asks(before), asks(after)];
  if (!now.length) return old.length ? 'it asks nothing any more, because no entry needs consent.' : 'it names the new state. It asks nothing.';
  if (!old.length) return `from ${before?.inform ? 'a note' : 'no question'} to a question. It now asks about ${and(now)}.`;
  const added = now.filter((category) => !old.includes(category));
  return `${added.length ? `it now also asks about ${and(added)}.` : `it asks about ${and(now)}, as before.`}${before?.version !== after.version ? ' The vendors behind the question have changed, so everybody is asked again.' : ' Nobody is asked again.'}`;
}
