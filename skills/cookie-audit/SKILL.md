---
name: cookie-audit
description: Run Keksdose on a site that has a keksdose.config.json and explain the result. Use when somebody asks what a site stores, whether the consent banner works, or what the daily cookie report means. Reads only.
---

# Cookie audit

Status: written on 2026-12-21, not yet run by a model.

## Input

- A repository with `keksdose.config.json`.
- Optional: a container export for Tag Manager.

## Steps

1. Run `npx keksdose run`. If there is no register yet, run `npx keksdose scan` and `npx keksdose init` first, then `npx keksdose diff`.
2. Look at the exit code before anything else.
   - `3`: the scan was unhealthy. Report the reasons from `.keksdose/findings.json` and stop. Do not say anything about what the site stores.
   - `2`: a precondition is missing. Report the message.
   - `0` or `1`: go on.
3. Read `.keksdose/report.md` and `.keksdose/findings.json`.
4. Explain in this order: items stored without consent, tags without a consent requirement, unknown items, everything else. For each: what was observed, where, who wrote it, what to change.
5. Name the blind spots that matter for this site. A site with a login, a shop or a video needs a scripted journey; say so when there is none.

## Output

A short text: health in one sentence, then the findings with their next step, then what was not seen. Item names as code.

## Never

- Say or imply that a site is lawful. Not even "looks good".
- Call a site clean after an unhealthy scan, or when only `fresh` was scanned.
- Change a file.

## When it goes wrong

| What happens | What to do |
|---|---|
| Pages answer 403 or 503 | The site may block headless browsers. Report it; do not disguise the browser |
| "The choice could not be made" | The banner is missing on that page, or its attributes changed. This is a finding about the site, say so |
| A journey does not finish | A selector changed. Name the journey and the step |
| Hundreds of `NEW` items with random names | Somebody writes changing names. Suggest one entry with `match: "prefix"` |
