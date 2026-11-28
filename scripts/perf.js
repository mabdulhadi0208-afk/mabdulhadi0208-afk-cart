'use strict';
// The performance check: boots the real app with the sample data, then for each main screen measures
//   switch  ms from asking for the screen to the second frame after it is painted
//   scroll  frame times while the mouse wheel scrolls the screen for about two seconds (real wheel events)
// Run: xvfb-run -a npx electron scripts/perf.js --no-sandbox   (prints a table, and JSON to $DROP_PERF if set)
// Numbers under xvfb (software rendering) are slower than a real Mac; compare runs on the same machine.
process.env.DROP_HOOKS = '1';
process.env.DROP_OFFLINE = '1';
const { app } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');

const prof = process.env.DROP_PERF_PROFILE || fs.mkdtempSync(path.join(os.tmpdir(), 'drop-perf-')); // reuse a profile to measure a relaunch (warm cache)
fs.mkdirSync(prof, { recursive: true });
app.setPath('userData', prof);
app.on('window-all-closed', () => {});
const wait = (ms) => new Promise(r => setTimeout(r, ms));
const VIEWS = (process.env.DROP_PERF_VIEWS || 'home,stores,saved,orders,settings').split(',');

app.whenReady().then(async () => {
  const { PICS, svg, seed } = require('./sample');
  const { server } = require('../src/selftest');
  const { srv, base } = await server();
  if (require('./sample').hook) require('./sample').hook(srv, base); // pictures and, in 1.3, a fake Shopify
  else { const orig = srv.listeners('request')[0]; srv.removeAllListeners('request'); srv.on('request', (req, res) => { const m = /^\/pic\/(\w+)\.svg$/.exec(req.url); if (m && PICS[m[1]]) { res.writeHead(200, { 'Content-Type': 'image/svg+xml' }); return res.end(svg(m[1])); } orig(req, res); }); }
  seed(prof, base);
  const M = require('../src/main.js');
  const win = M.createWindow({ width: 1320, height: 860, show: true });
  const js = (c) => win.webContents.executeJavaScript(c);
  const tBoot = Date.now();
  for (let i = 0; i < 2000 && !(await js(`document.querySelectorAll('#feed .pc:not(.skel)').length > 0`).catch(() => false)); i++) await wait(5);
  const feedBoot = Date.now() - tBoot;
  await js(`window.__perfFeed = ${feedBoot}; 1`);
  await wait(800);
  await js(`document.querySelector('[data-intro-done]') && document.querySelector('[data-intro-done]').click(); 1`);
  await wait(1200);
  const out = {};
  // load times: Discover's first products (the boot above was cold; this measures a fresh feed after a category round trip),
  // a store page, a product page. DROP_FAKE_MS adds network latency to each fake Shopify answer.
  const until = (cond) => js(`new Promise(r => { const t0 = performance.now(); const f = () => (${cond}) ? r(performance.now() - t0) : setTimeout(f, 5); f(); })`);
  out.load = {
    feedColdMs: +(await js('window.__perfFeed || 0')).toFixed(0),
    storeMs: +(await js(`(window.__drop.openNativeStore('allbirds.com'), 0)`), await until(`document.querySelectorAll('#sgrid .pc:not(.skel)').length >= 2`)).toFixed(0),
  };
  await js(`window.__drop.go('home')`); await wait(300);
  await js(`window.__drop.openNativeStore('gymshark.com'.replace('gymshark.com', window.__drop.S.stores.filter(s => s.shopify)[3].domain))`); await until(`document.querySelectorAll('#sgrid .pc-open').length >= 2`);
  out.load.productMs = +(await js(`new Promise(r => { const t0 = performance.now(); document.querySelector('#sgrid .pc-open').click(); const f = () => document.querySelector('.pp-info .pill') && !/Checking/.test(document.querySelector('.pp-info .pill').textContent) ? r(performance.now() - t0) : setTimeout(f, 5); f(); })`)).toFixed(0);
  out.load.productFirstPaintMs = +(await js(`(window.__drop.back(), new Promise(r => { const t0 = performance.now(); document.querySelector('#sgrid .pc-open').click(); requestAnimationFrame(() => r(performance.now() - t0)); }))`)).toFixed(0);
  console.log('PERF load', JSON.stringify(out.load));
  await js(`window.__drop.go('home')`); await wait(300);
  for (const v of VIEWS) {
    const sw = [];
    for (let k = 0; k < 4; k++) {
      await js(`window.__drop.go('${v === 'home' ? 'settings' : 'home'}')`); await wait(500);
      sw.push(await js(`new Promise(r => { const t0 = performance.now(); window.__drop.go('${v}'); requestAnimationFrame(() => requestAnimationFrame(() => r(performance.now() - t0))); })`));
    }
    await wait(1500);
    // frame times during real wheel scrolling over the middle of the screen
    await js(`window.__pf = []; (() => { let last = performance.now(); const f = (t) => { window.__pf.push(t - last); last = t; if (window.__pf.length < 400) requestAnimationFrame(f); }; requestAnimationFrame(f); })(); 1`);
    const b = win.getContentBounds();
    for (let i = 0; i < 120; i++) {
      win.webContents.sendInputEvent({ type: 'mouseWheel', x: Math.round(b.width * 0.6), y: Math.round(b.height * 0.55), deltaX: 0, deltaY: i < 60 ? -90 : 90, canScroll: true });
      await wait(16);
    }
    await wait(300);
    const fr = (await js('window.__pf')).slice(2);
    const sorted = [...fr].sort((a, c) => a - c);
    const med = (a) => a.length ? a[Math.floor(a.length / 2)] : 0;
    out[v] = {
      switchMs: +med([...sw].sort((a, c) => a - c)).toFixed(1),
      frames: fr.length,
      frameMs: +(fr.reduce((a, c) => a + c, 0) / Math.max(1, fr.length)).toFixed(1),
      p95Ms: +(sorted[Math.floor(sorted.length * 0.95)] || 0).toFixed(1),
      longFrames: fr.filter(x => x > 50).length,
      nodes: await js(`document.getElementById('view').getElementsByTagName('*').length`),
    };
    console.log('PERF', v, JSON.stringify(out[v]));
  }
  if (process.env.DROP_PERF) fs.writeFileSync(process.env.DROP_PERF, JSON.stringify(out, null, 1));
  srv.close();
  app.exit(0);
});
