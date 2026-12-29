// G · Google Tag Manager: the handling stays in the tag manager, the tool checks it.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Finding, FindingsFile, GtmAuditFile } from '../../src/contract.js';
import { EXIT } from '../../src/contract.js';
import { FIXTURES, fixture, must, workdir } from '../helpers/kit.js';

const LEAKY_EXPORT = path.join(FIXTURES, 'gtm/export-leaky.json');
const GATED_EXPORT = path.join(FIXTURES, 'gtm/export-gated.json');
const of = (findings: Finding[], kind: Finding['kind']) => findings.filter((f) => f.kind === kind);

describe('G · tag manager', () => {
  beforeAll(() => fixture.reset());

  it('G1 a container whose tags all require their consent type passes the audit', () => {
    const w = workdir('gtm-gated', 'gated');
    must(w.run('gtm', 'audit', '--container', GATED_EXPORT));
    const audit = w.read<GtmAuditFile>('gtm-audit.json');
    expect(audit.schema).toBe('keksdose/gtm-audit@1');
    expect(audit.source).toBe('export');
    expect(audit.container.publicId).toBe('GTM-FXGATED');
    expect(audit.container.measurementIds).toContain('G-FX1234567');
    expect(audit.container.tags.map((t) => t.name).sort()).toEqual(['Conversion Linker', 'Custom script', 'GA4 - Google tag', 'GA4 - event']);
    expect(audit.findings).toEqual([]);
  });

  it('G2 tags without a consent requirement are reported, each with the types it should require', () => {
    const w = workdir('gtm-leaky', 'leaky');
    must(w.run('gtm', 'audit', '--container', LEAKY_EXPORT), EXIT.findings);
    const audit = w.read<GtmAuditFile>('gtm-audit.json');
    const mismatch = of(audit.findings, 'MISMATCH');
    expect(mismatch.map((f) => f.tag?.name).sort()).toEqual(['Conversion Linker', 'GA4 - Google tag', 'GA4 - event']);
    const requires = (name: string) => mismatch.find((f) => f.tag?.name === name)!.details!.requires as string[];
    expect(requires('GA4 - Google tag')).toContain('analytics_storage');
    expect(requires('GA4 - event')).toContain('analytics_storage');
    expect(requires('Conversion Linker')).toContain('ad_storage');
    const google = audit.container.tags.find((t) => t.name === 'GA4 - Google tag')!;
    expect(google.vendor).toBe('google-analytics');
    expect(google.category).toBe('analytics');
    expect(google.consentStatus).toBe('NOT_SET');
  });

  it('G3 a tag nobody can place is surfaced as unknown, never passed in silence', () => {
    const w = workdir('gtm-unknown', 'leaky');
    must(w.run('gtm', 'audit', '--container', LEAKY_EXPORT), EXIT.findings);
    const unknown = of(w.read<GtmAuditFile>('gtm-audit.json').findings, 'UNKNOWN_TAG');
    expect(unknown.map((f) => f.tag?.name)).toEqual(['Custom script']);
  });

  it('G4 the recipe is an importable fragment plus a checklist a person can follow', () => {
    const w = workdir('gtm-recipe', 'leaky');
    must(w.run('gtm', 'recipe', '--container', LEAKY_EXPORT));
    const recipe = w.read('gtm-recipe.json');
    expect(recipe.exportFormatVersion).toBe(2);
    const triggers = recipe.containerVersion.trigger as Array<{ type: string }>;
    expect(triggers.some((t) => t.type === 'CUSTOM_EVENT' && JSON.stringify(t).includes('consent_update'))).toBe(true);
    const checklist = readFileSync(path.join(w.data, 'gtm-checklist.md'), 'utf8');
    for (const name of ['GA4 - Google tag', 'GA4 - event', 'Conversion Linker', 'Custom script']) expect(checklist).toContain(name);
    expect(checklist).toContain('analytics_storage');
    expect(checklist).toContain('ad_storage');
    expect(checklist).not.toMatch(/compliant|konform/i);
  });

  it('G5 what the tag manager is set up to store but no scan has seen is a coverage gap', async () => {
    await fixture.set('leaky', { drop: ['_gcl_au'] });
    const w = workdir('gtm-coverage', 'leaky', { gtm: { containerId: 'GTM-FXLEAKY', export: LEAKY_EXPORT } });
    must(w.run('scan'));
    must(w.run('init'));
    must(w.run('diff'), EXIT.findings);
    const coverage = of(w.read<FindingsFile>('findings.json').findings, 'COVERAGE');
    expect(coverage.length).toBe(1);
    expect(coverage[0]!.tag?.name).toBe('Conversion Linker');
    expect(JSON.stringify(coverage[0]!.details)).toContain('_gcl_au');
    await fixture.reset();
  });

  it('G6 the audit findings join the daily diff when the config names a container export', () => {
    const w = workdir('gtm-in-diff', 'leaky', { gtm: { containerId: 'GTM-FXLEAKY', export: LEAKY_EXPORT } });
    must(w.run('scan'));
    must(w.run('init'));
    must(w.run('diff'), EXIT.findings);
    const findings = w.read<FindingsFile>('findings.json').findings;
    expect(of(findings, 'MISMATCH').length).toBe(3);
    expect(of(findings, 'COVERAGE')).toEqual([]);
    expect(existsSync(path.join(w.data, 'report.md'))).toBe(true);
    expect(w.text('report.md')).toContain('Conversion Linker');
  });
});
