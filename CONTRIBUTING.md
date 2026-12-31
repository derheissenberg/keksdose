# Contributing

Thank you for looking into it. I built Keksdose for my own sites, so some things are the way they are because my sites needed them. If your site needs something else, an issue that describes the site is the best start.

## Run it

```bash
npm ci
```

```bash
npx playwright install chromium firefox webkit
```

```bash
npm run check
```

One acceptance file at a time: `npm run build && npx vitest run -c vitest.accept.config.ts test/acceptance/02-scan.accept.test.ts`.

## The tests define done

- The acceptance tests in `test/acceptance` use the tool only from the outside: the command line, the files it writes and the consent script in a real browser. They run against the test site in `fixtures/site`.
- When a test is wrong, correct it and say why in the pull request. A test is never weakened, skipped or deleted to get a green run.
- `fixtures/site/server.mjs` and `fixtures/site/expected.json` change together or not at all.
- Write unit tests next to the code you write (`src/**/*.test.ts`).
- When a contract changes, change `src/contract.ts`, `docs/contracts.md` and the test together, and say in the pull request what you decided and why.

## Every change has its own version

A pull request that changes the package (`src` without its tests, `knowledge`, `README.md`, `LICENSE`, the build or a dependency) raises the version and adds a heading for it to `CHANGELOG.md`:

```bash
npm version <new version> --no-git-tag-version
```

CI refuses the pull request otherwise. To see it before, commit and run `node scripts/check-version.mjs origin/main`. A raised version is not a release: nothing is tagged or published by it. The reason is in [docs/updates.md](docs/updates.md).

## What the tool must never do

A pull request that breaks one of these will not be merged, whatever else it does:

- Call a scan healthy when the pages did not load. Empty is not healthy.
- Drop an item it cannot classify. Unknown is shown and treated as needing consent.
- File an item as `necessary` or confirm it by itself. The tool notes the suggestion, and a person writes the category.
- Say that a site is lawful, or use the words "compliant" or "konform", anywhere in its output.
- Delete a register entry.
- Write down the value of a cookie or a storage key.

## Words

Code and documents are in English. The banner's and the table's texts exist in German and English (`src/consent/texts.ts`, `src/notice/texts.ts`), every other language is a file in the site's repository, and the German is written as German, not translated word for word. Everything a user reads is in plain words: what was observed and what to do next.

## Dependencies

There are two at run time, Playwright and tldts. A new one needs a good reason, and the pull request names it and its licence.
