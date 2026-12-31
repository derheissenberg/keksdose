# Keksdose

**The first cookie register that maintains itself.**

Keksdose is a bot that crawls your website every day. Afterwards it compares what it found with your cookie register, the file in your repository that lists everything your site stores on a visitor's device, and proposes an update when something changed. Then it writes a report, in case the consent banner, Google Tag Manager or the privacy notice need a change. You decide what gets merged.

I built it for my own websites. It has been running on [stefanheissenberg.de](https://www.stefanheissenberg.de) since 2026-12-28. A second site of mine, www.handfrai.com, is prepared and not released yet. This is an early version, and there is no promise of support.

![The consent banner that comes with Keksdose, in English: one category, two identical buttons, and below them the optional line "Powered by Keksdose"](docs/preview/label-light.png)

## Why I built it

Cookie management is a regulated process and it is not rocket science. You need something that crawls your site and collects the cookies. Then every cookie has to be sorted into the right category, shown in the banner, listed in the privacy notice and held back until the visitor agrees.

Most small websites do this once, when the banner is set up, and never look again. Then somebody adds a new tag, and after that the banner, Tag Manager and the privacy notice no longer say the same thing. So I wanted a tool that keeps one cookie database for every project, maintains it and compares it with the newest scan.

That database is the register, one file in your own repository. On my site it has three entries today: two cookies of Google Analytics and the one that remembers the visitor's choice. The banner, the cookie table in the privacy notice and the daily check all read this one file.

A search on 2026-12-21 found no other open-source tool that keeps such a register. That is a search result and no proof, so please tell me when you know one.

## What it does

| Step | Who does it | What happens |
|---|---|---|
| Find | `scan` | Visits your pages once for every answer a visitor can give to the banner. Writes down cookies, local and session storage, IndexedDB and caches, and who wrote each item |
| Sort | `init`, `update` | Looks every name up in the Open Cookie Database (2,302 entries) and in your own files. What nobody knows stays unknown until a person decides |
| Declare | `notice` | The cookie table for your privacy notice, and a draft of what the notice has to say about each vendor, in every language of your site. What nobody knows is marked as open |
| Ask | `consent-config` | A small consent banner in every language of your site, with two identical buttons, settings and a way to withdraw. About 9 KB gzipped, no dependencies |
| Hold back | the banner; `gtm audit`, `gtm recipe` | The banner tells Google's tags what the visitor allowed (Consent Mode v2) and loads Tag Manager only after consent. The two commands check that every tag in your container waits for its consent, and write a checklist |
| Remember | the banner | One first-party cookie without an id. Visitors are asked again when a vendor is new in a category, leaves it or moves to another one |
| Watch | `run`, `summary` | Every day: a pull request as long as the report has a finding, silence when it has none. Its text starts with what is new, from whom, what it changes and what you decide |

The daily crawl also tests the banner and Tag Manager themselves. When one of them lets something through, the next report shows it as a `LEAK`, which means stored without the consent it needs.

- **[How the daily crawl works](docs/how-the-crawl-works.md):** which pages it visits, in which consent states, what it writes down and what the daily run does with a finding.
- **[What goes into the popup](docs/what-goes-into-the-popup.md):** every text, category and entry of the banner, and where each one comes from.

## What it does not do

- It does not make a site lawful, and it never says that a site is. It reports what it observed. **This is not legal advice.**
- It keeps no record of each visitor's consent on a server. If you have to prove a single visitor's consent (GDPR Art. 7(1)), this is a gap.
- It does not speak IAB TCF, the consent format of the advertising industry, so it is not for sites that run AdSense or Ad Manager.
- It has no rules per country. Everyone gets the same banner.
- It does not see pages behind a login, storage inside frames of other sites, or anything that only happens after a click you did not script. Every report lists its blind spots.
- It changes nothing in Tag Manager. It writes a checklist and a trigger you can import.
- It calls no language model and has no server of its own. It talks to your site and, when you name a Tag Manager container, to Google's public script for that container.

## Is it for your site?

Today it fits a site like mine. This is what has been run and what has not:

| | |
|---|---|
| Framework | The only guide is for Next.js with the App Router. The banner itself is one script and two lines in the `<head>`, and the tests run it on plain HTML pages, but nobody has installed it on another framework yet |
| Tag Manager | It is built for a site that loads its tags through Google Tag Manager. Without one the banner still asks and remembers, and your own scripts have to wait for the answer themselves. [docs/contracts.md](docs/contracts.md) lists what a page can rely on for that |
| A site with nothing to ask | A site that stores only necessary things gets no banner: only the cookie table, the legal links and the daily check. My second site is of this kind |
| Languages | German and English come with the package. For another language you fill in one file, see [docs/languages.md](docs/languages.md). A missing translation is a finding. The German texts say "Sie" |
| The daily check | It is a workflow for GitHub Actions in a repository that installs with npm. Anywhere else you run `npx keksdose run` on your own schedule and act on its exit code |
| Node | Built and tested on Node 24. `package.json` allows 22 and newer, but nobody has run it on 22 |

## Set it up

Scan only a site that is yours, or whose owner said yes. The steps stand in the order in which things happen. The code for each one, with a Next.js site as the example, is in **[docs/integrate-nextjs.md](docs/integrate-nextjs.md)**. Its first lines say which of its sections belongs to which step.

1. **Install it** as a development dependency of your site. The package is not on npm yet, so you pack it yourself. In a clone of this repository run `npm ci` once, because packing builds the tool first. Create a folder `vendor` in your site, then run `npm pack --pack-destination <your site>/vendor` in the clone. In your site, run `npm install --save-dev ./vendor/keksdose-<version>.tgz`, with the version in the name of the file, and `npx playwright install chromium`.
2. **Scan your site as it is.** Write a `keksdose.config.json` in the root of your site, like the one below. Then run `npx keksdose scan` and `npx keksdose init`. Now you have the register in `.keksdose/register.json`, and every entry in it is a proposal.
3. **Read the register and confirm it.** Every entry has a `category` and a `status`. The category is `necessary`, `functional`, `analytics` or `marketing`, or `unclassified` when the cookie database does not know the name or only suggests `necessary`. The tool never files anything as necessary: it notes the suggestion in `classification.suggested`, and if you agree, you write the category yourself. The status is `proposed` until you set it to `confirmed`. What the four mean stands below the steps. Correct the category where it is wrong, write the vendor and the purpose where they are missing, and confirm. When you cannot judge an entry, leave it `unclassified`: it then counts as needing consent, stays out of the banner, and every report names it until you decide. This is your statement about your site, so the tool never makes it for you. The demo shop shows [one entry before and after](examples/demo-shop/README.md#confirming-an-entry).
4. **Generate what the site needs.** Name your privacy notice and your imprint in the config and switch `consent.adapter` to `"keksdose"`. Then run `npx keksdose consent-config` for the banner and `npx keksdose notice --write` for the cookie table.
5. **Put the banner into your layout,** first in `<head>`, and take out every place that loads Tag Manager or Analytics directly. From now on the banner loads Tag Manager, and only after consent. A script of your own that stores something has to wait for the answer as well. The guide has the three lines for it, and they change how that code of yours behaves.
6. **Add the link "Cookie settings" to your footer** and show the cookie table on your privacy page, so that withdrawing is as easy as agreeing.
7. **Check it on a local build:** `npx keksdose run --target http://localhost:3000`. It visits your local build and judges it with the register you confirmed in step 3. You want to see no `LEAK`. The first run is never empty, though: it reports the banner's own cookie, `keksdose_consent`, as `NEW`, because that cookie did not exist when the register was made. Run `npx keksdose update`, confirm that one entry as necessary, generate the files of step 4 again and run the check again. Then the report can be empty.
8. **Release it, with Tag Manager.** Release the changes of steps 1 to 6 as one merge, because a banner without the cookie table, or a table without the banner, is half a fix. For a site with Tag Manager, `npx keksdose gtm recipe` writes a checklist: every tag gets its consent requirement, and you publish that in your own account. A site without Tag Manager skips this half, because the command has no container to read. With one category in the banner this is a second lock and can follow the release, because the banner keeps Tag Manager out of the page until a visitor agrees. With more than one category in the banner, do it before the release: Tag Manager loads as soon as analytics or marketing is allowed, and the tags of every other category must still wait. After the release, run `npx keksdose run` once against the live site.
9. **Switch on the daily check.** Copy [action/keksdose.yml](action/keksdose.yml) into `.github/workflows/` of your site's repository. Its first lines say what to switch on in GitHub. The same file checks a build of your site on every pull request, before it goes live, and fails when something is stored without consent.

The config for step 2. `languages` are the languages of your site; without the line the tool takes German and English, and an English site would get a switch to German and a German cookie table. The pause of a second before every page keeps the crawl slow on a live site, and `"adapter": "none"` says that the site has no Keksdose banner yet:

```json
{
  "site": "https://www.example.com",
  "languages": ["en"],
  "crawl": { "delayMs": 1000 },
  "consent": { "adapter": "none" }
}
```

**The four categories.** `necessary`: the site does not work without the item, for the thing the visitor came for; when in doubt, it is not. `functional`: it remembers a preference or shows embedded content. `analytics`: it measures how the site is used. `marketing`: it recognises people for advertising. Only `necessary` needs no consent.

**Your legal pages.** The tool needs the address of your privacy notice and of your imprint, and it gives you the cookie table for the first one. What the pages say is yours, and nothing here is legal advice.

**Exit codes:** 0 nothing to report, 1 findings, 2 wrong usage, 3 the scan was unhealthy. The last one matters most, because a scan that could not see the site never counts as a clean site.

**The way back.** The release is one merge, so the way back is to revert that merge. For my site the revert was tried on a copy of its repository, and it went through without a conflict.

**Updating.** As long as the package is not on npm, an update is a new file with a new name: pull this repository, pack again, install the new file by its name and delete the old one. Never pack over a file of the same name, because npm and pnpm can go on using the old content without a word. The steps are in [docs/updates.md](docs/updates.md), and [CHANGELOG.md](CHANGELOG.md) says what changed, security fixes included.

## Set it up with a prompt

A coding agent that works in the folder of your site can do most of these steps for you. The guide with the ready prompt is **[docs/integrate-with-an-agent.md](docs/integrate-with-an-agent.md)**. It follows the same nine steps. Six things stay with you, and the guide lists them: the yes to the first scan, the register, every new sentence on the site, your postal address, the release, and the settings in your accounts.

## The label

The line "Powered by Keksdose 🍪" below the buttons is off by default. `"credit": { "url": "https://github.com/derheissenberg/keksdose" }` under `consent` in your `keksdose.config.json` shows it with a link to this project, and I am happy about everyone who switches it on.

## What is proven and what is not

Proven, as of 2026-12-28:

- `npm run check` passes: 157 unit tests and 66 acceptance tests against a small test site that ships with this repository. The banner has 60 tests of its own, 46 unit tests and 14 acceptance tests, and they also pass in Firefox and in WebKit.
- On the day it went live on my site, 62 end-to-end checks passed against the live site, in three browser engines, at phone and desktop width, in English and German.
- The daily check is switched on in my site's repository on GitHub. Its first run, which I started by hand, loaded 11 pages in 4 consent states, found 3 stored items and had no findings.

Not proven yet:

- The daily check has not opened a real pull request on GitHub yet. I still have to plant a test tag and watch it speak up, and then see it stay quiet for 14 days.
- Nobody has tried the banner in real Safari, on a real phone or with a screen reader. The tests use Playwright's browsers.
- It has only run on Next.js 16 with the App Router, and only on Node 24. React 18 and other frameworks are untested.
- The second site is not released. Everything about a site that asks nobody is proven on a local build of it and in the tests, and not yet on a live site.
- The reader for a Tag Manager export was built from Google's documentation and never compared with a real export.
- No lawyer has read any of this.

## Read on

| | |
|---|---|
| [docs/integrate-nextjs.md](docs/integrate-nextjs.md) | Every setup step with its code |
| [docs/integrate-with-an-agent.md](docs/integrate-with-an-agent.md) | The same with a coding agent, and the ready prompt |
| [docs/add-a-site.md](docs/add-a-site.md) | What a second site needs |
| [docs/updates.md](docs/updates.md) | How a site gets a new version, and why every change has its own |
| [docs/languages.md](docs/languages.md) | One more language for the banner and the cookie table |
| [docs/contracts.md](docs/contracts.md) | Commands, files, findings, and what the banner promises to a page |
| [docs/banner-checklist.md](docs/banner-checklist.md) | The rules behind the banner, each with its source |
| [docs/acceptance.md](docs/acceptance.md) | The tests that define "done" |
| [docs/sources.md](docs/sources.md) | Everything this rests on, and how far it was checked |
| [AGENT-CONTRACT.md](AGENT-CONTRACT.md), [skills/](skills) | What an agent on top of the daily run may do, and three skills for it |
| [examples/](examples) | Files of my own site as it runs today, and a made-up shop with its register, its first report and the text of a pull request |

## Develop

```bash
npm ci
```

```bash
npx playwright install chromium firefox webkit
```

```bash
npm run check
```

`npm run check` runs the type check, the unit tests and the acceptance tests against a test site that the run starts by itself, and then the banner's tests in Firefox and WebKit. It takes about eight minutes on my laptop. `npm run fixture` runs that test site by hand, and `npm run preview` makes the pictures of the banner again.

The test site listens on port 4810. For another port, set `KEKSDOSE_FIXTURE_PORT` in front of the command, for example `KEKSDOSE_FIXTURE_PORT=4850 npm run check`. When a test site already answers on the port, the run uses that one and does not start its own, so two checkouts should not share a port. The run leaves `dist/` and `.tmp/accept` behind, and Git ignores both.

The first acceptance tests were written before any code and apart from it, so that the tests and the code do not share the same misunderstandings. When a test is wrong it gets corrected, but a test is never weakened to get a green run. More in [CONTRIBUTING.md](CONTRIBUTING.md).

## Support

I built this for my own sites. Issues and pull requests are welcome, but there is no promise of support and no promise of an answer by a certain day. A security problem goes through [SECURITY.md](SECURITY.md).

## Licence

MIT for the code. The cookie data comes from the [Open Cookie Database](https://github.com/jkwakman/Open-Cookie-Database) and stays under Apache-2.0, see [knowledge/NOTICE](knowledge/NOTICE) and the [licence text](knowledge/LICENSE-APACHE-2.0.txt) next to it. The two runtime dependencies are Playwright (Apache-2.0) and tldts (MIT).
