// Whole scans of a tiny site that lives in this file: the cases the acceptance fixture has no page for.
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Config } from '../contract.js';
import { settingsFrom } from '../config.js';
import { loadKnowledge } from '../knowledge/index.js';
import { scan } from './scan.js';

const pages: Record<string, (res: http.ServerResponse, port: number) => void> = {
  '/': (res) => html(res, '<a href="/away">partner</a> <a href="/file">download</a> <a href="/feed">feed</a> <a href="/two">two</a><div id="wall">Cookies? <button id="no">No</button> <button id="yes">Yes</button></div>'
    + '<script>if (document.cookie.includes("choice=")) wall.remove(); for (const b of [no, yes]) b.onclick = () => { document.cookie = "choice=" + b.id + ";max-age=999999"; if (b === yes) document.cookie = "tracking=1"; wall.remove() }</script>'),
  '/two': (res) => html(res, '<p>Two</p><script>localStorage.seen = 1</script>'),
  '/away': (res, port) => res.writeHead(302, { location: `http://partner.localhost:${port}/`, 'set-cookie': 'click=1' }).end(),
  '/file': (res) => res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-disposition': 'attachment; filename="a.bin"' }).end('x'),
  '/feed': (res) => res.writeHead(200, { 'content-type': 'application/rss+xml' }).end('<rss/>'),
  '/empty': (res) => res.writeHead(200, { 'content-type': 'text/html' }).end(),
  '/framed': (res, port) => html(res, `<iframe src="http://widget.shop.localhost:${port}/widget"></iframe><iframe src="http://partner.localhost:${port}/"></iframe>`),
  '/widget': (res) => html(res, '<script>localStorage.setItem("widget", "1"); document.cookie = "gone=1"; document.cookie = "gone=; max-age=0"</script>'),
  '/broken-privacy': (res) => res.writeHead(500).end(),
  // Finding 16 of the review of 2026-12-28: a page whose databases, or whose caches, cannot be listed.
  '/no-list': (res) => html(res, '<p>Shop</p><script>indexedDB.databases = () => Promise.reject(new Error("the list is broken")); localStorage.setItem("kept", "1")</script>'),
  '/no-caches': (res) => html(res, '<p>Shop</p><script>caches.keys = () => { throw new Error("no caches today") }</script>'),
};
const html = (res: http.ServerResponse, body: string) => res.writeHead(200, { 'content-type': 'text/html' }).end(`<!doctype html><body>${body}`);

let server: http.Server;
let port: number;
beforeAll(async () => {
  server = http.createServer((req, res) => {
    const host = req.headers.host ?? '';
    // Two sites that show a visitor something else than their pages.
    if (host.startsWith('walled.') || host.startsWith('outside.')) {
      const inside = host.startsWith('walled.');
      if (req.url === '/sitemap.xml') return res.writeHead(200, { 'content-type': 'application/xml' }).end(`<urlset>${['/', '/a', '/b', '/c'].map((path) => `<url><loc>http://${host}${path}</loc></url>`).join('')}</urlset>`);
      if (req.url === '/' || req.url === '/login') return html(res, '<p>Hello</p>');
      return res.writeHead(302, { location: inside ? '/login' : `http://partner.localhost:${port}/` }).end();
    }
    const partner = req.headers.host?.startsWith('partner.');
    if (partner) return res.writeHead(200, { 'content-type': 'text/html', 'set-cookie': 'partner=1; Max-Age=9999' }).end('<script>localStorage.partner = 1</script>');
    const page = pages[req.url ?? '/'];
    return page ? page(res, port) : res.writeHead(404).end();
  });
  await new Promise<void>((done) => server.listen(0, '::', done));
  port = (server.address() as AddressInfo).port;
});
afterAll(() => {
  server.closeAllConnections();
  server.close();
});

const knowledge = loadKnowledge();
const run = (config: Partial<Config> = {}) => scan(settingsFrom({ site: `http://shop.localhost:${port}`, ...config }, '/'), knowledge);
const choice = { adapter: 'selectors' as const, selectors: { acceptAll: '#yes', rejectAll: '#no' } };

describe.concurrent('scan', () => {
  it('keeps out what belongs to another site: its pages, cookies, storage and hosts', async () => {
    const seen = await run();
    expect(seen.health).toMatchObject({ ok: true, pagesPlanned: 2 });
    expect(seen.pages.map((page) => page.path)).toEqual(['/', '/two']);
    // The click cookie is our own site's, set on the way out. It counts.
    expect(seen.items.map((item) => item.id)).toEqual(['cookie:click@shop.localhost', 'localStorage:seen@shop.localhost']);
    expect(seen.items[0]!.setBy).toMatchObject({ via: 'http', host: 'shop.localhost' });
    // Written as a property, so nobody saw the call. It was a script all the same.
    expect(seen.items[1]!.setBy).toEqual({ via: 'script', host: null });
    expect(seen.blindSpots.join()).toContain('1 links lead to another site and were not followed there: /away');
    expect(seen.hosts.map((host) => host.host)).toEqual(['shop.localhost']);
    expect(seen.blindSpots[0]).toContain('no sitemap');
  }, 60_000);

  it('is unhealthy when the pages lead to a login, on this site or on another', async () => {
    const [walled, outside] = await Promise.all([run({ site: `http://walled.localhost:${port}` }), run({ site: `http://outside.localhost:${port}` })]);
    for (const seen of [walled, outside]) expect(seen.health).toMatchObject({ ok: false, pagesPlanned: 4, pagesLoaded: 1 });
    expect(walled.health.reasons[0]).toContain('/a (ended on /login, like 2 other pages)');
    expect(outside.health.reasons[0]).toContain('/a (redirected to another site, partner.localhost)');
  }, 60_000);

  it('does not count an answer without content as a page', async () => {
    const seen = await run({ crawl: { extraUrls: ['/empty'] } });
    expect(seen.pages.find((page) => page.path === '/empty')).toMatchObject({ ok: false, error: 'answered with an empty page' });
    expect(seen.health.ok).toBe(false);
  }, 60_000);

  it('reads frames of the same site, and names what was written but did not stay', async () => {
    const seen = await run({ crawl: { extraUrls: ['/framed'] } });
    const ids = seen.items.map((item) => item.id);
    expect(ids).toContain('localStorage:widget@widget.shop.localhost');
    expect(ids.join()).not.toContain('localStorage:partner');
    expect(seen.blindSpots.join()).toContain('not there any more when the page was read: cookie:gone@widget.shop.localhost');
  }, 60_000);

  it('says so when a page could not list a kind of storage, and still reads the others', async () => {
    const seen = await run({ crawl: { extraUrls: ['/no-list', '/no-caches'] } });
    expect(seen.health.ok).toBe(true);
    const spots = seen.blindSpots.filter((spot) => /could not be listed/.test(spot));
    expect(spots).toEqual([
      'The databases (IndexedDB) could not be listed on the page /no-list (Error: the list is broken). What is stored there was not seen.',
      'The caches could not be listed on the page /no-caches (Error: no caches today). What is stored there was not seen.',
    ]);
    // What could be read on that page was read.
    expect(seen.items.map((item) => item.id)).toContain('localStorage:kept@shop.localhost');
  }, 60_000);

  it('has no such line when every kind could be listed', async () => {
    const seen = await run();
    expect(seen.blindSpots.filter((spot) => /could not be listed/.test(spot))).toEqual([]);
  }, 60_000);

  it('reads the legal pages in every language, and keeps no text of the imprint', async () => {
    const seen = await run({ notice: { url: { de: '/two', en: '/privacy' } }, consent: { adapter: 'none', imprintUrl: { de: '/', en: '/imprint' } } });
    expect(seen.health.ok).toBe(true);
    expect(seen.legalPages!.map(({ what, lang, status, text }) => [what, lang, status, text])).toEqual([
      ['privacy', 'de', 200, 'Two'],
      ['privacy', 'en', 404, ''],
      ['imprint', 'de', 200, ''],
      ['imprint', 'en', 404, ''],
    ]);
  }, 60_000);

  it('works with the buttons of another banner', async () => {
    const seen = await run({ consent: choice });
    expect(seen.states).toEqual(['fresh', 'reject-all', 'accept-all']);
    const states = Object.fromEntries(seen.items.map((item) => [item.name, item.states]));
    expect(states).toMatchObject({ choice: ['reject-all', 'accept-all'], tracking: ['accept-all'] });
  }, 60_000);

  it('is unhealthy when a choice cannot be made', async () => {
    const seen = await run({ consent: { ...choice, selectors: { rejectAll: '#yes-no' } } });
    expect(seen.health.ok).toBe(false);
    expect(seen.health.reasons[0]).toContain('"reject-all" could not be made');
    expect(seen.items).toEqual([]);
  }, 60_000);

  it('is unhealthy when a journey breaks', async () => {
    const seen = await run({ journeys: [{ name: 'order', url: '/two', steps: [{ click: '#order' }] }] });
    expect(seen.health.reasons[0]).toContain('The journey "order" did not finish');
  }, 60_000);

  it('tells a missing privacy page from one that is broken', async () => {
    const [missing, broken] = await Promise.all([run({ notice: { url: '/privacy' } }), run({ notice: { url: '/broken-privacy' } })]);
    expect(missing.health.ok).toBe(true);
    expect(missing.legalPages).toMatchObject([{ what: 'privacy', lang: null, ok: false, status: 404 }]);
    expect(broken.health.ok).toBe(false);
    expect(broken.health.reasons[0]).toContain('/broken-privacy (answered 500)');
  }, 60_000);
});

describe('names that were written and gone again', () => {
  it('lists names that differ only in their digits once, with their number, so that a random test key does not fill the report', async () => {
    const { foldNames } = await import('./scan.js');
    expect(
      foldNames([
        'indexedDB:handfrai@www.example.com',
        'localStorage:lswt-0.05512600670958390.020094229779655914@www.example.com',
        'localStorage:lswt-0.21046874310593410.87725814385037@www.example.com',
        'localStorage:lswt-0.3002724794949197@www.example.com',
        'sessionStorage:step2@www.example.com',
      ]),
    ).toEqual(['indexedDB:handfrai@www.example.com', 'localStorage:lswt-…@www.example.com (3 names that differ only in their digits)', 'sessionStorage:step2@www.example.com']);
  });

  it('leaves a single name as it is, digits and all, and says the same on every scan', async () => {
    const { foldNames } = await import('./scan.js');
    expect(foldNames(['cookie:_ga_5BG83GKH81@example.com'])).toEqual(['cookie:_ga_5BG83GKH81@example.com']);
    const day = (seed: string[]) => foldNames(seed.map((n) => `localStorage:lswt-0.${n}@a.example`));
    expect(day(['1111111111111111', '2222222222222222'])).toEqual(day(['3333333333333333', '4444444444444444']));
  });

  it('never folds a host, a kind or a short number: two shops, two Analytics properties and two steps keep their names', async () => {
    const { foldNames } = await import('./scan.js');
    const names = ['cookie:_gat_UA-1-1@a.example', 'cookie:_gat_UA-2-1@a.example', 'cookie:_gat_UA-12345678-1@a.example', 'cookie:_gat_UA-87654321-1@a.example', 'cookie:sid@shop1.example', 'cookie:sid@shop2.example', 'cookie:step1@a.example', 'cookie:step2@a.example'];
    expect(foldNames(names)).toEqual(names);
  });

  it('folds a long number in the name only, and apart for every host and every kind of storage', async () => {
    const { foldNames } = await import('./scan.js');
    expect(
      foldNames([
        'localStorage:t-1703771234567@shop1.example',
        'localStorage:t-1703771234999@shop1.example',
        'localStorage:t-1703771235000@shop2.example',
        'sessionStorage:t-1703771234567@shop1.example',
        'localStorage:a@b:t-1703771234567@shop1.example',
      ]),
    ).toEqual([
      'localStorage:t-…@shop1.example (2 names that differ only in their digits)',
      'localStorage:t-1703771235000@shop2.example',
      'sessionStorage:t-1703771234567@shop1.example',
      'localStorage:a@b:t-1703771234567@shop1.example',
    ]);
  });
});
