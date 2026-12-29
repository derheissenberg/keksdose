import { describe, expect, it } from 'vitest';
import type { KnowledgeEntry, KnowledgeFile } from '../contract.js';
import { Knowledge, loadKnowledge } from './index.js';

const entry = (name: string, more: Partial<KnowledgeEntry> = {}): KnowledgeEntry => ({
  name,
  match: 'exact',
  vendor: 'acme',
  vendorName: 'Acme',
  category: 'analytics',
  ...more,
});
const file = (name: string, ...entries: KnowledgeEntry[]): KnowledgeFile => ({ schema: 'keksdose/knowledge@1', source: { name, license: 'MIT' }, entries });

describe('knowledge lookup', () => {
  it('prefers an exact name to a prefix, and the longest prefix to a shorter one', () => {
    const kb = new Knowledge([
      file('one', entry('abc_', { match: 'prefix', vendor: 'short' }), entry('abc_def_', { match: 'prefix', vendor: 'long' }), entry('abc_def_1', { vendor: 'exact' })),
    ]);
    expect(kb.lookup('abc_def_1').vendor).toBe('exact');
    expect(kb.lookup('abc_def_2')).toMatchObject({ vendor: 'long', pattern: 'abc_def_*', match: 'prefix' });
    expect(kb.lookup('abc_x').vendor).toBe('short');
  });

  it('lets an earlier file answer first, even with a prefix', () => {
    const kb = new Knowledge([file('site', entry('shop_', { match: 'prefix', vendor: 'site' })), file('general', entry('shop_cart', { vendor: 'other' }))]);
    expect(kb.lookup('shop_cart')).toMatchObject({ vendor: 'site', source: 'site' });
  });

  it('decides between claimants by domain, then by caution, and keeps the others', () => {
    const kb = new Knowledge([
      file('one', entry('token', { vendor: 'ads', vendorName: 'Ads', category: 'marketing', domain: 'ads.example' }), entry('token', { vendor: 'login', vendorName: 'Login', category: 'necessary', domain: 'login.example' })),
    ]);
    expect(kb.lookup('token').vendor).toBe('ads');
    const here = kb.lookup('token', { domain: 'www.login.example' });
    expect(here.vendor).toBe('login');
    expect(here.alternatives).toEqual([{ vendor: 'ads', vendorName: 'Ads', category: 'marketing' }]);
  });

  it('keeps kinds apart', () => {
    const kb = new Knowledge([file('one', entry('theme', { kind: 'localStorage' }))]);
    expect(kb.lookup('theme', { kind: 'cookie' }).match).toBe('none');
    expect(kb.lookup('theme', { kind: 'localStorage' }).match).toBe('exact');
  });

  it('does not let a two- or three-letter wildcard of the imported data claim foreign names', () => {
    const kb = loadKnowledge();
    for (const name of ['captcha_seen', '_session_of_mine', 'tpl_cache', 'CTA_variant']) expect(kb.lookup(name).category, name).toBe('unclassified');
    expect(kb.lookup('_gat_UA-1').vendor).toBe('google-analytics');
  });
});
