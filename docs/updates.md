# Versions and updates

How a site gets a new Keksdose, and why every change here has its own version.

## The rule in this repository

**Every change to the package has its own version.** The package is what `npm pack` puts into the archive: the built tool and consent script, the cookie data in `knowledge/`, `README.md`, `LICENSE` and `package.json`. Tests, the other documents and the workflows are not in it and need no version.

`node scripts/check-version.mjs <commit>` compares with an earlier commit. CI runs it on every pull request and on every push to `main`, and it fails when the package changed and the version in `package.json` did not go up, when `package-lock.json` says another version, or when `CHANGELOG.md` has no heading for it. Two pull requests can choose the same number, and Git then merges the second one without a conflict. That is why it also runs on `main`.

It cannot see an archive that somebody packs from a branch or from files that are not committed. So pack from `main` only.

## Why: the same file name with new content

On 2026-12-30 an old consent script went live on a site, because a new archive had been packed under the name of the old one. This is what the package managers do with that, tried on 2026-12-31 with a tiny package of two lines, npm 10.9.9 and pnpm 10.34.10. The archive `mini-0.1.0.tgz` was replaced by another one of the same name, and nothing else was changed:

| Command | Situation | Result |
|---|---|---|
| `npm install` | `node_modules` is there | **the old content, exit code 0** |
| `npm ci` | npm's own cache is there | **the old content, exit code 0** |
| `npm ci` | empty cache | stops with `EINTEGRITY` |
| `pnpm install --frozen-lockfile` | `node_modules` is there | **the old content, exit code 0** |
| `pnpm install --frozen-lockfile` | no `node_modules` | stops with `ERR_PNPM_TARBALL_INTEGRITY` |
| `pnpm install` | `node_modules` is there | the new content |

The three bold lines are the dangerous ones: nothing fails, and the old script is deployed. A host that keeps a cache between two builds is in that situation. With a new version the file has a new name, the lockfile changes with it, and there is nothing to mix up.

## The second net: the script says its version

`window.keksdose.version` in the page is the version of the package the script came from. `scan` reads it on the start page, and when it is not the version of the installed tool, the daily report has the finding `NOTICE` with the reason `script-outdated`. A script older than 0.2.0 does not say its version and is reported as well. This does not notice two different builds of the same version. Only the rule above prevents those.

## Update a site today

The package is not on npm yet, so an update is a new file:

1. In a clone of this repository, on `main`: `git pull`, `npm ci`, then `npm pack --pack-destination <your site>/vendor`. The new archive has a new name.
2. In your site, install the new file by its name. This also changes `package.json` and the lockfile:

   ```bash
   npm install --save-dev ./vendor/keksdose-<version>.tgz
   ```

   With pnpm it is `pnpm add -D ./vendor/keksdose-<version>.tgz --filter <the app's package name>`.
3. Delete the old archive from `vendor`, so that nobody installs it again.
4. Read [CHANGELOG.md](../CHANGELOG.md), check a local build with `npx keksdose run --target http://localhost:3000`, and release.

## Proposal: npm, and a pull request for every update

**This is a proposal. Nothing of it is switched on, and nothing is published.** It needs decisions and settings that only the owner of this repository can make.

1. **Keksdose goes to npm.** The steps stand at the top of `.github/workflows-off/publish.yml`: the first version by hand, then a release for every tag, without a stored npm token. npm does not take a second archive for a version it already has, so the mistake above cannot happen there.
2. **Each site lets a bot propose the update.** Dependabot is part of GitHub and reads one file in the site's repository, `.github/dependabot.yml`:

   ```yaml
   version: 2
   updates:
     - package-ecosystem: npm
       directory: / # the folder with the site's package.json and lockfile
       schedule:
         interval: daily
       allow:
         - dependency-name: keksdose
   ```

   It then opens a pull request for each new version. The site's own checks run on it, and a person merges. Nothing updates itself.

| Way | For | Against |
|---|---|---|
| **npm and Dependabot (recommended)** | One line in `package.json`, a reviewable pull request per update, no archive in the site's repository | Needs an npm account and a first release by hand |
| npm and Renovate | The same, with more settings | One more app with access to the site's repository |
| An archive attached to each GitHub release | No npm account | Not tried here, and it is open whether a bot proposes such updates |
| The archive in `vendor`, as today | Works now, needs nobody | Every update of every site is work by hand, security fixes included |

The Dependabot file was written after [GitHub's reference](https://docs.github.com/en/code-security/reference/supply-chain-security/dependabot-options-reference) and has not run, because there is no package on npm to update.
