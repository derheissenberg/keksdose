---
name: cookie-notice
description: Draft the changes a privacy notice needs after the cookie register changed - German purposes, a section per vendor, the cookie table. Use for NOTICE findings. Drafts, a person publishes.
---

# Bring the privacy notice up to date

Status: written on 2026-12-21, not yet run by a model.

## Input

`.keksdose/register.json`, the `NOTICE` findings, the current text of the privacy page in the site's repository.

## Steps

1. For every entry without a German `purpose`: write one. One sentence, in plain words, about what the item does for whom. "Zählt Besuche und erkennt einen Browser wieder", not "Dient der Optimierung des Nutzererlebnisses". Write German, do not translate word for word.
2. Run `npx keksdose notice --write`, and `npx keksdose consent-config` if the site has the banner.
3. For every vendor that the page does not name: start from its section in `.keksdose/privacy-draft.<language>.md`, which the tool wrote from the register, and draft these points, and leave open what you cannot know.
   - who the vendor is (name, address, from the vendor's own page)
   - what is stored and read, and for what
   - the legal basis as the operator states it for the other vendors. Ask if there is none to follow
   - how long, from the table
   - whether data leaves the EEA, and on what ground. **Never fill this in from memory.** Quote the vendor's document with its date, or ask
   - how to withdraw: the link in the footer
4. Follow the tone and the form of address of the existing page.

## Output

A draft in the pull request, with every open point marked `OFFEN:`. The person who publishes it fills those in.

## Never

- Write that the site, the notice or the banner is lawful.
- Publish, or change the imprint.
- Invent an address, a legal basis, a transfer mechanism or a storage period.

## When it goes wrong

| What happens | What to do |
|---|---|
| There is no privacy page | Say so first. A table without a page helps nobody |
| The page and the register name different vendors | List both directions: named but not found, found but not named |
| An entry is `unclassified` | It stays in the table under its own heading. Do not write a purpose for it |
