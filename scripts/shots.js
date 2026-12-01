'use strict';
// Screenshots of every main screen, light and dark, from the real app with sample data and a local fake store.
// Run: node scripts/shots-run.js [outDir]   (or: xvfb-run -a npx electron scripts/shots.js --no-sandbox)
// Writes PNGs at 2x to $DROP_SHOTS (default /tmp/drop-shots).
process.env.DROP_HOOKS = '1';
process.env.DROP_OFFLINE = '1';
const { app, nativeTheme } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');

app.commandLine.appendSwitch('force-device-scale-factor', '2');
const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'drop-shots-'));
app.setPath('userData', prof);
const OUT = process.env.DROP_SHOTS || '/tmp/drop-shots';
const W = 1440, H = 900;
const wait = (ms) => new Promise(r => setTimeout(r, ms));
app.on('window-all-closed', () => {});

const { seed: seedProfile } = require('./sample');
const seed = (base) => seedProfile(prof, base);

app.whenReady().then(async () => {
  const { server } = require('../src/selftest');
  const { srv, base } = await server();
  // the fake store server also serves the sample pictures and a fake Shopify for Discover, stores and products
  require('./sample').hook(srv, base);
  seed(base);
  const M = require('../src/main.js');
  await wait(300);
  fs.mkdirSync(OUT, { recursive: true });
  const ONLY = (process.env.DROP_ONLY || '').split(',').filter(Boolean);
  for (const theme of (process.env.DROP_THEME ? [process.env.DROP_THEME] : ['light', 'dark'])) {
    nativeTheme.themeSource = theme;
    const win = M.createWindow({ width: W, height: H, show: true });
    win.webContents.on('console-message', (_e, level, msg) => { if (level >= 2) console.log('console', level, msg); });
    const js = (c) => win.webContents.executeJavaScript(c);
    for (let i = 0; i < 100 && !(await js('!!window.__drop').catch(() => false)); i++) await wait(100);
    // close the first-run welcome (it gets its own shot)
    for (let i = 0; i < 40 && !(await js(`!!document.querySelector('[data-intro-done]')`)); i++) await wait(100);
    await js(`document.querySelector('[data-intro-done]') && document.querySelector('[data-intro-done]').click(); 1`);
    await wait(700);
    const settle = () => js(`new Promise(r => { for (const a of document.getAnimations()) { const t = a.effect && a.effect.getTiming(); if (t && t.iterations !== Infinity) { try { a.finish(); } catch {} } } requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 400))); setTimeout(r, 1500); })`).catch(() => {});
    const shot = async (name, steps, ms = 1300) => {
      if (ONLY.length && !ONLY.includes(name)) return;
      for (const s of steps) { await js(s + ';1').catch(e => console.log('step failed', name, e.message)); await wait(350); }
      await wait(ms); await settle();
      const img = await win.webContents.capturePage();
      const f = path.join(OUT, `drop-${name}-${theme}.png`);
      fs.writeFileSync(f, img.toPNG()); console.log('saved', f);
    };
    const go = (v) => `window.__drop.go('${v}')`;
    await shot('home', [go('home')], 2500);
    await shot('home-feed', [go('home'), `(() => { const f = document.getElementById('feed-cats'); if (f) document.getElementById('view').scrollTop = f.offsetTop - 120; })()`], 1500);
    await shot('home-desk', [go('settings'), go('home'), `document.getElementById('view').scrollTop = document.getElementById('home-top').offsetTop - 40`], 1500);
    await shot('search-panel', [go('home'), `document.getElementById('q-trig').click()`], 600);
    await js(`window.__drop && document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))`); await wait(300);
    await shot('search-suggest', [go('home'), `document.getElementById('q-trig').click()`, `(() => { const q = document.getElementById('q'); q.value = 'lam'; q.dispatchEvent(new Event('input')); })()`], 600);
    await js(`window.__drop && document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); document.getElementById('q').value = ''; 1`); await wait(300);
    await shot('store', [`window.__drop.openNativeStore('allbirds.com')`], 2500);
    await shot('product', [`window.__drop.go('home')`, `window.__drop.openNativeStore('allbirds.com')`, `setTimeout(() => document.querySelector('#sgrid .pc-open') && document.querySelector('#sgrid .pc-open').click(), 1200)`], 3000);
    // 1.9: the immersive gallery (the product's pictures full window)
    await shot('immersive', [`window.__drop.go('home')`, `window.__drop.openNativeStore('allbirds.com')`, `setTimeout(() => document.querySelector('#sgrid .pc-open') && document.querySelector('#sgrid .pc-open').click(), 1200)`, `setTimeout(() => document.querySelector('[data-imm-open]') && document.querySelector('[data-imm-open]').click(), 3200)`], 4200);
    await js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))`); await wait(700);
    await shot('store-other', [`window.__drop.go('home')`, `window.__drop.openNativeStore('amazon.com')`]);
    await shot('stores', [go('stores')]);
    await shot('saved', [go('saved')]);
    await shot('orders', [go('orders')]);
    await shot('order-details', [go('orders'), `window.__drop.openOrderSheet('o2')`]);
    await js(`window.__drop.closeSheet()`); await wait(500);
    await shot('search', [`window.__drop.S.srch = null; window.__drop.S.searchQ = 'lamp'; window.__drop.S.view = 'search'; window.__drop.render()`], 2500);
    // 1.9.2: a brand search (exact model number first, close matches after) and the panel suggesting real product titles
    await shot('search-brand', [`window.__drop.S.srch = null; window.__drop.S.searchQ = 'nike mind 001'; window.__drop.S.view = 'search'; window.__drop.render()`], 3500);
    await shot('search-store', [`window.__drop.S.srch = null; window.__drop.S.searchQ = 'prodirect'; window.__drop.S.view = 'search'; window.__drop.render()`], 3500); // 1.10.3: a store's name: the store, stores like it, its best sellers
    await shot('search-titles', [`document.getElementById('q-trig').click()`, `(() => { const q = document.getElementById('q'); q.value = 'nike'; q.dispatchEvent(new Event('input')); })()`], 600);
    await js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); document.getElementById('q').value = ''; 1`); await wait(300);
    await shot('settings', [go('settings')]);
    await shot('currency', [go('settings'), `void window.__drop.currencyPicker()`], 800);
    await js(`document.querySelector('[data-dlg]') && document.querySelector('[data-dlg]').click()`); await wait(400);
    // Shop: a real page in the browser. A window capture does not include the page's own view, so its picture is laid in
    if (!ONLY.length || ONLY.includes('shop')) {
      const id = M.openTab(base + '/store.html');
      await js(go('shop'));
      for (let i = 0; i < 80 && !(M.tabs.get(id) && M.tabs.get(id).product); i++) await wait(150);
      await wait(1200);
      const t = M.tabs.get(id);
      const pg = await t.view.webContents.capturePage();
      const data = pg.toDataURL();
      win.contentView.removeChildView(t.view);
      await js(`(() => { const b = document.getElementById('bview'); b.innerHTML = '<img src="${data}" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover;object-position:top left">'; })()`);
      await shot('shop', [], 600);
      M.closeTab(id);
    }
    await shot('welcome', [`void window.__drop.intro('welcome')`], 1600);
    await js(`document.querySelector('[data-intro-done]') && document.querySelector('[data-intro-done]').click()`); await wait(700);
    await shot('whats-new', [`void window.__drop.intro('whatsnew')`], 1600);
    await js(`document.querySelector('[data-intro-done]') && document.querySelector('[data-intro-done]').click()`); await wait(700);
    await shot('update', [go('home'), `window.__drop.renderUpd({ status: 'ready', latest: 'v1.0.1', current: '1.0.0', progress: 100 })`]);
    win.destroy();
    await wait(300);
  }
  srv.close();
  app.exit(0);
});
