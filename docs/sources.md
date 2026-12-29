# Sources

Everything the plan rests on, with what it is used for and how far it was checked. Collected on 2026-12-21.

"Checked" is one of three things, and the difference matters:

- **read**: the document or data was opened and read for this plan.
- **summary**: only search results and secondary reports were read. Read the original before relying on it.
- **metadata**: only repository data (licence, version, last push) was fetched.

**Not legal advice.** The legal sources explain why the tool is built the way it is. They do not make a site lawful, and nothing here was checked by a lawyer.

## Own measurements

| What | Result | Checked |
|---|---|---|
| The fixture site of this repository | Stores exactly what `fixtures/site/expected.json` says (see docs/acceptance.md) | measured |

## Data and tools

| Source | Used for | Licence | Checked |
|---|---|---|---|
| [Open Cookie Database](https://github.com/jkwakman/Open-Cookie-Database), commit `f4c74cb948703ec7392f541c75812b6ed97a3512` (2026-12-14) | The seed of the knowledge base: 2,302 entries, 363 platforms, 263 wildcard names. Its categories: Functional ("also known as technical, essential or strictly necessary"), Personalization, Analytics, Marketing, Security | Apache-2.0 | read: README and the whole CSV, counted |
| [gdpr-cookie-scanner](https://github.com/Slashgear/gdpr-cookie-scanner) by Slashgear, v3.8.3 | The closest existing open-source scanner: one URL per run, tests the banner's reject and accept, finds dark patterns, gives a score. No register, no diff over time, no Tag Manager check. A companion, not a base | MIT | read: README |
| [orestbida/cookieconsent](https://github.com/orestbida/cookieconsent), v3.3.1 (2026-12-05) | The reference to study before building our own banner: config shape, settings dialog, accessibility. Studied, not forked | MIT | documentation and focus-related source files read in the build session, 2026-12-21. No code taken |
| [c15t](https://github.com/c15t/c15t) | A full open-source consent manager for React and Next.js with Consent Mode v2 and TCF. Shows what we do not build | Apache-2.0 | metadata |
| [tarteaucitron.js](https://github.com/AmauriC/tarteaucitron.js), [osano/cookieconsent](https://github.com/osano/cookieconsent), [Klaro](https://github.com/kiprotect/klaro) | Other open-source banners, for comparison | MIT, MIT, not stated in the repository data | metadata |
| [tldts](https://github.com/remusao/tldts) 7.6 | The public suffix list, to tell first from third party. Added in the build session | MIT | in use |
| [Playwright](https://playwright.dev) 1.66 | The browser automation under the scanner and the banner tests | Apache-2.0 | in use |

## Google: consent signals and Tag Manager

| Source | Used for | Checked |
|---|---|---|
| [Set up consent mode on websites](https://developers.google.com/tag-platform/security/guides/consent) | The `default` and `update` commands, the four v2 consent types, `wait_for_update` | read in the build session, 2026-12-21, except parts on regions and URL passthrough |
| [Tag Manager help: consent settings](https://support.google.com/tagmanager/answer/10718549) | Built-in and additional consent checks per tag, the Consent Initialization trigger | read in the build session, 2026-12-21 |
| [Tag Manager API: tags](https://developers.google.com/tag-platform/tag-manager/api/reference/rest/v2/accounts.containers.workspaces.tags) | The `consentSettings` field of a tag, which the export also carries | read on 2026-12-21 in the build session. Field names and structure agree with `fixtures/gtm`: `consentStatus`, and `consentType` as a list parameter. The API spells the values `notSet`, `notNeeded`, `needed`; exports are said to use upper case. The reader accepts both. **Still not compared with a real export** |
| Tag Manager API: tag dictionary reference | The official list of tag type ids | not available: every known address answered 404 on 2026-12-21. `knowledge/gtm-tags.json` therefore lists only types that are certain, and says which were seen in a real container |
| [Consent mode template APIs](https://developers.google.com/tag-platform/tag-manager/templates/consent-apis) | What each consent type covers | summary |
| [Simo Ahava: Consent settings in Google Tag Manager](https://www.simoahava.com/analytics/consent-settings-google-tag-manager/) | Which Google tags check which consent types by themselves | summary |

## Law and authorities (Germany and EU)

| Source | Says, as far as read | Checked |
|---|---|---|
| § 25 TDDDG | Storing information on a device, or reading it, needs consent unless it is strictly necessary for a service the user asked for. Covers every kind of storage, not only cookies | from secondary sources. Link the official text before anything public cites it |
| VG Hannover, 19 March 2025, 10 A 5385/22, reported by [IT-Recht Kanzlei](https://www.it-recht-kanzlei.de/vg-hannover-cookie-consent-ablehnen-google-tag-manager.html) and [TCI Rechtsanwälte](https://www.tcilaw.de/en/german-court-google-tag-manager-only-permissible-with-consent/) | Google Tag Manager itself needs consent. A banner with "accept all" needs an equally easy "reject all" on the first layer. First instance; whether it is final was not checked | summary |
| [DSK: Orientierungshilfe für Anbieter:innen von digitalen Diensten](https://datenschutzkonferenz-online.de/media/oh/OH_Digitale_Dienste.pdf), version 1.2, November 2024 | The German authorities' joint guidance. Rejecting on the first layer, comparable buttons, what the first layer has to say (Rn. 119), and more: see docs/banner-checklist.md | read in full in the build session, 2026-12-21 |
| [EDPB: Report of the Cookie Banner Taskforce](https://www.edpb.europa.eu/system/files/2023-01/edpb_20230118_report_cookie_banner_taskforce_en.pdf), January 2023 | No reject option on the first layer, pre-ticked boxes, a link instead of a button, and deceptive colours or contrast are listed as problems. Majority views, case by case. It calls itself a minimum | read in full in the build session, 2026-12-21 |
| [Saxon data protection authority: Cookies und Drittanbieter in Websites und Apps datenschutzkonform einbinden](https://www.datenschutz.sachsen.de/download/20260130_Cookies_und_Drittanbieter_in_Websites_und_Apps_datenschutzkonform_einbinden.pdf), 30 January 2026 | Slides of a talk, 19 pages, on embedding third parties. Says that Tag Manager itself needs consent (slide 16, citing VG Hannover). Nothing on layers, buttons or withdrawal | read in full in the build session, 2026-12-21 |
| GDPR Art. 13 and Art. 7(1) | The notice names purposes, recipients and storage periods. The operator must be able to show that consent was given. The second is the gap this tool leaves open | from memory of the regulation |

## Accessibility

| Source | Used for | Checked |
|---|---|---|
| [WAI-ARIA Authoring Practices: Dialog (Modal)](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/) | Focus handling and roles of the settings dialog | the pattern page was read in the build session, 2026-12-21; the linked examples were not opened |

## What the search did not find

On 2026-12-21 no open-source tool was found that keeps a versioned cookie register next to the code, diffs it daily, checks it against the Tag Manager container and reports what to change in the privacy notice. That is a search result, not proof that none exists. Paid consent platforms do scan, usually monthly, and keep the result in their own system.
