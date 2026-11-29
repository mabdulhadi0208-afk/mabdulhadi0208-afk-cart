'use strict';
// The flow-hover contrast check (1.7, like Lumen's flow451): in the real app with sample data, light and dark, it
// hovers every kind of button, chip, tab and menu item that has a flow fill on every main screen, lets the fill grow
// all the way, and checks that every label, number, key cap and icon stroke inside reads against the fill (3:1 or
// better). 1.7.1 (the Koi giant-disc bug): at full fill it also checks that no painted fill escapes the button's own
// rounded box: it captures the area around the button with the fill and with only that fill hidden, and any changed
// pixel outside the rounded box is a leak (a probe button with no clipping proves the check can see one).
// Run: node scripts/flow-run.js   (or: xvfb-run -a npx electron scripts/flow.js --no-sandbox)
// Prints PASS and FAIL lines and writes them to /tmp/drop-flow.log; exits 1 on any failure.
process.env.DROP_HOOKS = '1';
process.env.DROP_OFFLINE = '1';
const { app, nativeTheme } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');

const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'drop-flow-'));
app.setPath('userData', prof);
const wait = (ms) => new Promise(r => setTimeout(r, ms));
const LOG = '/tmp/drop-flow-' + (process.env.DROP_THEME || 'light') + '.log';
const lines = [];
const log = (s) => { lines.push(s); console.log(s); };
app.on('window-all-closed', () => {});

// runs in the page: every flow element in view, one per kind (class list plus its section), with where to point
const FIND = `(() => {
  const SEL = '.fl, .pc-pill, .btn, .chip, .seg-b, .nav-btn, .ibtn, .pchip, .q-trig, .backb, .tab, .cmd-o, .cur-o, .set-nav button, .sr-st, .ov, .pc-save, .pp-nav, .num, .qty button';
  const seen = new Set(), out = [];
  // ids from an earlier screen (the masthead stays) would point the checks at the wrong button
  for (const old of document.querySelectorAll('[data-flow-id]')) delete old.dataset.flowId;
  for (const el of document.querySelectorAll(SEL)) {
    const r = el.getBoundingClientRect();
    if (r.width < 8 || r.height < 8 || r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth) continue;
    const cs = getComputedStyle(el); if (cs.visibility === 'hidden' || cs.display === 'none') continue;
    const sec = el.closest('[class]') && (el.parentElement.closest('section,aside,nav,header,.dlg,.cmd,.set-card,.hero,.track-box,.upd,.sheet,.pp-info,.top') || {}).className || '';
    const sig = el.className + '|' + String(sec).split(' ')[0] + '|' + (el.querySelector('em,kbd,small,b,i') ? 'x' : '');
    if (seen.has(sig)) continue; seen.add(sig);
    const pt = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    if (!pt || !(pt === el || el.contains(pt))) continue;
    el.dataset.flowId = out.length;
    out.push({ id: out.length, sig, x: r.left + r.width / 2, y: r.top + r.height / 2, label: (el.textContent || el.title || el.getAttribute('aria-label') || '').trim().slice(0, 30) });
  }
  return out;
})()`;
// runs in the page, while the element is hovered: the fill colour and the worst contrast inside
const MEASURE = (id) => `(() => {
  const el = document.querySelector('[data-flow-id="${id}"]'); if (!el) return null;
  const parse = (c) => { const m = /rgba?\\(([^)]+)\\)/.exec(c); if (m) { const p = m[1].split(/[ ,\\/]+/).filter(Boolean).map(Number); return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1]; }
    const s = /color\\(srgb ([^)]+)\\)/.exec(c); if (s) { const p = s[1].split(/[ \\/]+/).filter(Boolean).map(Number); return [p[0] * 255, p[1] * 255, p[2] * 255, p.length > 3 ? p[3] : 1]; } return null; };
  const over = (top, bot) => { const a = top[3]; return [top[0] * a + bot[0] * (1 - a), top[1] * a + bot[1] * (1 - a), top[2] * a + bot[2] * (1 - a), 1]; };
  const bgUnder = (n) => { const stack = []; for (let e = n; e; e = e.parentElement) { const c = parse(getComputedStyle(e).backgroundColor); if (c && c[3] > 0) { stack.push(c); if (c[3] >= .99) break; } }
    let col = [255, 255, 255, 1]; if (!stack.length || stack[stack.length - 1][3] < .99) col = parse(getComputedStyle(document.body).backgroundColor) || col; for (const c of stack.reverse()) col = over(c, col); return col; };
  const L = (c) => { const f = (v) => { v /= 255; return v <= .03928 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4); }; return .2126 * f(c[0]) + .7152 * f(c[1]) + .0722 * f(c[2]); };
  const ratio = (a, b) => { const x = L(a), y = L(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); };
  const before = parse(getComputedStyle(el, '::before').backgroundColor) || [0, 0, 0, 0];
  const fill = over(before, bgUnder(el));
  let worst = 99, what = '';
  const check = (n, c, kind) => { const v = parse(c); if (!v || v[3] < .3) return; const r = ratio(over(v, fill), fill); if (r < worst) { worst = r; what = kind + ' "' + ((n.textContent || n.tagName).trim().slice(0, 18)) + '"'; } };
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let t = walker.nextNode(); t; t = walker.nextNode()) { if (!t.textContent.trim()) continue; const p = t.parentElement; const cs = getComputedStyle(p); if (cs.visibility === 'hidden' || +cs.opacity === 0 || p.closest('[hidden]')) continue;
    // text with its own solid background (a badge) is measured against that, not the fill
    if (p !== el && parse(cs.backgroundColor) && parse(cs.backgroundColor)[3] > .9) continue; check(p, cs.color, 'text'); }
  for (const s of el.querySelectorAll('svg')) { const cs = getComputedStyle(s); if (s.closest('[hidden]') || +cs.opacity === 0) continue; if (cs.stroke && cs.stroke !== 'none') check(s, cs.stroke, 'icon'); else if (cs.fill && cs.fill !== 'none' && !/url/.test(cs.fill)) check(s, cs.fill, 'icon'); }
  return { worst, what, fill: fill.map(Math.round).slice(0, 3).join(',') };
})()`;

// runs in the page: the element's box and corner radii (px), to tell inside from outside
const BOX = (id) => `(() => {
  const el = document.querySelector('[data-flow-id="${id}"]'); if (!el) return null;
  const r = el.getBoundingClientRect(), cs = getComputedStyle(el), m = Math.min(r.width, r.height);
  const rad = (v) => { const f = String(v).split(' ')[0]; const n = parseFloat(f) || 0; return Math.min(m / 2, /%$/.test(f) ? n / 100 * m : n); };
  return { x: r.left, y: r.top, w: r.width, h: r.height, rr: [rad(cs.borderTopLeftRadius), rad(cs.borderTopRightRadius), rad(cs.borderBottomRightRadius), rad(cs.borderBottomLeftRadius)] };
})()`;
// is a point (DIP, page coordinates) inside the rounded box, with a small antialiasing margin
const inside = (b, px, py, tol = 1.5) => {
  const x = px - b.x, y = py - b.y;
  if (x < -tol || y < -tol || x > b.w + tol || y > b.h + tol) return false;
  const corner = (cx, cy, r) => Math.hypot(x - cx, y - cy) <= r + tol;
  const [tl, tr, br, bl] = b.rr;
  if (x < tl && y < tl) return corner(tl, tl, tl);
  if (x > b.w - tr && y < tr) return corner(b.w - tr, tr, tr);
  if (x > b.w - br && y > b.h - br) return corner(b.w - br, b.h - br, br);
  if (x < bl && y > b.h - bl) return corner(bl, b.h - bl, bl);
  return true;
};
// how many pixels of the fill paint outside the button: captures with the fill (A), with only this fill hidden (B),
// and with the fill again (A2); a pixel counts only when A and A2 agree and both differ from B (so a blinking caret or
// a spinner nearby is not a leak)
async function leak(win, js, id) {
  const b = await js(BOX(id)).catch(() => null); if (!b) return null;
  const [W, H] = win.getContentSize(), pad = 48;
  const x0 = Math.max(0, Math.floor(b.x - pad)), y0 = Math.max(0, Math.floor(b.y - pad));
  const rect = { x: x0, y: y0, width: Math.min(W, Math.ceil(b.x + b.w + pad)) - x0, height: Math.min(H, Math.ceil(b.y + b.h + pad)) - y0 };
  if (rect.width < 2 || rect.height < 2) return null;
  const shot = async () => { await wait(40); return win.webContents.capturePage(rect); };
  const A = await shot();
  await js(`(() => { const s = document.createElement('style'); s.id = 'flow-leak-hide'; s.textContent = '[data-flow-id="${id}"]::before { visibility: hidden !important; }'; document.head.appendChild(s); })()`);
  const B = await shot();
  await js(`document.getElementById('flow-leak-hide') && document.getElementById('flow-leak-hide').remove(); 1`);
  const A2 = await shot();
  const sz = A.getSize(), k = sz.width / rect.width, a = A.toBitmap(), bb = B.toBitmap(), a2 = A2.toBitmap();
  if (B.getSize().width !== sz.width || A2.getSize().width !== sz.width) return null;
  const diff = (p, q, i) => Math.abs(p[i] - q[i]) + Math.abs(p[i + 1] - q[i + 1]) + Math.abs(p[i + 2] - q[i + 2]) > 30;
  let n = 0;
  for (let py = 0; py < sz.height; py++) for (let px = 0; px < sz.width; px++) {
    if (inside(b, rect.x + (px + .5) / k, rect.y + (py + .5) / k)) continue;
    const i = (py * sz.width + px) * 4;
    if (diff(a, bb, i) && diff(a2, bb, i) && !diff(a, a2, i)) n++;
  }
  n = Math.round(n / (k * k));
  // DROP_FLOW_SHOTS=<dir> keeps the two pictures of every leak, to see what escaped
  if (n > 6 && process.env.DROP_FLOW_SHOTS) { fs.mkdirSync(process.env.DROP_FLOW_SHOTS, { recursive: true }); const f = path.join(process.env.DROP_FLOW_SHOTS, 'leak-' + id + '-' + Date.now()); fs.writeFileSync(f + '-fill.png', A.toPNG()); fs.writeFileSync(f + '-nofill.png', B.toPNG()); }
  return n;
}

app.whenReady().then(async () => {
  const { server } = require('../src/selftest');
  const { srv, base } = await server();
  require('./sample').hook(srv, base);
  require('./sample').seed(prof, base);
  const M = require('../src/main.js');
  await wait(300);
  let fails = 0, checked = 0, leaks = 0, clipped = 0;
  // one theme per run (a second window in the same run would quit the app): flow-run.js runs light, then dark
  for (const theme of [process.env.DROP_THEME || 'light']) {
    nativeTheme.themeSource = theme;
    const win = M.createWindow({ width: 1440, height: 900, show: true });
    const js = (c) => win.webContents.executeJavaScript(c);
    for (let i = 0; i < 100 && !(await js('!!window.__drop').catch(() => false)); i++) await wait(100);
    for (let i = 0; i < 40 && !(await js(`!!document.querySelector('[data-intro-done]')`)); i++) await wait(100);
    await js(`document.querySelector('[data-intro-done]') && document.querySelector('[data-intro-done]').click(); 1`); await wait(700);
    // the fill grows at once, so the check sees its final state
    await js(`(() => { const s = document.createElement('style'); s.textContent = '*, *::before, *::after { transition-duration: 0s !important; transition-delay: 0s !important; animation-duration: 0s !important; caret-color: transparent !important; }'; document.head.appendChild(s); })()`);
    // the leak check must be able to see a leak: a probe button with its clipping taken away has to fail it
    {
      await js(`(() => { const b = document.createElement('button'); b.className = 'btn'; b.id = 'flow-probe'; b.textContent = 'Probe'; b.style.cssText = 'position:fixed;z-index:999;left:640px;top:420px;overflow:visible'; b.dataset.flowId = 'probe'; document.body.appendChild(b); })()`);
      win.webContents.sendInputEvent({ type: 'mouseMove', x: 1, y: 1 }); await wait(30);
      win.webContents.sendInputEvent({ type: 'mouseMove', x: 652, y: 432 }); await wait(150);
      const n = await leak(win, js, 'probe');
      await js(`document.getElementById('flow-probe').remove(); 1`);
      if (!(n > 50)) { fails++; log(`FAIL ${theme} leak check: an unclipped probe button was not seen (${n} px)`); } else log(`PASS ${theme} leak check sees an unclipped fill (${n} px outside the probe)`);
    }
    const screens = [
      ['home', `window.__drop.go('home')`], ['home-feed', `window.__drop.go('home'); setTimeout(() => { const f = document.getElementById('feed-cats'); if (f) document.getElementById('view').scrollTop = f.offsetTop - 120; }, 600)`],
      ['stores', `window.__drop.go('stores')`], ['store', `window.__drop.openNativeStore('allbirds.com')`],
      ['product', `window.__drop.openNativeStore('allbirds.com'); setTimeout(() => document.querySelector('#sgrid .pc-open') && document.querySelector('#sgrid .pc-open').click(), 1200)`],
      ['saved', `window.__drop.go('saved')`], ['orders', `window.__drop.go('orders')`], ['settings', `window.__drop.go('settings')`],
      ['search', `window.__drop.S.searchQ = 'lamp'; window.__drop.S.view = 'search'; window.__drop.render()`],
      ['cmd', `window.__drop.go('home'); document.getElementById('q-trig').click()`],
      ['currency', `window.__drop.go('settings'); void window.__drop.currencyPicker()`],
      ['update', `window.__drop.go('home'); window.__drop.renderUpd({ status: 'ready', latest: 'v9.0.0', current: '1.0.0', progress: 100 })`],
      ['update-dl', `window.__drop.go('home'); window.__drop.renderUpd({ status: 'downloading', latest: 'v9.0.0', current: '1.0.0', progress: 40, bytes: 4e7, size: 1e8 })`],
      ['keys', `window.__drop.renderUpd({ status: 'idle' }); window.__drop.go('settings'); setTimeout(() => document.querySelector('[data-keys]') && document.querySelector('[data-keys]').click(), 300)`],
      ['dialog', `window.__drop.go('home'); void window.__drop.dialog({ title: 'Remove this order?', lead: 'A test dialog.', buttons: [{ label: 'Cancel', cls: 'btn-ghost', value: false }, { label: 'Remove', cls: 'btn-warn', value: true }] })`],
      ['toast', `window.__drop.go('home'); window.__drop.toast('Removed from Saved', 'ok', '', { label: 'Undo', run: () => {} })`],
      ['sheet', `window.__drop.go('orders'); setTimeout(() => window.__drop.S.orders[0] && window.__drop.openOrderSheet(window.__drop.S.orders[0].id), 300)`],
      ['switch-bar', `window.__drop.S.switching = { kind: 'shop' }; window.__drop.go('shop'); window.__drop.render()`],
      ['orders-empty', `window.__drop.S.switching = null; window.__drop.S.ordersTab = 'done'; window.__drop.S.orders = []; window.__drop.go('orders'); window.__drop.render()`],
      ['welcome', `window.__drop.go('home'); void window.__drop.intro('welcome')`],
      ['whatsnew', `window.__drop.go('home'); void window.__drop.intro('whatsnew')`],
    ];
    for (const [name, step] of screens) {
      if (process.env.DROP_FLOW_ONLY && !process.env.DROP_FLOW_ONLY.split(',').includes(name)) continue;
      await js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); document.querySelector('[data-dlg]') && document.querySelector('[data-dlg]').click(); document.querySelector('[data-intro-done]') && document.querySelector('[data-intro-done]').click(); window.__drop.closeSheet && window.__drop.closeSheet(); 1`).catch(() => {});
      await wait(300);
      await js(step + ';1').catch(e => log('FAIL ' + theme + ' ' + name + ': step failed ' + e.message));
      await wait(name === 'product' ? 2600 : 1400);
      const els = await js(FIND).catch(() => []);
      for (const e of els) {
        win.webContents.sendInputEvent({ type: 'mouseMove', x: 1, y: 1 });
        await wait(30);
        win.webContents.sendInputEvent({ type: 'mouseMove', x: Math.round(e.x), y: Math.round(e.y) });
        await wait(120);
        const m = await js(MEASURE(e.id)).catch(() => null);
        if (m && m.worst !== 99) {
        checked++;
        const ok = m.worst >= 3;
        if (!ok) fails++;
        if (!ok || process.env.DROP_FLOW_ALL) log(`${ok ? 'PASS' : 'FAIL'} ${theme} ${name}: "${e.label}" [${e.sig.split('|')[0]}] ${m.what} ${m.worst.toFixed(2)}:1 on rgb(${m.fill})`);
        }
        // and the fill stays inside the button's own rounded box
        const n = await leak(win, js, e.id);
        if (n == null) continue;
        clipped++;
        if (n > 6) { leaks++; fails++; log(`FAIL ${theme} ${name}: "${e.label}" [${e.sig.split('|')[0]}] its fill paints ${n} px outside the button`); }
      }
    }
  }
  // the verdict before the window goes (main.js quits the app when its window closes)
  log(`${fails ? 'FAIL' : 'PASS'} ${process.env.DROP_THEME || 'light'} flow hover contrast: ${checked - (fails - leaks)} of ${checked} hovered buttons read at 3:1 or better`);
  log(`${leaks ? 'FAIL' : 'PASS'} ${process.env.DROP_THEME || 'light'} flow fill clipping: ${clipped - leaks} of ${clipped} full fills stay inside their button`);
  log(fails ? 'FLOW FAIL' : 'FLOW PASS');
  fs.writeFileSync(LOG, lines.join('\n') + '\n');
  srv.close();
  app.exit(fails ? 1 : 0);
});
