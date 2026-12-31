# Contracts

What the tool promises to the outside: its commands, its files, and what the consent script does in a page. The data shapes are in [src/contract.ts](../src/contract.ts), which is the reference when this text and the types disagree. The acceptance tests check exactly these contracts.

## Commands

Every command takes `--config <file>` (default `keksdose.config.json` in the current folder). Paths in the config are relative to the config file.

`scan`, `run` and `check` take `--target <address>`: visit a copy of the site instead, a local build (`http://localhost:3000`) or a preview, and write what is found there as if it had been found on `site`. Pages, sitemaps and journeys that name the site's own address are visited on the copy. An item on the copy's own name gets the domain of its register entry, or the host of `site` when the register does not know it. Hosts and writers on the copy's name become the host of `site`. The observation names the copy in `target`, and such a scan does not change `state.json`, so it never counts towards `GONE`. `init` refuses such an observation (exit 2): a register is made from the site itself. `update` takes it, and names the entries whose domain was a guess.

They also take `--max-pages <n>` and `--delay <ms>`, which replace `crawl.maxPages` and `crawl.delayMs` for this one run. The crawl visits every page of the sitemap, every page linked from a page it visited, and the pages the config names, up to `maxPages`; what it found beyond that is named in the blind spots. `--delay` pauses before every page the scanner opens, so that a live site is read slowly. Any other command refuses both options (exit 2).

| Command | Does | Writes into the data folder |
|---|---|---|
| `scan` | Visits the site in every consent state | `observation.json` |
| `init` | Creates the register from the last observation, every entry `proposed`. Refuses when a register exists. `--force` makes every entry that is still `proposed` again and keeps all others, so nothing a person decided gets lost | `register.json`, `.gitignore` |
| `diff` | Compares the last observation with the register and, if configured, the Tag Manager container. Never writes the register | `findings.json`, `report.md`, `state.json` |
| `run` | `scan`, then `diff`. The daily entry point | as above |
| `check --target <address>` | `scan`, then `diff`, on a copy of the site before it goes live. Exits 1 only when the findings hold a `LEAK`, and names it. Without `--target`, or with the site's own address, it refuses (exit 2) | `observation.json`, `findings.json`, `report.md` |
| `update` | Applies the last findings to the register as proposals: new items `proposed`, long-missing items `retire-proposed`, changed items get the measured lifetime, party or setter. Never deletes, never changes the category or the status of an existing entry, with one exception: a `retired` item that is seen again becomes `proposed` | `register.json` |
| `summary --since <folder>` | Prints the text of the daily pull request: what is new, what changed, what a person decides, what is left to do on the site, then the report without what stands above. `<folder>` is the data folder as it is merged; the workflow takes it from git. It uses the findings of the last `diff`, so run that after `update`. Ends at 60,000 characters, because GitHub refuses more than 65,536 | nothing |
| `language <code>` | Writes the file for a language the package does not bring, with every text to translate. What an older file already says stays | `language.<code>.json` |
| `notice --lang <code> --format md\|html\|json` | Prints the cookie table | nothing |
| `notice --write` | Stores the table in all configured languages and remembers what it was built from. Writes the draft for the privacy notice next to it, anew each time. With `notice.credit` in the config, the line "Powered by Keksdose 🍪" stands below the table, in every format but `--format json` | `notice.<code>.md` and `privacy-draft.<code>.md` per language, `notice.json` |
| `consent-config` | Generates the banner's config from the register | `consent-config.json` |
| `gtm audit [--container <file>]` | Checks every tag's consent requirement. Without `--container`: the export from the config, else the public script for the container id | `gtm-audit.json` |
| `gtm recipe [--container <file>]` | Writes an importable fragment and a checklist | `gtm-recipe.json`, `gtm-checklist.md` |
| `kb lookup <name> [--kind cookie] --json` | Looks one name up in the knowledge base | nothing |

## Exit codes

| Code | Meaning |
|---|---|
| 0 | Done, nothing to report |
| 1 | Done, there are findings |
| 2 | Wrong usage or a missing precondition (`diff` before `init`, `init` over an existing register) |
| 3 | The scan was unhealthy. Nothing is concluded and no state is changed |

Any other code is a crash of the tool itself (70) and means the same as 3: conclude nothing.

`diff` and `run` exit 1 when `findings` is not empty, whatever the severity. `check` exits 1 only for a `LEAK`. `gtm audit` exits 1 when it has findings.

## The data folder

Default `.keksdose/` next to the config, in the site's own repository.

| File | Committed | Written by |
|---|---|---|
| `register.json` | yes | `init`, `update`, people |
| `consent-config.json`, `notice.*`, `privacy-draft.*` | yes | `consent-config`, `notice --write` |
| `language.<code>.json` | yes | `language`, people |
| `observation.json`, `findings.json`, `report.md`, `gtm-audit.json`, `gtm-recipe.json`, `gtm-checklist.md` | no | the commands above |
| `state.json` | no (the daily job keeps it in its cache) | `diff` |

`init` writes a `.gitignore` into the folder that leaves out the files marked "no".

## Rules the files follow

- **Identity.** An item is `<kind>:<pattern>@<domain>`: `cookie:_ga_*@example.com`, `localStorage:theme@example.com`. `domain` is the cookie domain without a leading dot, or the host of the origin for other storage. No port.
- **Pattern.** When the knowledge base has a wildcard entry for a name, the pattern is `<prefix>*` and `match` is `prefix`. Otherwise the pattern is the name.
- **Hosts.** Host names are written without a port, everywhere.
- **Party.** First or third party is decided by registrable domain. Every `*.localhost` name is its own site.
- **Lifetime.** `lifetimeDays` is what the browser stored, rounded to the nearest whole day. A session cookie has `session: true` and `lifetimeDays: null`. The vendor's own statement goes into `lifetime.declared`.
- **Entries for changing names.** A person can widen an entry by hand: `pattern: "draft_*"` with `match: "prefix"` covers `draft_1` and `draft_2`. The id decides first, then the longest such pattern.
- **Classification order.** The register entry, then a file from `Config.knowledge`, then the built-in knowledge, exact before prefix, longest prefix first. No match means `unclassified`. Nothing is guessed.
- **`necessary` needs a person.** The tool never writes it. When the knowledge base calls an item necessary, the entry is `unclassified` and `proposed`, with `classification.suggested: "necessary"`, and shows up as `UNCONFIRMED`. A person who agrees sets `category: necessary` and `status: confirmed`. An entry that is `necessary` but only `proposed`, as versions before 0.3.0 wrote it, is treated in the same way. Until then findings, banner and notice table all go by `unclassified`. One exception: the entries of the consent script itself are always in its config, because the script writes them.
- **Unknown is never dropped.** An unclassified item is in the register, in the notice table under its own heading, and counts as needing consent.
- **Legal pages.** Every address of `notice.url` and `consent.imprintUrl` keeps the status it answered with in `legalPages`, wherever the scan found it (config, sitemap or a link), so that a legal page that disappears is a `page-missing` finding even when the scan stays healthy without it. On the first visit `scan` asks the Keksdose banner, on every address of `notice.url` and `consent.imprintUrl`, whether it locks the page, after any redirect, and writes `locked` and `endsOn` into `legalPages`. For another banner nobody asks, and the blind spots say so.
- **The script's version.** With the adapter `keksdose`, `scan` writes the version the consent script on the start page says it has into `consentScript`: `null` when it says none, and no `consentScript` when the page has no such script. Anything that does not look like a version counts as `null`.
- **Health.** Unhealthy means: zero pages loaded, fewer than `health.minPageSuccess` of the planned pages, a consent choice that could not be made on the site, a scripted journey that did not finish, or a browser that crashed. A page counts as loaded only when it loaded in every consent state. A page the sitemap or the config names has failed when it redirects to another site, when it is empty, or when it ends on the same address as another redirected page (a login wall). A link that leads to another site is a blind spot. One exception: a privacy page that only the config knows and that answers 404 or 410 is a `NOTICE` finding, not a failed page. A scripted journey whose start page answers 400 or more has not finished, also when the banner sits on that error page. An unhealthy scan still writes `observation.json`, with `health.ok: false`, reasons, and no items.
- **No visits counted.** Requests that count a visit in Google Analytics (`/collect`, `/g/collect`, `/j/collect`, `/r/collect` on `google-analytics.com`, `analytics.google.com` and `stats.g.doubleclick.net`) are recorded as contacted and then blocked in the browser, so that a scan never appears among a site's visitors. The blind spots give their number. Cookies the Google tag writes itself are still written and seen.
- **Languages.** `languages` in the config holds language codes, `["de", "en"]` by default. The texts of every other language stand in `language.<code>.json`. As long as one of them is missing, the banner or the table is not written in this language, and `diff` reports it. A purpose the register does not have in a language is shown as "not translated yet" in the words of that language, never in another language. The same goes for a lifetime the vendor states in a sentence when nothing was measured.
- **An empty list is not "nothing stored".** When a page cannot list one kind of storage (its local storage, its session storage, its databases or its caches), the scan says so among the blind spots, with the pages and the browser's reason, and goes on reading the other kinds. A copy of the site that is served neither over https nor from localhost has no caches at all, while the site itself has them; that is such a line too.
- **No values.** The tool records the names of cookies and storage keys, never their values. Addresses of scripts are stored without their query string.
- **Names in Markdown.** Reports, checklists and notice tables write item names and patterns as code spans (`` `_ga_*` ``), so that underscores and asterisks stay readable.
- **Wording.** Findings and reports say what was observed. They never say a site is lawful, and never use the words "compliant" or "konform".

## Findings

| Kind | Severity | Raised when |
|---|---|---|
| `LEAK` | critical | An item was present in a state that does not grant its category: anything that is not confirmed as `necessary` in `fresh` or `reject-all`, a marketing item in `only:analytics`, and so on. Also, without an `item`: Tag Manager was loaded in `fresh` or `reject-all` although the mode is `after-consent`. `details: { states, host? }` |
| `MISMATCH` | high | A tag the knowledge base can place does not require the consent types of its category |
| `UNKNOWN_TAG` | high | A tag nobody can place has no consent requirement |
| `UNCLASSIFIED` | high | An item has no category, and nothing suggests one. `details.question` is the question to the person who reads the report |
| `NEW` | review | An observed item is not in the register, or its entry is `retired`. The message names the source of the proposal and how sure it is. `details: { category, suggested?, confidence, evidence }` |
| `CHANGED` | review | Lifetime, party or setter differ from the register, or an entry marked `retire-proposed` was seen again. `details: { field, from, to }`. One day of difference in a lifetime is ignored: a cookie that ends at midnight reads differently in the morning and in the evening |
| `GONE` | review | A registered item was missing in `goneAfter` healthy scans in a row. A scan in which the item's page failed does not count. An entry that is already `retire-proposed` is not reported again; when a person keeps it, the count starts from zero |
| `UNCONFIRMED` | review, high for an item from another site | An item is only suggested as `necessary`, and no person has confirmed that. The message names the vendor, the writer and the states, and `details.question` is the question to the person who reads the report |
| `NOTICE` | review; high for `page-locked`, `script-outdated`, `sentence-outdated` and the four about asking | `vendor-not-named`: a vendor that needs consent does not appear in the text of the notice page. `page-missing`: the notice or the imprint answers 404 or 410; for the notice the finding lists the vendors that are not named there. `page-locked`: on the first visit the Keksdose banner locked the notice or the imprint, at the address it ended on after any redirect (`details.endsOn`). `table-outdated`: the register changed since `notice --write`. `vendor-unnamed`: an item needs consent and the register names no vendor. `banner-outdated`: `consent-config.json` exists and no longer matches the register or the config. `script-outdated`: the consent script on the start page is not of the installed tool's version, or does not say its version (`details.live`, `details.tool`). `question-starts` (high): an entry needs consent (`details.items`) and the live start page asks nobody, or the config has no banner (`adapter: none`). It stays until the site is live with the question. `script-not-first` (high): on `details.pages` something can run before the consent script, because of `details.how` (`defer`, `async`, `module`, `after-load`) or `details.before` (scripts of somebody else in front of it, or any that had stored something). `script-missing` and `settings-link-missing` (high): the pages without the script, and without an element that matches `consent.settingsLink` (default `[data-keksdose-open]`). These four appear only when a register entry needs consent; an `unclassified` one does not count yet. `sentence-outdated` (high): a sentence on the notice page says something the register contradicts, `details: { page, claim, sentence, items }`. `translation-missing`: one per language, `details.lang`, with what is missing: `texts` (keys of the language file), `items` (entries without a purpose or a lifetime in it) or `settings` (keys of the config that have a value for another language only) |
| `COVERAGE` | info | One per tag: nothing the tag is expected to store is in the observation or the register |

## The draft for the privacy notice

`privacy-draft.<code>.md` has one section per vendor of the register, retired entries left out: every item with its purpose and lifetime, the vendor, consent and withdrawal, legal basis, processing in other countries, and the source of each statement with its confidence. It is made from fixed sentences (`src/notice/draft-texts.ts`, or the site's language file) and the register, so the same register gives the same text.

What the register does not hold is a question behind `OPEN:` (`OFFEN:` in German): the vendor's full name and address, the legal basis, whether data leaves the European Economic Area. So is a purpose nobody has written in that language, and the way to withdraw on a site without the Keksdose banner. The source stands in a quote block that is not for publication.

**Sentences that are no longer true.** `diff` looks on the notice page for statements of these kinds and reports one when an entry of the register speaks against it. `claim` is `no-cookies`, `no-tracking`, `no-advertising`, `no-third-party`, `only-necessary`, `no-storage`, `no-vendor` (the page says it does not use a vendor of the register) or `not-before-consent` (nothing without consent, although there is a `LEAK`). Only common German and English wordings are known. A sentence it does not recognise is not reported, and the blind spots say so in every report.

## The consent script in a page

A site includes two things in its `<head>`, before any other script that stores something:

```html
<script>window.keksdoseConfig = { ...generated by `keksdose consent-config`... };</script>
<script src="/keksdose-consent.js"></script>
```

**What it does, in order:**

1. Pushes the Consent Mode defaults to `window.dataLayer`, as `gtag` does (an `arguments` object): `['consent', 'default', { ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied', analytics_storage: 'denied', functionality_storage: 'denied', personalization_storage: 'denied', security_storage: 'granted' }]`.
2. Reads the cookie `keksdose_consent`. If it holds a choice for the current `version`, applies it (step 4). If not, shows the banner.
3. Waits. Before a choice: no cookie of its own, no request to anyone.
4. On a choice: writes `keksdose_consent` (first party, `SameSite=Lax`, `Secure` on https, 180 days), pushes `['consent', 'update', { ... }]` with every consent type of the granted categories as `granted` and the rest as `denied`, pushes `{ event: 'consent_update', consent: { functional, analytics, marketing }, consent_version }`, and dispatches `keksdose:consent` on `document` with the record as `detail`.
5. If the choice grants one of `gtm.loadWhen` and Tag Manager is not loaded yet: pushes `{ 'gtm.start': <time>, event: 'gtm.js' }` and adds the container script. In `after-consent` mode this is the only way Tag Manager gets into the page. There is no `noscript` frame.
6. After every choice: removes what `items` lists for the categories that are not granted, as far as it belongs to the site itself: cookies (also on parent domains and parent paths), `localStorage` and `sessionStorage` keys, IndexedDB databases and caches. That covers a withdrawal, and items from the time before the banner. When two items match a name, the more specific one decides, so refusing `id_*` leaves a necessary `id_login` alone. Third-party cookies, HttpOnly cookies and cookies for a path the visitor is not on are out of a script's reach. A script that is already running cannot be stopped, so when a choice takes back a category this page had let in, the page loads again once the removal is done (at most one second later). A tab where it was taken back elsewhere does the same when the visitor comes back to it. A first answer, and a choice that only grants more, load nothing.

"Accept all" grants the categories the config offers, no others. In `advanced` mode the container script is added right after step 2, with everything denied.

7. Asks the cookie again whenever somebody needs the answer, when the tab becomes visible and when it comes back from the browser's cache. A choice made in another tab therefore applies here too. In a frame of the same site the page around it asks, and tells the frame.

**What a page can rely on:**

| | |
|---|---|
| `window.keksdose.version` | The version of the package the script came with, for example `"0.2.0"`. Missing in a script older than 0.2.0 |
| `window.keksdose.getConsent()` | The record: `{ necessary: true, functional, analytics, marketing, decided, version, updatedAt }`. Available as soon as the script has run |
| `window.keksdose.open()` | Opens the settings. On a site that only informs (`inform`): the card that says what is stored |
| `window.keksdose.closeInfo()` | Closes that card for good, as its button does, for a site that is also worked by voice. It never touches a question: a script must not answer for a visitor |
| `keksdose:consent` on `document` | Fired on every choice, `detail` is the record |
| `[data-keksdose-open]` | Any element with this attribute opens the settings on click (the footer link) |

**What the tests and the scanner hold on to:**

| Selector | Element |
|---|---|
| `[data-keksdose="banner"]` | The first layer, with an accessible name. As a dialog (the default): `role="dialog"`, `aria-modal="true"`, in the middle of the screen; the page behind it is dimmed and cannot be used until there is a choice, and the focus stays inside. As a bar: `role="region"`, at the lower edge, the page stays usable, first in the keyboard order |
| `[data-keksdose="reject-all"]`, `[data-keksdose="accept-all"]` | Two `<button>` elements of identical size and style. Both are also in the settings dialog |
| `[data-keksdose="settings"]` | Opens the settings |
| `[data-keksdose="dialog"]` | The settings: `role="dialog"`, `aria-modal="true"`, focus stays inside |
| `input[data-keksdose-category="<id>"]` | One native checkbox per category. `necessary` is checked and disabled. The others start unchecked |
| `[data-keksdose="save"]` | Applies the checkboxes |
| `[data-keksdose="info"]`, `[data-keksdose="close-info"]` | The card of a site that asks nothing, and its one button. In place of all of the above, never beside them |
| `[data-keksdose="language"]` | Switches the banner to another language. One button for each other language in `languages` of the consent config |
| `[data-keksdose="credit"]` | "Powered by Keksdose 🍪", below the answers of the dialog (the first layer when it is a dialog, and the settings), never in the bar. There only when the consent config has `credit`: `true` gives plain text, `{ "url": "https://…" }` makes "Keksdose 🍪" a link that opens in a new tab (`rel="noopener noreferrer"`). The cookie is hidden from screen readers; a link says that it opens a new tab. Following it is no answer. In `keksdose.config.json`: `consent.credit`, default off |

An open shadow root is fine; the selectors still reach in. Escape closes the settings dialog and never counts as a choice. On the first layer Escape does nothing, however often it is pressed.

**Dialog or bar.** `layout` in the consent config decides: `dialog` or `bar`. Without it the first layer is the dialog when the config names both the privacy notice and the imprint, and the bar as long as one of them is missing: no lock without knowing which pages have to stay free. A site that writes `"layout": "dialog"` gets the dialog either way.

Three kinds of pages never get the dialog, whatever `layout` says, because a banner must not stand between a visitor and these texts: the page at `privacyUrl`, the page at `imprintUrl` (each in every language the config names), and every path in `openPages` (`/terms/*` covers everything below). There the first layer is the bar, and it takes at most 60 % of the screen's height. The first layer links the privacy notice and the imprint when the config names them. Pages are compared by path alone and loosely, because taking a page for a legal text is the safe mistake: the host, capitals, a slash at the end, `index.html` and `.html` make no difference, and an address that is only a section (`/#privacy`) sets its whole page free. A page that redirects elsewhere is not followed; name the address it ends on. When a site changes pages without loading (history API), the first layer follows. In `keksdose.config.json` the keys are `consent.layout`, `consent.imprintUrl` and `consent.openPages`; `privacyUrl` comes from `notice.url`.

**A site that asks nothing and says so.** With `consent.inform: true` in `keksdose.config.json`, and no entry in the register that needs consent, the script shows a card in place of a question: a title, a sentence or two on what is stored and why (`infoIntro`; write your own, because only you can say it in short), the purpose of every necessary item in the visitor's language, folded, one button, and the links to the privacy notice and the imprint. The names of the items are not on it; they are in the cookie table.

- There is no "accept" and no "reject". Both would do nothing, and a button that does nothing is a false statement to the visitor.
- It never locks the page, whatever `layout` says, does not take the focus, and comes after the page in the keyboard order. Escape closes it when the focus is inside. While the keyboard is on something the card covers, the card is not seen (`data-aside`), so that a focused link never lies under it.
- Closing it writes one item, `keksdose_info` in local storage, and no cookie. It belongs in the register like any other item. A fresh visit does not write it, so a scan sees it only through a journey: `{ "name": "info", "url": "/", "steps": [{ "click": "[data-keksdose=\"close-info\"]" }] }`.
- A closed card is no answer. `getConsent().decided` stays `false`, and no `keksdose:consent` is fired.
- As soon as one entry needs consent, `consent-config` leaves `inform` out and the banner asks everybody, also those who closed the card. A site with such an entry has to load the script without `defer`, before everything that stores something. `scan` checks that on every page, and the report names what has to change.

**What the dialog does when things go wrong.** It shows as soon as the page has a body, not only when the page has loaded. The second click of a double click on "Settings" is not an answer, although an answer may sit under the pointer by then. When a site swaps its body and takes the dialog along, it comes back. When something hides it (a content blocker), the page is set free and everything stays denied. A browser that has no `<dialog>` gets the bar.

While the dialog is open, a visitor can do nothing on the page behind it but wait. On a page the dialog locks, `scan` therefore only does the waiting steps of a journey in `fresh`, clicks nothing, and says so among the blind spots; the journeys run in full in every state after a choice.

**Default texts** (overridable through `texts`):

| Key | Deutsch | English |
|---|---|---|
| reject | Alle ablehnen | Reject all |
| accept | Alle akzeptieren | Accept all |
| settings | Einstellungen | Settings |
| save | Auswahl speichern | Save selection |
| note | (empty) | (empty) |

All other keys are in `src/consent/texts.ts`: `title`, `intro`, `vendors`, `more`, `withdraw`, `privacy`, `imprint`, `close`, `dialogTitle`, `details`, `always`, `credit` ("Powered by"), `newTab`, `infoTitle`, `infoIntro` and `infoClose` for the card of a site that asks nothing, and for each category its name (`analytics`) and its purpose (`analyticsPurpose`). Overrides go into `consent.texts.<lang>` of `keksdose.config.json`; `consent-config` carries them over. One text is not replaceable: `language`, the name of the other language on the switch ("English" on a German banner, "Deutsch" on an English one). The switch always shows the language's own name.

`note` is a free sentence on the first layer for what only the operator knows: that data leaves the EEA, or that profiles are built. See `docs/banner-checklist.md`.

**More than one language.** The banner speaks the language the page declares for its content: the `lang` on `<main>` or the nearest element above it, else `<html lang>`. It takes the entry of `languages` with the same code, else one of the same language (`fr` for a page in `fr-CA`), else English, else the first entry. It reads this each time it draws the first layer or the settings, so it follows a page that changed without loading. A site with one root layout can keep `lang="en"` on `<html>` and mark a German page on its `<main lang="de">`. With more than one a visitor can switch, on the first layer and in the settings; ticks stay as they are. The switch holds until the page is loaded again, across page changes without loading. It is not stored, because storing it would need consent first. `notice.url` and `consent.imprintUrl` take one address, or one per language: `{ "de": "/impressum", "en": "/imprint" }`. The banner links the one in its language and locks none of them. `scan` reads the notice in every language, and `diff` reports a vendor that one of them does not name, and a notice or an imprint that does not exist.

**Look.** A small card in the system's interface font, light or dark after the page's `color-scheme`. A site changes it through custom properties on `:root`: `--keksdose-background`, `--keksdose-color`, `--keksdose-border`, `--keksdose-button-background`, `--keksdose-button-color`, `--keksdose-radius`, `--keksdose-space`, `--keksdose-font` (name the site's font there, for example `var(--font-sans)`; a custom property cannot carry `inherit`), `--keksdose-font-size`, `--keksdose-focus`, and `--keksdose-scrim` for the dimmed page behind a dialog. There is one set of button properties for both answers, on purpose.

**Content security policy.** The script needs `script-src` for itself and for the container script; it hands its own `nonce` on. It uses no inline styles.

**The config version** is a hash of which vendors are in which consent category. A new, lost or moved vendor changes it and visitors are asked again. A new cookie of a known vendor and any change among necessary items do not.

## The reference below the cookie table

A site whose banner never asks, or that has no banner because nothing it stores needs consent, has no dialog for the label "Powered by Keksdose 🍪". Its place is then below the cookie table. In `keksdose.config.json`: `notice.credit`, default off; `true` writes the line as plain text, `{ "url": "https://…" }` makes "Keksdose 🍪" a link.

| Format | What `notice` writes |
|---|---|
| `md` and `notice.<lang>.md` | A last line `Powered by Keksdose 🍪`, or `Powered by [Keksdose 🍪](https://…)` |
| `html` | A last element in the section: `<p class="keksdose-credit">Powered by …</p>`. The cookie is hidden from screen readers. A link opens a new tab (`rel="noopener noreferrer"`) and says so in its `aria-label`, in the language of the table |
| `notice.json` | `credit: { "label": "Powered by", "name": "Keksdose 🍪", "url"?: "https://…" }`, for a site that renders the table itself. Missing: no line |
| `--format json` | Unchanged: the rows only |

**The address of the link**, here and in `consent.credit`, is written as a browser reads it, not as it was typed: `https:example.org/a` becomes `https://example.org/a`, blanks around it and line breaks in it go, a backslash becomes a slash, and a bare origin gets its slash (`https://example.org/`). An address that is not https after that is refused (exit 2). The label as text (`true`) is untouched by this.

The words are the same in German and English, as in the banner. Switching the line on, off or to another address makes the written table outdated (`NOTICE table-outdated`) until `notice --write` has run again. The fingerprint of a site without the line is what it was before the setting existed.

## What a container audit can and cannot see

An export shows the consent settings of every tag. The public script does not have to: a tag there is `UNKNOWN` unless the script lists consent types for it. `UNKNOWN` is not reported as `MISMATCH`, because it would be a guess; it is named as a blind spot. A tag that nobody can place is reported in both cases. Paused tags are listed and raise no findings. When the script cannot be loaded or read, `gtm audit` ends with exit code 3, and `diff` names it as a blind spot. When the export named in the config is missing, `diff` reads the public script instead and says so. An export of another container than `gtm.containerId` is refused (exit 2).

An export is a photograph. The report gives its date and says that later changes are not in it. `security_storage` does not count as a requirement, because the page always grants it.

## What the Tag Manager container has to do

The page gives the signals. The container enforces them:

1. Every tag that stores something which is not strictly necessary gets "Require additional consent for tag to fire" with the consent types of its category: analytics → `analytics_storage`; marketing → `ad_storage`, `ad_user_data`, `ad_personalization`; functional → `functionality_storage`, `personalization_storage`.
2. Tags that should fire right after a choice use the custom event `consent_update` as their trigger.
3. Nobody sets consent defaults inside the container. The page does that.

`gtm audit` checks point 1. `gtm recipe` delivers the trigger for point 2 and a checklist for point 1.
