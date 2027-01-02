# Add a site

How another site gets Keksdose. Every site is set up the same way: the nine steps of the [README](../README.md#set-it-up), with the code in [integrate-nextjs.md](integrate-nextjs.md) and, with a coding agent, in [integrate-with-an-agent.md](integrate-with-an-agent.md). This page says what each site keeps for itself, and what to look at before the first step when the site is not like the first one.

## What each site gets

Every site keeps its own things in its own repository, as on stefanheissenberg.de:

| In the site's repository | What it is |
|---|---|
| `keksdose.config.json` | The address, the crawl, the legal pages, the Tag Manager container |
| `.keksdose/register.json` | Every cookie and stored item, with a person's decision on each |
| `.keksdose/consent-config.json`, `notice.*` | Generated from the register: the banner's config and the cookie table. A site that asks nobody and shows no note has no `consent-config.json` |
| `vendor/keksdose-<version>.tgz` | The tool, packed from this repository, as long as it is not on npm |
| `.github/workflows/keksdose.yml` | The daily check, copied from `action/keksdose.yml` |

The tool has no list of sites and no central server. Each site's daily check runs in that site's own repository. For my own sites this repository also keeps a profile per site, `test/launch/sites/<site>.json`, which the launch tests read. The one of my first site is in the folder.

## Before anything is scanned

Scan only a site that is yours, or whose owner said yes. Scan a live site read-only and slowly, with `"crawl": { "delayMs": 1000 }` in its config.

## What to look at before the first step

1. **The site's code.** Which framework it is, where the layout and the footer are, where Tag Manager or any other tracking is loaded, and whether there are pages outside the layout (static files, a 404 page). Search it for everything that stores something (`localStorage`, `sessionStorage`, `indexedDB`, `document.cookie`, `caches.`, a service worker) and for every request a page makes by itself. Read the site's own rules for a change.
2. **A site with accounts, forms or paid functions.** Look at it first with every other host blocked: one page a second, every request to another host blocked and listed. A page that calls a server by itself on load is a question for the owner before any scan.
3. **The config.** `crawl.maxPages` has to be enough for the whole site. A site without a sitemap names its routes in `crawl.extraUrls`. Journeys only where something is stored after a click, and only clicks that send nothing; try each on a local build first.
4. **Banner or no banner.** If nothing in the confirmed register needs consent, the site asks nobody: `consent.adapter` stays `"none"`, no consent script is loaded, and `notice.credit` puts the reference to Keksdose below the cookie table. Otherwise the site gets the banner.
5. **The legal texts** come from the owner's own texts. Every new sentence is listed for the owner, the purposes in the register too.
6. **A profile for the launch tests,** if you use them: copy `test/launch/sites/stefanheissenberg.de.json` and change every value. For a site that asks nobody the profile says `"consent": "none"` and `"gtm": null`; `consent` is `"banner"`, `"none"` or left out, and any other word stops the run. The fields are described in `test/launch/kit.ts`. The tests are built for my two sites: on a site with a banner and without Tag Manager or a menu, some of them fail by their own assumptions. `withoutLegalLinks` stays empty unless the owner names a page and the reason.

After the release come the launch tests on the live site, the daily check, a planted change to see it speak up, and then 14 quiet days.

## My second site

www.handfrai.com was prepared on 2026-12-28 and has been live with Keksdose since 2026-12-29. Its daily check has run on GitHub since 2026-12-30. It is a static export in a pnpm workspace without Tag Manager, and it stores only things of its own, so it asks nobody. Since 2026-12-30 a note on the first visit says what is stored, with one button that closes it (`consent.inform`). What differed there is in the two guides under "pnpm", "a static export" and "a site that asks nobody". The tool changed in four places for it, each of them general: `notice.credit`, names that differ only in their digits as one line in the blind spots, launch tests for a site that asks nobody, and the note.
