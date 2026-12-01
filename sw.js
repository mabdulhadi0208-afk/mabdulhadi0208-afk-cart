'use strict';
// 1.10.6: Drop on the web's service worker (the owner: "make it load everything in 0.4, 0.3, 0.2, or 0.1 seconds").
// build.js writes the version and the list of files into this copy (VERSION, SHELL). A repeat visit paints from here at
// once, even offline:
//   the page itself (index.html)      stale-while-revalidate: the kept copy at once, a fresh one fetched behind it
//   the app's files (?v=<version>)    from the cache: a new release has a new ?v, so they are never stale
//   logos, directory chunks, fonts    from the cache once seen
//   feed-snapshot.json                stale-while-revalidate (it changes once a day)
//   product pictures (cdn.shopify)    from the cache once seen, at most 400 kept
// No stale-forever: the browser checks this file on every visit; a new release installs beside the old one and takes
// over when the old tabs are gone (it never swaps files under a page that is open), then drops the old caches.
const VERSION = "1.10.6";
const SHELL = ["./","app.css?v=1.10.6","web.css?v=1.10.6","account.css?v=1.10.6","lib.js?v=1.10.6","shopify.js?v=1.10.6","currency.js?v=1.10.6","taste.js?v=1.10.6","search.js?v=1.10.6","data.js?v=1.10.6","sync.js?v=1.10.6","shim.js?v=1.10.6","sync-web.js?v=1.10.6","jelly.js?v=1.10.6","uisounds.js?v=1.10.6","account.js?v=1.10.6","app.js?v=1.10.6","fonts/geist-ext.woff2","fonts/geist.woff2","fonts/instrument-serif-italic.woff2","fonts/instrument-serif.woff2","icon.png"];
const CACHE = 'drop-shell-' + VERSION, PICS = 'drop-pics', PICS_MAX = 400;

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).catch(() => {}));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('drop-shell-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
const fresh = (req, c) => fetch(req).then(r => { if (r && r.ok) c.put(req, r.clone()).catch(() => {}); return r; });
async function swr(req) {
  const c = await caches.open(CACHE), hit = await c.match(req, { ignoreVary: true });
  const net = fresh(req, c).catch(() => null);
  return hit || (await net) || new Response('', { status: 504 });
}
async function cacheFirst(req, name = CACHE) {
  const c = await caches.open(name), hit = await c.match(req, { ignoreVary: true });
  if (hit) return hit;
  const r = await fetch(req);
  if (r && (r.ok || r.type === 'opaque')) {
    c.put(req, r.clone()).catch(() => {});
    if (name === PICS) c.keys().then(ks => { if (ks.length > PICS_MAX) for (const k of ks.slice(0, ks.length - PICS_MAX)) c.delete(k); }).catch(() => {});
  }
  return r;
}
self.addEventListener('fetch', (e) => {
  const req = e.request; if (req.method !== 'GET') return;
  const u = new URL(req.url);
  if (u.origin === self.location.origin) {
    if (req.mode === 'navigate' || u.pathname.endsWith('/') || u.pathname.endsWith('/index.html')) { e.respondWith(swr(new Request(u.origin + u.pathname.replace(/index\.html$/, ''), { credentials: 'same-origin' }))); return; }
    if (u.pathname.endsWith('/feed-snapshot.json')) { e.respondWith(swr(req)); return; }
    if (u.search.includes('v=') || /\/(logos|fonts|more|google)\//.test(u.pathname) || /\.(png|woff2|svg)$/.test(u.pathname)) { e.respondWith(cacheFirst(req)); return; }
    return;
  }
  if (u.hostname === 'cdn.shopify.com' && req.destination === 'image') e.respondWith(cacheFirst(req, PICS).catch(() => fetch(req)));
});
