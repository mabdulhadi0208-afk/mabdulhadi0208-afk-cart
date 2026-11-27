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

// simple product pictures for the sample data (drawn here; no brand art)
const PICS = {
  lamp: '<rect width="400" height="400" fill="#f3efe8"/><path d="M150 120h100l40 110H110z" fill="#e9b949"/><rect x="194" y="230" width="12" height="100" fill="#333"/><ellipse cx="200" cy="335" rx="70" ry="14" fill="#333"/>',
  shoe: '<rect width="400" height="400" fill="#eef3f8"/><path d="M60 250q10-70 70-80l60 30q60 20 120 20 40 10 40 50v20H60z" fill="#4f7dff"/><path d="M60 290h290v22H60z" fill="#fff"/><path d="M150 200l40 30M170 190l40 30" stroke="#fff" stroke-width="6"/>',
  mug: '<rect width="400" height="400" fill="#f6eef0"/><rect x="120" y="140" width="140" height="160" rx="18" fill="#e5487d"/><path d="M260 175h30a30 30 0 0 1 0 60h-30" fill="none" stroke="#e5487d" stroke-width="18"/><rect x="120" y="140" width="140" height="26" rx="10" fill="#fff" opacity=".4"/>',
  phones: '<rect width="400" height="400" fill="#eef0f3"/><path d="M110 230a90 90 0 0 1 180 0" fill="none" stroke="#2a2f3a" stroke-width="22"/><rect x="88" y="220" width="56" height="90" rx="22" fill="#2a2f3a"/><rect x="256" y="220" width="56" height="90" rx="22" fill="#2a2f3a"/>',
  plant: '<rect width="400" height="400" fill="#eef6ef"/><path d="M200 230c-60-20-80-80-60-120 40 10 60 60 60 120zM200 230c60-20 80-80 60-120-40 10-60 60-60 120z" fill="#2fb67c"/><path d="M140 230h120l-15 90h-90z" fill="#c96f45"/>',
  bag: '<rect width="400" height="400" fill="#f5efe6"/><path d="M110 160h180l20 160H90z" fill="#8a5a3c"/><path d="M160 160v-20a40 40 0 0 1 80 0v20" fill="none" stroke="#5b3a26" stroke-width="12"/>',
};
const svg = (k) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400">${PICS[k]}</svg>`;

function seed(base) {
  const now = Date.now(), H1 = 3600e3, D = 864e5;
  const hist = (pts) => pts.map(([d, p]) => ({ t: now - d * D, p, a: 'in' }));
  const item = (id, name, store, host, pic, price, first, pts, extra = {}) => ({ id, name, url: `https://${host}/p/${id}`, image: `${base}/pic/${pic}.svg`, brand: '', store, host, price, currency: 'USD', availability: 'in', first, low: Math.min(...pts.map(x => x[1])), high: Math.max(...pts.map(x => x[1])), history: hist(pts), added: now - 20 * D, checked: now - 2 * H1, collection: '', notify: true, ...extra });
  const saved = [
    item('s1', 'Halo Wireless Headphones, Noise Cancelling', 'Best Buy', 'bestbuy.com', 'phones', 249, 329, [[20, 329], [14, 329], [9, 299], [4, 279], [1, 249]], { droppedAt: now - H1 * 5, collection: 'Wishlist' }),
    item('s2', 'Strata Running Shoe', 'Nike', 'nike.com', 'shoe', 98, 130, [[18, 130], [12, 130], [6, 112], [2, 98]], { droppedAt: now - D }),
    item('s3', 'Brass Arc Table Lamp', 'West Elm', 'westelm.com', 'lamp', 189, 189, [[15, 189], [8, 199], [3, 189]], { collection: 'Living room' }),
    item('s4', 'Speckled Stoneware Mug, Set of 4', 'Etsy', 'etsy.com', 'mug', 46, 42, [[10, 42], [5, 44], [1, 46]], { collection: 'Gifts' }),
    item('s5', 'Fiddle Leaf Fig in Terracotta Pot', 'IKEA', 'ikea.com', 'plant', 34.99, 34.99, [[7, 34.99], [1, 34.99]], { availability: 'out', collection: 'Living room' }),
    item('s6', 'Weekender Leather Duffel', 'Etsy', 'etsy.com', 'bag', 212, 260, [[25, 260], [16, 240], [7, 225], [2, 212]], { droppedAt: now - 3 * D, collection: 'Wishlist' }),
  ];
  const ev = (list) => list.map(([d, status, text]) => ({ t: now - d * H1, status, text }));
  const orders = [
    { id: 'o1', name: 'Halo Wireless Headphones', shop: 'Best Buy', host: 'bestbuy.com', orderNo: 'BBY01-8061', url: '', items: [{ name: 'Halo Wireless Headphones', image: `${base}/pic/phones.svg`, qty: 1 }], number: '1Z999AA10123456784', carrier: 'ups', link: '', status: 'out', statusText: 'Out for delivery', eta: 'Today', events: ev([[50, 'placed', 'Order placed'], [30, 'transit', 'On the way'], [3, 'out', 'Out for delivery']]), added: now - 50 * H1, checked: now - 0.4 * H1, delivered: 0, archived: false, source: 'auto' },
    { id: 'o2', name: 'Strata Running Shoe', shop: 'Nike', host: 'nike.com', orderNo: 'C01209931', url: '', items: [], number: '9400111899223197428490', carrier: 'usps', link: '', status: 'transit', statusText: 'On the way', eta: 'Thu, Dec 4', events: ev([[40, 'placed', 'Order placed'], [20, 'transit', 'On the way']]), added: now - 40 * H1, checked: now - 1.2 * H1, delivered: 0, archived: false, source: 'auto' },
    { id: 'o3', name: 'Parcel from Royal Mail', shop: 'Royal Mail', host: '', orderNo: '', url: '', items: [], number: 'RR123456789GB', carrier: 'royalmail', link: '', status: 'placed', statusText: 'Waiting for news', eta: '', events: ev([[5, 'placed', 'Waiting for news']]), added: now - 5 * H1, checked: now - 1 * H1, delivered: 0, archived: false, source: 'manual' },
    { id: 'o4', name: 'Speckled Stoneware Mug, Set of 4', shop: 'Etsy', host: 'etsy.com', orderNo: '3120994571', url: '', items: [], number: '771234567890', carrier: 'fedex', link: '', status: 'delivered', statusText: 'Delivered', eta: '', events: ev([[120, 'placed', 'Order placed'], [90, 'transit', 'On the way'], [30, 'out', 'Out for delivery'], [26, 'delivered', 'Delivered']]), added: now - 120 * H1, checked: now - 26 * H1, delivered: now - 26 * H1, archived: false, source: 'auto' },
  ];
  const recent = saved.slice(0, 5).map((s, i) => ({ url: s.url, name: s.name, image: s.image, price: s.price, currency: 'USD', store: s.store, host: s.host, t: now - i * H1 })).concat([{ url: 'https://www.uniqlo.com/p/1', name: 'Ultra Light Down Jacket', image: `${base}/pic/bag.svg`, price: 69.9, currency: 'USD', store: 'Uniqlo', host: 'uniqlo.com', t: now - 8 * H1 }]);
  const dir = path.join(prof, 'data'); fs.mkdirSync(dir, { recursive: true });
  const w = (n, v) => fs.writeFileSync(path.join(dir, n + '.json'), JSON.stringify(v));
  w('saved', saved); w('orders', orders); w('recent', recent);
  w('favorites', ['amazon.com', 'etsy.com', 'nike.com', 'ikea.com', 'sephora.com', 'bestbuy.com', 'zara.com', 'westelm.com']);
  w('settings', { collections: ['Wishlist', 'Living room', 'Gifts'] });
}

app.whenReady().then(async () => {
  const { server } = require('../src/selftest');
  const { srv, base } = await server();
  // the fake store server also serves the sample pictures
  const orig = srv.listeners('request')[0];
  srv.removeAllListeners('request');
  srv.on('request', (req, res) => { const m = /^\/pic\/(\w+)\.svg$/.exec(req.url); if (m && PICS[m[1]]) { res.writeHead(200, { 'Content-Type': 'image/svg+xml' }); return res.end(svg(m[1])); } orig(req, res); });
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
    await shot('home', [go('home')]);
    await shot('stores', [go('stores')]);
    await shot('saved', [go('saved')]);
    await shot('orders', [go('orders')]);
    await shot('order-details', [go('orders'), `window.__drop.openOrderSheet('o2')`]);
    await js(`window.__drop.closeSheet()`); await wait(500);
    await shot('search', [`window.__drop.S.searchQ = 'wireless headphones'; window.__drop.S.view = 'search'; window.__drop.render()`]);
    await shot('settings', [go('settings')]);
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
