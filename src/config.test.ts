import { describe, expect, it } from 'vitest';
import { settingsFrom, withCrawl, withTarget } from './config.js';

describe('--target', () => {
  const settings = settingsFrom({ site: 'https://www.example.com' }, '/');

  it('takes the origin of a local build or a preview, and nothing when it is the site itself', () => {
    expect(settings.target).toBeNull();
    expect(withTarget(settings, 'http://localhost:3000').target).toBe('http://localhost:3000');
    expect(withTarget(settings, 'https://site-git-branch.vercel.app/').target).toBe('https://site-git-branch.vercel.app');
    expect(withTarget(settings, 'https://www.example.com').target).toBeNull();
  });

  it('refuses what is not the address of a whole site', () => {
    expect(() => withTarget(settings, 'localhost:3000')).toThrow(/http/);
    expect(() => withTarget(settings, 'ftp://example.com')).toThrow(/http/);
    expect(() => withTarget(settings, 'http://localhost:3000/privacy')).toThrow(/without a path/);
  });
});

describe('--max-pages and --delay', () => {
  const settings = settingsFrom({ site: 'https://www.example.com', crawl: { maxPages: 30 } }, '/');

  it('pauses nowhere by default, and as long as the config says', () => {
    expect(settings.crawl.delayMs).toBe(0);
    expect(settingsFrom({ site: 'https://www.example.com', crawl: { delayMs: 1000 } }, '/').crawl.delayMs).toBe(1000);
    expect(() => settingsFrom({ site: 'https://www.example.com', crawl: { delayMs: -1 } }, '/')).toThrow(/delayMs/);
  });

  it('lets one run visit more pages, or fewer, and go slower, without touching the config', () => {
    const wider = withCrawl(settings, { maxPages: '500', delay: '1500' });
    expect(wider.crawl.maxPages).toBe(500);
    expect(wider.crawl.delayMs).toBe(1500);
    expect(withCrawl(settings, {}).crawl).toEqual(settings.crawl);
  });

  it('refuses what is not a count or a pause', () => {
    expect(() => withCrawl(settings, { maxPages: '0' })).toThrow(/--max-pages/);
    expect(() => withCrawl(settings, { maxPages: 'all' })).toThrow(/--max-pages/);
    expect(() => withCrawl(settings, { delay: '-5' })).toThrow(/--delay/);
    expect(() => withCrawl(settings, { delay: 'slow' })).toThrow(/--delay/);
  });
});
