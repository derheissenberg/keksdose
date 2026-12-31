// report.md: the text of the pull request. Health first, then findings, then what was not seen.
import type { Finding, FindingsFile, Observation } from '../contract.js';
import { code, escapeText } from './entries.js';

const GROUPS: Array<[Finding['severity'], string]> = [
  ['critical', 'Critical: stored without consent'],
  ['high', 'High: has to be decided'],
  ['review', 'To review'],
  ['info', 'For information'],
];

/** What a person does about a finding of this kind. One line per kind that occurs. */
const NEXT: Record<Finding['kind'], string> = {
  LEAK: 'Hold the script or tag that writes the item back until its category is granted. If the item is strictly necessary, a person sets its category to `necessary` and its status to `confirmed` in the register.',
  MISMATCH: 'In Tag Manager, open the tag, go to Advanced Settings, Consent Settings, and require the consent types named here. `keksdose gtm recipe` writes the checklist.',
  UNKNOWN_TAG: 'Find out what the tag stores and give it a consent requirement in Tag Manager.',
  UNCLASSIFIED: 'Find out who writes the item and why, then set `vendorName`, `vendor`, `category` and `purpose` in the register.',
  NEW: 'Check the entry. The daily pull request adds it to the register as a proposal; by hand, `keksdose update` does.',
  CHANGED: 'Take over the measured value (the daily pull request does, or `keksdose update`), or change the site back.',
  GONE: 'The daily pull request, or `keksdose update`, marks the entry `retire-proposed`. A person sets `retired` when the item is really out of use.',
  UNCONFIRMED: 'If the site cannot work without the item, set `category` to `necessary` and `status` to `confirmed` in the register. Otherwise set the category it has. The name alone says nothing: the cookie data files tracking cookies as necessary too.',
  NOTICE: 'Publish the privacy page or the imprint if it is missing, name the vendor on the privacy page (`.keksdose/privacy-draft.<language>.md` has a draft for it), correct the sentence that is no longer true, write the text that is missing in a language, or run `keksdose notice --write` and publish the new table. For the banner, run `keksdose consent-config` and deploy. A site that starts to ask needs the new config, the consent script in front of everything else, and a link to the settings on every page. An outdated consent script needs a new install and a new deploy.',
  COVERAGE: 'Either the tag never fires, or no scripted journey reaches it. Remove the tag or add a journey.',
};

/** `top`: the summary of a pull request. It takes the place of the title and of the questions, which it holds already. */
export function renderReport(file: FindingsFile, observation: Observation, top?: string): string {
  const { health, findings, blindSpots } = file;
  const lines: string[] = top ? [top.trimEnd(), '', '---', '', '# The report in detail', ''] : [`# Cookie report for ${file.site.replace(/^https?:\/\//, '')}`, ''];
  const scanned = `Scan of ${observation.startedAt.slice(0, 16).replace('T', ' ')} UTC${observation.target ? `, visited at ${observation.target} and written as ${file.site}` : ''}`;

  if (!health.ok) {
    lines.push(`**Scan unhealthy.** ${scanned}. Nothing is concluded from it, and the register and the counters stay as they were.`, '', 'Why:', '');
    lines.push(...health.reasons.map((reason) => `- ${escapeText(reason)}`));
  } else {
    lines.push(
      `**Scan healthy.** ${scanned}: ${health.pagesLoaded} of ${health.pagesPlanned} pages loaded, ${observation.items.length} stored items, ${observation.hosts.filter((h) => h.party === 'third').length} third-party hosts. ` +
        `Consent states: ${observation.states.join(', ')}.`,
    );
    lines.push('', findings.length ? `**${findings.length} ${findings.length === 1 ? 'finding' : 'findings'}.**` : '**No findings.** This covers what the scan could see; the blind spots are listed below.');
  }

  const questions = findings.filter((finding) => typeof finding.details?.question === 'string');
  if (questions.length && !top) {
    lines.push('', '## Questions for you', '', 'Nobody has decided these yet. Until you do, they count as needing consent, are not in the banner, and stand under "unclassified" in the cookie table.', '');
    lines.push(...questions.map((finding, index) => `${index + 1}. ${finding.details!.question}${finding.kind === 'UNCONFIRMED' ? ' If not, it is `necessary`. If it does, say what it is for: `functional`, `analytics` or `marketing`.' : ''}`));
    lines.push('', 'Write the answer into the register: `category`, `vendorName` and `purpose`, and then `status`: `confirmed`.');
  }

  for (const [severity, title] of GROUPS) {
    const group = findings.filter((finding) => finding.severity === severity);
    if (!group.length) continue;
    lines.push('', `## ${title}`);
    for (const kind of new Set(group.map((finding) => finding.kind))) {
      lines.push('', `### ${kind}`, '');
      lines.push(...group.filter((finding) => finding.kind === kind).map((finding) => `- ${finding.message}`));
      lines.push('', `What to do: ${NEXT[kind]}`);
    }
  }

  const failed = observation.pages.filter((page) => !page.ok);
  lines.push('', '## Pages', '', '| Page | Found through | Result |', '|---|---|---|');
  lines.push(...observation.pages.map((page) => `| ${code(page.path).replaceAll('|', '\\|')} | ${page.source} | ${escapeText(page.ok ? (page.redirectedTo ? `loaded, ended on ${page.redirectedTo}` : 'loaded') : (page.error ?? 'not visited'))} |`));
  if (health.ok && failed.length) lines.push('', `${failed.length} ${failed.length === 1 ? 'page' : 'pages'} did not load. What only they store is missing here.`);

  const third = observation.hosts.filter((host) => host.party === 'third');
  if (third.length) {
    lines.push('', '## Third parties contacted', '', '| Host | In these consent states |', '|---|---|');
    lines.push(...third.map((host) => `| ${code(host.host)} | ${host.states.join(', ')} |`));
  }

  lines.push('', '## Blind spots', '', 'This scan did not cover:', '');
  lines.push(...blindSpots.map((spot) => `- ${escapeText(spot)}`));
  lines.push('', '---', '', 'The report says what was observed. It is not legal advice and does not judge the site.', '');
  return lines.join('\n');
}
