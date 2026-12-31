#!/usr/bin/env node
// Fixture web server for the Keksdose acceptance tests. No dependencies.
//
// One port, several host names. Chromium and Node both resolve *.localhost to the
// loopback address, and each *.localhost name is its own "site" for the browser, so
// cookies set by tracker.localhost on a page of leaky.localhost are real third-party
// cookies.
//
//   leaky.localhost    a small shop that loads its tag manager without asking
//   gated.localhost    the same shop with the Keksdose consent script in front
//   copy.localhost     the gated shop under a second name, as a local build or a preview of
//                      it: same pages and flags, its cookies on its own host, and a sitemap
//                      that names gated.localhost, the way a build names the live address
//   empty.localhost    stores nothing at all (the "healthy and empty" case)
//   broken.localhost   every page answers 500 (the "scan unhealthy" case)
//   tracker.localhost  third party: a fake tag manager, an analytics and an ads script
//   media.localhost    third party: an embedded frame that sets a cookie
//   127.0.0.1          control plane for the tests: /__fixture/...
//
// The ground truth for what this server stores lives in expected.json, next to this file.
// If you change one, change the other, and say so in the session report.

import http from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PORT = Number(process.env.KEKSDOSE_FIXTURE_PORT ?? 4810);
const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '../..');
const BUNDLE = path.join(REPO, 'dist/consent/keksdose-consent.js');
const VERSION = JSON.parse(readFileSync(path.join(REPO, 'package.json'), 'utf8')).version;
const CONSENT_CONFIG = path.join(HERE, 'consent-config.gated.json');

const DAY = 86400;
const SITES = ['leaky', 'gated', 'empty', 'broken'];
const SHOPS = ['leaky', 'gated'];
const newFlags = () => ({ drop: new Set(), extra: false, down: false, lang: 'long', version: null, layout: null, moved: false, missing: new Set(), script: null, plant: null, says: null, note: false, place: null, unlinked: false });
const flags = Object.fromEntries(SITES.map((s) => [s, newFlags()]));
let hits = [];

const at = (host, p = '') => `http://${host}.localhost:${PORT}${p}`;
const keeps = (site, name) => !(flags[site] ?? newFlags()).drop.has(name);
const knownSite = (value) => (SITES.includes(value) ? value : 'leaky');

function send(res, status, type, body, headers = {}) {
  res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store', ...headers });
  res.end(body);
}
const html = (res, body, headers) => send(res, 200, 'text/html; charset=utf-8', body, headers);
const js = (res, body) => send(res, 200, 'text/javascript; charset=utf-8', body);
const json = (res, value) => send(res, 200, 'application/json', JSON.stringify(value, null, 2));
const notFound = (res) => send(res, 404, 'text/plain', 'not found');

// ---------------------------------------------------------------- control plane

function control(u, res) {
  const p = u.pathname;
  if (p === '/__fixture/health') return json(res, { ok: true, port: PORT, sites: SITES });
  if (p === '/__fixture/reset') {
    for (const s of SITES) flags[s] = newFlags();
    hits = [];
    return json(res, { ok: true });
  }
  if (p === '/__fixture/set') {
    const site = u.searchParams.get('site');
    if (!SITES.includes(site)) return send(res, 400, 'text/plain', 'unknown site');
    const f = flags[site];
    const q = u.searchParams;
    if (q.has('drop')) f.drop = new Set(q.get('drop').split(',').filter(Boolean));
    if (q.has('extra')) f.extra = q.get('extra') === '1';
    if (q.has('down')) f.down = q.get('down') === '1';
    if (q.has('lang')) f.lang = q.get('lang') === 'short' ? 'short' : 'long';
    if (q.has('version')) f.version = q.get('version') || null;
    if (q.has('layout')) f.layout = ['dialog', 'bar'].includes(q.get('layout')) ? q.get('layout') : null;
    if (q.has('moved')) f.moved = q.get('moved') === '1';
    if (q.has('missing')) f.missing = new Set(q.get('missing').split(',').filter(Boolean));
    if (q.has('says')) f.says = q.get('says').replace(/[<>&]/g, '') || null;
    if (q.has('note')) f.note = q.get('note') === '1';
    if (q.has('place')) f.place = ['defer', 'behind'].includes(q.get('place')) ? q.get('place') : null;
    if (q.has('unlinked')) f.unlinked = q.get('unlinked') === '1';
    if (q.has('plant')) f.plant = /^[\w-]+$/.test(q.get('plant')) ? q.get('plant') : null;
    if (q.has('script')) f.script = q.get('script') || null;
    return json(res, { ok: true, site, flags: { ...f, drop: [...f.drop], missing: [...f.missing] } });
  }
  if (p === '/__fixture/hits') {
    const out = hits;
    if (u.searchParams.get('clear') === '1') hits = [];
    return json(res, out);
  }
  return notFound(res);
}

// ---------------------------------------------------------------- the shop sites

const NAV = {
  leaky: ['/', '/about', '/shop', '/video', '/privacy'],
  gated: ['/', '/about', '/shop', '/video', '/privacy', '/imprint'],
  empty: ['/', '/about'],
  broken: ['/', '/about'],
};
// /shop is linked but not in the sitemap. /deep/only-in-sitemap is in the sitemap but not linked.
// The gated shop also has an imprint, linked only: its banner must leave it and the privacy notice free.
const SITEMAP = {
  leaky: ['/', '/about', '/video', '/privacy', '/deep/only-in-sitemap'],
  gated: ['/', '/about', '/video', '/privacy', '/deep/only-in-sitemap'],
  empty: ['/', '/about'],
  broken: ['/', '/about'],
};

function tagManagerSnippet(containerId) {
  return `<script>(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],j=d.createElement(s);j.async=true;j.src='${at('tracker', '/gtm.js')}?id='+i;f.parentNode.insertBefore(j,f);})(window,document,'script','dataLayer','${containerId}');</script>`;
}

function consentSnippet() {
  const config = JSON.parse(readFileSync(CONSENT_CONFIG, 'utf8').replaceAll('{port}', String(PORT)));
  if (flags.gated.version) config.version = flags.gated.version;
  // Without the flag the config names no layout. It names the privacy notice and the imprint, so the script's
  // default is the dialog that locks the page.
  if (flags.gated.layout) config.layout = flags.gated.layout;
  // The switch "note": the shop as it is before anything needs consent. It informs, and nothing holds its script up.
  if (flags.gated.note) {
    config.categories = ['necessary'];
    config.items = config.items.filter((item) => item.category === 'necessary' && item.pattern !== 'keksdose_consent');
    config.inform = true;
    delete config.gtm;
  }
  const how = flags.gated.note || flags.gated.place === 'defer' ? ' defer' : '';
  // The switch "place": a file of somebody else in front of the consent script. It stores nothing.
  const before = flags.gated.place === 'behind' ? `<script src="${at('tracker', '/early.js')}"></script>\n` : '';
  return `${before}<script>window.keksdoseConfig = ${JSON.stringify(config)};</script>\n<script${how} src="/keksdose/keksdose-consent.js"></script>`;
}

function page(site, lang, title, body) {
  const head = site === 'leaky' ? tagManagerSnippet('GTM-FXLEAKY') : site === 'gated' ? consentSnippet() : '';
  const nav = NAV[site].map((href) => `<a href="${href}">${href === '/' ? 'Start' : href.slice(1)}</a>`).join(' ');
  const footer = site === 'gated' && !flags.gated.unlinked ? '<a href="#" data-keksdose-open>Cookie-Einstellungen</a>' : '';
  const script = SHOPS.includes(site) ? '<script src="/site.js"></script>' : '';
  return `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
${head}
</head>
<body>
<header><nav>${nav}</nav></header>
<main>
<h1>${title}</h1>
${body}
</main>
<footer>${footer}</footer>
${script}
</body>
</html>`;
}

// The shop's own script. On the gated site it asks the consent API before it stores
// anything that is not strictly necessary.
function siteScript(site) {
  const f = flags[site];
  const langAge = f.lang === 'short' ? DAY : 30 * DAY;
  return `(function () {
  var gated = ${site === 'gated'};
  function allowed(category) {
    if (!gated) return true;
    return !!(window.keksdose && window.keksdose.getConsent()[category] === true);
  }
  function functional() {
    ${keeps(site, 'fx_lang') ? `document.cookie = 'fx_lang=de; Max-Age=${langAge}; Path=/; SameSite=Lax';` : ''}
    ${keeps(site, 'fx_theme') ? `localStorage.setItem('fx_theme', 'light');` : ''}
    var slot = document.getElementById('video-slot');
    if (slot && !slot.firstChild) {
      var frame = document.createElement('iframe');
      frame.src = slot.getAttribute('data-src');
      frame.title = 'Video';
      slot.appendChild(frame);
    }
  }
  ${keeps(site, 'fx_tab') ? `sessionStorage.setItem('fx_tab', '1');` : ''}
  if (allowed('functional')) functional();
  document.addEventListener('keksdose:consent', function (event) {
    if (event.detail && event.detail.functional === true) functional();
  });
  var button = document.getElementById('add-to-cart');
  if (button) button.addEventListener('click', function () {
    document.cookie = 'fx_cart=1; Max-Age=${7 * DAY}; Path=/; SameSite=Lax';
    button.setAttribute('data-added', '1');
  });
  ${f.plant ? `document.cookie = '${f.plant}=1; Max-Age=${DAY}; Path=/; SameSite=Lax';` : ''}
  ${f.extra ? `document.cookie = 'fx_new=1; Max-Age=${DAY}; Path=/; SameSite=Lax';` : ''}
})();
`;
}

function shop(site, u, res) {
  const f = flags[site];
  const p = u.pathname;
  const lang = u.searchParams.get('lang') === 'en' ? 'en' : 'de';

  if (f.down) return send(res, 500, 'text/plain', 'fixture: site is down');
  if (p === '/sitemap.xml') {
    const urls = SITEMAP[site].map((x) => `  <url><loc>${at(site, x)}</loc></url>`).join('\n');
    return send(res, 200, 'application/xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`);
  }
  if (site === 'broken') return send(res, 500, 'text/plain', 'fixture: this site always fails');
  if (p === '/favicon.ico') return send(res, 204, 'image/x-icon', '');

  if (site === 'empty') {
    if (p === '/') return html(res, page(site, lang, 'Leere Seite', '<p>Diese Seite speichert nichts.</p>'));
    if (p === '/about') return html(res, page(site, lang, 'Über uns', '<p>Auch hier wird nichts gespeichert.</p>'));
    return notFound(res);
  }

  if (p === '/site.js') return js(res, siteScript(site));
  if (p === '/deep.js') return js(res, site === 'leaky' && keeps(site, 'fx_mystery') ? `document.cookie = 'fx_mystery=1; Max-Age=${DAY}; Path=/; SameSite=Lax';\n` : '\n');
  if (p === '/keksdose/keksdose-consent.js') {
    if (!existsSync(BUNDLE)) return send(res, 404, 'text/javascript', '/* dist/consent/keksdose-consent.js is not built yet */');
    // The switch "script": the same script, saying that it is another version ("none": saying nothing, as before 0.2.0).
    const bundle = readFileSync(BUNDLE, 'utf8');
    return js(res, f.script ? bundle.replaceAll(`"${VERSION}"`, f.script === 'none' ? 'void 0' : JSON.stringify(f.script)) : bundle);
  }

  // The gated shop answers an address it does not have the way a framework does: a page of its own,
  // with the banner, and the status 404. The switch "missing" makes its own pages answer like that.
  const gone = () => send(res, 404, 'text/html; charset=utf-8', page(site, lang, 'Nicht gefunden', '<p>Diese Seite gibt es nicht.</p>'));
  if (site === 'gated' && f.missing.has(p)) return gone();

  // Every shop page starts a session: an HttpOnly cookie that only the response header can set.
  const session = keeps(site, 'fx_session') ? { 'set-cookie': `fx_session=s${Date.now()}; Path=/; HttpOnly; SameSite=Lax` } : {};
  const frameUrl = `${at('media', '/frame.html')}?site=${site}`;

  if (p === '/') return html(res, page(site, lang, 'Fixture-Shop', '<p>Ein kleiner Laden als Testseite.</p>\n<button id="add-to-cart" type="button">In den Warenkorb</button>'), session);
  if (p === '/about') return html(res, page(site, lang, 'Über uns', '<p>Wir sind eine Testseite.</p>'), session);
  if (p === '/shop') return html(res, page(site, lang, 'Shop', '<p>Diese Seite steht nicht in der Sitemap.</p>'), session);
  if (p === '/video') {
    const body = site === 'leaky'
      ? `<iframe src="${frameUrl}" title="Video"></iframe>`
      : `<div id="video-slot" data-src="${frameUrl}"></div>`;
    return html(res, page(site, lang, 'Video', body), session);
  }
  // With the switch "moved", the gated shop's privacy notice has a new address that its banner's
  // config does not name. The old one sends visitors there, so the banner locks the notice.
  if (p === '/privacy' && site === 'gated' && f.moved) return send(res, 301, 'text/plain', 'moved', { location: '/legal/privacy' });
  if (p === '/privacy' || (p === '/legal/privacy' && site === 'gated' && f.moved)) {
    // The leaky site names one vendor only. The gated site names every vendor that needs consent, itself included.
    const body = site === 'leaky'
      ? '<p>Wir setzen Fixture Ads ein.</p>'
      : '<p>Der Fixture Shop setzt Google Analytics, Google, Fixture Analytics, Fixture Ads und Fixture Media ein.</p>';
    return html(res, page(site, lang, 'Datenschutz', f.says ? `${body}\n<p>${f.says}</p>` : body), session);
  }
  if (p === '/imprint' && site === 'gated') return html(res, page(site, lang, 'Impressum', '<p>Fixture Shop, Musterstraße 1, 12345 Musterstadt.</p>'), session);
  if (p === '/deep/only-in-sitemap') return html(res, page(site, lang, 'Tiefe Seite', '<p>Auf diese Seite verlinkt niemand.</p>\n<script src="/deep.js"></script>'), session);
  return site === 'gated' ? gone() : notFound(res);
}

// ---------------------------------------------------------------- third parties

// A very small stand-in for Google Tag Manager. It reads the consent commands from the
// dataLayer the way the real one does: no default means "granted", a tag with required
// consent types waits until all of them are granted.
const CONTAINERS = {
  'GTM-FXLEAKY': { site: 'leaky', tags: [{ id: 'analytics', requires: [], src: '/a.js' }, { id: 'marketing', requires: [], src: '/m.js' }] },
  'GTM-FXGATED': { site: 'gated', tags: [{ id: 'analytics', requires: ['analytics_storage'], src: '/a.js' }, { id: 'marketing', requires: ['ad_storage'], src: '/m.js' }] },
};

function tagManager(containerId) {
  const container = CONTAINERS[containerId];
  const tags = container.tags.map((t) => ({ ...t, src: `${at('tracker', t.src)}?site=${container.site}` }));
  return `(function () {
  var tags = ${JSON.stringify(tags)};
  var dl = window.dataLayer = window.dataLayer || [];
  var state = {}, hasDefault = false, fired = {};
  function read(entry) {
    if (!entry || typeof entry !== 'object' || entry[0] !== 'consent' || !entry[2]) return;
    if (entry[1] === 'default') hasDefault = true;
    for (var key in entry[2]) if (key !== 'wait_for_update' && key !== 'region') state[key] = entry[2][key];
  }
  function granted(type) { return hasDefault ? state[type] === 'granted' : true; }
  function run() {
    tags.forEach(function (tag) {
      if (fired[tag.id] || !tag.requires.every(granted)) return;
      fired[tag.id] = true;
      var s = document.createElement('script');
      s.src = tag.src;
      document.head.appendChild(s);
    });
  }
  for (var i = 0; i < dl.length; i++) read(dl[i]);
  var push = dl.push;
  dl.push = function () {
    for (var i = 0; i < arguments.length; i++) read(arguments[i]);
    var result = push.apply(dl, arguments);
    run();
    return result;
  };
  run();
})();
`;
}

function tracker(u, res) {
  const p = u.pathname;
  if (p === '/early.js') return js(res, '\n');
  if (p === '/gtm.js') {
    const id = u.searchParams.get('id');
    if (!CONTAINERS[id]) return notFound(res);
    hits.push({ host: 'tracker', path: p, site: CONTAINERS[id].site });
    return js(res, tagManager(id));
  }
  const site = knownSite(u.searchParams.get('site'));
  hits.push({ host: 'tracker', path: p, site });
  if (p === '/a.js') {
    const twoYears = 730 * DAY; // the browser caps this at 400 days
    return js(res, `(function () {
  ${keeps(site, '_ga') ? `document.cookie = '_ga=GA1.1.' + Math.floor(Math.random() * 1e9) + '.' + Math.floor(Date.now() / 1000) + '; Max-Age=${twoYears}; Path=/; SameSite=Lax';` : ''}
  ${keeps(site, '_ga_FX1234567') ? `document.cookie = '_ga_FX1234567=GS2.1.s' + Math.floor(Date.now() / 1000) + '; Max-Age=${twoYears}; Path=/; SameSite=Lax';` : ''}
  ${keeps(site, 'fx_db') ? `try { indexedDB.open('fx_db', 1); } catch (error) {}` : ''}
})();
`);
  }
  if (p === '/m.js') {
    return js(res, `(function () {
  ${keeps(site, '_gcl_au') ? `document.cookie = '_gcl_au=1.1.' + Math.floor(Math.random() * 1e9) + '; Max-Age=${90 * DAY}; Path=/; SameSite=Lax';` : ''}
  ${keeps(site, 'fx_3p') ? `new Image().src = '${at('tracker', '/pixel.gif')}?site=${site}&t=' + Date.now();` : ''}
})();
`);
  }
  if (p === '/pixel.gif') {
    const gif = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');
    return send(res, 200, 'image/gif', gif, { 'set-cookie': `fx_3p=p${Date.now()}; Max-Age=${90 * DAY}; Path=/; SameSite=None; Secure` });
  }
  return notFound(res);
}

function media(u, res) {
  if (u.pathname !== '/frame.html') return notFound(res);
  const site = knownSite(u.searchParams.get('site'));
  hits.push({ host: 'media', path: u.pathname, site });
  const cookie = keeps(site, 'fx_embed') ? { 'set-cookie': `fx_embed=1; Max-Age=${30 * DAY}; Path=/; SameSite=None; Secure` } : {};
  return html(res, '<!doctype html><html lang="de"><head><meta charset="utf-8"><title>Video</title></head><body><p>Eingebettetes Video</p></body></html>', cookie);
}

// ---------------------------------------------------------------- server

const server = http.createServer((req, res) => {
  const hostname = (req.headers.host ?? '').replace(/:\d+$/, '').toLowerCase();
  const u = new URL(req.url ?? '/', `http://${hostname || 'localhost'}`);
  try {
    if (hostname === '127.0.0.1' || hostname === 'localhost' || hostname === '[::1]') return control(u, res);
    const name = hostname.replace(/\.localhost$/, '');
    if (name === 'tracker') return tracker(u, res);
    if (name === 'media') return media(u, res);
    if (name === 'copy') return shop('gated', u, res);
    if (SITES.includes(name)) return shop(name, u, res);
    return notFound(res);
  } catch (error) {
    return send(res, 500, 'text/plain', `fixture error: ${error?.stack ?? error}`);
  }
});

server.on('error', (error) => {
  console.error(`fixture server: ${error.message}`);
  process.exit(1);
});
// "::" with dual stack serves both 127.0.0.1 (Chromium) and ::1 (Node on macOS).
server.listen(PORT, '::', () => {
  console.log(`fixture server on port ${PORT}: ${SHOPS.map((s) => at(s)).join(' · ')} · control http://127.0.0.1:${PORT}/__fixture/health`);
});
