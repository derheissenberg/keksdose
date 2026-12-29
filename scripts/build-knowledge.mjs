#!/usr/bin/env node
// Imports the Open Cookie Database at a pinned commit and writes
//   knowledge/open-cookie-database.json   the entries, in the tool's own format
//   knowledge/source.json                 which commit, how many entries, when
//   knowledge/NOTICE                      licence notice and what was changed
//
// Run it by hand when the pinned commit moves: `npm run knowledge`. The results are
// committed, so the tool itself never needs the network for a lookup.
//
//   node scripts/build-knowledge.mjs [path/to/a/local/copy.csv]
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const COMMIT = 'f4c74cb948703ec7392f541c75812b6ed97a3512';
const REPOSITORY = 'https://github.com/jkwakman/Open-Cookie-Database';
const RAW = `https://raw.githubusercontent.com/jkwakman/Open-Cookie-Database/${COMMIT}/open-cookie-database.csv`;
const out = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../knowledge');

/** The source's labels and ours. Its "Functional" means strictly necessary. */
const CATEGORY = {
  Analytics: 'analytics',
  Marketing: 'marketing',
  Personalization: 'functional',
  Functional: 'necessary',
  Security: 'necessary',
  Necessary: 'necessary',
};

/** RFC 4180: quoted fields, doubled quotes, line breaks inside quotes. */
function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') field += c;
      else if (text[i + 1] === '"') (field += '"'), i++;
      else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === ',') row.push(field), (field = '');
    else if (c === '\n') row.push(field), rows.push(row), (row = []), (field = '');
    else if (c !== '\r') field += c;
  }
  if (field || row.length) row.push(field), rows.push(row);
  return rows;
}

const slug = (name) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
/** "facebook.com (3rd party)" -> "facebook.com". Anything that is not one host name is left out. */
const host = (value) => /^\.?((?:[a-z0-9-]+\.)+[a-z]{2,})(?:\s*\(.*\))?$/i.exec(value.trim())?.[1]?.toLowerCase();

const local = process.argv[2];
let csv;
if (local) csv = readFileSync(local, 'utf8');
else {
  const response = await fetch(RAW);
  if (!response.ok) throw new Error(`${RAW} answered ${response.status}`);
  csv = await response.text();
}

const [header, ...rows] = parseCsv(csv.replace(/^\uFEFF/, ''));
const column = (name) => {
  const index = header.indexOf(name);
  if (index < 0) throw new Error(`The source has no column "${name}". Its format has changed.`);
  return index;
};
const at = {
  platform: column('Platform'),
  category: column('Category'),
  name: column('Cookie / Data Key name'),
  domain: column('Domain'),
  description: column('Description'),
  retention: column('Retention period'),
  wildcard: column('Wildcard match'),
};

let shortened = 0;
const entries = rows.map((row, index) => {
  const label = row[at.category].trim();
  const category = CATEGORY[label];
  if (!category) throw new Error(`Row ${index + 2}: unknown category "${label}"`);
  let name = row[at.name].trim();
  let prefix = row[at.wildcard].trim() === '1';
  // A few names carry their wildcard in the name instead of in the column.
  if (/(\*|%[A-Z]+%)$/.test(name)) {
    name = name.replace(/(\*|%[A-Z]+%)$/, '');
    prefix = true;
  }
  // A wildcard of two or three characters ("_s", "tp", "cap") would match names that have
  // nothing to do with the vendor. It counts as an exact name only.
  if (prefix && name.length < (/[_\-./:]$/.test(name) ? 3 : 4)) {
    prefix = false;
    shortened++;
  }
  const vendorName = row[at.platform].trim();
  const domain = host(row[at.domain]);
  // The tool never says that anything is lawful, so the imported texts must not say it either.
  const purpose = row[at.description].replace(/\b(compliant|konform)\b/gi, '').replace(/\s+/g, ' ').trim();
  const retention = row[at.retention].trim();
  return {
    name,
    match: prefix ? 'prefix' : 'exact',
    vendor: slug(vendorName),
    vendorName,
    category,
    ...(label.toLowerCase() !== category ? { original: label } : {}),
    ...(domain ? { domain } : {}),
    ...(purpose ? { purpose: { en: purpose } } : {}),
    ...(retention ? { retention } : {}),
  };
});

const file = {
  schema: 'keksdose/knowledge@1',
  source: { name: 'open-cookie-database', license: 'Apache-2.0', url: REPOSITORY, commit: COMMIT },
};
mkdirSync(out, { recursive: true });
// One entry per line: a new import then shows up as a readable diff.
const head = JSON.stringify(file, null, 2).slice(0, -2);
writeFileSync(path.join(out, 'open-cookie-database.json'), `${head},\n  "entries": [\n${entries.map((e) => `    ${JSON.stringify(e)}`).join(',\n')}\n  ]\n}\n`);
writeFileSync(
  path.join(out, 'source.json'),
  `${JSON.stringify({ name: 'Open Cookie Database', url: REPOSITORY, license: 'Apache-2.0', commit: COMMIT, entries: entries.length, wildcards: entries.filter((e) => e.match === 'prefix').length, fetchedAt: new Date().toISOString().slice(0, 10) }, null, 2)}\n`,
);
writeFileSync(
  path.join(out, 'NOTICE'),
  `knowledge/open-cookie-database.json is derived from the Open Cookie Database.

  Source:  ${REPOSITORY}
  Commit:  ${COMMIT}
  Licence: Apache License, Version 2.0, https://www.apache.org/licenses/LICENSE-2.0

It is not covered by the MIT licence of this repository.

What was changed:

- Converted from CSV to JSON. Only the name, platform, category, domain, description,
  retention period and wildcard columns are kept.
- The category was mapped: Analytics to "analytics", Marketing to "marketing",
  Personalization to "functional", and Functional, Security and Necessary to "necessary".
  The source's own label is kept in "original" where it differs.
- A vendor id was derived from the platform name.
- Names that end in "*" or in a placeholder were turned into wildcards.
- ${shortened} wildcards of three characters or fewer count as exact names only, because
  they would match names that have nothing to do with the vendor.
- White space around names and inside descriptions was cleaned up.
- The word "compliant" was taken out of descriptions, because this tool never uses it.
`,
);
console.log(`knowledge: ${entries.length} entries, ${entries.filter((e) => e.match === 'prefix').length} wildcards, ${shortened} too short to be one`);
