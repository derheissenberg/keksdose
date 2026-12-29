# stefanheissenberg.de

Files of my own site, copied from its repository on 2026-12-28. Keksdose has been running there since that day.

| File | Is |
|---|---|
| [keksdose.config.json](keksdose.config.json) | The config I wrote: the address, the crawl, two journeys, the legal pages in two languages, my sentence on Google Analytics and the Tag Manager container |
| [.keksdose/consent-config.json](.keksdose/consent-config.json) | What `keksdose consent-config` made from the register. The site puts it into every page, and the banner reads it |
| [.keksdose/notice.en.md](.keksdose/notice.en.md), [.keksdose/notice.de.md](.keksdose/notice.de.md) | The cookie table from `keksdose notice --write`, as the privacy notice shows it |

**What is not here:** the register itself, `.keksdose/register.json`, and `notice.json`. They stay in the site's own repository. The register has three entries, and all three are in the cookie table and in the banner's config above. For a whole register, look at the [demo shop](../demo-shop).

The daily check on GitHub is [action/keksdose.yml](../../action/keksdose.yml), copied without a change.
