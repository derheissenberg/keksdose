# Cookie report for gated.localhost:4840

**Scan healthy.** Scan of 2026-12-31 08:17 UTC: 7 of 7 pages loaded, 13 stored items, 2 third-party hosts. Consent states: fresh, reject-all, accept-all, only:functional, only:analytics, only:marketing.

**3 findings.**

## Questions for you

Nobody has decided these yet. Until you do, they count as needing consent, are not in the banner, and stand under "unclassified" in the cookie table.

1. What is `fx_new` on gated.localhost for, and whose is it? It is written by gated.localhost, first seen on `/`.

Write the answer into the register: `category`, `vendorName` and `purpose`, and then `status`: `confirmed`.

## Critical: stored without consent

### LEAK

- The cookie `fx_new` on gated.localhost was stored on the first visit, before any choice and after "reject all" and when only functional was allowed and when only analytics was allowed and when only marketing was allowed. Nobody has classified it, so it counts as needing consent. Written by a script from gated.localhost.

What to do: Hold the script or tag that writes the item back until its category is granted. If the item is strictly necessary, a person sets its category to `necessary` and its status to `confirmed` in the register.

## High: has to be decided

### UNCLASSIFIED

- Nobody knows what the cookie `fx_new` on gated.localhost is for. It was written by gated.localhost. It counts as needing consent until a person decides.

What to do: Find out who writes the item and why, then set `vendorName`, `vendor`, `category` and `purpose` in the register.

## To review

### NEW

- The cookie `fx_new` on gated.localhost is not in the register. Nobody has classified it, so it counts as needing consent.

What to do: Run `keksdose update` to add the item to the register as a proposal, then check the entry.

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

---

The report says what was observed. It is not legal advice and does not judge the site.
