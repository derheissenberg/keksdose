# Put Keksdose into a Next.js site

For the App Router, with my own site, stefanheissenberg.de, as the worked example. At the end, nothing that needs consent happens before a visitor has made a choice.

**How this page relates to the README.** The README has nine steps in the order of time. This page has the code for them in eight sections: step 1 is section 1; steps 2 to 4 are section 2; step 5 is section 3; step 6 is sections 4 and 5; step 7 is section 7; step 8 is the release, with section 6 before or after it if the site has Tag Manager; step 9 is section 8. With a coding agent: [integrate-with-an-agent.md](integrate-with-an-agent.md).

**What was tested.** On 2026-12-21 the first version of these steps was tried on a small site made for that purpose, with Next.js 16.5.3 and React 19.3.1, in production and in development mode: the banner survives hydration (the moment React takes over the HTML the server sent) and client-side navigation, the browser console stays quiet, Tag Manager loads only after "accept", withdrawing removes `_ga`, and Keksdose's own scan confirms all consent states. What came later was tried on stefanheissenberg.de itself (Next.js 16.5.3), where all of it has been running since 2026-12-28: the dialog that locks the page (2026-12-22), the scan of a local build with `--target` (2026-12-25), the language on `<main>` (2026-12-27) and the label (2026-12-28). **What was not:** React 18 (Next.js 14 and older). It is stricter about elements it did not render itself.

Work on a branch. Sections 1 to 5 go out as one release, because a banner without the cookie table, or a table without the banner, is half a fix. Section 6, Tag Manager, can follow the release when the banner offers one category, because the banner keeps Tag Manager out of the page until a visitor agrees. With more than one category it belongs before the release: Tag Manager loads as soon as analytics or marketing is allowed, and the tags of every other category must still wait. My own site was released with one category and without the change in Tag Manager.

**A second site, 2026-12-28.** www.handfrai.com is Next.js 16.4.6 as a static export in a pnpm workspace, without Tag Manager. What differs there is marked "pnpm", "static export" and "a site that asks nobody" below, and was done as written, up to the proof on a local build; the site is not released. The whole run: [integrate-with-an-agent.md](integrate-with-an-agent.md).

## 1. Install

Two folders are involved: the Keksdose folder (the tool) and the folder of your site (where the tool is installed). Keksdose becomes a development dependency of the site, like a linter. It is installed in the site's project folder, next to its `package.json`. Nothing is installed on a server, and visitors only ever load one small script file (step 3).

The package is not on npm yet, so the site installs it from an archive. **In the Keksdose folder,** run `npm ci` once, because packing builds the tool first. Create the folder `vendor` in your site. Then make the archive:

```bash
npm pack --pack-destination /path/to/your-site/vendor
```

Then, **in the folder of your site**:

```bash
npm install --save-dev ./vendor/keksdose-<version>.tgz
```

```bash
npx playwright install chromium
```

`<version>` is the one in the name of the file. Commit the `vendor` folder with the archive, so that the daily run on GitHub can install it too. Once Keksdose is on npm, this whole step is `npm install --save-dev keksdose`.

**pnpm, in a workspace.** Put `vendor` into the folder of the app, and run in that folder:

```bash
pnpm add -D ./vendor/keksdose-<version>.tgz --filter <the app's package name>
```

`package.json` then says `"keksdose": "file:vendor/keksdose-<version>.tgz"`, and `pnpm-lock.yaml` holds the archive's checksum. An update is a new file with a new name, installed by that name. Under an old name `pnpm install --frozen-lockfile` either refuses or, when `node_modules` is still there, keeps the old content without a word: [updates.md](updates.md). `keksdose.config.json` and `.keksdose/` live in the app's folder too, and every command is `pnpm exec keksdose …` there.

**With a coding agent.** An agent can carry out sections 1 to 5 and section 7 of this guide. What stays with you, the register and Tag Manager among it, is listed in [integrate-with-an-agent.md](integrate-with-an-agent.md), with a prompt to start from.

## 2. Make the register and confirm it

Create `keksdose.config.json` in the root of the site. Put in your own address and your own container, and scan only a site that is yours. `languages` are the languages of your site; without the line the tool takes German and English. `delayMs` makes the scan wait a second before every page, so that a live site is read slowly:

```json
{
  "site": "https://www.example.com",
  "languages": ["en", "de"],
  "crawl": { "delayMs": 1000 },
  "consent": { "adapter": "none" },
  "gtm": { "containerId": "GTM-XXXXXXX" },
  "notice": { "url": { "de": "/datenschutz", "en": "/privacy" } }
}
```

All commands from here on run in the folder of your site.

```bash
npx keksdose scan
```

```bash
npx keksdose init
```

Open `.keksdose/register.json` and read every entry. `category` is `necessary`, `functional`, `analytics` or `marketing`, or `unclassified` when the cookie database does not know the name or only suggests `necessary` (`classification.suggested`). If you agree with that, write `necessary` yourself. Correct it where it is wrong. Add a `purpose` in every language of your site where one is missing; the imported cookie data has English ones only. Then set `status` from `proposed` to `confirmed`. If you write a vendor yourself, fill in `vendorName`: that is the name visitors read. An entry you cannot judge stays `unclassified`: it counts as needing consent, stays out of the banner, and every report names it. One entry before and after: [examples/demo-shop](../examples/demo-shop/README.md#confirming-an-entry).

Then switch the config to the banner, and add the sentence that only you can write. Use it if data leaves the EEA or if individual profiles are enriched with data from other sites. With Google Analytics the first is the case. The second depends on Google signals (Google's linking of visits to people who are signed in with it) and on links to advertising accounts; for stefanheissenberg.de both were off when I looked them up.

```json
"consent": {
  "adapter": "keksdose",
  "imprintUrl": { "de": "/impressum", "en": "/impress" },
  "texts": {
    "de": { "note": "Google Analytics: Google kann Daten auch außerhalb des Europäischen Wirtschaftsraums verarbeiten, zum Beispiel in den USA." },
    "en": { "note": "Google Analytics: Google may also process data outside the European Economic Area, for example in the USA." }
  }
}
```

The paths in these samples are the ones of my site; `/impress` is its English imprint, and yours may be called `/imprint`. The whole config of stefanheissenberg.de as it runs today: [keksdose.config.json](../examples/stefanheissenberg.de-today/keksdose.config.json).

The banner is a dialog in the middle of the screen, and the page behind it stays locked until a visitor has answered. Two pages are never locked, because a visitor must be able to read them first: the privacy notice (`notice.url`) and the imprint (`consent.imprintUrl`). There the banner sits at the lower edge. As long as the config does not name both pages, the banner is that bar everywhere and locks nothing; `consent-config` tells you which of the two is missing. Both take one address or one per language, as above. More pages that must stay free go into `"openPages": ["/terms/*"]`. If you would rather not lock any page, add `"layout": "bar"`.

Generate what the site needs, and commit the folder `.keksdose` (its own `.gitignore` leaves the working files out):

```bash
npx keksdose consent-config
```

```bash
npx keksdose notice --write
```

**A site that asks nobody.** (If it should still tell visitors what it stores, see `consent.inform` in [contracts.md](contracts.md).) If the scan finds nothing from another party and you confirm every entry as necessary, there is nothing to agree to. Leave `"consent": { "adapter": "none" }`, skip sections 3, 4 and 6, and do not load the consent script: a banner without a question is an interruption for nothing. Keep section 5, the table, and section 8, the daily check. `"notice": { "url": "/privacy", "credit": true }` puts "Powered by Keksdose 🍪" below the table; with `{ "url": "https://…" }` in place of `true` the name is a link. The table's rows are then in `notice.json` under `rows`, the line under `credit`. The day something on the site needs consent after all, the report says that the site has to start asking: then sections 3, 4 and 6 are due.

## 3. The layout

**Remove** from `app/layout.tsx`:

- the Tag Manager snippet, whether as `<Script>`, as `<script dangerouslySetInnerHTML>` or as `<GoogleTagManager>` from `@next/third-parties`
- the `<noscript>` with the `ns.html` frame. It loads Tag Manager without asking anyone
- any other place that loads `gtag.js` or `gtm.js`

**Add** the config and the script at the top of `<head>`, before everything that stores something:

```tsx
import type { ReactNode } from 'react';
import consentConfig from '../.keksdose/consent-config.json';

// "<" is escaped so that no text in the config can end the script element.
const configScript = `window.keksdoseConfig=${JSON.stringify(consentConfig).replace(/</g, '\\u003c')}`;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <script dangerouslySetInnerHTML={{ __html: configScript }} />
        <script src="/keksdose-consent.js" />
      </head>
      <body>{children}</body>
    </html>
  );
}
```

Keep your own `lang`: the banner speaks the language the page declares for its content, as far as `languages` names it, and a visitor can switch. On stefanheissenberg.de `<html>` says `lang="en"` and the two German legal pages say `lang="de"` on their `<main>`, so the banner is English there and German on `/datenschutz` and `/impressum`. A plain `<script>` is right here, although the linter may prefer `next/script`: the consent defaults, the banner's first message to Google's tags that nothing is allowed yet, have to be set before any other script runs.

**Copy the script** into `public/` before every build, so that an update of the package reaches the site. In `package.json`:

```json
"scripts": {
  "predev": "cp node_modules/keksdose/dist/consent/keksdose-consent.js public/keksdose-consent.js",
  "prebuild": "cp node_modules/keksdose/dist/consent/keksdose-consent.js public/keksdose-consent.js"
}
```

npm runs these two only before `npm run dev` and `npm run build`. A direct `next dev` or `next build` skips them and leaves the script missing or old. The copied file is made new every time, so it is not committed: add `public/keksdose-consent.js` to `.gitignore`, as my own site does.

**Your own scripts that store something** have to wait for the answer as well. On a site without Tag Manager this is the whole installation: the banner asks, and your code listens.

```js
function start() { /* store something functional */ }
if (window.keksdose?.getConsent().functional) start();
document.addEventListener('keksdose:consent', (event) => { if (event.detail.functional) start(); });
```

Use the category the item has in your register (`functional`, `analytics` or `marketing`). This changes how your code behaves: a counter of your own counts only visitors who agreed from then on.

**The linter.** In a fresh create-next-app project the plain `<script src>` above turns `npm run lint` red: `@next/next/no-sync-scripts` is an error there, and the copied file in `public/` adds warnings. The rule is right in general and does not fit here, because the consent defaults have to run before every other script. So switch it off for this one line, with `{/* eslint-disable-next-line @next/next/no-sync-scripts */}` above the element, and take `public/keksdose-consent.js` out of what the linter reads. That is a decision about your linter, so an agent asks you first. The rule's name was read in such a project on 2026-12-28; the line that switches it off was not tried.

**With a content security policy:** put the page's nonce on both script elements. The banner needs no `unsafe-inline`, and it hands the nonce on to Tag Manager.

## 4. The footer

Withdrawing has to be as easy as agreeing, on every page:

```tsx
<button type="button" data-keksdose-open="">Cookie-Einstellungen</button>
```

The daily scan looks for this attribute on every page. If your site opens the settings in a way of its own, with `window.keksdose.open()`, name that element in the config: `"consent": { "settingsLink": "#cookie-settings" }`.

Privacy notice and imprint belong next to it, one click from every page, in both languages:

```tsx
<a href="/impressum" lang="de">Impressum</a> <a href="/impress" lang="en">Legal notice</a>
<a href="/datenschutz" lang="de">Datenschutz</a> <a href="/privacy" lang="en">Privacy notice</a>
```

In the App Router the root layout sets one `lang` for all its pages. A German page inside an English layout needs `lang="de"` on its own `<main>`; the banner reads it there too. A second root layout in a route group (`app/(de)/layout.tsx`) is the other way, at the cost of a full load between the two groups.

## 5. The privacy page

It names every vendor that needs consent, here Google Analytics, and shows the table. The rows come from the register, so nobody types them twice:

```tsx
import notice from '../../.keksdose/notice.json';

const rows = notice.rows.de;

export function CookieTable() {
  const groups = [...new Set(rows.map((row) => row.categoryLabel))];
  return groups.map((label) => (
    <section key={label}>
      <h3>{label}</h3>
      <table>
        <thead>
          <tr><th scope="col">Name</th><th scope="col">Anbieter</th><th scope="col">Zweck</th><th scope="col">Speicherdauer</th></tr>
        </thead>
        <tbody>
          {rows.filter((row) => row.categoryLabel === label).map((row) => (
            <tr key={row.id}>
              <td><code>{row.name}</code></td>
              <td>{row.vendorName ?? 'Noch nicht geklärt'}</td>
              <td>{row.purpose}</td>
              <td>{row.lifetime}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  ));
}
```

The text about each vendor is yours. `notice --write` puts a draft next to the table, `.keksdose/privacy-draft.de.md` and so on for each language, with every fact the register holds and `OFFEN:` where you have to add one. Copy what you need into the page: the file is written anew each time, so do not write into it.

The page has to be linked from the footer. If your site has a sitemap, list it there; a site without one names its pages in `crawl.extraUrls`.

## 6. Tag Manager

Export the container (Admin, Export Container) and name the file as `gtm.export` in the config. Then the audit, which is `npx keksdose gtm audit` and also a part of every `keksdose run`, reads the real settings instead of saying "unknown".

Where to keep the file: the daily job can only read it when it is committed, for example as `.keksdose/gtm-export.json`. Look through it first; custom HTML tags sometimes hold keys. If you keep it out of the repository, the daily job says so in its report and reads the public script instead. Either way, export again after every change in Tag Manager: the audit knows nothing newer than the file.

```bash
npx keksdose gtm recipe
```

Work through `.keksdose/gtm-checklist.md`. For stefanheissenberg.de that is two tags, the Google tag and the GA4 event tag, and both need `analytics_storage`. Test in preview mode, then publish. Remember that preview mode also needs a click on "accept" before Tag Manager loads.


## 7. Look at it

Before the release, scan a local production build (`next build`, `next start`), with the same config and register as the live site:

```bash
npx keksdose run --target http://localhost:3000
```

`npx keksdose check --target http://localhost:3000` does the same and fails only for what is stored without consent. That is the command for your pull requests, see section 8.

Do not run it against the live address yet. The config already says that the site has the banner, the live site does not have it before the release, and a scan that cannot open the banner's settings ends as unhealthy.

What is found there is written as if it had been found on `site`, so it fits the register made for the live site. The counters stay as they were: they are the tool's memory of how many healthy scans in a row a registered item has been missing, and a local build says nothing about that. The same works for a preview address. The run visits the site as a new visitor, after "reject all", after "accept all", and with each category on its own. What you want to see: no `LEAK`, and after the review of the register, no findings at all. The first run always has one finding that is no fault of the site: the banner's own cookie, `keksdose_consent`, is `NEW`, because it did not exist when the register was made. Run `npx keksdose update`, confirm that entry as necessary, run `npx keksdose consent-config` and `npx keksdose notice --write` again, and then the run again.

Colours, shape and font are set through custom properties on `:root`, listed in [contracts.md](contracts.md). There is one set for both buttons, on purpose. The banner comes in the system's interface font; to give it the font of your site, name it, for example `--keksdose-font: var(--font-sans)` with the variable that `next/font` creates.

After the release, run `npx keksdose run` once against the live address.

## 8. Every day

Copy [action/keksdose.yml](../action/keksdose.yml) to `.github/workflows/`. Its first lines say what to switch on. It has two jobs: `cookies` scans the live site every day, and `before-go-live` checks a build on every pull request. For the second one, three lines have to fit your site. This is what they are for a Next.js site:

```yaml
BUILD: npm run build
START: npm start
ADDRESS: http://localhost:3000
```

For a static export, `START` is a small web server for the folder `out`, for example `python3 -m http.server 3000 --directory out`.

**pnpm, with the app in a subfolder.** Adapt the copy, not the original: `pnpm/action-setup` before `actions/setup-node` with `cache: pnpm`; `pnpm install --frozen-lockfile` for `npm ci`; `pnpm exec` for `npx`; `defaults: run: working-directory: <the app's folder>` on both jobs; and the app's folder in front of `.keksdose/state.json` in both cache steps, because their `path` counts from the repository's root. Written for www.handfrai.com on 2026-12-28; it has not run on GitHub yet.
