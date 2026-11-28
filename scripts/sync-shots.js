'use strict';
// Screenshots of Settings, Account and sync, signed out and signed in (with the fake Google), light and dark:
//   DROP_THEME=dark xvfb-run -a -s "-screen 0 1920x1200x24" npx electron scripts/sync-shots.js --no-sandbox   (DROP_SHOTS=<dir>)
// Writes drop-sync-signed-out-<theme>.png and drop-sync-signed-in-<theme>.png at 2x.
process.env.DROP_HOOKS = '1';
process.env.DROP_OFFLINE = '1';
process.env.DROP_GOOGLE_CLIENT_ID = 'test-client';
const { app, nativeTheme } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');

app.commandLine.appendSwitch('force-device-scale-factor', '2');
const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'drop-sync-shots-'));
app.setPath('userData', prof);
const OUT = process.env.DROP_SHOTS || '/tmp/drop-shots';
const wait = (ms) => new Promise(r => setTimeout(r, ms));
app.on('window-all-closed', () => {});

app.whenReady().then(async () => {
  if (process.platform === 'linux') require('electron').safeStorage.setUsePlainTextEncryption(true);
  const fake = await require('./fake-google').start();
  process.env.DROP_GOOGLE_BASE = fake.base;
  const { server } = require('../src/selftest');
  const { srv, base } = await server();
  require('./sample').hook(srv, base);
  require('./sample').seed(prof, base);
  const M = require('../src/main.js');
  const A = require('../src/google').current;
  fs.mkdirSync(OUT, { recursive: true });
  // one theme per run (main quits when its last window closes on Linux and Windows): DROP_THEME=light or dark
  for (const theme of [process.env.DROP_THEME || 'light']) {
    nativeTheme.themeSource = theme;
    const win = M.createWindow({ width: 1440, height: 900, show: true });
    win.webContents.on('console-message', (_e, level, msg) => { if (level >= 2) console.log('console', level, msg); });
    const js = (c) => win.webContents.executeJavaScript(c);
    for (let i = 0; i < 100 && !(await js('!!window.__drop').catch(() => false)); i++) await wait(100);
    for (let i = 0; i < 40 && !(await js(`!!document.querySelector('[data-intro-done]')`)); i++) await wait(100);
    await js(`document.querySelector('[data-intro-done]') && document.querySelector('[data-intro-done]').click(); 1`);
    await wait(700);
    const settle = () => js(`new Promise(r => { for (const a of document.getAnimations()) { const t = a.effect && a.effect.getTiming(); if (t && t.iterations !== Infinity) { try { a.finish(); } catch {} } } requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 400))); setTimeout(r, 1500); })`).catch(() => {});
    const shot = async (name) => {
      await js(`window.__drop.go('settings'); 1`); await wait(900);
      await js(`(() => { const c = document.getElementById('sc-account-and-sync'); if (c) { const v = document.getElementById('view'); v.scrollTop = c.offsetTop - 40; } return 1; })()`);
      await wait(900); await settle();
      const f = path.join(OUT, `drop-sync-${name}-${theme}.png`);
      fs.writeFileSync(f, (await win.webContents.capturePage()).toPNG()); console.log('saved', f);
    };
    if (A.state().signedIn) await A.signOut();
    await shot('signed-out');
    await A.signIn();
    await wait(400);
    await shot('signed-in');
    win.destroy(); await wait(300);
  }
  srv.close(); fake.srv.close();
  app.exit(0);
});
