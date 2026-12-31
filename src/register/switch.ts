// The day a site gets its first entry that needs consent, a note is no longer enough: the site has
// to ask, the consent script has to run before everything else, and every page needs the way back.
import type { ConsentPage, Finding, Observation, Register, RegisterItem } from '../contract.js';
import { categoryInForce, code, vendorLabel } from './entries.js';

const ASKED = ['functional', 'analytics', 'marketing'];
const some = (values: string[]) => values.slice(0, 5).map(code).join(', ') + (values.length > 5 ? ` and ${values.length - 5} more` : '');
const pagesOf = (list: ConsentPage[]) => ({ pages: list.map(({ page }) => page), on: `On ${list.length} ${list.length === 1 ? 'page' : 'pages'} (${some(list.map(({ page }) => page))})` });

const HOW: Record<NonNullable<ConsentPage['how']>, string> = {
  defer: 'it is loaded with `defer`',
  async: 'it is loaded with `async`, or added by another script',
  module: 'it runs as a module or inside other code',
  'after-load': 'it is added after the page has loaded',
};

const notice = (message: string, details: Finding['details']): Finding => ({ kind: 'NOTICE', severity: 'high', message, details });

/** `register`: as it will be once the last scan is taken over. */
export function switchFindings(observation: Observation, register: Register, adapter: 'none' | 'keksdose' | 'selectors'): Finding[] {
  const asked = register.items.filter((entry) => entry.status !== 'retired' && ASKED.includes(categoryInForce(entry)));
  if (!asked.length) return [];
  const items = asked.map((entry) => entry.id);
  const names = asked.slice(0, 5).map((entry: RegisterItem) => `${code(entry.pattern)} (${vendorLabel(entry) ? `${code(vendorLabel(entry)!)}, ` : ''}${categoryInForce(entry)})`).join(', ') + (asked.length > 5 ? ` and ${asked.length - 5} more` : '');

  if (adapter === 'none') {
    return [
      notice(
        `The site has to ask for consent, and the config says it has no banner. What needs consent: ${names}. Set \`"consent": { "adapter": "keksdose" }\` in keksdose.config.json, run "keksdose consent-config", load the consent script first in the <head> of every page, and put a link with \`data-keksdose-open\` into the footer.`.replaceAll('<head>', '`<head>`'),
        { reason: 'question-starts', items },
      ),
    ];
  }
  const pages = observation.consentPages ?? [];
  const findings: Finding[] = [];
  const start = pages.find(({ page }) => page === '/') ?? pages[0];
  if (start && start.script !== 'missing' && !start.asks) {
    findings.push(
      notice(
        `The banner has to change from a note to a question. The live site asks nobody, but this needs consent: ${names}. The daily pull request, or "keksdose consent-config", writes the question into the banner's config. It counts once the site is deployed with that config.`,
        { reason: 'question-starts', items },
      ),
    );
  }

  const late = new Map<string, ConsentPage[]>();
  for (const page of pages.filter(({ script }) => script === 'late')) {
    const key = JSON.stringify([page.how, page.before]);
    late.set(key, [...(late.get(key) ?? []), page]);
  }
  for (const group of late.values()) {
    const { how, before } = group[0]!;
    const { pages: paths, on } = pagesOf(group);
    const why = [how && HOW[how], before && `these run before it: ${some(before)}`].filter(Boolean).join(', and ');
    findings.push(
      notice(`${on} the consent script does not run first: ${why}. Something can be stored before anybody was asked. Load it in the \`<head>\` as a plain \`<script src="…">\`, without \`defer\`, \`async\` or \`type="module"\`, right after its config and before every other script.`, {
        reason: 'script-not-first',
        pages: paths,
        ...(how ? { how } : {}),
        ...(before ? { before } : {}),
      }),
    );
  }
  const missing = pages.filter(({ script }) => script === 'missing');
  if (missing.length) {
    const { pages: paths, on } = pagesOf(missing);
    findings.push(notice(`${on} there is no consent script, so nobody is asked there. Load it on every page.`, { reason: 'script-missing', pages: paths }));
  }
  const unlinked = pages.filter(({ link, script }) => !link && script !== 'missing');
  if (unlinked.length) {
    const { pages: paths, on } = pagesOf(unlinked);
    findings.push(
      notice(`${on} there is no link to the cookie settings, so nobody can take a consent back there. Put an element with \`data-keksdose-open\` into the footer. If the site opens the settings in a way of its own, name that element in "consent.settingsLink".`, {
        reason: 'settings-link-missing',
        pages: paths,
      }),
    );
  }
  return findings;
}
