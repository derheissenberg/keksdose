# How the daily crawl works

Keksdose opens your website in a real browser, the way a new visitor does, and writes down what ends up stored on the device. It does that once for every answer a visitor can give to the banner, because a site stores different things after "Reject all" than after "Accept all". Afterwards it compares the result with your cookie register and tells you when something changed.

On my own site the daily run takes about four minutes on GitHub. Its first run there, on 2026-12-28 against the live site, loaded 11 pages in 4 consent states and found 3 stored items: the two cookies of Google Analytics and the one that remembers the visitor's choice.

## Which pages it visits

The crawl starts with the sitemap at `/sitemap.xml`. Then it adds the home page, the privacy notice and the imprint from your config (`keksdose.config.json` in the root of your site), every page you name in `crawl.extraUrls`, and the start page of every journey (see below). While it visits these pages it collects every link that leads to a page of the same site, and it visits those too. So a page is found when the sitemap lists it, when another page links to it, or when the config names it.

| Setting | What it does |
|---|---|
| `crawl.maxPages` | The limit, 50 unless you change it. When the crawl finds more pages than that, the report says how many it left out |
| `crawl.delayMs` | A pause before every page, in milliseconds, so that a live site is read slowly. The default is 0, which is no pause. I use 1000, one page a second |
| `crawl.exclude` | Paths the crawl skips, for example `/admin` |
| `crawl.sitemap`, `crawl.follow` | Set one to `false` when the crawl should not read the sitemap or not follow links |

Files such as PDFs and images are not pages and are skipped, and a link that leads to another site is not followed there. For one run over a whole site you can change the two numbers on the command line:

```bash
npx keksdose run --max-pages 500 --delay 1000
```

## The consent states

A consent state is one answer a visitor can give. The crawl starts every state with an empty browser, so that nothing is left over from the state before.

| State | What the crawl does |
|---|---|
| `fresh` | A first visit. It clicks nothing |
| `reject-all` | It clicks "Reject all" in the banner on the home page, then visits every page |
| `accept-all` | It clicks "Accept all", then visits every page |
| `only:analytics` | It opens the settings, ticks this one category and saves, then visits every page. There is one such state for every category the banner offers |

The crawl clicks the real buttons, because I want to know what a visitor gets and not what the config promises. After the click it asks the page which choice it recorded. When the banner is missing, or the page recorded something else, the scan ends as unhealthy.

Which states there are depends on `consent.adapter` in the config:

| `consent.adapter` | The site has | States |
|---|---|---|
| `"none"` | no banner, either not yet or because it stores only necessary things and has nothing to ask | `fresh` only |
| `"keksdose"` | the Keksdose banner | all of the above. The crawl reads the offered categories from the banner's settings |
| `"selectors"` | another banner | `fresh`, `reject-all` and `accept-all`. You name the two buttons as CSS selectors in `consent.selectors.rejectAll` and `consent.selectors.acceptAll` |

**Journeys.** Some things are only stored after a click, a cart cookie for example. For those you write a journey into the config: a start page and a few steps. There are four kinds of steps:

```json
"journeys": [
  {
    "name": "newsletter",
    "url": "/",
    "steps": [
      { "click": "#open-form" },
      { "fill": "#email", "value": "test@example.com" },
      { "waitMs": 1500 },
      { "scroll": "bottom" }
    ]
  }
]
```

Journeys run once in every state. On a first visit the banner's dialog covers the page until the visitor answers, and a real visitor cannot click anything behind it. So in the state `fresh` a journey does not click either and only does its waiting steps.

## What it writes down

| What | How |
|---|---|
| Cookies | Name, domain, path, lifetime in days, and `HttpOnly`, `Secure` and `SameSite`, as the browser stored them |
| Local storage, session storage, IndexedDB, caches | The names of the keys and databases, for the page and for frames of the same site |
| Who wrote each item | The response header and its host, or the script that made the call. A small probe runs in every page before the page's own scripts to see that |
| Every host the pages contacted | With the consent states in which it was contacted, and whether it is the site itself or a third party |
| The pages | The status of each one, and where it ended when it redirected |
| The privacy notice and the imprint | Whether they answer, the text of the notice, and whether the banner locks them on a first visit |
| The consent script | Which version the Keksdose script on the start page says it is |
| Blind spots | What this scan could not see, in plain words. This list is never empty |

It never writes down a value, because the content of a cookie can identify a person and the register only needs the name. For the same reason the address of a script is kept without its query string. A name with a changing part, such as `_ga_ABC123`, is filed under its pattern `_ga_*` when the cookie database knows it that way.

A scan should not count as a visit. So requests that would count one in Google Analytics are written down as contacted and then blocked in the browser, and the daily run does not show up in your own statistics. This covers Google Analytics only. Another statistics tool will count the crawl as visits in the states that allow it.

Everything goes into one file, `.keksdose/observation.json`. The folder `.keksdose` sits next to the config, unless you name another one with `dir`.

## Healthy or not

A scan that could not see the site must never look like a clean site, because a scan that loaded nothing also finds nothing, and that would read like good news. So every scan says first whether it was healthy. It is unhealthy when:

- no page loaded, or fewer than 90 % of the planned pages (`health.minPageSuccess`)
- a choice could not be made in the banner
- a journey did not finish
- the browser crashed

A page counts as loaded only when it loaded in every consent state. An unhealthy scan ends with exit code 3 and carries no items, and nothing is concluded from it. The register is not touched. The counters are not touched either: they are the tool's memory of how many healthy scans in a row each registered item has been missing, kept in `.keksdose/state.json`.

## What is compared

`keksdose diff` compares the scan with `.keksdose/register.json` and writes the report. `keksdose run` does both, the scan and the comparison. These are the findings you will see most often:

| Finding | Means |
|---|---|
| `LEAK` | An item was stored in a state that does not allow its category, for example an analytics cookie on the first visit. Also: Tag Manager was loaded before any consent |
| `NEW` | An item was found that is not in the register |
| `UNCLASSIFIED` | Nobody knows what the item is for. It counts as needing consent until a person decides |
| `UNCONFIRMED` | The cookie data calls an item necessary, and no person has confirmed that yet. Until then it counts as needing consent |
| `CHANGED` | Something measured differs from the register: the lifetime, whether the item belongs to your site or to another one (first or third party), or which script or server writes it |
| `GONE` | A registered item was missing in several healthy scans in a row. How many is `goneAfter` in the config, and the default is three |
| `NOTICE` | The privacy notice or the banner has fallen behind the register: a vendor is not named, a legal page is missing or locked, a sentence such as "There are no cookies" is no longer true, a site that only informed has to start asking (and which pages load the consent script too late or have no link to the settings), the cookie table or the banner's config is outdated, a text is missing in one of the site's languages, or the site runs a consent script of another version than the tool |

When you name your Tag Manager container, its audit can add `MISMATCH`, `UNKNOWN_TAG` and `COVERAGE`. The exact rules for every finding are in [contracts.md](contracts.md).

## What the daily run does with a finding

The workflow in [action/keksdose.yml](../action/keksdose.yml) runs on GitHub, in your site's own repository, every day at 04:17 UTC.

1. It runs `npx keksdose run` against the live site.
2. When the report has no finding (exit code 0), the job ends green and says nothing.
3. When the report has a finding (exit code 1), it opens a pull request. Any finding does that, not only a new one: a leak that nobody has fixed is a finding every day.
4. When the scan was unhealthy (exit code 3), the job fails and GitHub sends its usual mail. Nothing is changed.

**What is in the pull request.** Its title is "Cookies: the daily scan found something" and its text starts with four short sections: what is new and from whom, what the pull request changes, what you decide, and what is left to do on the site. The report in detail follows. What is new is measured against what you have merged, so it stays in the text as long as the pull request is open. Its commit holds what `keksdose update` proposes for the register, and the cookie table, the banner's config and the draft for the privacy notice written again from it. The draft, `.keksdose/privacy-draft.<language>.md`, has a section for every vendor, so the change of the file shows what is new. A person adds what is marked as open and takes the text over into the privacy page. The tool does not touch that page. A finding that changes no file, a leak for example, still gets a pull request with an empty commit, so that somebody sees it. For a day on which a new cookie appeared on the test shop, the text is in [examples/demo-shop/pull-request/body.md](../examples/demo-shop/pull-request/body.md).

**As long as a finding stays.** While the pull request is open, every daily run adds to it and writes its text again from the newest scan, so there is never a second one. When you merge or close it and the finding is still there, the next run opens a new one. Merging the proposal alone does not end it: on the test shop the new cookie was still a `LEAK` and `UNCLASSIFIED` the day after, because nobody had given it a category and the shop still stored it before any choice. It gets quiet again when the report is empty.

What `update` proposes is limited on purpose. A new item becomes an entry with the status `proposed`. An item that has been gone for `goneAfter` healthy scans, three by default, becomes `retire-proposed`. A measured change, a new lifetime for example, is taken over so that the same finding does not come back every day. It never deletes an entry, never changes a category and never sets `confirmed`.

The run never merges, and it changes nothing in Tag Manager. You read the pull request, confirm or correct the entries and merge.

The banner's config carries a version, made from which vendors are in which of the categories a visitor is asked about. When a merged change brings a vendor into a category, takes one out or moves one, the version changes and every visitor is asked again. A new cookie of a vendor that is already in that category does not ask again.

I have not seen this path on GitHub yet. The steps of the workflow were tried with a stand-in for GitHub's command line, and on my site the daily run has had no finding so far, so the first real pull request is still to come.

## Before a change goes live

The same file, [action/keksdose.yml](../action/keksdose.yml), has a second job for the site's own pull requests. It builds the site, starts it on GitHub's machine and runs `npx keksdose check` on it: the same scan with the same register, on a build nobody has visited yet.

It fails when the build stores something without the consent it needs, when the site does not start, and when the scan could not see it. A new cookie that waits for its consent, an open question or an outdated table does not fail it. All of that stands in the job's summary. The job may only read the repository, and it opens nothing.

What it cannot see: a tag you publish in Tag Manager, because that goes live without a pull request, and everything a local build leaves out. If your site loads its analytics only with a setting from the host (an environment variable, for example), the build on GitHub needs that setting too, or the check looks at a site without analytics and passes.

The check also runs on the daily run's own pull request, once somebody has approved its workflows ([next section](#the-sites-checks-on-the-daily-pull-request)). As long as the site still has the leak that this pull request reports, the check fails there too. Put the repair on the same branch.

A failed check stops nobody from merging, unless you make it a required check in the settings of the repository. That decision is yours.

## The site's checks on the daily pull request

**They do not start by themselves.** The daily run opens its pull request with `GITHUB_TOKEN`, the key GitHub gives every workflow for the length of one job. GitHub creates the runs of your other checks for such a pull request, and holds them until a person with write access clicks "Approve workflows to run" at the bottom of the pull request. The same happens again each time the daily run pushes to it. This is GitHub's rule, so that workflows do not start each other without end: [GITHUB_TOKEN](https://docs.github.com/en/actions/concepts/security/github_token), read on 2026-12-31. I have not seen it on a pull request of Keksdose yet.

**I recommend to leave it like that.** It costs a click on a pull request that a person reads anyway, needs no secret, and nothing a workflow has written runs before somebody has looked at it. The text of the pull request reminds you. If you make a check required, GitHub does not let you merge before the click.

**If the checks have to start by themselves,** use a GitHub App of your own. This is a proposal that I have not tried, and it is yours to set up:

1. Create a GitHub App for your account, without a webhook, with two repository permissions: Contents and Pull requests, both "Read and write". Install it on the site's repository only.
2. Store its client ID as the repository variable `APP_CLIENT_ID` and its private key as the secret `APP_PRIVATE_KEY`.
3. In the job `cookies` of your copy of the workflow, give the checkout `persist-credentials: false`, and put this step in front of "Propose the changes":

   ```yaml
         - uses: actions/create-github-app-token@v3
           id: app
           if: steps.run.outputs.code == '1'
           with:
             client-id: ${{ vars.APP_CLIENT_ID }}
             private-key: ${{ secrets.APP_PRIVATE_KEY }}
             permission-contents: write
             permission-pull-requests: write
   ```

4. In "Propose the changes", add `env: { GH_TOKEN: "${{ steps.app.outputs.token }}" }`, and `gh auth setup-git` as the first line of its script, so that `git` uses the same key. The job itself then needs `contents: read` only.

The price: the private key is a secret that does not expire, and whoever has it can write to the repository. Protect `main`, so that the App cannot push there either. A personal access token would work too. I advise against it: it acts as you, and often reaches further than one repository. `pull_request_target` is no way around this: it runs with the rights of the main branch and does not test the change.

## What the crawl does not see

Every report ends with what the crawl could not see. These are always on that list:

- pages behind a login
- storage inside frames of other sites (their cookies are listed)
- anything that only happens after a click that no journey makes
- anything a page stores later than a few seconds after it has loaded
- other browsers, devices and countries. The crawl is one headless Chromium on one machine

The same list names what was written during the scan and was gone again when the page was read. Some libraries test the storage with a random name on every page. So names that differ only in a long number, ten digits or more, such as a time stamp, stand there as one line with their number, and not as a new name every day. A short number stays as it is, because it can be a version or an id that means something.

When a page does not let the scan list one kind of storage, its databases or its caches for example, that is a line in the same list too. The scan does not take it for empty.
