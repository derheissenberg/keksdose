// Where the consent script stands in a page: does it run before everything else, and does the page offer the way back?
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Config, Observation } from '../contract.js';
import { settingsFrom } from '../config.js';
import { loadKnowledge } from '../knowledge/index.js';
import { scan } from './scan.js';

const LINK = '<button data-keksdose-open>Cookies</button>';
const config = (categories: string[]) => `<script>window.keksdoseConfig = { categories: ${JSON.stringify(categories)} }</script>`;
const asks = config(['necessary', 'analytics']);
const heads: Record<string, [head: string, body?: string]> = {
  '/': [`${asks}<script src="/consent.js"></script>`, LINK],
  '/defer': [`${asks}<script defer src="/consent.js"></script>`, LINK],
  '/async': [`${asks}<script async src="/consent.js"></script>`, LINK],
  '/module': [`${asks}<script type="module" src="/consent.js"></script>`, LINK],
  '/added': [`${asks}<script>const s = document.createElement('script'); s.src = '/consent.js'; document.head.append(s)</script>`, LINK],
  // "defer" on a script without an address does nothing, so this one runs at once.
  '/inline': [`${asks}<script defer>if (!window.keksdose) window.keksdose = { open() {}, getConsent() {} }</script>`, LINK],
  '/behind': [`<script src="http://partner.localhost:{port}/tag.js?id=secret"></script><script src="/own.js"></script><script src="/quiet.js"></script>${asks}<script src="/consent.js"></script>`, LINK],
  '/note': [`${config(['necessary'])}<script defer src="/consent.js"></script>`, LINK],
  '/unlinked': [`${asks}<script src="/consent.js"></script>`],
  '/later': [`${asks}<script src="/consent.js"></script>`, `<script>setTimeout(() => document.body.insertAdjacentHTML('beforeend', '${LINK}'), 50)</script>`],
  '/own-link': [`${asks}<script src="/consent.js"></script>`, '<a class="cookie-link">Cookies</a>'],
  '/none': ['', LINK],
};
const scripts: Record<string, string> = {
  '/consent.js': 'if (!window.keksdose) window.keksdose = { open() {}, getConsent() {} };',
  '/own.js': 'localStorage.setItem("theme", "dark")',
  '/quiet.js': 'window.quiet = 1',
  '/tag.js': 'window.tag = 1',
};

let server: http.Server;
let port: number;
let pages: NonNullable<Observation['consentPages']>;

const run = (consent: Config['consent']) =>
  scan(settingsFrom({ site: `http://shop.localhost:${port}`, crawl: { follow: false }, states: ['fresh'], consent } as Config, '/tmp'), loadKnowledge([]), () => {});

beforeAll(async () => {
  server = http.createServer((req, res) => {
    const { pathname } = new URL(req.url ?? '/', 'http://x');
    if (scripts[pathname]) return res.writeHead(200, { 'content-type': 'text/javascript' }).end(scripts[pathname]);
    if (pathname === '/sitemap.xml') return res.writeHead(200, { 'content-type': 'application/xml' }).end(`<urlset>${Object.keys(heads).map((path) => `<url><loc>http://shop.localhost:${port}${path}</loc></url>`).join('')}</urlset>`);
    const page = heads[pathname];
    if (!page) return res.writeHead(404).end();
    return res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(`<!doctype html><html><head>${page[0].replace('{port}', String(port))}</head><body><p>Hello</p>${page[1] ?? ''}</body></html>`);
  });
  await new Promise<void>((done) => server.listen(0, '::', done));
  port = (server.address() as AddressInfo).port;
  pages = (await run({ adapter: 'keksdose' })).consentPages!;
}, 120_000);
afterAll(() => server.close());

const at = (page: string) => pages.find((one) => one.page === page);

describe('the place of the consent script', () => {
  it('is first when nothing can run before it', () => {
    expect(at('/')).toEqual({ page: '/', script: 'first', asks: true, link: true });
    expect(at('/inline')).toEqual({ page: '/inline', script: 'first', asks: true, link: true });
  });

  it('is late with "defer", "async", as a module, or when another script adds it, and says which', () => {
    for (const [page, how] of [['/defer', 'defer'], ['/async', 'async'], ['/module', 'module'], ['/added', 'async']]) expect(at(page!), page).toMatchObject({ script: 'late', how });
  });

  it('is late behind a script of somebody else, or one that has stored something, and names them without their query', () => {
    expect(at('/behind')).toEqual({ page: '/behind', script: 'late', before: [`http://partner.localhost:${port}/tag.js`, `http://shop.localhost:${port}/own.js`], asks: true, link: true });
    expect(JSON.stringify(pages)).not.toContain('secret');
  });

  it('knows a site that asks nothing, and a page without the script', () => {
    expect(at('/note')).toMatchObject({ asks: false, script: 'late' });
    expect(at('/none')).toMatchObject({ script: 'missing', asks: false });
  });

  it('looks for the way back on every page, also one that comes a moment later', () => {
    expect(at('/unlinked')).toMatchObject({ link: false });
    expect(at('/later')).toMatchObject({ link: true });
    expect(at('/own-link')).toMatchObject({ link: false });
  });

  it('takes the site\'s own word for its link, and looks at nothing for another banner', { timeout: 60_000 }, async () => {
    const own = await run({ adapter: 'keksdose', settingsLink: '.cookie-link' });
    expect(own.consentPages!.filter(({ link }) => link).map(({ page }) => page)).toEqual(['/own-link']);
    expect(await run({ adapter: 'none' })).not.toHaveProperty('consentPages');
    expect(() => settingsFrom({ site: 'https://example.com', consent: { adapter: 'keksdose', settingsLink: '' } }, '/')).toThrow(/settingsLink/);
  });
});
