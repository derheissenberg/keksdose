#!/usr/bin/env node
// The command line. Commands, options and exit codes are fixed in docs/contracts.md.
import { existsSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { loadSettings, withCrawl, withTarget, type Settings } from './config.js';
import { makeConsentConfig } from './consent-config.js';
import type { ConsentConfig, FindingsFile, Observation, Register, StateFile, StorageKind } from './contract.js';
import { EXIT } from './contract.js';
import { UsageError, messageOf } from './errors.js';
import { DataFolder, VERSION, toJson } from './files.js';
import { auditContainer, coverageFindings, loadTagKnowledge } from './gtm/audit.js';
import { ContainerUnavailable } from './gtm/container.js';
import { openContainer, openContainerForDiff } from './gtm/index.js';
import { checklist, recipeFile } from './gtm/recipe.js';
import { loadKnowledge } from './knowledge/index.js';
import { BUILT_IN, isLanguage, languageFile, languageName, spoken, translationFindings, type LanguageFile } from './languages.js';
import { claimFindings } from './notice/claims.js';
import { privacyDraft } from './notice/draft.js';
import { noticeFindings } from './notice/findings.js';
import { noticeFile, noticeHtml, noticeMarkdown, noticeRows, type NoticeFile } from './notice/table.js';
import { SEVERITY, diffItems, nextState, scriptFindings, sortFindings, tagManagerFindings } from './register/diff.js';
import { GITIGNORE, checkRegister, initRegister } from './register/init.js';
import { awaitsNecessary, vendorLabel } from './register/entries.js';
import { switchFindings } from './register/switch.js';
import { summary, type Files } from './register/summary.js';
import { renderReport } from './register/report.js';
import { updateRegister } from './register/update.js';
import { scan } from './scanner/scan.js';

const KINDS: StorageKind[] = ['cookie', 'localStorage', 'sessionStorage', 'indexedDB', 'cacheStorage'];

/** The commands that visit pages. */
const SCANS = ['scan', 'run', 'check'];

const HELP = `keksdose ${VERSION}: a cookie register that maintains itself

  keksdose scan [--target <address>] [--max-pages <n>] [--delay <ms>]
                             Visit the site in every consent state: every page of the
                             sitemap, every page linked from a visited page, and the
                             pages the config names. With --target, visit a copy of it
                             (a local build, a preview) and write what is found there as
                             if it were the site. --max-pages and --delay change the
                             crawl for this run: how many pages at most, and how long
                             to pause before each page
  keksdose init [--force]    Create the register from the last scan, every entry a proposal
  keksdose diff              Compare the last scan with the register
  keksdose run [--target <address>] [--max-pages <n>] [--delay <ms>]
                             scan, then diff. The daily entry point
  keksdose check --target <address> [--max-pages <n>] [--delay <ms>]
                             Before the go-live: scan a local build or a preview, and
                             fail only when something is stored without consent
  keksdose update            Add the last findings to the register as proposals
  keksdose summary --since <folder>
                             The text of the daily pull request: what is new, what
                             changed, what you decide, then the report. <folder> is
                             the data folder as it was before
  keksdose notice [--lang <code>] [--format md|html|json]
                             Print the cookie table for the privacy notice
  keksdose notice --write    Store the table in all configured languages, and a draft of
                             what the privacy notice has to say about every vendor
  keksdose language <code>   Write the file for one more language, for example fr, with
                             every text to translate. What is filled in stays
  keksdose consent-config    Generate the banner's config from the register
  keksdose gtm audit [--container <export.json>]
                             Check the consent requirement of every tag
  keksdose gtm recipe [--container <export.json>]
                             Write a trigger to import and a checklist
  keksdose kb lookup <name>  Look one name up in the knowledge base

Options
  --config <file>            Default: keksdose.config.json in the current folder
  --help, --version

Exit codes: 0 nothing to report, 1 findings, 2 wrong usage, 3 the scan was unhealthy
(check: 1 only when something is stored without consent)
`;

const out = (text: string) => process.stdout.write(text.endsWith('\n') ? text : `${text}\n`);

function parse(argv: string[]) {
  try {
    return parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        config: { type: 'string' },
        help: { type: 'boolean', short: 'h' },
        version: { type: 'boolean', short: 'v' },
        since: { type: 'string' },
        kind: { type: 'string' },
        json: { type: 'boolean' },
        force: { type: 'boolean' },
        container: { type: 'string' },
        lang: { type: 'string' },
        format: { type: 'string' },
        write: { type: 'boolean' },
        target: { type: 'string' },
        'max-pages': { type: 'string' },
        delay: { type: 'string' },
      },
    });
  } catch (error) {
    throw new UsageError(messageOf(error));
  }
}

const note = (text: string) => process.stderr.write(`${text}\n`);

async function runScan(settings: Settings): Promise<Observation> {
  note(settings.target ? `Scanning ${settings.target} as ${settings.site}` : `Scanning ${settings.site}`);
  const observation = await scan(settings, loadKnowledge(settings.knowledge), (text) => note(`  ${text}`));
  settings.data.write('observation.json', observation);
  const { health, states, items, pages } = observation;
  const from = (source: string) => pages.filter((page) => page.source === source).length;
  note(`Pages: ${pages.length}, ${from('sitemap')} from the sitemap, ${from('crawl')} through links, ${from('config') + from('journey')} named in the config.`);
  if (health.ok) out(`Scan healthy: ${health.pagesLoaded} of ${health.pagesPlanned} pages loaded in ${states.length === 1 ? '1 consent state' : `${states.length} consent states`}, ${items.length} stored items found.`);
  else out(`Scan unhealthy, nothing is concluded from it:\n${health.reasons.map((reason) => `  - ${reason}`).join('\n')}`);
  return observation;
}

const HINT = {
  observation: 'Run "keksdose scan" first.',
  register: 'Run "keksdose scan" and "keksdose init" first.',
  findings: 'Run "keksdose diff" or "keksdose run" first.',
};

const readRegister = (settings: Settings) => checkRegister(settings.data.read<Register>('register.json', HINT.register));

function runInit(settings: Settings, force: boolean): number {
  const { data } = settings;
  if (data.has('register.json') && !force) {
    throw new UsageError('There is a register already. "keksdose update" adds to it. "keksdose init --force" makes every open proposal again and keeps what a person decided.');
  }
  const observation = data.read<Observation>('observation.json', HINT.observation);
  if (observation.target) {
    throw new UsageError(
      `The last scan visited a copy of the site (--target ${observation.target}). A register is made from the site itself: on a copy a cookie for the whole domain and one for the host look alike. Run "keksdose scan" without --target first.`,
    );
  }
  if (!observation.health.ok) return note('The last scan was unhealthy. No register is made from it.'), EXIT.unhealthy;
  const register = initRegister(observation, loadKnowledge(settings.knowledge), data.has('register.json') ? readRegister(settings) : undefined);
  data.write('register.json', register);
  data.writeText('.gitignore', GITIGNORE);
  const open = register.items.filter((item) => item.category === 'unclassified').length;
  const suggested = register.items.filter(awaitsNecessary).length;
  out(`Register written: ${register.items.length} entries${open ? `, ${open} of them without a category` : ''}${suggested ? ` (the cookie data takes ${suggested} of these for necessary, which only you can say)` : ''}. Read it and set "status" to "confirmed" where it is right: ${data.path('register.json')}`);
  return EXIT.ok;
}

async function compare(settings: Settings): Promise<FindingsFile> {
  const { data } = settings;
  const register = readRegister(settings);
  const observation = data.read<Observation>('observation.json', HINT.observation);
  const file: FindingsFile = {
    schema: 'keksdose/findings@1',
    site: observation.site,
    createdAt: new Date().toISOString(),
    scan: observation.startedAt,
    health: observation.health,
    findings: [],
    blindSpots: [...observation.blindSpots],
  };
  if (observation.health.ok) {
    const previous = data.has('state.json') ? data.read<StateFile>('state.json', '') : null;
    // A copy of the site (a local build, a preview) says nothing about what the site itself still stores.
    const state = observation.target ? (previous ?? { schema: 'keksdose/state@1', lastHealthyScan: null, misses: {} }) : nextState(observation, register, previous);
    const knowledge = loadKnowledge(settings.knowledge);
    file.findings.push(...diffItems(observation, register, state, knowledge, settings.goneAfter));
    // The register as "keksdose update" would write it. What is missing for a new entry is said on the first day.
    const proposed = updateRegister(register, file, observation, knowledge).register;
    const notice = noticeFindings(observation, register, settings.languages.filter((lang) => settings.words.get(lang)?.notice), data.has('notice.json') ? data.read<NoticeFile>('notice.json', '') : null, settings.noticeCredit, settings.words, proposed);
    file.findings.push(...notice.findings, ...translationFindings(proposed, settings));
    const claims = claimFindings(observation, proposed, file.findings.flatMap((finding) => (finding.kind === 'LEAK' && finding.item ? [finding.item] : [])));
    file.findings.push(...claims.findings, ...switchFindings(observation, proposed, settings.consent.adapter));
    file.blindSpots.push(...notice.blindSpots, ...claims.blindSpots);
    if (data.has('consent-config.json') && toJson(makeConsentConfig(register, settings).config) !== toJson(data.read('consent-config.json', ''))) {
      file.findings.push({
        kind: 'NOTICE',
        severity: SEVERITY.NOTICE,
        message: 'The banner shows an older state of the register. The register or the config has changed since the consent config was written.',
        details: { reason: 'banner-outdated' },
      });
    }
    file.findings.push(...scriptFindings(observation));
    if (settings.gtm.export || settings.gtm.containerId) {
      try {
        const known = loadTagKnowledge();
        const { container, blindSpots } = await openContainerForDiff(settings, known);
        const audit = auditContainer(container, known);
        file.blindSpots.push(...blindSpots);
        file.findings.push(...audit.findings, ...coverageFindings(audit, observation.items, register.items));
        file.blindSpots.push(...audit.blindSpots);
      } catch (error) {
        if (!(error instanceof ContainerUnavailable)) throw error;
        file.blindSpots.push(`Tag Manager: ${error.message}`);
      }
    }
    if (settings.gtm.containerId && settings.consent.mode !== 'advanced') {
      file.findings.push(...tagManagerFindings(observation, new URL(settings.gtm.src ?? 'https://www.googletagmanager.com').hostname));
    }
    file.findings = sortFindings(file.findings);
    if (!observation.target) data.write('state.json', state);
  }
  data.write('findings.json', file);
  data.writeText('report.md', renderReport(file, observation));
  return file;
}

async function runDiff(settings: Settings): Promise<number> {
  const { data } = settings;
  const file = await compare(settings);
  if (!file.health.ok) return note('The scan was unhealthy. The register and the counters stay as they were.'), EXIT.unhealthy;
  if (!file.findings.length) return out('No findings.'), EXIT.ok;
  const counts = new Map<string, number>();
  for (const { kind } of file.findings) counts.set(kind, (counts.get(kind) ?? 0) + 1);
  out(`${file.findings.length} findings: ${[...counts].map(([kind, count]) => `${count} ${kind}`).join(', ')}. Report: ${data.path('report.md')}`);
  return EXIT.findings;
}

/**
 * The check for the site's own pull requests. What it finds goes into the report like every day, but
 * only a leak fails it: an open question or an outdated table is no reason to stop a change of the site.
 */
async function runCheck(settings: Settings): Promise<number> {
  if (!settings.target) throw new UsageError('"keksdose check" visits a copy of the site before it goes live. Name it with --target, for example "http://localhost:3000". For the site itself there is "keksdose run".');
  readRegister(settings);
  await runScan(settings);
  const file = await compare(settings);
  if (!file.health.ok) return note('The scan was unhealthy, so nothing can be said about this build.'), EXIT.unhealthy;
  const leaks = file.findings.filter((finding) => finding.kind === 'LEAK');
  const others = file.findings.length - leaks.length;
  if (leaks.length) out(`Stored without consent, so this must not go live:\n${leaks.map((leak) => `  - ${leak.message}`).join('\n')}`);
  else out('Nothing was stored without consent, as far as this scan could see.');
  if (others) out(`${others} other ${others === 1 ? 'finding is' : 'findings are'} in the report. They do not fail this check. Report: ${settings.data.path('report.md')}`);
  return leaks.length ? EXIT.findings : EXIT.ok;
}

/** GitHub takes 65536 characters as the text of a pull request, and refuses the whole call for one more. */
const LONGEST_BODY = 60_000;

function runSummary(settings: Settings, since: string | undefined): number {
  const { data, languages } = settings;
  if (!since || !existsSync(since)) throw new UsageError('Name the data folder as it was before: keksdose summary --since <folder>');
  const file = data.read<FindingsFile>('findings.json', HINT.findings);
  const observation = data.read<Observation>('observation.json', HINT.observation);
  const read = (folder: DataFolder): Files => ({
    register: folder.has('register.json') ? checkRegister(folder.read<Register>('register.json', '')) : null,
    consentConfig: folder.has('consent-config.json') ? folder.read<ConsentConfig>('consent-config.json', '') : null,
    texts: Object.fromEntries(languages.flatMap((lang) => [`notice.${lang}.md`, `privacy-draft.${lang}.md`]).filter((name) => folder.has(name)).map((name) => [name, folder.readText(name)])),
  });
  const text = renderReport(file, observation, summary({ site: file.site, before: read(new DataFolder(since)), after: read(data), findings: file.findings, languages }));
  out(text.length > LONGEST_BODY ? `${text.slice(0, text.lastIndexOf('\n', LONGEST_BODY))}\n\nThe rest does not fit here. It is in the summary of the daily run, under Actions.` : text);
  return EXIT.ok;
}

function runUpdate(settings: Settings): number {
  const { data } = settings;
  const register = readRegister(settings);
  const findings = data.read<FindingsFile>('findings.json', HINT.findings);
  const observation = data.read<Observation>('observation.json', HINT.observation);
  if (!findings.health.ok) return note('The last scan was unhealthy. The register stays as it is.'), EXIT.unhealthy;
  if (findings.scan !== observation.startedAt) throw new UsageError('The findings are older than the last scan. Run "keksdose diff" first.');
  const result = updateRegister(register, findings, observation, loadKnowledge(settings.knowledge));
  const changes = result.added.length + result.changed.length + result.retireProposed.length;
  if (!changes) return out('Nothing to add to the register.'), EXIT.ok;
  data.write('register.json', result.register);
  out(`Register updated: ${result.added.length} new, ${result.changed.length} changed, ${result.retireProposed.length} proposed for retirement. A person decides.`);
  if (observation.target && result.added.length) {
    note(`These entries were found on a copy of the site (${observation.target}). Their domain is the one the register knew, or else the host of "site", a guess: check it after the next scan of the site itself. ${result.added.join(', ')}`);
  }
  return EXIT.ok;
}

/** What only the cookie data takes for necessary stands under "unclassified" for visitors. Nobody should publish that unread. */
function warnUnconfirmed(register: Register): void {
  const open = register.items.filter((entry) => entry.status !== 'retired' && awaitsNecessary(entry));
  if (!open.length) return;
  note(`${open.length} items are only proposed as necessary, and visitors will read them as unclassified until you decide: ${open.map((entry) => `${entry.pattern} (${vendorLabel(entry) ?? 'no vendor'})`).join(', ')}. Confirm or correct them in the register before you publish.`);
}

async function runGtm(settings: Settings, task: 'audit' | 'recipe', file?: string): Promise<number> {
  const known = loadTagKnowledge();
  const container = await openContainer(settings, known, file);
  const audit = auditContainer(container, known);
  const { data } = settings;
  if (task === 'recipe') {
    data.write('gtm-recipe.json', recipeFile(container));
    data.writeText('gtm-checklist.md', checklist(audit));
    out(`Written: ${data.path('gtm-checklist.md')} and ${data.path('gtm-recipe.json')}. Nothing was changed in Tag Manager.`);
    return EXIT.ok;
  }
  data.write('gtm-audit.json', audit);
  out(`${audit.container.publicId ?? 'Container'}: ${audit.container.tags.length} tags, ${audit.findings.length} findings.`);
  for (const finding of audit.findings) out(`  ${finding.kind}: ${finding.message}`);
  for (const spot of audit.blindSpots) out(`  Not seen: ${spot}`);
  return audit.findings.length ? EXIT.findings : EXIT.ok;
}

function runNotice(settings: Settings, options: { lang?: string | undefined; format?: string | undefined; write?: boolean | undefined }): number {
  const register = readRegister(settings);
  const { data, noticeCredit: credit, words } = settings;
  if (options.write) {
    const languages = spoken(settings, 'notice');
    for (const lang of languages) data.writeText(`notice.${lang}.md`, noticeMarkdown(noticeRows(register, lang, words), lang, credit, words));
    const asks = settings.consent.adapter === 'keksdose';
    for (const lang of languages) if (words.get(lang)?.draft) data.writeText(`privacy-draft.${lang}.md`, privacyDraft(register, lang, { asks }, words));
    data.write('notice.json', noticeFile(register, languages, credit, words));
    warnUnconfirmed(register);
    warnSilent(settings, languages);
    out(`Notice written: ${languages.map((lang) => `notice.${lang}.md`).join(', ')} and notice.json in ${data.dir}, and the draft for the privacy notice: ${languages.filter((lang) => words.get(lang)?.draft).map((lang) => `privacy-draft.${lang}.md`).join(', ')}.`);
    return EXIT.ok;
  }
  const lang = options.lang ?? settings.languages[0]!;
  if (!words.has(lang)) throw new UsageError(`--lang is one of ${[...words.keys()].join(', ')}. Another language has to be in "languages" of the config first.`);
  const rows = noticeRows(register, lang, words);
  const format = options.format ?? 'md';
  if (format === 'md') out(noticeMarkdown(rows, lang, credit, words));
  else if (format === 'html') out(noticeHtml(rows, lang, credit, words));
  else if (format === 'json') out(toJson(rows));
  else throw new UsageError('--format is "md", "html" or "json".');
  return EXIT.ok;
}

/** A language of the site that was left out because its texts are not complete. */
function warnSilent({ languages }: Settings, written: string[]): void {
  const silent = languages.filter((lang) => !written.includes(lang));
  if (silent.length) note(`Left out, because texts are missing: ${silent.map(languageName).join(', ')}. ${silent.map((lang) => `"keksdose language ${lang}"`).join(' and ')} writes what is to be filled in.`);
}

function runLanguage({ data, languages }: Settings, lang: string | undefined): number {
  if (!isLanguage(lang)) throw new UsageError('Usage: keksdose language <code>, for example "keksdose language fr".');
  if (BUILT_IN.has(lang)) throw new UsageError(`${languageName(lang)} comes with the package. Single texts of the banner are changed in "consent.texts" of the config.`);
  const name = `language.${lang}.json`;
  const file = languageFile(lang, data.has(name) ? data.read<LanguageFile>(name, '') : null);
  data.write(name, file);
  const open = Object.values(file.texts).filter(({ text }) => !text.trim()).length;
  out(`Written: ${data.path(name)}. ${open ? `${open} texts are still empty. "en" is the original, "text" is yours to fill in.` : 'Every text is filled in.'}${languages.includes(lang) ? '' : ` Add "${lang}" to "languages" in the config.`}`);
  return EXIT.ok;
}

function runConsentConfig(settings: Settings): number {
  const register = readRegister(settings);
  const { config, unclassified } = makeConsentConfig(register, settings);
  settings.data.write('consent-config.json', config);
  out(`Consent config written: ${settings.data.path('consent-config.json')}. Version ${config.version}, categories: ${config.categories.join(', ')}.`);
  warnUnconfirmed(register);
  warnSilent(settings, config.languages!);
  if (unclassified.length) note(`${unclassified.length} items are not classified and are not in the banner, so nobody can agree to them: ${unclassified.map((entry) => entry.pattern).join(', ')}.`);
  // The two hints below are about a question, and this site asks none.
  if (config.inform) return EXIT.ok;
  if (config.layout !== 'bar') {
    const missing = [!config.privacyUrl && '"notice.url"', !config.imprintUrl && '"consent.imprintUrl"'].filter(Boolean);
    if (missing.length) {
      note(
        config.layout === 'dialog'
          ? `The banner locks every page until there is a choice. It can only leave the privacy notice and the imprint free when the config names them: add ${missing.join(' and ')}.`
          : `The banner shows as a bar at the lower edge and locks nothing. For the dialog in the middle of the screen it has to know which pages must stay free: add ${missing.join(' and ')}.`,
      );
    }
  }
  const silent = settings.languages.filter((lang) => !config.texts?.[lang]?.note);
  if (silent.length === settings.languages.length) {
    note('The banner does not say whether data leaves the EEA or whether profiles are built. Only you know. If so, add a sentence in "consent.texts.<lang>.note" of the config.');
  } else if (silent.length) note(`The sentence in "consent.texts.<lang>.note" is missing for: ${silent.join(', ')}. Visitors who read that language do not get it.`);
  return EXIT.ok;
}

async function main(argv: string[]): Promise<number> {
  const { values, positionals } = parse(argv);
  if (values.version) return out(VERSION), EXIT.ok;
  if (values.help) return out(HELP), EXIT.ok;
  const configFile = values.config ?? 'keksdose.config.json';
  const command = positionals[0] === 'language' ? 'language' : positionals.slice(0, 2).join(' ');

  if (command === 'kb lookup') {
    const name = positionals[2];
    if (!name) throw new UsageError('Usage: keksdose kb lookup <name> [--kind cookie] [--json]');
    const kind = values.kind as StorageKind | undefined;
    if (kind && !KINDS.includes(kind)) throw new UsageError(`--kind is one of ${KINDS.join(', ')}.`);
    // Works without a config; with one, the site's own knowledge files are searched first.
    const extra = values.config || existsSync(configFile) ? loadSettings(configFile).knowledge : [];
    const match = loadKnowledge(extra).lookup(name, { ...(kind ? { kind } : {}) });
    if (values.json) out(toJson(match));
    else if (match.match === 'none') out(`${name}: not known. It counts as needing consent until a person decides.`);
    else out(`${name}: ${match.vendorName ?? 'vendor not stated'}, ${match.category} (pattern ${match.pattern}, source ${match.source})${match.needsHuman ? '. A person has to confirm this.' : ''}`);
    return EXIT.ok;
  }

  let settings = loadSettings(configFile);
  if (values.target !== undefined) {
    if (!SCANS.includes(command)) throw new UsageError('--target belongs to "keksdose scan", "keksdose run" and "keksdose check".');
    settings = withTarget(settings, values.target);
  }
  if (values['max-pages'] !== undefined || values.delay !== undefined) {
    if (!SCANS.includes(command)) throw new UsageError('--max-pages and --delay belong to "keksdose scan", "keksdose run" and "keksdose check".');
    settings = withCrawl(settings, { maxPages: values['max-pages'], delay: values.delay });
  }
  if (command === 'scan') return (await runScan(settings)).health.ok ? EXIT.ok : EXIT.unhealthy;
  if (command === 'check') return runCheck(settings);
  if (command === 'init') return runInit(settings, values.force ?? false);
  if (command === 'diff') return runDiff(settings);
  if (command === 'update') return runUpdate(settings);
  if (command === 'summary') return runSummary(settings, values.since);
  if (command === 'gtm audit' || command === 'gtm recipe') return runGtm(settings, command === 'gtm audit' ? 'audit' : 'recipe', values.container);
  if (command === 'consent-config') return runConsentConfig(settings);
  if (command === 'language') return runLanguage(settings, positionals[1]);
  if (command === 'notice') return runNotice(settings, values);
  if (command === 'run') {
    // Before the scan, not after it: a missing register is not worth minutes of scanning.
    readRegister(settings);
    await runScan(settings);
    return runDiff(settings);
  }
  throw new UsageError(positionals.length ? `Unknown command "${positionals.join(' ')}". See keksdose --help.` : HELP);
}

main(process.argv.slice(2)).then(
  (code) => {
    process.exitCode = code;
  },
  (error) => {
    const expected = error instanceof UsageError || error instanceof ContainerUnavailable;
    process.stderr.write(`keksdose: ${expected ? error.message : (error?.stack ?? error)}\n`);
    // A container that cannot be read is like a page that does not load: nothing is concluded.
    process.exitCode = error instanceof UsageError ? EXIT.usage : error instanceof ContainerUnavailable ? EXIT.unhealthy : 70;
  },
);
