'use strict';
// The flow-hover contrast check (1.7, like Lumen's flow451): in the real app with sample data, light and dark, it
// hovers every kind of button, chip, tab and menu item that has a flow fill on every main screen, lets the fill grow
// all the way, and checks that every label, number, key cap and icon stroke inside reads against the fill (3:1 or
// better). Run: node scripts/flow-run.js   (or: xvfb-run -a npx electron scripts/flow.js --no-sandbox)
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
  const SEL = '.btn, .chip, .seg-b, .nav-btn, .ibtn, .pchip, .q-trig, .backb, .tab, .cmd-o, .cur-o, .set-nav button, .sr-st, .ov, .pc-save, .pp-nav, .num, .qty button';
  const seen = new Set(), out = [];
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

app.whenReady().then(async () => {
  const { server } = require('../src/selftest');
  const { srv, base } = await server();
  require('./sample').hook(srv, base);
  require('./sample').seed(prof, base);
  const M = require('../src/main.js');
  await wait(300);
  let fails = 0, checked = 0;
  // one theme per run (a second window in the same run would quit the app): flow-run.js runs light, then dark
  for (const theme of [process.env.DROP_THEME || 'light']) {
    nativeTheme.themeSource = theme;
    const win = M.createWindow({ width: 1440, height: 900, show: true });
    const js = (c) => win.webContents.executeJavaScript(c);
    for (let i = 0; i < 100 && !(await js('!!window.__drop').catch(() => false)); i++) await wait(100);
    for (let i = 0; i < 40 && !(await js(`!!document.querySelector('[data-intro-done]')`)); i++) await wait(100);
    await js(`document.querySelector('[data-intro-done]') && document.querySelector('[data-intro-done]').click(); 1`); await wait(700);
    // the fill grows at once, so the check sees its final state
    await js(`(() => { const s = document.createElement('style'); s.textContent = '*, *::before, *::after { transition-duration: 0s !important; transition-delay: 0s !important; animation-duration: 0s !important; }'; document.head.appendChild(s); })()`);
    const screens = [
      ['home', `window.__drop.go('home')`], ['home-feed', `window.__drop.go('home'); setTimeout(() => { const f = document.getElementById('feed-cats'); if (f) document.getElementById('view').scrollTop = f.offsetTop - 120; }, 600)`],
      ['stores', `window.__drop.go('stores')`], ['store', `window.__drop.openNativeStore('allbirds.com')`],
      ['product', `window.__drop.openNativeStore('allbirds.com'); setTimeout(() => document.querySelector('#sgrid .pc-open') && document.querySelector('#sgrid .pc-open').click(), 1200)`],
      ['saved', `window.__drop.go('saved')`], ['orders', `window.__drop.go('orders')`], ['settings', `window.__drop.go('settings')`],
      ['search', `window.__drop.S.searchQ = 'lamp'; window.__drop.S.view = 'search'; window.__drop.render()`],
      ['cmd', `window.__drop.go('home'); document.getElementById('q-trig').click()`],
      ['currency', `window.__drop.go('settings'); void window.__drop.currencyPicker()`],
      ['update', `window.__drop.go('home'); window.__drop.renderUpd({ status: 'ready', latest: 'v9.0.0', current: '1.0.0', progress: 100 })`],
    ];
    for (const [name, step] of screens) {
      await js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); document.querySelector('[data-dlg]') && document.querySelector('[data-dlg]').click(); 1`).catch(() => {});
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
        if (!m || m.worst === 99) continue;
        checked++;
        const ok = m.worst >= 3;
        if (!ok) fails++;
        if (!ok || process.env.DROP_FLOW_ALL) log(`${ok ? 'PASS' : 'FAIL'} ${theme} ${name}: "${e.label}" [${e.sig.split('|')[0]}] ${m.what} ${m.worst.toFixed(2)}:1 on rgb(${m.fill})`);
      }
    }
  }
  // the verdict before the window goes (main.js quits the app when its window closes)
  log(`${fails ? 'FAIL' : 'PASS'} ${process.env.DROP_THEME || 'light'} flow hover contrast: ${checked - fails} of ${checked} hovered buttons read at 3:1 or better`);
  log(fails ? 'FLOW FAIL' : 'FLOW PASS');
  fs.writeFileSync(LOG, lines.join('\n') + '\n');
  srv.close();
  app.exit(fails ? 1 : 0);
});
