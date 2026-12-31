import { BUILT_IN, languageName, type Words } from '../languages.js';
import type { Credit, Finding, Lang, LegalPage, Observation, Register } from '../contract.js';
import { SEVERITY } from '../register/diff.js';
import { code, vendorLabel } from '../register/entries.js';
import { noticeFingerprint, type NoticeFile } from './table.js';

const plain = (text: string) => text.toLowerCase().replace(/\s+/g, ' ');
const NAME = { privacy: 'privacy page', imprint: 'imprint' } as const;

const label = ({ what, lang }: LegalPage) => `${lang ? `${languageName(lang)} ` : ''}${NAME[what]}`;

/** Has the privacy notice fallen behind the register, in any of its languages? */
export function noticeFindings(observation: Observation, register: Register, languages: Lang[], written: NoticeFile | null, credit: Credit | null = null, words: Words = BUILT_IN, proposed: Register = register): { findings: Finding[]; blindSpots: string[] } {
  const findings: Finding[] = [];
  const blindSpots: string[] = [];
  const add = (message: string, details: Finding['details']) => findings.push({ kind: 'NOTICE', severity: SEVERITY.NOTICE, message, details });

  // With what the last scan found and nobody has taken over yet, so that a new vendor is named on the first day.
  const asked = proposed.items.filter((entry) => entry.status !== 'retired' && ['functional', 'analytics', 'marketing'].includes(entry.category));
  const vendors = [...new Set(asked.flatMap((entry) => vendorLabel(entry) ?? []))].sort();
  for (const entry of asked.filter((candidate) => !vendorLabel(candidate))) {
    add(`${code(entry.pattern)} needs consent, but the register names no vendor for it. Neither the banner nor the table can say who gets the data.`, { reason: 'vendor-unnamed', item: entry.id });
  }

  const pages = observation.legalPages ?? [];
  if (!pages.some(({ what }) => what === 'privacy')) blindSpots.push('The privacy page: no address is configured in "notice.url", so nobody checked whether it names the vendors.');
  // One address can serve both languages. It is reported once.
  const seen = new Set<string>();
  for (const page of pages) {
    if (seen.has(`${page.what} ${page.url}`)) continue;
    seen.add(`${page.what} ${page.url}`);
    const { pathname } = new URL(page.url);
    if (page.locked) {
      const where = page.endsOn ? ` It sends visitors on to ${page.endsOn}, and the banner does not know that address.` : ' The banner does not know this address as one it has to leave free.';
      findings.push({
        kind: 'NOTICE',
        severity: 'high',
        message: `The ${label(page)} ${pathname} is locked by the banner on a first visit: nobody can read it before answering.${where} Name the address in "${page.what === 'privacy' ? 'notice.url' : 'consent.imprintUrl'}" or in "consent.openPages", then run "keksdose consent-config" and publish the new config.`,
        details: { reason: 'page-locked', page: pathname, ...(page.endsOn ? { endsOn: page.endsOn } : {}) },
      });
    }
    if (page.status === 404 || page.status === 410) {
      const names = page.what === 'privacy' && vendors.length ? ` Vendors that need consent and are not named there: ${vendors.join(', ')}.` : '';
      add(`The ${label(page)} ${pathname} does not exist: the site answered ${page.status}.${names}`, { reason: 'page-missing', page: pathname, ...(page.what === 'privacy' ? { vendors } : {}) });
    } else if (!page.ok) blindSpots.push(`The ${label(page)}: ${page.url} could not be read.`);
    else if (page.what === 'privacy') {
      const text = plain(page.text);
      for (const vendor of vendors) {
        if (!text.includes(plain(vendor))) add(`${vendor} stores something that needs consent, but the ${label(page)} ${pathname} does not name it.`, { reason: 'vendor-not-named', page: pathname, vendor });
      }
    }
  }

  if (written && written.builtFrom !== noticeFingerprint(register, languages, credit, words)) {
    const rowsAsWritten = written.builtFrom === noticeFingerprint(register, languages, written.credit ? (written.credit.url ? { url: written.credit.url } : true) : null, words);
    add(rowsAsWritten ? 'The config\'s "notice.credit" has changed since the cookie table was written.' : 'The register has changed since the cookie table was written.', { reason: 'table-outdated' });
  }
  return { findings, blindSpots };
}
