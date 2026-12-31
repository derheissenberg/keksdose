# Acceptance: how we know the build worked

> This file was written while Keksdose was built in a private workshop repository. Where it names PLAN.md, GO-LIVE.md, LAUNCH.md or STATUS.md, it means the plans and the ledger of that build, and "the vault session" and "the launch session" are working sessions of it. None of them is part of the public repository.

Written on 2026-12-21, before any code, by a different session than the one that builds. The tests are in `test/acceptance`. They use the tool only from the outside: the built command line, the files it writes, and the consent script in a real browser.

## Three levels

| Level | Command | Means |
|---|---|---|
| 1 | `npm run check` | Type check, unit tests, and all acceptance tests against the fixture site (57 in build session 01, 66 since 2026-12-27, 85 since 2026-12-31). **The finish line of the build session** |
| 2 | workshop only | An early read-only test run against my own site. It no longer fits the site and is not part of the public repository |
| 3 | `npm run launch:test`, `npm run launch:daily` (since 2026-12-27; before that by hand) | The five points of the finish line, on the live site: suites K, V, L and D below. With `LAUNCH_TARGET` the same tests run against a local build first |

Level 3 is the real finish line: the tool on a live site, with its owner's decisions. Without `LAUNCH_SITE` and `LAUNCH_TARGET` these tests aim at stefanheissenberg.de, and they need that site's own folder (`LAUNCH_REPO`), so they are of use to others only with a profile and a site of their own.

### Level 3: the launch tests

In `test/launch/`, written on 2026-12-27 before the launch, one profile per site in `test/launch/sites/`. They read the site slowly and block every measurement hit to Google Analytics.

| Suite | Tests | Checks |
|---|---|---|
| K, `keksdose run` | K0 to K3 | Point 4. The register and config are the committed ones on `main`; a full crawl (`--max-pages 500`) in every consent state is healthy, leaves no page out, the four legal pages among them, stays within the config's own `maxPages`, and reports nothing |
| V, a visitor | V1 to V8, in Chromium on a desktop, WebKit on an iPhone, Firefox on a desktop | Points 1 and 2. The banner asks first with both answers in view; no Tag Manager and Consent Mode at "denied" before an answer; nothing stored that a confirmed necessary entry does not cover; "Alle ablehnen" holds on the next pages; "Alle akzeptieren" loads the container and the Google tag and writes the Analytics cookies; the withdrawal in the footer removes them and Tag Manager |
| V9, the menu | at 390 px in Chromium and on the iPhone in WebKit | "Cookie settings" in the burger menu closes the menu; the settings open above everything and keep the keyboard focus |
| M, the matrix | M1 to M5 at each width of the profile (390, 1280 px), answered in English and in German | Every page the crawl found, in five states: no answer (the banner asks in the chosen language, nothing loads or is stored that needs consent, both legal links and a way to the cookie settings), refused, statistics only, all accepted (Tag Manager and the Analytics cookies on every page with the banner, nothing on a page without it), withdrawn |
| C1, G1, what is sent | C1 only with the owner's yes | Requests to the chat and to `/api/contact` are blocked and counted in every test browser; G1 fails on any attempt. C1 asks the chat one question after "reject all" and checks that nothing that needs consent is stored |
| Q, a site that asks nobody | Q0 to Q4 in the three browsers, QM at each width | For a profile with `"consent": "none"`, in place of V, M and C1: the register holds only confirmed necessary entries; the pages answer 200 and show text, with no banner and no consent script; no Tag Manager and no hit to Google Analytics or DoubleClick; nothing stored beyond those entries, also after a link and a full load, on every page. A profile's `consent` is `"banner"`, `"none"` or missing; any other word stops the run |
| L, the legal pages | L1 to L5 | Point 3. Each of the four answers 200 on its own address, is marked in its language and is not locked; the privacy notice names the vendors and every register entry; the imprint shows name, e-mail and address; every crawled page and the 404 page link both |
| D, the daily check | D1 to D5 | Point 5, over three days: the workflow on `main`, the repository setting, runs since the release, one pull request for the planted change, then 14 quiet scheduled runs |

## The fixture site

`fixtures/site/server.mjs` serves seven host names on port 4810, or on the port `KEKSDOSE_FIXTURE_PORT` names. `npm run accept` starts and stops it. `npm run fixture` runs it by hand.

| Host | Is |
|---|---|
| `leaky.localhost` | A small shop that loads its tag manager without asking. Stores 12 items on a first visit |
| `gated.localhost` | The same shop with the Keksdose consent script in front, and an imprint |
| `copy.localhost` | The gated shop under a second name, for scans with `--target` |
| `empty.localhost` | Stores nothing. The "healthy and empty" case |
| `broken.localhost` | Every page answers 500. The "unhealthy" case |
| `tracker.localhost` | Third party: a stand-in tag manager that reads Consent Mode commands, an analytics script, an ads script, a pixel |
| `media.localhost` | Third party: an embedded frame that sets a cookie |

What it stores, on which host and in which consent state, is in `fixtures/site/expected.json`. The items cover every way of storing something: a response header (HttpOnly), a first-party script, a third-party script that writes a first-party cookie, a third-party cookie from a pixel, a third-party cookie from a frame, `localStorage`, `sessionStorage`, IndexedDB, a cookie behind a click, a cookie on a page only the sitemap knows, a name with a variable part, a two-year cookie the browser caps at 400 days, and one cookie nobody knows.

The tests change the site through `http://127.0.0.1:4810/__fixture/set`: drop an item, add a new cookie, shorten a lifetime, take the site down, raise the consent version, let the consent script say another version, plant one more cookie of any name, put a sentence on the privacy page, let the shop inform instead of ask, load the consent script late, take the link to the settings away, turn the banner into a bar.

## The suites

| Suite | File | Tests | Proves |
|---|---|---|---|
| K knowledge | `01-knowledge` | K1 to K7 | Known cookies are recognised, also by pattern. Unknown stays unknown. "Functional" in the source becomes `necessary` and asks for a person. Licence notice and pinned source are there |
| S scan | `02-scan` | S1 to S14 | Exactly the 12 items, no more, no fewer. Attributes as the browser stored them. Who wrote each cookie. Third-party hosts. Journeys. Empty is healthy, broken and unreachable are unhealthy with exit code 3 `--max-pages` caps one run and names what it left out, `--delay` makes a scan slower, and other commands refuse both |
| R register | `03-register` | R1 to R9 | `init` classifies. The first diff reports every leak, the unknown item and what a person must confirm, with one question for each. The report never says "compliant". New, gone after three scans, changed. `run` never writes the register. An unhealthy scan changes nothing. Two runs agree |
| G tag manager | `04-gtm` | G1 to G6 | A correct container passes. Tags without a consent requirement are named with the types they need. An unplaceable tag is surfaced. The recipe is importable and has a checklist. Coverage gaps. Audit findings join the diff |
| N notice | `05-notice` | N1 to N7 | The table in German and as data in English. The unknown item is listed. A vendor missing on the privacy page is reported. An outdated table is reported until it is written again. A draft for the privacy notice in every language, with open points marked (N6). A sentence on the page that is no longer true (N7) |
| B banner | `06-consent` | B1 to B15 | Two real buttons of equal weight. Nothing stored and nobody contacted before a choice, and the page behind the dialog cannot be used until there is one. The privacy notice and the imprint are never locked. As a bar it locks nothing. Reject, accept, settings, withdraw (the page then loads again, without the tag manager), ask again on a new version. Order on the dataLayer: defaults, update, then the tag manager. Keyboard stays in the dialog, screen-reader name, Escape is no answer however often it is pressed. German and English. One file under 10 KB that talks to nobody else. It says its version (B15) |
| E end to end | `07-gated` | E1 to E15 | The scanner clicks the real banner through six consent states and each stores exactly what it should. The consent config comes from the register. With a confirmed register the daily run is silent, and it speaks up the day the site changes. A copy of the site under another name, scanned with `--target`, fits the same register (E8). A privacy notice that moved to an address the banner locks is reported (E9). A linked legal page that answers 404 is reported although the scan stays healthy (E10). A journey whose start page is missing fails the scan, also where the 404 page carries the banner (E11). A consent script of another version than the tool is reported (E12). A tracking cookie the cookie data calls necessary is a leak and a question, and is shown to nobody as necessary (E13). The day a site that only informs has to ask, the report says so and names the pages to change (E14), also a file of somebody else in front of the consent script (E15) |
| G before the go-live | `08-before-go-live` | G1 to G7 | `check` on a copy of the shop passes with other findings, fails for an item stored without consent, and never passes a build it cannot see. The script of the workflow's job is run as it stands in `action/keksdose.yml`, with a stand-in for `npx`. That job may only read |
| L languages | `09-languages` | L1, L2 | A language the package does not bring is a finding until its file is filled in, and is then in the banner and the table. A missing purpose is a finding and is never shown in English |
| P the pull request | `10-pull-request` | P1 to P3 | The step of the workflow runs as it is, against a git repository on this machine, with stand-ins for GitHub's command line and the installed package. A new analytics cookie on a shop with three languages: register, banner config, table and draft in every language in one pull request (P1), whose text starts with what is new and what to decide (P2). The next day it keeps what a person has decided there (P3) |

## Other browsers

Suite B and the unit tests of the consent script run in Chromium by default. `KEKSDOSE_BROWSER=firefox` or `webkit` runs them in that browser; `node scripts/browsers.mjs` runs both, and `npm run check` and CI call it (since 2026-12-25). WebKit reaches the fixture's `*.localhost` names through the fixture server used as a proxy. WebKit stores no third-party cookie at all, so B5 and B12 check the third parties there by their requests.

## Rules for changing a test

1. A test that is wrong may be corrected. A test may not be weakened, skipped or deleted to get a green run.
2. The same holds for `fixtures/site/server.mjs` and `expected.json`: they change together or not at all.
3. Every change to `test/acceptance` or `fixtures` is named with its reason, in the pull request or the session's report.
4. Unit tests belong to the builder and live next to the code (`src/**/*.test.ts`). The acceptance tests do not replace them.

## After the build

In build session 01 all 57 tests ran green against the built tool, on macOS and on Linux (GitHub Actions). One mistake in a test helper was corrected; it is listed in the build's ledger.

On 2026-12-22 the first layer of the banner became a dialog that locks the page. That is a new requirement, not a bent test: B3 and B9 now ask for the lock, B13 (privacy notice and imprint stay free) and B14 (the bar) are new, and the gated shop's ground truth for `fresh` lost the cart cookie, because nobody can fill a cart behind the dialog. 59 tests. Every change is listed in the build's ledger. This time the same session changed the tests and the code. An independent reviewer read the change afterwards and found fourteen faults that these tests had not caught; what was done about each is in the build's ledger.

## What was checked before the build

On 2026-12-21, on macOS with Node 24.2.0:

- **The fixture stores what `expected.json` says.** Checked in a real Chromium, outside this repository's code: the 12 items of the leaky shop with their attributes (HttpOnly, the 400-day cap, both third-party cookies with `SameSite=None; Secure` over plain http on `*.localhost`), and the gated shop in five situations (no consent API, everything granted, only analytics, only marketing, only functional), each with the expected items and third-party hosts.
- **Node and Chromium both resolve `*.localhost`.** Node resolved `tracker.localhost` to `::1`, so the server listens on both address families.
- **The setup runs.** `npm install`, `npm run typecheck` and `npm run build` pass. `npm test` finds no unit tests yet and passes.
- **The acceptance tests are red for the right reason.** `npm run accept`: 7 files, 57 tests, 25 failed, 32 skipped behind a failed setup step, 0 passed. Every failure is "expected exit code 0, got 64 … not implemented yet" or "dist/consent/keksdose-consent.js is missing".

What was **not** checked: the tests have never run against a working tool, so a test can still contain a mistake of its own. The two Tag Manager exports in `fixtures/gtm` were written by hand and have not been compared with a real export.
