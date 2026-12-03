'use strict';
// Live UI updates, end to end: the real app (hooked, like the screenshots) against a local HTTP server that stands in
// for the ui-live release. A bad hash changes nothing; a good interface is downloaded and verified, and the window
// waits while something is open or the person is using it, then reloads quietly once idle, back on the same screen,
// with the store logos still read from the app; Settings, About says "Interface n (live)"; Use the built-in interface
// switches back and forth; a broken bundle is loaded once more, marked bad, and the window comes back on the built-in
// interface. Never touches the network.
// Run: node scripts/liveui-e2e-run.js   (or: xvfb-run -a npx electron scripts/liveui-e2e.js --no-sandbox); log /tmp/drop-liveui.log
process.env.DROP_HOOKS = '1';
process.env.DROP_OFFLINE = '1';
process.env.DROP_LIVEUI_IDLE_MS = '1500';
process.env.DROP_LIVEUI_POLL_MS = '250';
const { app } = require('electron');
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http'), { execFileSync } = require('child_process');
const LOGF = '/tmp/drop-liveui.log'; try { fs.unlinkSync(LOGF); } catch {}
let fails = 0; const log = m => { console.log(m); fs.appendFileSync(LOGF, m + '\n'); };
const ok = (c, m) => { log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const wait = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, ms = 10000) => { const t = Date.now(); while (Date.now() - t < ms) { try { const v = await fn(); if (v) return v; } catch {} await wait(100); } return null; };
const ROOT = path.join(__dirname, '..');
const Live = require('../src/liveui.js');
const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'drop-liveui-'));
app.setPath('userData', prof);
app.on('window-all-closed', () => {});

const PK = fs.mkdtempSync(path.join(os.tmpdir(), 'drop-live-pack-'));
function bundle(n, change) {
  const out = path.join(PK, String(n)); execFileSync(process.execPath, [path.join(ROOT, 'scripts/liveui-pack.js'), String(n), out], { stdio: 'ignore', env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } });
  const m = JSON.parse(fs.readFileSync(path.join(out, 'manifest.json'), 'utf8')); const files = Live.readZip(fs.readFileSync(path.join(out, m.zip)));
  for (const [k, fn] of Object.entries(change)) files.set(k, Buffer.from(fn(files.get(k).toString('utf8'))));
  const zip = Live.writeZip([...files.entries()]); return { zip, manifest: { ...m, sha256: Live.sha256(zip), size: zip.length } };
}
let serve = {};
const live = http.createServer((req, res) => { const m = /\/releases\/download\/ui-live\/(.+)$/.exec(req.url); const b = m && serve[m[1]]; if (!b) { res.writeHead(404); return res.end(); } res.writeHead(200); res.end(b); });

setTimeout(() => { log('FAIL timed out'); app.exit(1); }, 170000);
live.listen(0, '127.0.0.1', () => {
  process.env.DROP_LIVEUI_BASE = 'http://127.0.0.1:' + live.address().port;
  app.whenReady().then(async () => {
    try {
      const { server } = require('../src/selftest');
      const { srv, base } = await server();
      require('./sample').hook(srv, base); require('./sample').seed(prof, base);
      const M = require('../src/main.js'); await wait(300);
      const Lv = M.Live;
      ok(!!Lv && !Lv.info().live && Lv.info().network, 'the app starts on the built-in interface, with only the fake release to ask');
      const win = M.createWindow({ width: 1320, height: 860, show: true });
      const js = (c) => win.webContents.executeJavaScript(c);
      ok(!!(await until(() => js('!!window.__drop'), 20000)), 'the window loads');
      ok(win.webContents.getURL().includes(encodeURI(path.join(ROOT, 'src/ui/index.html').replace(/\\/g, '/'))), 'from the built-in src/ui');
      await until(() => js(`!!document.querySelector('[data-intro-done]')`), 8000);
      await js(`document.querySelector('[data-intro-done]') && document.querySelector('[data-intro-done]').click(); 1`); await wait(600);
      ok(!!(await until(() => js('typeof window.__liveState === "function" && window.__liveState().route.view === "home"'))), 'the page tells main how idle it is and where it is (__liveState)');

      // a hash mismatch first: nothing changes
      const A = bundle(5, { 'src/ui/index.html': s => s.replace('<head>', '<head><meta name="live-test" content="5">'), 'src/ui/app.js': s => s + '\nwindow.__liveTest = 5;\n' });
      serve = { 'manifest.json': JSON.stringify({ ...A.manifest, sha256: '0'.repeat(64) }), 'ui-5.zip': A.zip };
      let res = await Lv.check('test'); ok(!res.ok && !Lv.info().live && !Lv.isStale(win), `a bundle that fails its hash changes nothing (${res.why})`);

      // the person is on Stores with the search panel open: the new interface waits
      await js(`window.__drop.go('stores'); 1`); await wait(400);
      await js(`document.getElementById('q-trig').click(); 1`); await wait(300);
      serve = { 'manifest.json': JSON.stringify(A.manifest), 'ui-5.zip': A.zip };
      res = await Lv.check('test'); ok(res.ok && Lv.info().n === 5 && fs.existsSync(path.join(prof, 'ui', '5', 'src', 'ui', 'index.html')), 'interface 5 is downloaded, verified and unpacked to userData/ui/5');
      ok(Lv.isStale(win), 'the window still runs the built-in interface');
      await wait(2500);
      ok(!/\/ui\/5\//.test(win.webContents.getURL()) && await js('window.__liveState().busy'), 'with the search panel open (busy) the window does not reload, even when idle');
      await js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); 1`); await wait(400);
      // still using it: input every 300 ms keeps it from reloading
      for (let i = 0; i < 9; i++) { win.webContents.sendInputEvent({ type: 'mouseMove', x: 300 + i * 5, y: 300 }); await wait(300); }
      ok(!/\/ui\/5\//.test(win.webContents.getURL()), 'while the person keeps moving the pointer it does not reload');
      ok(!!(await until(() => /\/ui\/5\/src\/ui\/index\.html/.test(win.webContents.getURL()), 8000)), 'once idle, the window reloads quietly on interface 5');
      ok(!!(await until(() => js('!!document.querySelector(\'meta[name="live-test"][content="5"]\') && window.__liveTest === 5 && !!window.__drop'))), 'the new page runs');
      ok(!!(await until(() => js('document.body.dataset.view === "stores"'))), 'and comes back on the same screen (Stores)');
      ok(/[?&]logos=file/.test(win.webContents.getURL()), 'a live page is told where the app keeps the store logos');
      const logo = await until(() => js(`(() => { const i = [...document.querySelectorAll('img')].find(x => /\\/src\\/ui\\/logos\\//.test(x.src) && x.complete && x.naturalWidth > 0); return i ? i.src : ''; })()`), 8000);
      ok(!!logo && !/\/ui\/5\//.test(logo), 'store logos still show, read from the app (' + String(logo).replace(/^.*\/logos\//, 'logos/') + ')');
      ok(!!(await until(() => js('document.fonts.check("16px Geist")'))), 'the fonts resolve from the bundle');

      // Settings, About says so
      await js(`window.__drop.go('settings'); 1`);
      ok(!!(await until(() => js('document.querySelector("#liverow b").textContent === "Interface 5 (live)" && !!document.querySelector("[data-live-builtin]")'))), 'Settings, About says "Interface 5 (live)" and offers the built-in interface');
      ok(!!(await until(() => js('/asks GitHub every few minutes for new screens; it sends nothing about you/.test(document.querySelector("#liverow span").textContent)'))), 'with the privacy line');
      // LIVEUI_SHOTS=<dir>: pictures of the Settings row, light and dark (for review)
      if (process.env.LIVEUI_SHOTS) {
        await js('document.getElementById("liverow").scrollIntoView({ block: "center" }); 1'); await wait(700);
        for (const t of ['light', 'dark']) { require('electron').nativeTheme.themeSource = t; await wait(900); fs.writeFileSync(path.join(process.env.LIVEUI_SHOTS, `drop-live-${t}.png`), (await win.webContents.capturePage()).toPNG()); }
        require('electron').nativeTheme.themeSource = 'system'; await wait(500);
      }

      // Use the built-in interface, then back
      await js(`document.querySelector('[data-live-builtin]').click(); 1`);
      ok(!!(await until(() => !/\/ui\/5\//.test(win.webContents.getURL()) && /src\/ui\/index\.html/.test(win.webContents.getURL()))), 'Use the built-in interface reloads the window from the app at once');
      ok(!!(await until(() => js('document.body.dataset.view === "settings" && document.querySelector("#liverow b").textContent === "Built-in interface (chosen)" && !!document.querySelector("[data-live-on]")'))), 'back on Settings, which offers live interface updates again');
      await js(`document.querySelector('[data-live-on]').click(); 1`);
      ok(!!(await until(() => /\/ui\/5\//.test(win.webContents.getURL()) && Lv.info().live)), 'and live interface updates come back on');
      await until(() => js('!!window.__drop'));

      // a broken bundle: the page throws on load. It is loaded once more, then marked bad; the built-in interface is back.
      const B = bundle(6, { 'src/ui/app.js': s => 'throw new Error("broken live bundle");\n' + s });
      serve = { 'manifest.json': JSON.stringify(B.manifest), 'ui-6.zip': B.zip };
      res = await Lv.check('test'); ok(res.ok && Lv.info().n === 6, 'a broken interface 6 downloads (its hash is fine)');
      ok(!!(await until(() => /\/ui\/6\//.test(win.webContents.getURL()), 8000)), 'the idle window reloads on it');
      ok(!!(await until(() => Lv.info().bad.includes(6), 12000)), 'its uncaught errors (two loads) mark it bad');
      ok(!Lv.info().live && Lv.root() === ROOT, 'the built-in interface is back');
      ok(!!(await until(() => !/\/ui\/6\//.test(win.webContents.getURL()) && js('!!window.__drop && !!document.body.dataset.view'), 8000)), 'the window reloads on the built-in interface at once and draws');
      const st = JSON.parse(fs.readFileSync(path.join(prof, 'ui', 'live.json'), 'utf8'));
      ok(st.bad.includes(6) && st.active === 0, 'the bad mark is saved for the next launch');
      res = await Lv.check('again'); ok(!res.ok && (res.why === 'older' || res.why === 'unchanged'), 'the bad bundle is not taken again');
      const logText = fs.readFileSync(path.join(app.getPath('logs'), 'drop.log'), 'utf8');
      ok(/interface 6 marked bad/.test(logText) && /interface 5 is ready/.test(logText) && /reloading the window/.test(logText), 'the log tells the story');
    } catch (e) { ok(false, 'crashed: ' + (e.stack || e)); }
    live.close(); try { fs.rmSync(PK, { recursive: true, force: true }); } catch {}
    log(fails ? `LIVEUI FAIL ${fails}` : 'LIVEUI PASS');
    app.exit(fails ? 1 : 0);
  });
});
