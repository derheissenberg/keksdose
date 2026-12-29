// What the tool knows about cookies and storage keys before it has seen a site.
import path from 'node:path';
import type { Category, KnowledgeEntry, KnowledgeFile, KnowledgeMatch, StorageKind } from '../contract.js';
import { isWithin } from '../domains.js';
import { UsageError } from '../errors.js';
import { PACKAGE_ROOT, readJson } from '../files.js';

export interface Hit {
  entry: KnowledgeEntry;
  /** Name of the knowledge file. */
  source: string;
  alternatives: KnowledgeEntry[];
}

export interface LookupContext {
  kind?: StorageKind;
  /** Where the item was seen. Decides between vendors that claim the same name. */
  domain?: string;
}

/** The most cautious reading first: when two vendors claim a name, the one that needs consent wins. */
const CAUTION: Category[] = ['marketing', 'analytics', 'functional', 'unclassified', 'necessary'];

class Source {
  readonly name: string;
  private readonly exact = new Map<string, KnowledgeEntry[]>();
  /** Longest prefix first. */
  private readonly prefixes: KnowledgeEntry[];

  constructor(file: KnowledgeFile) {
    this.name = file.source.name;
    for (const entry of file.entries) {
      if (entry.match !== 'exact') continue;
      const same = this.exact.get(entry.name);
      if (same) same.push(entry);
      else this.exact.set(entry.name, [entry]);
    }
    this.prefixes = file.entries.filter((entry) => entry.match === 'prefix' && entry.name).sort((a, b) => b.name.length - a.name.length);
  }

  find(name: string, context: LookupContext): Hit | null {
    const fits = (entry: KnowledgeEntry) => !entry.kind || !context.kind || entry.kind === context.kind;
    const exact = (this.exact.get(name) ?? []).filter(fits);
    if (exact.length) return this.choose(exact, context);
    const prefixes = this.prefixes.filter((entry) => name.startsWith(entry.name) && fits(entry));
    const longest = prefixes[0]?.name.length;
    return longest ? this.choose(prefixes.filter((entry) => entry.name.length === longest), context) : null;
  }

  /** One rule for every conflict: listed for this domain, then the most cautious category, then the alphabet. */
  private choose(claims: KnowledgeEntry[], { domain }: LookupContext): Hit {
    const here = (entry: KnowledgeEntry) => (domain && entry.domain && isWithin(domain, entry.domain) ? 0 : 1);
    const [entry, ...rest] = [...claims].sort(
      (a, b) => here(a) - here(b) || CAUTION.indexOf(a.category) - CAUTION.indexOf(b.category) || a.vendor.localeCompare(b.vendor),
    );
    return { entry: entry!, source: this.name, alternatives: rest.filter((other) => other.vendor !== entry!.vendor) };
  }
}

export class Knowledge {
  private readonly sources: Source[];

  /** Files are searched in the given order; the first one that knows the name answers. */
  constructor(files: KnowledgeFile[]) {
    this.sources = files.map((file) => new Source(file));
  }

  find(name: string, context: LookupContext = {}): Hit | null {
    for (const source of this.sources) {
      const hit = source.find(name, context);
      if (hit) return hit;
    }
    return null;
  }

  lookup(name: string, context: LookupContext = {}): KnowledgeMatch {
    const hit = this.find(name, context);
    if (!hit) return { name, match: 'none', pattern: name, category: 'unclassified', vendor: null, vendorName: null, needsHuman: true, source: 'none' };
    const { entry, source, alternatives } = hit;
    return {
      name,
      match: entry.match,
      pattern: patternOf(name, entry),
      category: entry.category,
      vendor: entry.vendor || null,
      vendorName: entry.vendorName || null,
      ...(entry.original ? { original: entry.original } : {}),
      needsHuman: entry.category === 'necessary' || entry.category === 'unclassified',
      source,
      ...(alternatives.length ? { alternatives: alternatives.map((a) => ({ vendor: a.vendor || null, vendorName: a.vendorName || null, category: a.category })) } : {}),
    };
  }
}

export const patternOf = (name: string, entry: KnowledgeEntry | undefined): string => (entry?.match === 'prefix' ? `${entry.name}*` : name);

export function readKnowledgeFile(file: string): KnowledgeFile {
  const content = readJson<KnowledgeFile>(file, 'Knowledge file');
  if (content.schema !== 'keksdose/knowledge@1' || !Array.isArray(content.entries) || !content.source?.name) {
    throw new UsageError(`${file} is not a knowledge file. It needs "schema": "keksdose/knowledge@1", a "source" with a "name", and "entries".`);
  }
  content.entries.forEach((entry, index) => {
    if (typeof entry.name !== 'string' || !['exact', 'prefix'].includes(entry.match) || !CAUTION.includes(entry.category)) {
      throw new UsageError(`${file}: entry ${index + 1} needs a "name", a "match" ("exact" or "prefix") and a known "category".`);
    }
  });
  return content;
}

const builtIn = (name: string) => path.join(PACKAGE_ROOT, 'knowledge', name);

/** The site's own files first, then the built-in ones. */
export function loadKnowledge(extraFiles: string[] = []): Knowledge {
  return new Knowledge([...extraFiles, builtIn('keksdose.json'), builtIn('open-cookie-database.json')].map(readKnowledgeFile));
}
