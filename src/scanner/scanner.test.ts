import { describe, expect, it } from 'vitest';
import type { PageResult } from '../contract.js';
import { Knowledge } from '../knowledge/index.js';
import { PageList } from './pages.js';
import { Recorder, lifetimeDays, parseSetCookie } from './recorder.js';
import { failDetours, judge } from './scan.js';
import { parseSitemap } from './sitemap.js';
import { isMeasurementHit } from './hits.js';

const page = (path: string, ok = true): PageResult => ({ url: `https://example.com${path}`, path, source: 'crawl', status: ok ? 200 : 500, ok, ...(ok ? {} : { error: 'answered 500' }) });

describe('health', () => {
  it('is never good without a loaded page', () => {
    expect(judge([], [], 0.9)).toMatchObject({ ok: false, pagesLoaded: 0 });
    expect(judge([page('/', false)], [], 0.1).reasons[0]).toContain('None of the 1 planned pages loaded');
  });
  it('needs the configured share of pages, and says which ones failed', () => {
    const pages = [...Array(9)].map((_, i) => page(`/${i}`));
    expect(judge([...pages, page('/bad', false)], [], 0.9).ok).toBe(true);
    const bad = judge([...pages, page('/bad', false), page('/worse', false)], [], 0.9);
    expect(bad.ok).toBe(false);
    expect(bad.reasons[0]).toContain('/worse (answered 500)');
  });
  it('is bad for any reason that is not about a page', () => {
    expect(judge([page('/')], ['The choice "reject-all" could not be made.'], 0.9)).toMatchObject({ ok: false, reasons: ['The choice "reject-all" could not be made.'] });
  });
});

describe('redirects', () => {
  it('forgives one page that moved, not several that end in the same place', () => {
    const pages = [page('/'), { ...page('/old'), redirectedTo: '/new' }, page('/new')];
    failDetours(pages);
    expect(pages.every((p) => p.ok)).toBe(true);
    const walled = [{ ...page('/a'), redirectedTo: '/login' }, { ...page('/b'), redirectedTo: '/login' }];
    failDetours(walled);
    expect(walled.map((p) => p.error)).toEqual(Array(2).fill('ended on /login, like 1 other page'));
  });
});

describe('page list', () => {
  it('keeps to the site, once per page, and leaves files out', () => {
    const list = new PageList('https://www.example.com', 10, ['/admin']);
    for (const url of ['/', 'https://example.com/a', '/a/', '/a#top', 'https://other.example/', '/cv.pdf', '/admin/x', 'mailto:a@example.com', '/a?x=1']) list.add(url, 'crawl');
    expect(list.pages.map((p) => p.path)).toEqual(['/', '/a', '/a?x=1']);
    expect(list.pages[1]!.url).toBe('https://www.example.com/a');
  });
  it('on a copy of the site, visits the addresses of the site itself on the copy', () => {
    const list = new PageList('http://localhost:3000', 10, [], ['https://www.example.com']);
    list.addSitemap(['https://www.example.com/cv', 'https://example.com/work', 'https://other.example/x', 'http://localhost:3000/']);
    expect(list.pages.map((p) => p.url)).toEqual(['http://localhost:3000/cv', 'http://localhost:3000/work', 'http://localhost:3000/']);
  });
  it('calls a page "sitemap" even when something else named it first', () => {
    const list = new PageList('https://example.com', 10, []);
    list.add('/', 'config');
    list.addSitemap(['https://example.com/', 'https://example.com/b']);
    list.add('/c', 'crawl');
    expect(list.pages.map((p) => p.source)).toEqual(['sitemap', 'sitemap', 'crawl']);
  });
  it('counts what maxPages cut off, and does not take a dropped page back', () => {
    const list = new PageList('https://example.com', 1, []);
    list.add('/', 'config');
    list.add('/b', 'crawl');
    list.add('/b/', 'crawl');
    expect(list.skipped.size).toBe(1);
    list.drop(list.pages[0]!);
    list.add('/', 'crawl');
    expect(list.pages).toEqual([]);
  });
});

describe('recorder', () => {
  const knowledge = new Knowledge([
    { schema: 'keksdose/knowledge@1', source: { name: 't', license: 'MIT' }, entries: [{ name: 'id_', match: 'prefix', vendor: 'acme', vendorName: 'Acme', category: 'analytics' }] },
  ]);
  const cookie = (name: string, domain: string, expires: number) => ({ name, value: 'secret', domain, path: '/', expires, httpOnly: false, secure: false, sameSite: 'Lax' as const });

  it('folds names of one pattern into one item and remembers the longest lifetime', () => {
    const r = new Recorder('www.example.com', knowledge);
    r.cookies([cookie('id_1', '.example.com', 1000 + 30 * 86400)], 'fresh', '/', 1000);
    r.cookies([cookie('id_1', '.example.com', 1000 + 30 * 86400), cookie('id_2', '.example.com', -1)], 'reject-all', '/b', 1000 + 2 * 86400);
    const { items } = r.result();
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ id: 'cookie:id_*@example.com', name: 'id_1', party: 'first', states: ['fresh', 'reject-all'], pages: ['/', '/b'] });
    expect(JSON.stringify(items)).not.toContain('secret');
  });

  it('names the first writer and keeps the others', () => {
    const r = new Recorder('example.com', knowledge);
    r.setCookieHeader('a=1; Path=/; Domain=.example.com', 'https://api.example.com/x');
    r.scriptWrite({ kind: 'cookie', name: 'a', domain: 'example.com', script: 'https://cdn.other.example/a.js' });
    r.cookies([cookie('a', '.example.com', -1), cookie('b', 'example.com', -1)], 'fresh', '/');
    const [a, b] = r.result().items;
    expect(a!.setBy).toMatchObject({ via: 'http', host: 'api.example.com' });
    expect(a!.writers).toEqual([{ via: 'http', host: 'api.example.com' }, { via: 'script', host: 'cdn.other.example' }]);
    expect(b!.setBy).toEqual({ via: 'unknown', host: null });
  });

  it('reads Set-Cookie headers without being fooled by values', () => {
    expect(parseSetCookie('sid=a=b==; Path=/; domain=.Example.com; HttpOnly', 'www.example.com')).toEqual({ name: 'sid', domain: 'example.com' });
    expect(parseSetCookie('sid=1', 'www.example.com')).toEqual({ name: 'sid', domain: 'www.example.com' });
    expect(parseSetCookie('nonsense', 'example.com')).toBeNull();
  });

  it('rounds lifetimes to whole days', () => {
    expect(lifetimeDays(400 * 86400 - 5, 0)).toBe(400);
    expect(lifetimeDays(60, 0)).toBe(0);
  });
});

describe('sitemap', () => {
  it('reads pages, not images, and follows an index', () => {
    const xml = '<urlset xmlns:image="x"><url><loc> https://example.com/?a=1&amp;b=2 </loc><image:image><image:loc>https://example.com/i.jpg</image:loc></image:image></url></urlset>';
    expect(parseSitemap(xml)).toEqual({ pages: ['https://example.com/?a=1&b=2'], sitemaps: [] });
    expect(parseSitemap('<sitemapindex><sitemap><loc>https://example.com/s1.xml</loc></sitemap></sitemapindex>').sitemaps).toEqual(['https://example.com/s1.xml']);
  });
});

describe('measurement hits', () => {
  it('knows the addresses that count a visit in Google Analytics, and nothing else', () => {
    for (const url of [
      'https://region1.google-analytics.com/g/collect?v=2&tid=G-X',
      'https://www.google-analytics.com/g/collect?v=2',
      'https://analytics.google.com/g/collect?v=2',
      'https://www.google-analytics.com/collect?v=1',
      'https://www.google-analytics.com/j/collect?v=1',
      'https://stats.g.doubleclick.net/g/collect?v=2',
    ]) expect(isMeasurementHit(url), url).toBe(true);
    for (const url of [
      'https://www.googletagmanager.com/gtm.js?id=GTM-X',
      'https://www.googletagmanager.com/gtag/js?id=G-X',
      'https://www.google-analytics.com/analytics.js',
      'https://example.com/g/collect',
      'https://collect.example/g/collect',
    ]) expect(isMeasurementHit(url), url).toBe(false);
  });
});
