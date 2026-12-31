# What goes into the popup

The popup is the consent banner that a visitor sees on the first visit. It has two layers: the first one asks the question, and the second one, the settings, shows the details. Nobody types its content by hand. `keksdose consent-config` builds it from three places: the register, your config and the tool's own default texts. This page goes through every part and says where it comes from, so that you know which file to open when you want to change something.

![The first layer on a phone, in English: one category, Analytics, with Google Analytics as its vendor, two identical buttons and the label below them](preview/label-phone.png)

The picture comes from the [preview page](preview/index.html) in this repository and has the same content as the banner on my own site. The register there has three entries, two cookies of Google Analytics and the banner's own cookie, so the popup offers exactly one category.

## The first layer

From top to bottom:

| Part | In the picture | Where it comes from |
|---|---|---|
| Title | "Cookies on this website" | The tool's default text |
| Language switch | "Deutsch" | Your config: one for each other language in `languages` |
| Introduction | "If you agree, we store data on your device, read it and process it:" | The tool's default text |
| One line per category | "Analytics · Google Analytics" | **The register.** A category is offered when at least one entry is filed under it. The names behind it are the vendors of those entries. With more than four vendors the line shows three and "2 more" |
| What the category is for | "Count visits and see which pages are read." | The tool's default text for that category |
| Your own sentence | "Google Analytics: Google may also process data outside the European Economic Area, for example in the USA." | Your config, `consent.texts.<lang>.note`. Empty by default. It is the place for what only you know: whether data leaves the EEA and whether profiles are built |
| Small print | "Providers involved: 1. You can change your choice at any time, with effect for the future." | The number is counted from the register. The sentence is a default text |
| Two buttons | "Reject all", "Accept all" | Default texts. Both buttons have the same size and style, and there is only one style to change |
| Links | "Settings", "Privacy notice", "Legal notice" | The two addresses are `notice.url` and `consent.imprintUrl` in your config |
| Label | "Powered by Keksdose 🍪" | Your config, `consent.credit`. Off by default |

## The settings

"Settings" opens the second layer. It is also what the link in your footer opens later, when a visitor wants to change the choice.

| Part | Where it comes from |
|---|---|
| Title "Cookie settings", the language switch, a button to close | Default texts |
| Your own sentence, the sentence on changing the choice, the two links | The same as on the first layer |
| "Necessary (always on)" | Always there, ticked, and cannot be switched off. It holds every register entry with the category `necessary` |
| One switch per offered category | The register decides which categories exist. Every switch starts off. Nothing is ticked for the visitor |
| "What is stored", with the number of entries, under every category | **The register.** One line per entry: the name or pattern, the vendor, the domain when it belongs to a third party, how long it lasts, and its purpose in the visitor's language |
| "Reject all", "Accept all", "Save selection" | Default texts |

The lifetime is the one the vendor declares. When the browser kept the cookie for a clearly different time, the measured value stands next to it: "2 years (measured in the browser: 400 days)".

The banner's own cookie, `keksdose_consent`, is always on the list of necessary items, also before a scan has seen it. It holds the version, the chosen categories and the date, and no id.

## What gets in, and what never does

The banner does not wait for your confirmation. `consent-config` takes every register entry that has a category, whether its status is `proposed` or `confirmed`. A proposed analytics entry is asked about. `necessary` is the exception: nothing is shown as necessary before you have confirmed it, apart from the banner's own cookie. So read and confirm the register before you generate the banner's config. `consent-config` names every entry that is only suggested as necessary.

Three things never get in:

- **An entry without a category,** also one the cookie data calls necessary and you have not confirmed. Nobody can agree to something that nobody can explain, so an unclassified item is not in the banner. `consent-config` names every such item when it runs, and the daily report lists it as `UNCLASSIFIED`.
- **A retired entry.**
- **A category without entries.** A site that only stores necessary items is never asked anything, because there is nothing to ask.

## A site with nothing to ask

When every entry of the register is necessary, there is no popup. Such a site keeps `"adapter": "none"` under `consent` in its config and does not load the consent script at all. It still gets the cookie table for its privacy page, the legal links and the daily check, and the scan then covers the first visit only, because there is no answer to give.

Some sites want to say what they store even though nobody has to answer. For them there is `"adapter": "keksdose"` with `"inform": true`: a card on the first visit with the purpose of every necessary entry and one button to close it. It has no "accept" and no "reject". Details: [contracts.md](contracts.md).

## Changing a text

Every default text has a key, and your config can replace it per language:

```json
"consent": {
  "texts": {
    "en": { "title": "Cookies and your privacy", "analyticsPurpose": "Count visits. Nothing else." }
  }
}
```

One text cannot be replaced: the name of a language on the switch. The keys are `title`, `intro`, `vendors`, `more`, `note`, `withdraw`, `privacy`, `imprint`, `reject`, `accept`, `settings`, `save`, `close`, `dialogTitle`, `details`, `always`, `credit` and `newTab`, the four category names (`necessary`, `functional`, `analytics`, `marketing`) and their purposes (`analyticsPurpose` and so on). The German and English defaults are in [src/consent/texts.ts](../src/consent/texts.ts).

After every change to the register or the config, run `npx keksdose consent-config` again and deploy the new `.keksdose/consent-config.json`. When you forget it, the daily run tells you that the banner shows an older state.

## Languages

The banner speaks the languages your config names under `languages`. German and English come with the package, and [languages.md](languages.md) says how to add another one. The banner takes the language the page declares for its content: the `lang` on `<main>` or on an element above it, and otherwise the one on `<html>`. A visitor can switch with one click. The switch holds until the page is loaded again and is not stored, because storing it would need consent first.

## A dialog or a bar

When your config names both the privacy notice and the imprint, the first layer is a dialog in the middle of the screen, and the page behind it stays locked until the visitor has answered. On the privacy notice and the imprint themselves it is a bar at the lower edge that locks nothing, because a visitor must be able to read these two pages before answering. More pages that must stay free go into `consent.openPages`. With `"layout": "bar"` it is the bar everywhere.

## The label

`"credit": true` under `consent` shows "Powered by Keksdose 🍪" below the buttons of the dialog. `"credit": { "url": "https://…" }` turns "Keksdose 🍪" into a link that opens in a new tab. The address is written the way a browser reads it, so `https://example.com` becomes `https://example.com/`. The bar never shows it. Following the link is not an answer to the banner.

A site without a popup has no place for that line. For it the same setting exists under `notice`: `"notice": { "url": "/privacy", "credit": true }` writes the line below the cookie table, as plain text or, with an address, as a link. `keksdose notice --write` puts it into the Markdown files and into `notice.json`.

## When visitors are asked again

The generated config carries a version. It is made from which vendors are in which of the categories a visitor is asked about. It changes when a vendor comes new into a category, leaves one or moves to another one, and then every visitor is asked again. A new cookie of a vendor that is already in that category does not change it, and neither does anything among the necessary entries. The choice itself is kept for 180 days.
