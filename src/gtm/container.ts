// Reads a Tag Manager container from an export, or as far as possible from the public script.
import type { ConsentType, GtmAuditFile, GtmTag } from '../contract.js';
import { CONSENT_TYPES } from '../contract.js';
import { UsageError, messageOf } from '../errors.js';
import { readJson } from '../files.js';

export interface RawTag {
  id: string;
  name: string;
  type: string;
  /** Text parameters, with constant variables filled in. */
  parameters: Record<string, string>;
  consentStatus: GtmTag['consentStatus'];
  has: ConsentType[];
  paused: boolean;
}

export interface Container {
  source: GtmAuditFile['source'];
  publicId: string | null;
  /** When the export was made, as the file says it. */
  exportedAt: string | null;
  accountId: string;
  containerId: string;
  tags: RawTag[];
}

/** The container could not be read. Says nothing about the container itself. */
export class ContainerUnavailable extends Error {}

const KNOWN_TYPES = new Set<string>(Object.values(CONSENT_TYPES).flat());
const isConsentType = (value: unknown): value is ConsentType => typeof value === 'string' && KNOWN_TYPES.has(value);

// ---------------------------------------------------------------- export file

interface ExportParameter {
  type?: string;
  key?: string;
  value?: string;
  list?: ExportParameter[];
}
interface ExportTag {
  tagId?: string;
  name?: string;
  type?: string;
  parameter?: ExportParameter[];
  paused?: boolean;
  consentSettings?: { consentStatus?: string; consentType?: ExportParameter };
}
interface ExportFile {
  exportFormatVersion?: number;
  exportTime?: string;
  containerVersion?: {
    accountId?: string;
    containerId?: string;
    container?: { publicId?: string };
    tag?: ExportTag[];
    variable?: Array<{ name?: string; type?: string; parameter?: ExportParameter[] }>;
  };
}

/** Exports write `NOT_SET`, the API writes `notSet`. */
function status(value: string | undefined): GtmTag['consentStatus'] {
  const plain = (value ?? '').replace(/[^a-z]/gi, '').toLowerCase();
  if (plain === 'needed') return 'NEEDED';
  if (plain === 'notneeded') return 'NOT_NEEDED';
  // A tag without the field was never given a setting. That is what "not set" means.
  return plain === '' || plain === 'notset' || plain === 'consentstatusunspecified' ? 'NOT_SET' : 'UNKNOWN';
}

export function parseExport(file: ExportFile): Container {
  const version = file.containerVersion;
  if (!version?.container || (version.tag && !Array.isArray(version.tag))) {
    throw new UsageError('This is not a Tag Manager export. In Tag Manager: Admin, Export Container, choose a version, download the JSON file.');
  }
  const constants = new Map(
    (version.variable ?? []).filter((variable) => variable.type === 'c').map((variable) => [variable.name, variable.parameter?.find((p) => p.key === 'value')?.value ?? '']),
  );
  const fill = (text: string) => text.replace(/\{\{([^{}]+)\}\}/g, (all, name: string) => constants.get(name.trim()) ?? all);

  return {
    source: 'export',
    publicId: version.container.publicId ?? null,
    exportedAt: file.exportTime ?? null,
    accountId: version.accountId ?? '0',
    containerId: version.containerId ?? '0',
    tags: (version.tag ?? []).map((tag, index) => {
      const consentStatus = status(tag.consentSettings?.consentStatus);
      const list = tag.consentSettings?.consentType?.list ?? [];
      return {
        id: tag.tagId ?? String(index + 1),
        name: tag.name ?? `${tag.type} (tag ${tag.tagId ?? index + 1})`,
        type: tag.type ?? 'unknown',
        parameters: Object.fromEntries((tag.parameter ?? []).filter((p) => p.key && typeof p.value === 'string').map((p) => [p.key!, fill(p.value!)])),
        consentStatus,
        // A list that is left over from an earlier setting has no effect unless the status is NEEDED.
        has: consentStatus === 'NEEDED' ? list.map((entry) => entry.value).filter(isConsentType) : [],
        paused: tag.paused === true,
      };
    }),
  };
}

export const readExport = (file: string): Container => parseExport(readJson<ExportFile>(file, 'Container export'));

// ---------------------------------------------------------------- public script

/** The text of the object that starts at `start`, found by counting braces outside of strings. */
function objectAt(text: string, start: number): string | null {
  let depth = 0;
  let inString = false;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (inString) {
      if (c === '\\') i++;
      else if (c === '"') inString = false;
    } else if (c === '"') inString = true;
    else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return text.slice(start, i + 1);
  }
  return null;
}

/**
 * The script Google serves for a container. Its format is documented nowhere, so only what is
 * plainly written there is read: tag types, text parameters, and a consent list if a tag has
 * one. A tag without such a list gets the status UNKNOWN, because its absence proves nothing.
 */
export function parsePublicScript(script: string, publicId: string, listeners: string[]): Container {
  const at = /"resource"\s*:\s*\{/.exec(script);
  const text = at && objectAt(script, at.index + at[0].length - 1);
  let resource: { macros?: Array<Record<string, unknown>>; tags?: Array<Record<string, unknown>> };
  try {
    resource = JSON.parse(text || '');
    if (!Array.isArray(resource.tags)) throw new Error();
  } catch {
    throw new ContainerUnavailable(`The public script of ${publicId} has a format this version cannot read. Export the container instead.`);
  }

  const constant = (value: unknown): string | null => {
    if (typeof value === 'string') return value;
    if (Array.isArray(value) && value[0] === 'macro') {
      const macro = resource.macros?.[value[1] as number];
      return macro?.function === '__c' && typeof macro.vtp_value === 'string' ? macro.vtp_value : null;
    }
    return null;
  };
  const type = (name: unknown) => String(name ?? 'unknown').replace(/^__/, '');

  return {
    source: 'public-script',
    publicId,
    exportedAt: null,
    accountId: '0',
    containerId: '0',
    tags: resource.tags
      // Clicks, timers and the like appear in the list of tags, but they only listen.
      .filter((tag) => !listeners.includes(type(tag.function)))
      .map((tag, index) => {
        const paused = tag.function === '__paused';
        const shown = paused ? type(tag.vtp_originalTagType) : type(tag.function);
        const id = String(tag.tag_id ?? index + 1);
        const consent = Array.isArray(tag.consent) && tag.consent[0] === 'list' ? tag.consent.slice(1).filter(isConsentType) : [];
        return {
          id,
          name: `${shown} (tag ${id})`,
          type: shown,
          parameters: Object.fromEntries(
            Object.entries(tag).flatMap(([key, value]) => {
              const plain = key.startsWith('vtp_') ? constant(value) : null;
              return plain === null ? [] : [[key.slice(4), plain]];
            }),
          ),
          consentStatus: consent.length ? ('NEEDED' as const) : ('UNKNOWN' as const),
          has: consent,
          paused,
        };
      }),
  };
}

export async function fetchContainer(publicId: string, src: string | undefined, listeners: string[]): Promise<Container> {
  if (!/^GTM-[A-Z0-9]+$/i.test(publicId)) throw new UsageError(`"${publicId}" is not a container id. It looks like GTM-XXXXXXX.`);
  const url = new URL(src ?? 'https://www.googletagmanager.com/gtm.js');
  url.searchParams.set('id', publicId);
  let script: string;
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(20_000) });
    if (!response.ok) throw new Error(`the server answered ${response.status}`);
    script = await response.text();
  } catch (error) {
    throw new ContainerUnavailable(`The public script of ${publicId} could not be loaded: ${messageOf(error)}.`);
  }
  return parsePublicScript(script, publicId, listeners);
}
