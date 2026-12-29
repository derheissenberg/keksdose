// Does every tag wait for the consent its vendor needs?
import path from 'node:path';
import type { Category, Finding, GtmAuditFile, GtmTag, ObservedItem, RegisterItem } from '../contract.js';
import { CONSENT_TYPES } from '../contract.js';
import { PACKAGE_ROOT, readJson } from '../files.js';
import { SEVERITY } from '../register/diff.js';
import { code, escapeText } from '../register/entries.js';
import type { Container, RawTag } from './container.js';

interface TagKind {
  type: string;
  /** For types that serve several products: the start of the tag's id (`G-`, `AW-`). */
  idPrefix?: string;
  vendor: string;
  vendorName: string;
  category: Category;
  expects: string[];
}
export interface TagKnowledge {
  tags: TagKind[];
  /** Entries of the public script that only wait for something to happen. */
  listeners: string[];
}

export const loadTagKnowledge = (): TagKnowledge => readJson<TagKnowledge>(path.join(PACKAGE_ROOT, 'knowledge/gtm-tags.json'), 'Tag knowledge');

const MEASUREMENT_ID = /^(?:G|GT|AW|DC|UA)-[A-Z0-9-]+$/i;

const kindOf = (tag: RawTag, knowledge: TagKnowledge): TagKind | undefined =>
  knowledge.tags.find((kind) => kind.type === tag.type && (!kind.idPrefix || (tag.parameters.tagId ?? '').toUpperCase().startsWith(kind.idPrefix)));

const label = (tag: GtmTag) => `The tag "${escapeText(tag.name)}" (${code(tag.type)})`;

/** The page always grants `security_storage`, so requiring it holds nothing back. */
export const waitsFor = (tag: GtmTag) => tag.has.filter((type) => type !== 'security_storage');
const list = (types: string[]) => types.map(code).join(', ');
const reference = ({ id, name, type }: GtmTag) => ({ id, name, type });

function check(tag: GtmTag): Finding | null {
  if (tag.paused) return null;
  const setting =
    tag.consentStatus === 'NOT_NEEDED' ? 'It is set to "no additional consent required"' : tag.has.length ? `It requires ${list(tag.has)}${waitsFor(tag).length ? '' : ', which is always granted'}` : tag.consentStatus === 'UNKNOWN' ? 'The public script does not show whether it requires consent' : 'It requires no consent';

  if (tag.category === 'unclassified') {
    if (waitsFor(tag).length) return null;
    return { kind: 'UNKNOWN_TAG', severity: SEVERITY.UNKNOWN_TAG, tag: reference(tag), message: `${label(tag)} is of a kind the knowledge base cannot place. ${setting}.` };
  }
  // What cannot be read is a blind spot, not a finding.
  if (tag.consentStatus === 'UNKNOWN') return null;
  if (tag.requires.every((type) => tag.has.includes(type))) return null;
  return {
    kind: 'MISMATCH',
    severity: SEVERITY.MISMATCH,
    tag: reference(tag),
    message: `${label(tag)} is filed as ${tag.category} and should require ${list(tag.requires)}. ${setting}.`,
    details: { requires: tag.requires, has: tag.has },
  };
}

export function auditContainer(container: Container, knowledge: TagKnowledge): GtmAuditFile {
  const tags = container.tags.map((raw): GtmTag => {
    const kind = kindOf(raw, knowledge);
    const category = kind?.category ?? 'unclassified';
    return {
      id: raw.id,
      name: raw.name,
      type: raw.type,
      vendor: kind?.vendor ?? null,
      category,
      requires: [...CONSENT_TYPES[category]],
      has: raw.has,
      consentStatus: raw.consentStatus,
      ...(kind ? { expects: kind.expects } : {}),
      ...(raw.paused ? { paused: true } : {}),
    };
  });
  const hidden = tags.filter((tag) => tag.consentStatus === 'UNKNOWN' && !tag.paused);
  return {
    schema: 'keksdose/gtm-audit@1',
    source: container.source,
    container: {
      publicId: container.publicId,
      measurementIds: [...new Set(container.tags.flatMap((tag) => Object.values(tag.parameters)).filter((value) => MEASUREMENT_ID.test(value)))],
      tags,
    },
    findings: tags.map(check).filter((finding) => finding !== null),
    blindSpots: [
      ...(container.source === 'export'
        ? [`Changes in Tag Manager since the export was made${container.exportedAt ? ` (${container.exportedAt})` : ''}. Export the container again after every change.`]
        : []),
      ...(hidden.length
      ? [`The consent settings of ${hidden.length} of ${tags.length} tags in ${container.publicId}. The public script does not show them. Export the container and name the file in "gtm.export".`]
      : []),
    ],
  };
}

/** Tags whose items nobody has ever seen: the scan does not reach them, or they never fire. */
export function coverageFindings(audit: GtmAuditFile, observed: ObservedItem[], register: RegisterItem[]): Finding[] {
  const seen = new Set([...observed, ...register.filter((entry) => entry.status !== 'retired')].map((item) => item.pattern));
  return audit.container.tags
    .filter((tag) => !tag.paused && tag.expects?.length && !tag.expects.some((pattern) => seen.has(pattern)))
    .map((tag) => ({
      kind: 'COVERAGE' as const,
      severity: SEVERITY.COVERAGE,
      tag: reference(tag),
      message: `${label(tag)} is known to store ${list(tag.expects!)}. No scan has seen any of it.`,
      details: { expected: tag.expects, tag: tag.name },
    }));
}
