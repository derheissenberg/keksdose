import { describe, expect, it } from 'vitest';
import { auditContainer, coverageFindings, loadTagKnowledge } from './audit.js';
import { ContainerUnavailable, parseExport, parsePublicScript } from './container.js';
import { checklist } from './recipe.js';
import { settingsFrom } from '../config.js';
import { UsageError } from '../errors.js';
import { openContainer } from './index.js';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const knowledge = loadTagKnowledge();
const consent = (...values: string[]) => ({ consentStatus: 'NEEDED', consentType: { type: 'LIST', list: values.map((value) => ({ type: 'TEMPLATE', value })) } });
const container = (tag: object[], variable: object[] = []) => parseExport({ exportFormatVersion: 2, containerVersion: { container: { publicId: 'GTM-TEST' }, tag, variable } } as never);
const google = (tagId: string, more: object = {}) => ({ tagId: '1', name: 'Google', type: 'googtag', parameter: [{ type: 'TEMPLATE', key: 'tagId', value: tagId }], ...more });

describe('audit of an export', () => {
  it('tells Analytics and Ads apart by the id, also through a constant variable', () => {
    const constant = { name: 'Measurement ID', type: 'c', parameter: [{ key: 'value', value: 'G-ABC123' }] };
    const [a, b, c] = auditContainer(container([google('{{Measurement ID}}'), google('AW-123'), google('{{Lookup}}')], [constant]), knowledge).container.tags;
    expect([a!.category, b!.category, c!.category]).toEqual(['analytics', 'marketing', 'unclassified']);
  });

  it('wants every consent type of the category, not just one', () => {
    const audit = auditContainer(container([google('AW-123', { consentSettings: consent('ad_storage') })]), knowledge);
    expect(audit.findings[0]).toMatchObject({ kind: 'MISMATCH', details: { has: ['ad_storage'], requires: ['ad_storage', 'ad_user_data', 'ad_personalization'] } });
  });

  it('reads the spelling of the API as well, and does not count a list that is switched off', () => {
    const audit = auditContainer(
      container([
        google('G-1', { consentSettings: { ...consent('analytics_storage'), consentStatus: 'needed' } }),
        google('G-2', { consentSettings: { ...consent('analytics_storage'), consentStatus: 'notNeeded' } }),
        google('G-3'),
      ]),
      knowledge,
    );
    expect(audit.container.tags.map((tag) => tag.consentStatus)).toEqual(['NEEDED', 'NOT_NEEDED', 'NOT_SET']);
    expect(audit.findings).toHaveLength(2);
  });

  it('leaves paused tags alone but lists them', () => {
    const audit = auditContainer(container([google('G-1', { paused: true })]), knowledge);
    expect(audit.findings).toEqual([]);
    expect(coverageFindings(audit, [], [])).toEqual([]);
    expect(checklist(audit)).toContain('paused');
  });
});

describe('what an audit must not take for granted', () => {
  it('does not count security_storage: the page always grants it', () => {
    const audit = auditContainer(container([{ tagId: '1', name: 'Pixel', type: 'html', consentSettings: consent('security_storage') }]), knowledge);
    expect(audit.findings).toMatchObject([{ kind: 'UNKNOWN_TAG', message: expect.stringContaining('always granted') }]);
    expect(checklist(audit)).toContain('- [ ] **Pixel**');
  });

  it('refuses the export of another container, and dates the one it read', async () => {
    const file = path.join(mkdtempSync(path.join(tmpdir(), 'keksdose-')), 'export.json');
    writeFileSync(file, JSON.stringify({ exportFormatVersion: 2, exportTime: '2026-01-02 03:04:05', containerVersion: { container: { publicId: 'GTM-ONE' }, tag: [] } }));
    const settings = (containerId: string) => settingsFrom({ site: 'https://example.com', gtm: { containerId, export: file } }, '/');
    await expect(openContainer(settings('GTM-TWO'), knowledge)).rejects.toThrow(UsageError);
    expect(auditContainer(await openContainer(settings('gtm-one'), knowledge), knowledge).blindSpots[0]).toContain('2026-01-02 03:04:05');
  });
});

describe('the public script', () => {
  const script = (tags: string) => `(function(){\nvar data = {\n"resource": {\n "version":"2",\n "macros":[{"function":"__c","vtp_value":"G-FROMVAR"}],\n "tags":[${tags}],\n "rules":[]\n}\n,"runtime":[]};})()`;

  it('reads types and ids, says UNKNOWN where no consent list is shown, and drops listeners', () => {
    const audit = auditContainer(
      parsePublicScript(
        script(
          '{"function":"__googtag","vtp_tagId":["macro",0],"tag_id":3},{"function":"__html","vtp_html":"\\u003Cscript\\u003E}\\"{\\u003C/script\\u003E","tag_id":4},{"function":"__gaawe","consent":["list","analytics_storage"],"tag_id":5},{"function":"__tl","tag_id":6}',
        ),
        'GTM-TEST',
        knowledge.listeners,
      ),
      knowledge,
    );
    expect(audit.container.measurementIds).toEqual(['G-FROMVAR']);
    expect(audit.container.tags.map((tag) => [tag.type, tag.consentStatus])).toEqual([['googtag', 'UNKNOWN'], ['html', 'UNKNOWN'], ['gaawe', 'NEEDED']]);
    // A guess is not a finding. An unplaceable tag is.
    expect(audit.findings.map((finding) => finding.kind)).toEqual(['UNKNOWN_TAG']);
    expect(audit.blindSpots[0]).toContain('2 of 3 tags');
  });

  it('gives up openly when the format changed', () => {
    expect(() => parsePublicScript('var x = 1;', 'GTM-TEST', [])).toThrow(ContainerUnavailable);
    expect(() => parsePublicScript(script('oops'), 'GTM-TEST', [])).toThrow(ContainerUnavailable);
  });
});
