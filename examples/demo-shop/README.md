# The demo shop, first run

A made-up shop that stores things without asking. It is the test site of this repository (`fixtures/site`), so you can repeat this on your machine. Everything here came out of the tool on 2026-12-31, except the two configs and the confirmed entry further down, which I wrote by hand.

In the repository's root, in one terminal, start the shop on port 4840, the port the config in this folder names. It keeps running:

```bash
npm ci && npm run build && npx playwright install chromium && KEKSDOSE_FIXTURE_PORT=4840 npm run fixture
```

In a second terminal, in this folder:

```bash
node ../../dist/cli.js scan
```

```bash
node ../../dist/cli.js init --force
```

```bash
node ../../dist/cli.js diff
```

`init --force` is needed because the register is already here. `diff` ends with exit code 1. That is the expected result: 1 means that the report has findings, and this one has 25. The report is then in `.keksdose/report.md`.

Stop the shop with Ctrl and C in the first terminal.

The run changes this folder: `init` writes the dates of your scan into `.keksdose/register.json` and adds a `.keksdose/.gitignore`, and the scan and the comparison leave their working files next to them (`observation.json`, `findings.json`, `report.md`, `state.json`). `git restore .` in this folder brings the register back, and the new files can be deleted.

| File | Is |
|---|---|
| [keksdose.config.json](keksdose.config.json) | The config. No banner yet, so only the first visit is scanned |
| [first-report.md](first-report.md) | The first report: 12 items stored before any choice, 9 of them unknown to the cookie database, and a privacy page that does not name two vendors |
| [.keksdose/register.json](.keksdose/register.json) | The register the tool proposes. Every entry waits for a person |
| [.keksdose/notice.en.md](.keksdose/notice.en.md) | The cookie table made from that register. The unknown items are listed under their own heading |
| [pull-request/body.md](pull-request/body.md) | The text of a daily pull request, see below |

## Confirming an entry

The tool proposes, and a person confirms. This is the entry for the cookie `fx_lang` as `init` wrote it. The cookie database does not know the name, so it has no category. Only the fields a person changes are shown:

```json
{
  "id": "cookie:fx_lang@leaky.localhost",
  "vendor": null,
  "vendorName": null,
  "category": "unclassified",
  "consent": [],
  "purpose": {},
  "status": "proposed"
}
```

And this is the same entry after somebody who knows the shop has looked at it:

```json
{
  "id": "cookie:fx_lang@leaky.localhost",
  "vendor": "fixture-shop",
  "vendorName": "Fixture Shop",
  "category": "functional",
  "consent": [
    "functionality_storage",
    "personalization_storage"
  ],
  "purpose": {
    "en": "Remembers the language.",
    "de": "Merkt sich die gewählte Sprache."
  },
  "status": "confirmed"
}
```

`category` is one of `necessary`, `functional`, `analytics` and `marketing`. `consent` lists Google's consent types for that category and is written out for people who read the file; the tool itself goes by `category`. `status` is `proposed` or `confirmed`, and later `retire-proposed` and `retired` for an item that has disappeared. An entry you cannot judge stays `unclassified` and `proposed`.

## What a daily pull request looks like

[pull-request/body.md](pull-request/body.md) is the text of the pull request the daily check opens, under the title "Cookies: the daily scan found something". The first four sections say what is new, what the pull request changes, what a person decides and what is left to do on the site. The report in detail follows.

It comes from the same test site with the banner installed (`gated.localhost`), made on 2026-12-31 with [pull-request/keksdose.config.json](pull-request/keksdose.config.json). Every one of its 12 entries was confirmed first, and the next run had one finding left: the cookie data has no German text for the purpose of `_gcl_au`, and nobody had written one. Then the shop started to store one more cookie, `fx_new`, on the first visit. The next run found a `LEAK`, an `UNCLASSIFIED` and a `NEW` on top. The steps of the workflow turned that into the file: the `NEW` is gone from the report, because the pull request has added the entry.

The day after, with the proposed entry merged as it was, the `LEAK` and the `UNCLASSIFIED` are still there. A finding stays until somebody decides what the cookie is and the shop holds it back.
