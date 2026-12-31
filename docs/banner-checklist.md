# Banner checklist

One rule per line, each with its source and with what the banner does about it. Written on 2026-12-21, before the banner was built. Revised on 2026-12-22, when the first layer became a dialog that locks the page: the rows on a banner that covers the page, on the imprint and on `aria-modal` changed, and one row on interrupting the visit is new. **Not legal advice**, and no lawyer has checked it: it says what the documents ask for, as read by the build session, and how the script answers.

"Rn." is the margin number, "p." the printed page. The status is one of: **built in** (the script does it, usually with a test), **yours** (only the operator knows or can do it), **open** (not covered).

Read for this list:

- **DSK**: Orientierungshilfe für Anbieter:innen von digitalen Diensten, version 1.2, November 2024. Read in full.
- **EDPB**: Report of the Cookie Banner Taskforce, January 2023. Read in full. It describes itself as a minimum, not as a clearance (p. 3).
- **Saxony**: slides of the Saxon data protection authority, 30 January 2026. Read in full. A talk, not guidance: it says nothing on layers, buttons or withdrawal.
- **APG**: WAI-ARIA Authoring Practices, Dialog (Modal). The pattern page was read.
- **CC**: `orestbida/cookieconsent` 3.3.1. Documentation and the focus-related source files were read. No code was taken over.
- **Google**: "Set up consent mode on websites" (most of it) and the Tag Manager help on consent settings.

## Before a choice

| Rule | Source | Status |
|---|---|---|
| Set no cookie that needs consent before there is consent | DSK Rn. 36; EDPB §7 | built in (B3) |
| Local and session storage count like cookies | DSK Rn. 21 | built in (B3) |
| While the banner shows, load no script or third-party content that needs consent | DSK Rn. 121 | built in for Tag Manager (B3, B12). **Yours** for scripts the page loads by itself: wait for `keksdose:consent` |
| Google Tag Manager itself needs consent | Saxony slide 16, citing VG Hannover, 10 A 5385/22 (judgment not read) | built in: `after-consent` is the default |
| Show a banner only when something needs consent | DSK Rn. 116 | built in: no consent category in the config, no banner |

## The first layer

| Rule | Source | Status |
|---|---|---|
| Name every purpose concretely; "a better experience" is too vague | DSK Rn. 53, 51, 119 | built in: one line per category. **Yours**: check that it fits, override it in `texts` |
| Say it when profiles are built and enriched with data from other sites | DSK Rn. 119 | **yours**: `texts.<lang>.note` |
| Say it when data is processed outside the EEA | DSK Rn. 119 | **yours**: `texts.<lang>.note` |
| Give the number of parties that receive data | DSK Rn. 119 | built in: the number, and the names per category |
| Say that one click covers storing and reading as well as further processing | DSK Rn. 123, 29 | built in: "store, read and process" |
| Put the basic information on the layer where consent is given | DSK Rn. 38 | built in |
| Say that a withdrawal does not touch what happened before | DSK Rn. 37 (names no layer) | built in: "with effect for the future" |

## The buttons

| Rule | Source | Status |
|---|---|---|
| "Accept all" next to nothing but "Settings" is regularly invalid | DSK Rn. 49 | built in: "Reject all" on the first layer (B1) |
| Every layer with a consent button also needs a way to refuse | EDPB §8, majority view | built in: both buttons are in the settings too |
| Refusing must not cost more clicks than accepting | DSK Rn. 48, 58, 59 | built in: one click each |
| Comparable size, colour, contrast and type count as equivalent | DSK Rn. 135; EDPB §17 sets no general standard | built in: identical, measured (B2) |
| Refusing must not be hidden in running text, outside the banner, or below a scroll | DSK Rn. 131, 136; EDPB §14, §18 | built in: on small screens the text scrolls, the buttons stay |
| The options are recognisable at a glance on every screen size | DSK Rn. 132 | built in; look at the screenshots in `docs/preview/` |
| Nothing else competes with the two answers | DSK Rn. 135 | built in: the optional credit ("Powered by Keksdose 🍪") is small, in the muted colour, below the answers, and no answer |

## What counts as an answer

| Rule | Source | Status |
|---|---|---|
| Pre-ticked boxes, silence and inactivity are no consent | DSK Rn. 44; EDPB §10 | built in (B6) |
| Scrolling or browsing on is no consent | DSK Rn. 45 | built in: only a button is an answer |
| Closing is no consent. No source mentions Escape | inferred from DSK Rn. 44, 56 | built in: Escape on the banner does nothing, on the settings it only closes them (B9) |
| A banner that covers the content and cannot be closed without a decision forces an answer. That is allowed; then refusing must cost no more clicks and no more attention than accepting, on the first layer | DSK Rn. 56, 48, 59, 124 | built in: the default dialog locks the page, and "reject all" is one click, next to an identical "accept all" (B2, B3). With `layout: "bar"` nothing is locked (B14). *The first version of this list read Rn. 56 as a ban on locking the page. Rn. 56 only says when a visitor is forced to answer; Rn. 48, 59 and 124 say what follows* |
| Ask in a clear and short form, and without interrupting the service more than needed | GDPR recital 32, cited in DSK Rn. 48 | **your decision**: the dialog interrupts every first visit once, with a short text. `layout: "bar"` interrupts nobody |
| Do not suggest that consent is needed to reach the content | EDPB §13 | built in |
| The banner must not block the imprint or the privacy notice | DSK Rn. 121 | built in: the first layer links both, and on these two pages it is a bar that locks nothing, covers at most 60 % of the screen's height and leaves the end of the page free to scroll to (B13). Without both addresses in the config nothing is locked at all. **Yours**: name the imprint in `consent.imprintUrl`, and further language versions in `consent.openPages`. **Open**: a legal page that redirects to another address is not recognised |

## The settings

| Rule | Source | Status |
|---|---|---|
| Purposes can be accepted or refused one by one, nothing preset | DSK Rn. 52, 118 | built in (B6) |
| Name each provider; "partners" is not enough | DSK Rn. 120 | built in, from the register |
| Say who accesses the device, for what purpose, and how long items last | DSK Rn. 37 | built in, from the register. The imported data has English purposes only. A purpose that is missing in one of your languages is a finding: **yours** |
| Banner and privacy notice agree on providers and purposes | DSK Rn. 40 | built in: both come from the register, `NOTICE` reports a gap |
| `role="dialog"`, `aria-modal`, a name; focus moves in, Tab wraps, Escape closes, focus returns | APG | built in |
| For longer content, focus the title first | APG; CC does the same | built in |
| A visible button to close | APG | built in |
| `aria-modal` only when the rest is really blocked | APG | built in: the settings and the dialog have it, the bar has not |

## Afterwards

| Rule | Source | Status |
|---|---|---|
| Withdrawing is as easy as consenting; no e-mail, no searching | DSK Rn. 61, 62; EDPB §32, §34, §35 | built in: any element with `data-keksdose-open`. **Yours**: put the link in the footer |
| Remember the choice without a unique id | DSK Rn. 81, 84 | built in: the cookie holds version, categories and date. (CC stores a random id here; we do not) |
| Be able to show how consent was asked for: keep old texts and configurations | DSK Rn. 84, 85 | half: `consent-config.json` is in Git, so its history is. **Open**: no record of the single visitor's consent on a server (GDPR Art. 7(1)) |
| Every cookie has a limited lifetime. For the choice itself no source gives a number | DSK Rn. 143, 63 | built in: 180 days |
| A changed cookie or provider needs new consent | DSK Rn. 63 | built in for a new provider or a provider in a new category (B8). A new cookie of a known provider does not ask again. That is a choice of this tool: the German authorities read the rule more strictly, the EDPB speaks of considerable changes only (Guidelines 05/2020, para 110) |
| Remove what was stored when consent is withdrawn | CC, "autoClear"; common practice | built in for the site's own cookies and storage (B7), and the page loads again so that no script that consent let in keeps running. Third-party cookies cannot be removed from the page |

## Signals to Tag Manager

| Rule | Source | Status |
|---|---|---|
| Set the defaults on every page, before Tag Manager and before any measuring command | Google | built in (B5) |
| Send the update as soon as the visitor chooses, also from granted to denied | Google | built in (B5, B7) |
| Consent Mode remembers nothing: repeat the update on later pages | Google | built in |
| A tag with additional consent checks fires only when everything is granted at the moment of its trigger | Google | `gtm audit` checks the setting; the trigger in the recipe fires after a choice |

**Where Google and the German sources disagree.** Google suggests loading a banner through Tag Manager, and offers an "advanced" mode that sends measurements without cookies while consent is denied. Both need Tag Manager before consent. The default here follows the stricter reading: nothing of it loads before a choice that allows it.
