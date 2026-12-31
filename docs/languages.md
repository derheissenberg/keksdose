# Languages

The banner and the cookie table speak German and English out of the box. Any other language is one file in your site's repository. The tool translates nothing by itself.

## Add a language

1. Name it in `keksdose.config.json`. The first one is the site's main language:

   ```json
   "languages": ["de", "en", "fr"]
   ```

2. Write the file to fill in:

   ```bash
   npx keksdose language fr
   ```

   It is `.keksdose/language.fr.json`, and it holds every text of the banner, the table and the draft for the privacy notice. `en` is the original, `text` is yours:

   ```json
   "banner.reject": { "en": "Reject all", "text": "" }
   ```

   Keep `{n}`, `{value}`, `{category}` and `{open}` where the original has them: a number or a lifetime is put in there. Lifetimes such as "2 years" are not in the file, because Node knows them in every language, plurals included.

3. Write the purpose of every entry in the register in that language, under `purpose`, next to the other ones.
4. Run `npx keksdose consent-config` and `npx keksdose notice --write`, and publish both.

Commit the file. When a new version of the tool has a new text, the report names it. The same command then adds it to your file and keeps what you have written.

## What happens when something is missing

| Missing | The visitor sees | The report says |
|---|---|---|
| A text in the language file | Neither the banner nor the table is written in this language. The banner offers the languages that are complete | The number of texts and the first keys |
| The purpose of an entry | "Not translated yet", in the words of the visitor's language | The language, and every entry it is missing for |
| A lifetime that the vendor states in a sentence, with nothing measured in its place | The same | The same. A lifetime such as `"13 months"` in `lifetime.declared` is translated by the tool |
| The privacy notice, the imprint or your own sentence for the banner, when only another language has one | The link to the page in another language, or no sentence | The key in the config |

All of these are one finding per language: `NOTICE` with the reason `translation-missing`. None of them stops the go-live check, which only looks at what is stored without consent.

One thing exists in German and English only: the check for sentences on the privacy page that are no longer true. For a page in another language the report says that nobody looked.

A purpose is never filled up from another language. The Open Cookie Database has English purposes only, so on a site in another language this finding is the normal start: it is the list of sentences that somebody has to write.
