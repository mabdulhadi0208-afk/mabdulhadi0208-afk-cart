'use strict';
// 1.10.6: the web speed probe (the owner: "make it load everything in 0.4, 0.3, 0.2, or 0.1 seconds"). Serves a built
// Drop web site (node scripts/web/build.js <dir>) from 127.0.0.1 the way GitHub Pages does (Cache-Control: max-age=600,
// gzip), opens it in Chromium with Playwright and a throttled network (Chrome DevTools network emulation), and answers
// every store, picture and rates request from a local fake with the profile's latency, so runs compare. It measures a
// first visit (cold: empty cache, no service worker) and a repeat visit (warm, same profile):
//   fcp       first contentful paint, ms from navigation start
//   useful    the hero's title and real product tiles on screen
//   discover  the hero picture and the first 8 feed tiles with their pictures loaded
//   longest   the longest main-thread task during load, ms
//   kb        bytes the page took from the site itself (after gzip)
// Run: node scripts/web-perf.js <site>/drop [--assert]       (needs playwright or playwright-core, and a Chrome:
//   DROP_CHROME=/path/to/chrome, default /usr/bin/google-chrome; DROP_PERF_PROFILES=broadband,4g)
// Profiles: broadband (40 ms RTT, 50 Mbit/s) and 4g (150 ms RTT, 9 Mbit/s). Fake stores and pictures answer after the
// RTT (four times for the first request to a host: DNS, TCP, TLS, the answer) plus 60 ms of server time.
// Every https host is pointed at a local HTTPS server on port 443 (Chrome's --host-resolver-rules, a throwaway
// self-signed certificate made with openssl), so the browser's own HTTP cache and the service worker behave as they
// do for real (request interception would turn the cache off). Needs to bind port 443 (root, or a container).
const http = require('http');
const zlib = require('zlib');
const fs = require('fs');
const path = require('path');
const { fakeShopify, svg, PICS } = require('./sample');
let pw; try { pw = require('playwright-core'); } catch { try { pw = require('playwright'); } catch { console.log('web perf: SKIP (playwright is not installed)'); process.exit(0); } }

const PROFILES = { broadband: { rtt: 40, down: 50e6 / 8, up: 10e6 / 8 }, '4g': { rtt: 150, down: 9e6 / 8, up: 3e6 / 8 } };
const TARGET = { warmFcp: 200, warmDiscover: 200, coldUseful: 400 };
const TOL = Number(process.env.DROP_PERF_TOL || 1.5);
const site = process.argv.slice(2).find(a => !a.startsWith('--'));
const ASSERT = process.argv.includes('--assert');
if (!site) { console.log('usage: node scripts/web-perf.js <built site>/drop [--assert]'); process.exit(1); }
const log = (s) => { console.log(s); try { fs.appendFileSync('/tmp/drop-web-perf.log', s + '\n'); } catch {} };
const wait = (ms) => new Promise(r => setTimeout(r, ms));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.webp': 'image/webp', '.woff2': 'font/woff2', '.png': 'image/png', '.json': 'application/json', '.jpg': 'image/jpeg', '.txt': 'text/plain' };
let siteBytes = 0;
const srv = http.createServer((q, r) => {
  let p = decodeURIComponent(q.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html';
  const f = path.join(site, path.normalize(p).replace(/^(\.\.[/\\])+/, ''));
  fs.readFile(f, (e, b) => {
    if (e) { r.writeHead(404); return r.end(); }
    const type = TYPES[path.extname(f)] || 'application/octet-stream';
    const h = { 'Content-Type': type, 'Cache-Control': 'max-age=600' };
    if (/text|javascript|json/.test(type) && /gzip/.test(q.headers['accept-encoding'] || '')) { b = zlib.gzipSync(b, { level: 6 }); h['Content-Encoding'] = 'gzip'; }
    siteBytes += b.length; r.writeHead(200, h); r.end(b);
  });
});
const https = require('https');
const os = require('os');
let tls = null;
try {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'drop-perf-tls-'));
  require('child_process').execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', path.join(d, 'k.pem'), '-out', path.join(d, 'c.pem'), '-days', '2', '-subj', '/CN=drop-perf'], { stdio: 'ignore' });
  tls = { key: fs.readFileSync(path.join(d, 'k.pem')), cert: fs.readFileSync(path.join(d, 'c.pem')) };
} catch { console.log('web perf: SKIP (openssl is needed for the fake stores)'); process.exit(0); }
let P = null; const seen = new Set();
const fakes = https.createServer(tls, async (q, r) => {
  const u = new URL(q.url, 'https://' + q.headers.host); const first = !seen.has(u.hostname); seen.add(u.hostname);
  await wait((first ? 4 : 1) * (P ? P.rtt : 0) + 60);
  const a = fakeAnswer(u);
  if (!a) { r.writeHead(404, { 'Access-Control-Allow-Origin': '*' }); return r.end(); }
  r.writeHead(200, { 'Content-Type': a.type, 'Access-Control-Allow-Origin': '*', 'Cache-Control': a.type.startsWith('image') ? 'max-age=31536000' : 'max-age=60' }); r.end(a.body);
});
const RATES = { result: 'success', base_code: 'USD', time_last_update_unix: Math.floor(Date.now() / 1000), rates: { USD: 1, EUR: 0.92, GBP: 0.78, JPY: 155, CAD: 1.4, AUD: 1.5 } };
function fakeAnswer(u) {
  if (/er-api|frankfurter/.test(u.hostname)) return { type: 'application/json', body: JSON.stringify(RATES) };
  if (u.hostname === 'cdn.shopify.com') { const pic = /\/pic\/(\w+)\.svg$/.exec(u.pathname); return { type: 'image/svg+xml', body: svg(pic && PICS[pic[1]] ? pic[1] : Object.keys(PICS)[u.pathname.length % 6]) }; }
  const j = fakeShopify('https://cdn.shopify.com/fake', u.hostname, u.pathname, u.searchParams);
  return j ? { type: 'application/json', body: JSON.stringify(j) } : null;
}

async function visit(ctx, opts) {
  const pg = await ctx.newPage();
  const cdp = await ctx.newCDPSession(pg);
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: P.rtt, downloadThroughput: P.down, uploadThroughput: P.up });
  await pg.addInitScript(() => { window.__lt = []; try { new PerformanceObserver(l => { for (const e of l.getEntries()) window.__lt.push(e.duration); }).observe({ type: 'longtask', buffered: true }); } catch {} try { localStorage.setItem('dropweb:popupSeen', 'true'); } catch {} });
  siteBytes = 0;
  await pg.goto(`http://127.0.0.1:${srv.address().port}/`, { waitUntil: 'commit' });
  const useful = `!!document.querySelector('#hero .hs:not(.sk) h1') && document.querySelectorAll('#feed .pc:not(.skel)').length >= 4`;
  // "a full Discover screen": the hero's picture, and every picture in the first screen (category chips, any tiles), loaded
  const full = `(() => { const h = document.querySelector('#hero .hs.on img'); if (!(h && h.complete && h.naturalWidth)) return false; const H = innerHeight; const vis = [...document.querySelectorAll('#view img')].filter(i => { const r = i.getBoundingClientRect(); return r.width > 0 && r.top < H - 24 && r.bottom > 0; }); return document.querySelectorAll('#feed .pc:not(.skel)').length >= 4 && vis.every(i => i.complete); })()`; // a picture that failed (a missing logo) has settled too: Drop shows its letter tile
  // both are timed in the page's own clock (performance.now() from navigation start), polled every frame
  const times = await pg.evaluate(`new Promise(res => { let u = 0, f = 0; const t0 = performance.now(); const tick = () => { const now = performance.now(); if (!u && (${useful})) u = now; if (!f && (${full})) f = now; if ((u && f) || now - t0 > 15000) return res({ u: Math.round(u), f: Math.round(f) }); requestAnimationFrame(tick); }; tick(); })`).catch(() => ({ u: 0, f: 0 }));
  await wait(400);
  const m = await pg.evaluate(() => { const p = performance.getEntriesByName('first-contentful-paint')[0]; return { fcp: p ? Math.round(p.startTime) : 0, longest: Math.round(Math.max(0, ...(window.__lt || []))), sw: !!(navigator.serviceWorker && navigator.serviceWorker.controller) }; });
  const out = { fcp: m.fcp, useful: times.u, discover: times.f, longest: m.longest, kb: Math.round(siteBytes / 1024), sw: m.sw };
  if (!times.f && process.env.DROP_PERF_DEBUG) out.why = await pg.evaluate(() => { const h = document.querySelector('#hero .hs.on img'); const H = innerHeight; return { hero: h ? [h.src.slice(0, 80), h.complete, h.naturalWidth] : null, vis: [...document.querySelectorAll('#view img')].filter(i => { const r = i.getBoundingClientRect(); return r.width > 0 && r.top < H - 24 && r.bottom > 0; }).filter(i => !i.complete).map(i => i.src.slice(0, 90) + " " + i.loading + " " + JSON.stringify(i.getBoundingClientRect().top)).slice(0, 4), tiles: document.querySelectorAll('#feed .pc:not(.skel)').length }; });
  if (process.env.DROP_PERF_DEBUG) out.res = await pg.evaluate(() => performance.getEntriesByType('resource').filter(e => e.responseEnd < 1500).map(e => e.name.replace(/^.*\//, '').slice(0, 40) + ' ' + Math.round(e.startTime) + '-' + Math.round(e.responseEnd)));
  if (opts.keep) await wait(opts.keep); // the service worker installs and the caches fill before the repeat visit
  await pg.close();
  return out;
}

srv.listen(0, '127.0.0.1', async () => {
  try { fs.writeFileSync('/tmp/drop-web-perf.log', ''); } catch {}
  await new Promise((res, rej) => fakes.once('error', rej).listen(443, '127.0.0.1', res)).catch((e) => { console.log('web perf: SKIP (cannot listen on 443: ' + e.code + ')'); process.exit(0); });
  const browser = await pw.chromium.launch({ executablePath: process.env.DROP_CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox', '--ignore-certificate-errors', '--host-resolver-rules=MAP * 127.0.0.1, EXCLUDE localhost'], proxy: undefined, env: { ...process.env, HTTPS_PROXY: '', HTTP_PROXY: '', https_proxy: '', http_proxy: '' } });
  const all = {}; let bad = 0;
  for (const name of (process.env.DROP_PERF_PROFILES || Object.keys(PROFILES).join(',')).split(',')) {
    P = PROFILES[name]; seen.clear();
    const ctx = await browser.newContext({ viewport: { width: 1320, height: 860 }, serviceWorkers: 'allow', ignoreHTTPSErrors: true });
    const cold = await visit(ctx, { keep: 2500 });
    const warm = await visit(ctx, {});
    await ctx.close();
    all[name] = { cold, warm };
    log(`WEBPERF ${name} cold ${JSON.stringify(cold)}`);
    log(`WEBPERF ${name} warm ${JSON.stringify(warm)}`);
  }
  if (ASSERT && all.broadband) {
    const b = all.broadband, chk = (c, what) => { log(`${c ? 'PASS' : 'FAIL'} ${what}`); if (!c) bad++; };
    chk(b.warm.fcp && b.warm.fcp <= TARGET.warmFcp * TOL, `web warm: first paint ${b.warm.fcp} ms (target ${TARGET.warmFcp}, tolerance x${TOL})`);
    chk(b.warm.discover && b.warm.discover <= TARGET.warmDiscover * TOL, `web warm: Discover with products and pictures ${b.warm.discover} ms (target ${TARGET.warmDiscover}, tolerance x${TOL})`);
    chk(b.cold.useful && b.cold.useful <= TARGET.coldUseful * TOL, `web cold: useful content ${b.cold.useful} ms (target ${TARGET.coldUseful}, tolerance x${TOL})`);
    chk(b.warm.sw, 'web warm: the service worker serves the repeat visit');
  }
  log(`web perf: ${bad ? bad + ' failed' : 'done'}`);
  await browser.close(); srv.close(); fakes.close(); process.exit(bad ? 1 : 0);
});
