// Unit tests of the checks the launch tests share. A tiny site lives in this file; a real browser opens it.
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { chromium, type Browser, type Page } from 'playwright';
import { consentKind, contentProblems, statusProblems, storageOf } from './launch-checks.js';

const FRAME = '<nav><a href="/">Home</a> <a href="/privacy">Privacy</a> <a href="/imprint">Imprint</a></nav>';
const pages: Record<string, [status: number, body: string]> = {
  '/': [200, `${FRAME}<main><h1>Shop</h1><p>Welcome.</p></main>`],
  '/no-main': [200, '<h1>Shop</h1><p>A page without a main part.</p>'],
  // An error page of a framework: the frame with its navigation is there, the status says what happened.
  '/broken': [500, `${FRAME}<main><h1>Something went wrong</h1></main>`],
  '/gone': [404, `${FRAME}<main><h1>Not found</h1></main>`],
  // The frame rendered and the page's own content did not.
  '/frame-only': [200, `${FRAME}<main>   </main>`],
  '/hidden': [200, `${FRAME}<main><p style="display:none">Not for a visitor.</p></main>`],
  '/no-databases': [200, '<main>Shop</main><script>indexedDB.databases = () => Promise.reject(new Error("the list is broken"))</script>'],
  '/no-caches': [200, '<main>Shop</main><script>caches.keys = () => { throw new Error("no caches today") }</script>'],
  '/stores': [200, '<main>Shop</main><script>localStorage.setItem("kept", "1"); indexedDB.open("texts"); caches.open("shell")</script>'],
};

let server: http.Server;
let browser: Browser;
let page: Page;
let origin: string;
const open = async (path: string) => (await page.goto(origin + path, { waitUntil: 'load' }))?.status() ?? null;

beforeAll(async () => {
  server = http.createServer((req, res) => {
    const found = pages[req.url ?? '/'];
    // An answer with nothing in it, as a broken host gives it.
    if (req.url === '/empty') return res.writeHead(200, { 'content-type': 'text/html' }).end();
    if (!found) return res.writeHead(404).end();
    res.writeHead(found[0], { 'content-type': 'text/html' }).end(`<!doctype html><body>${found[1]}`);
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  origin = `http://localhost:${(server.address() as AddressInfo).port}`;
  browser = await chromium.launch();
  page = await browser.newPage();
}, 60_000);
afterAll(async () => {
  await browser?.close();
  server.closeAllConnections();
  server.close();
});

describe('how a site asks, from its profile', () => {
  it('is the banner by default and when the profile says so, and nobody when it says "none"', () => {
    expect(consentKind(undefined)).toBe('banner');
    expect(consentKind('banner')).toBe('banner');
    expect(consentKind('none')).toBe('none');
  });

  it('stops at any other value, so that a typo never chooses other tests', () => {
    // "keksdose" is the adapter's name in the site's own config: the likeliest slip.
    for (const value of ['keksdose', 'Banner', 'None', ' none', '', true, false, null, 0, {}]) {
      expect(() => consentKind(value), JSON.stringify(value)).toThrow(/"consent" is .*"banner".*"none"/s);
    }
    expect(() => consentKind('keksdose')).toThrow('"keksdose"');
  });
});

describe('a page that is there', () => {
  it('answered 200 and shows text of its own, in its main part or, without one, in its body', async () => {
    for (const path of ['/', '/no-main']) {
      expect(statusProblems(await open(path)), path).toEqual([]);
      expect(await contentProblems(page), path).toEqual([]);
    }
  });

  it('is not there when it answers with an error, whatever its frame shows', async () => {
    expect(statusProblems(await open('/broken'))).toEqual(['answered 500, not 200']);
    expect(statusProblems(await open('/gone'))).toEqual(['answered 404, not 200']);
    expect(statusProblems(null)).toEqual(['gave no answer']);
  });

  it('is not there when it is empty, or when only its frame rendered', async () => {
    for (const path of ['/empty', '/frame-only', '/hidden']) {
      await open(path);
      expect(await contentProblems(page), path).toEqual(['shows no content: there is no text a visitor could read in its main part']);
    }
  });
});

describe('what a page holds', () => {
  it('is listed by kind', async () => {
    await open('/stores');
    await page.waitForFunction(async () => (await indexedDB.databases()).length > 0 && (await caches.keys()).length > 0);
    expect(await storageOf(page)).toMatchObject({ localStorage: ['kept'], sessionStorage: [], indexedDB: ['texts'], cacheStorage: ['shell'], unread: [] });
  });

  it('is an error, not an empty list, when a kind could not be listed', async () => {
    await open('/no-databases');
    await expect(storageOf(page)).rejects.toThrow(/could not list the databases \(IndexedDB\) of http:\/\/localhost:\d+\/no-databases: Error: the list is broken/);
    await open('/no-caches');
    await expect(storageOf(page)).rejects.toThrow(/could not list the caches of .*\/no-caches: Error: no caches today/);
  });
});
