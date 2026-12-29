// What a person takes into Tag Manager: a trigger to import and a list to work through.
import type { GtmAuditFile, GtmTag } from '../contract.js';
import { CONSENT_TYPES } from '../contract.js';
import { code, escapeText } from '../register/entries.js';
import { waitsFor } from './audit.js';
import type { Container } from './container.js';

export const TRIGGER_NAME = 'Keksdose: consent given or changed';
/** The event the consent script pushes after every choice. */
export const CONSENT_EVENT = 'consent_update';

/** A container export with nothing in it but one trigger. Import it with "Merge". */
export function recipeFile(container: Container): object {
  const { accountId, containerId } = container;
  return {
    exportFormatVersion: 2,
    exportTime: new Date().toISOString().slice(0, 19).replace('T', ' '),
    containerVersion: {
      path: `accounts/${accountId}/containers/${containerId}/versions/0`,
      accountId,
      containerId,
      containerVersionId: '0',
      container: {
        path: `accounts/${accountId}/containers/${containerId}`,
        accountId,
        containerId,
        name: 'Keksdose recipe',
        ...(container.publicId ? { publicId: container.publicId } : {}),
        usageContext: ['WEB'],
      },
      trigger: [
        {
          accountId,
          containerId,
          triggerId: '1',
          name: TRIGGER_NAME,
          type: 'CUSTOM_EVENT',
          customEventFilter: [
            {
              type: 'EQUALS',
              parameter: [
                { type: 'TEMPLATE', key: 'arg0', value: '{{_event}}' },
                { type: 'TEMPLATE', key: 'arg1', value: CONSENT_EVENT },
              ],
            },
          ],
          fingerprint: '0',
        },
      ],
      fingerprint: '0',
    },
  };
}

const types = (list: string[]) => list.map(code).join(', ');

function line(tag: GtmTag): string {
  const name = `**${escapeText(tag.name)}** (${code(tag.type)})`;
  const paused = tag.paused ? ' This tag is paused; set it before you switch the tag on.' : '';
  if (tag.category === 'unclassified') {
    return waitsFor(tag).length
      ? `- [x] ${name}: requires ${types(tag.has)}. The knowledge base does not know this kind of tag, so check that this fits what it stores.${paused}`
      : `- [ ] ${name}: the knowledge base does not know this kind of tag. Find out what it stores, then require the types of that category from the table below.${paused}`;
  }
  const missing = tag.requires.filter((type) => !tag.has.includes(type));
  if (!missing.length) return `- [x] ${name}: requires ${types(tag.has)}. Nothing to do.${paused}`;
  const unknown = tag.consentStatus === 'UNKNOWN' ? ' The public script does not show whether this is set already.' : '';
  return `- [ ] ${name}: require ${types(tag.requires)} (${tag.category}).${unknown}${paused}`;
}

export function checklist(audit: GtmAuditFile): string {
  const { container } = audit;
  return `# Tag Manager checklist${container.publicId ? ` for ${container.publicId}` : ''}

Keksdose changes nothing in Tag Manager. A person works through this list, tests in preview mode and publishes.

## 1. Set the consent types of every tag

Open the tag, then Advanced Settings, Consent Settings, "Require additional consent for tag to fire", and add the types.

${container.tags.length ? container.tags.map(line).join('\n') : 'The container has no tags.'}

| Category | Consent types |
|---|---|
| analytics | ${types(CONSENT_TYPES.analytics)} |
| marketing | ${types(CONSENT_TYPES.marketing)} |
| functional | ${types(CONSENT_TYPES.functional)} |

## 2. Import the trigger, if you need it

Admin, Import Container, choose \`gtm-recipe.json\`, an existing or new workspace, and **Merge**. Not "Overwrite": that would remove your tags. It adds one trigger, "${TRIGGER_NAME}", which fires on the event ${code(CONSENT_EVENT)}.

- With the default setting \`after-consent\`, Tag Manager loads after the choice. Tags on "All Pages" then fire by themselves, and the trigger is not needed for them.
- The trigger is for a visitor who adds a category later, on the same page. Use it *instead of* "All Pages", not next to it: the consent script sends the event on every page view with a stored choice, so a tag with both triggers fires twice.

## 3. Leave the defaults to the page

Set no consent defaults inside the container, neither with a template nor in a Consent Initialization tag. The page has set them before Tag Manager loads.

## 4. Check it

Publish, run \`keksdose run\`, and export the container again so that \`keksdose gtm audit\` reads the new settings.
`;
}
