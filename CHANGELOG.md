# Change log

What changed for somebody who uses Keksdose. Newest first.

## 0.8.1

- The text of the daily pull request reminds you that GitHub holds the site's checks back until somebody clicks "Approve workflows to run". Why this is so, why I recommend to leave it, and the way with a GitHub App of your own: [docs/how-the-crawl-works.md](docs/how-the-crawl-works.md).

## 0.8.0

- The text of the daily pull request starts with four short sections: what is new and from whom, what the pull request changes, what you decide, and what is left to do on the site. The report in detail follows.
- New command `keksdose summary --since <folder>`, which writes that text. It compares with the merged state, so a new item is named as new on every day the pull request is open, not only on the first.
- The text no longer asks for what the pull request has done already ("run `keksdose update`"). It ends at 60,000 characters, because GitHub refuses a longer one.
- **To do in your site:** copy [action/keksdose.yml](action/keksdose.yml) again and keep your own values in it. The step "Propose the changes" is new.

## 0.7.0

- The day a site gets its first entry that needs consent, the report says that the site has to start asking, because of which entry, and what has to change in the page (`NOTICE`, all of severity high): `question-starts`, `script-not-first` (the consent script has `defer` or `async`, is a module, or stands behind somebody else's script), `script-missing` and `settings-link-missing`, each with the pages. As long as no entry needs consent, none of this is asked for.
- `scan` looks at every page for the place of the consent script and for the link to the settings (`consentPages` in `observation.json`). Only for the Keksdose banner.
- New setting `consent.settingsLink`: a selector, for a site that opens the settings in a way of its own.

## 0.6.0

- `keksdose notice --write` also writes `.keksdose/privacy-draft.<language>.md`: a draft for the privacy notice with a section per vendor, in every language of the site. It says what is stored and what for, how long, how to withdraw, and where each statement comes from. What the register does not hold (address, legal basis, processing in other countries) is marked `OPEN:` (`OFFEN:`) and never invented. The tool uses fixed sentences and no language model.
- The report warns about sentences on the privacy page that the register contradicts, such as "There are no cookies" (`NOTICE`, reason `sentence-outdated`, severity high). It knows common ways to write them in German and English.
- What is missing for a new vendor (its name on the privacy page, a translation) is in the report on the day it is found, not only after its entry is merged.

## 0.5.0

- A site can have any language, not only German and English. `keksdose language fr` writes a file with every text to translate, and once it is filled in, the banner and the cookie table speak French. How: [docs/languages.md](docs/languages.md).
- **A missing translation is a finding** (`NOTICE`, reason `translation-missing`), and nothing is filled up with English in silence any more. Where a purpose is missing in a language, the table and the banner say "Noch nicht übersetzt" ("Not translated yet"). Before, a German table showed the English purpose. The imported cookie data has English purposes only, so a German site will get this finding for every such entry whose German purpose nobody has written.
- With three languages or more the banner offers a switch to each of the others.

## 0.4.0

- New command `keksdose check --target <address>`: the check before a change goes live. It scans a local build or a preview and fails (exit code 1) only when something is stored without consent. Every other finding stands in the report and fails nothing.
- `action/keksdose.yml` has a second job that runs this check on every pull request of the site. Your copy of the file does not change by itself: copy the new one, and set its three lines `BUILD`, `START` and `ADDRESS`.

## 0.3.0

- **The tool files nothing as `necessary` any more.** What the cookie data calls necessary stays `unclassified`, with the note `classification.suggested: "necessary"`, until you set the category to `necessary` and the status to `confirmed`. Until then it counts as needing consent: it is a `LEAK` when it is stored without an answer, it is not in the banner, and it stands under "Unclassified" in the cookie table. The reason: almost half of the entries in the Open Cookie Database carry that label, Hotjar's tracking cookies among them. Entries you have confirmed stay as they are. An old entry that is `necessary` and still `proposed` is treated like a new one, so confirm it or correct it.
- To confirm such an entry you now write two fields, `category` and `status`. Setting only the status says that you looked and still do not know.
- A `NEW` finding names the source of the proposal and how sure it is.
- The report has a new part near the top, "Questions for you": one question for every item nobody has decided.

## 0.2.0

- Every change to the package has its own version from now on, and CI checks it. The version stayed at 0.1.0 while the card below was added, so an archive named `keksdose-0.1.0.tgz` can have two contents. Install this one by its new name. [docs/updates.md](docs/updates.md) says why, and how a site updates.
- The consent script says its version: `window.keksdose.version`. `scan` writes it into the observation, and `diff` reports a script of another version than the installed tool (`NOTICE`, reason `script-outdated`).
- `consent.inform`: a site that asks nothing can say so. On the first visit a card tells what is stored and why, with one button that closes it. It has no "accept" and no "reject", because neither would change anything. It locks nothing, sets no cookie and is never taken for consent. As soon as an entry of the register needs an answer, the banner asks instead.
- The banner follows a page that changes `<html lang>` without loading or moving to another address.

## 0.1.0

The first public version. It is not on npm yet.

- A kind of storage that a page does not let the scan list is named in the report's blind spots, and not taken for empty.
- `scan` crawls a site in every consent state: the sitemap, every linked page and the pages the config names. `--max-pages` and `--delay` change one run, `--target` scans a local build or a preview as if it were the site.
- `init`, `diff`, `update` and `run` keep the register in the site's own repository and report what changed: `NEW`, `GONE`, `CHANGED`, `LEAK`, `UNCLASSIFIED`, `UNCONFIRMED`, `NOTICE`.
- `notice` writes the cookie table for the privacy notice in German and English. With `notice.credit` the line "Powered by Keksdose" stands below it.
- A site that stores only necessary things asks nobody: no banner and no consent script, only the cookie table, the legal links and the daily check.
- `consent-config` and the consent script: a banner with two identical buttons, settings, withdrawal, two languages, a dialog that locks the page or a bar that does not, and the optional label "Powered by Keksdose" (`consent.credit`).
- `gtm audit` and `gtm recipe` check the consent requirement of every tag in a Google Tag Manager container and write a checklist.
- `action/keksdose.yml`: the daily check for GitHub, which opens one pull request when something changed.
- The cookie knowledge comes from the Open Cookie Database, 2,302 entries.
