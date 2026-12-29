import { existsSync } from 'node:fs';
import type { Settings } from '../config.js';
import { UsageError } from '../errors.js';
import type { TagKnowledge } from './audit.js';
import { ContainerUnavailable, fetchContainer, readExport, type Container } from './container.js';

/** The file named on the command line, else the export in the config, else the public script. */
export async function openContainer(settings: Settings, knowledge: TagKnowledge, file?: string): Promise<Container> {
  const { containerId, src } = settings.gtm;
  const chosen = file ?? settings.gtm.export;
  if (chosen) {
    const container = readExport(chosen);
    // Only the file from the config: on the command line somebody may look at another container on purpose.
    if (!file && containerId && container.publicId && container.publicId.toUpperCase() !== containerId.toUpperCase()) {
      throw new UsageError(`The export ${chosen} is of the container ${container.publicId}, but the config names ${containerId}.`);
    }
    return container;
  }
  if (!containerId) throw new UsageError('No container to read. Name one with --container <export.json>, or set "gtm.export" or "gtm.containerId" in the config.');
  return fetchContainer(containerId, src, knowledge.listeners);
}

/**
 * For the daily run. An export is often left out of the repository, so it can be missing on the
 * machine that scans. That must not stop the whole report: take the public script and say so.
 */
export async function openContainerForDiff(settings: Settings, knowledge: TagKnowledge): Promise<{ container: Container; blindSpots: string[] }> {
  const { export: file, containerId } = settings.gtm;
  if (!file || existsSync(file)) return { container: await openContainer(settings, knowledge), blindSpots: [] };
  const missing = `The export named in "gtm.export" is not there: ${file}.`;
  if (!containerId) throw new ContainerUnavailable(missing);
  const container = await openContainer({ ...settings, gtm: { ...settings.gtm, export: undefined } }, knowledge);
  return { container, blindSpots: [`Tag Manager: ${missing} The public script was read instead.`] };
}
