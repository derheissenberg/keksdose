# Cookie report for leaky.localhost:4840

**Scan healthy.** Scan of 2026-12-31 09:07 UTC: 6 of 6 pages loaded, 12 stored items, 2 third-party hosts. Consent states: fresh.

**25 findings.**

## Questions for you

Nobody has decided these yet. Until you do, they count as needing consent, are not in the banner, and stand under "unclassified" in the cookie table.

1. What is `fx_3p` on tracker.localhost for, and whose is it? It is written by tracker.localhost, first seen on `/`.
2. What is `fx_cart` on leaky.localhost for, and whose is it? It is written by leaky.localhost, first seen on `/`.
3. What is `fx_embed` on media.localhost for, and whose is it? It is written by media.localhost, first seen on `/video`.
4. What is `fx_lang` on leaky.localhost for, and whose is it? It is written by leaky.localhost, first seen on `/`.
5. What is `fx_mystery` on leaky.localhost for, and whose is it? It is written by leaky.localhost, first seen on `/deep/only-in-sitemap`.
6. What is `fx_session` on leaky.localhost for, and whose is it? It is written by leaky.localhost, first seen on `/`.
7. What is `fx_db` on leaky.localhost for, and whose is it? It is written by tracker.localhost, first seen on `/`.
8. What is `fx_theme` on leaky.localhost for, and whose is it? It is written by leaky.localhost, first seen on `/`.
9. What is `fx_tab` on leaky.localhost for, and whose is it? It is written by leaky.localhost, first seen on `/`.

Write the answer into the register: `category`, `vendorName` and `purpose`, and then `status`: `confirmed`.

## Critical: stored without consent

### LEAK

- The cookie `_ga_*` on leaky.localhost was stored on the first visit, before any choice. It belongs to Google Analytics and is filed as analytics. Written by a script from tracker.localhost.
- The cookie `_ga` on leaky.localhost was stored on the first visit, before any choice. It belongs to Google Analytics and is filed as analytics. Written by a script from tracker.localhost.
- The cookie `_gcl_au` on leaky.localhost was stored on the first visit, before any choice. It belongs to Google and is filed as marketing. Written by a script from tracker.localhost.
- The cookie `fx_3p` on tracker.localhost was stored on the first visit, before any choice. Nobody has classified it, so it counts as needing consent. Set by a response header from tracker.localhost.
- The cookie `fx_cart` on leaky.localhost was stored on the first visit, before any choice. Nobody has classified it, so it counts as needing consent. Written by a script from leaky.localhost.
- The cookie `fx_embed` on media.localhost was stored on the first visit, before any choice. Nobody has classified it, so it counts as needing consent. Set by a response header from media.localhost.
- The cookie `fx_lang` on leaky.localhost was stored on the first visit, before any choice. Nobody has classified it, so it counts as needing consent. Written by a script from leaky.localhost.
- The cookie `fx_mystery` on leaky.localhost was stored on the first visit, before any choice. Nobody has classified it, so it counts as needing consent. Written by a script from leaky.localhost.
- The cookie `fx_session` on leaky.localhost was stored on the first visit, before any choice. Nobody has classified it, so it counts as needing consent. Set by a response header from leaky.localhost.
- The database (IndexedDB) `fx_db` on leaky.localhost was stored on the first visit, before any choice. Nobody has classified it, so it counts as needing consent. Written by a script from tracker.localhost.
- The local storage key `fx_theme` on leaky.localhost was stored on the first visit, before any choice. Nobody has classified it, so it counts as needing consent. Written by a script from leaky.localhost.
- The session storage key `fx_tab` on leaky.localhost was stored on the first visit, before any choice. Nobody has classified it, so it counts as needing consent. Written by a script from leaky.localhost.

What to do: Hold the script or tag that writes the item back until its category is granted. If the item is strictly necessary, a person sets its category to `necessary` and its status to `confirmed` in the register.

## High: has to be decided

### UNCLASSIFIED

- Nobody knows what the cookie `fx_3p` on tracker.localhost is for. It was written by tracker.localhost. It counts as needing consent until a person decides.
- Nobody knows what the cookie `fx_cart` on leaky.localhost is for. It was written by leaky.localhost. It counts as needing consent until a person decides.
- Nobody knows what the cookie `fx_embed` on media.localhost is for. It was written by media.localhost. It counts as needing consent until a person decides.
- Nobody knows what the cookie `fx_lang` on leaky.localhost is for. It was written by leaky.localhost. It counts as needing consent until a person decides.
- Nobody knows what the cookie `fx_mystery` on leaky.localhost is for. It was written by leaky.localhost. It counts as needing consent until a person decides.
- Nobody knows what the cookie `fx_session` on leaky.localhost is for. It was written by leaky.localhost. It counts as needing consent until a person decides.
- Nobody knows what the database (IndexedDB) `fx_db` on leaky.localhost is for. It was written by tracker.localhost. It counts as needing consent until a person decides.
- Nobody knows what the local storage key `fx_theme` on leaky.localhost is for. It was written by leaky.localhost. It counts as needing consent until a person decides.
- Nobody knows what the session storage key `fx_tab` on leaky.localhost is for. It was written by leaky.localhost. It counts as needing consent until a person decides.

What to do: Find out who writes the item and why, then set `vendorName`, `vendor`, `category` and `purpose` in the register.

### NOTICE

- The site has to ask for consent, and the config says it has no banner. What needs consent: `_ga_*` (`Google Analytics`, analytics), `_ga` (`Google Analytics`, analytics), `_gcl_au` (`Google`, marketing). Set `"consent": { "adapter": "keksdose" }` in keksdose.config.json, run "keksdose consent-config", load the consent script first in the `<head>` of every page, and put a link with `data-keksdose-open` into the footer.

What to do: Publish the privacy page or the imprint if it is missing, name the vendor on the privacy page (`.keksdose/privacy-draft.<language>.md` has a draft for it), correct the sentence that is no longer true, write the text that is missing in a language, or run `keksdose notice --write` and publish the new table. For the banner, run `keksdose consent-config` and deploy. A site that starts to ask needs the new config, the consent script in front of everything else, and a link to the settings on every page. An outdated consent script needs a new install and a new deploy.

## To review

### NOTICE

- Google Analytics stores something that needs consent, but the privacy page /privacy does not name it.
- Google stores something that needs consent, but the privacy page /privacy does not name it.
- The purpose or the lifetime is not written in German for one entry of the register: `_gcl_au`. Visitors read that it is not translated yet.

What to do: Publish the privacy page or the imprint if it is missing, name the vendor on the privacy page (`.keksdose/privacy-draft.<language>.md` has a draft for it), correct the sentence that is no longer true, write the text that is missing in a language, or run `keksdose notice --write` and publish the new table. For the banner, run `keksdose consent-config` and deploy. A site that starts to ask needs the new config, the consent script in front of everything else, and a link to the settings on every page. An outdated consent script needs a new install and a new deploy.

## Pages

| Page | Found through | Result |
|---|---|---|
| `/` | sitemap | loaded |
| `/privacy` | sitemap | loaded |
| `/about` | sitemap | loaded |
| `/video` | sitemap | loaded |
| `/deep/only-in-sitemap` | sitemap | loaded |
| `/shop` | crawl | loaded |

## Third parties contacted

| Host | In these consent states |
|---|---|
| `media.localhost` | fresh |
| `tracker.localhost` | fresh |

## Blind spots

This scan did not cover:

- What the site stores after a choice: no consent dialog is configured, so only the first visit was scanned.
- Pages behind a login.
- Storage inside frames of other sites. Their cookies are listed, their local storage and databases are not.
- Anything that only happens after an interaction, apart from the scripted ones (add-to-cart).
- Anything a page stores later than a few seconds after it has loaded.
- Other browsers, devices and countries. This was one headless Chromium on one machine.
- The text of the privacy page: only common sentences such as "no cookies" or "only necessary cookies" were compared with what the site stores. Nobody judged the rest of the text.

---

The report says what was observed. It is not legal advice and does not judge the site.
