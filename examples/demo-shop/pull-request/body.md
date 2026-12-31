# Cookies on gated.localhost:4840: 1 new, 1 decision for you

## What is new

- `fx_new`, a cookie from an unknown vendor, written by `gated.localhost`. Not classified yet, so it counts as needing consent. **Today it is stored without asking.**

## What this pull request changes

- The register: 1 new entry.
- The cookie table, in English and German.
- The draft for the privacy notice, in English and German. What nobody knows is marked as open there. Your privacy page itself is not changed: copy what you need.

## What you decide

1. What is `fx_new` on gated.localhost for, and whose is it? It is written by gated.localhost, first seen on `/`.

Write the answer into `.keksdose/register.json` on this branch: correct `category`, `vendorName` and `purpose` where they are wrong, then set `status` to `confirmed`. The next daily run keeps it and writes the other files again.

## What is left to do on the site

- Hold back what stores this until a visitor has agreed, unless you decide above that it is necessary. The cookie `fx_new` on gated.localhost was stored on the first visit, before any choice and after "reject all" and when only functional was allowed and when only analytics was allowed and when only marketing was allowed. Nobody has classified it, so it counts as needing consent. Written by a script from gated.localhost.
- The purpose or the lifetime is not written in German for one entry of the register: `_gcl_au`. Visitors read that it is not translated yet.

Merging puts these files into the repository. It confirms nothing by itself, and visitors see a change only after the site is deployed.

If GitHub shows "Approve workflows to run" at the bottom, look at the changed files and click it. Before that, the checks of the site have not run on this pull request.

---

# The report in detail

**Scan healthy.** Scan of 2026-12-31 09:08 UTC: 7 of 7 pages loaded, 13 stored items, 2 third-party hosts. Consent states: fresh, reject-all, accept-all, only:functional, only:analytics, only:marketing.

**3 findings.**

## Critical: stored without consent

### LEAK

- The cookie `fx_new` on gated.localhost was stored on the first visit, before any choice and after "reject all" and when only functional was allowed and when only analytics was allowed and when only marketing was allowed. Nobody has classified it, so it counts as needing consent. Written by a script from gated.localhost.

What to do: Hold the script or tag that writes the item back until its category is granted. If the item is strictly necessary, a person sets its category to `necessary` and its status to `confirmed` in the register.

## High: has to be decided

### UNCLASSIFIED

- Nobody knows what the cookie `fx_new` on gated.localhost is for. It was written by gated.localhost. It counts as needing consent until a person decides.

What to do: Find out who writes the item and why, then set `vendorName`, `vendor`, `category` and `purpose` in the register.

## To review

### NOTICE

- The purpose or the lifetime is not written in German for one entry of the register: `_gcl_au`. Visitors read that it is not translated yet.

What to do: Publish the privacy page or the imprint if it is missing, name the vendor on the privacy page (`.keksdose/privacy-draft.<language>.md` has a draft for it), correct the sentence that is no longer true, write the text that is missing in a language, or run `keksdose notice --write` and publish the new table. For the banner, run `keksdose consent-config` and deploy. A site that starts to ask needs the new config, the consent script in front of everything else, and a link to the settings on every page. An outdated consent script needs a new install and a new deploy.

## Pages

| Page | Found through | Result |
|---|---|---|
| `/` | sitemap | loaded |
| `/privacy` | sitemap | loaded |
| `/imprint` | config | loaded |
| `/about` | sitemap | loaded |
| `/video` | sitemap | loaded |
| `/deep/only-in-sitemap` | sitemap | loaded |
| `/shop` | crawl | loaded |

## Third parties contacted

| Host | In these consent states |
|---|---|
| `media.localhost` | accept-all, only:functional |
| `tracker.localhost` | accept-all, only:analytics, only:marketing |

## Blind spots

This scan did not cover:

- Before a choice the banner locks the page, so the scripted journeys (add-to-cart) only waited there and clicked nothing. A visitor cannot click there either. They ran in full in every state after a choice.
- Pages behind a login.
- Storage inside frames of other sites. Their cookies are listed, their local storage and databases are not.
- Anything that only happens after an interaction, apart from the scripted ones (add-to-cart).
- Anything a page stores later than a few seconds after it has loaded.
- Other browsers, devices and countries. This was one headless Chromium on one machine.
- The text of the privacy page: only common sentences such as "no cookies" or "only necessary cookies" were compared with what the site stores. Nobody judged the rest of the text.

---

The report says what was observed. It is not legal advice and does not judge the site.
