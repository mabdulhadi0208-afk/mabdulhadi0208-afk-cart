'use strict';
// One "device" of the sync end-to-end test (run by scripts/sync-e2e-run.js, which starts the fake Google and runs
// the phases in turn): xvfb-run -a npx electron scripts/sync-e2e.js --no-sandbox with DROP_E2E_PHASE, DROP_E2E_PROFILE,
// DROP_GOOGLE_BASE and DROP_GOOGLE_CLIENT_ID=test-client. Prints PASS and FAIL lines; exits 1 on any FAIL.
process.env.DROP_HOOKS = '1';
process.env.DROP_OFFLINE = '1';
const { app } = require('electron');
const fs = require('fs');
const path = require('path');

const PHASE = process.env.DROP_E2E_PHASE, BASE = process.env.DROP_GOOGLE_BASE, PROF = process.env.DROP_E2E_PROFILE;
app.setPath('userData', PROF);
app.on('window-all-closed', () => {});
let fail = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + PHASE + ': ' + m); if (!c) fail++; };
const wait = (ms) => new Promise(r => setTimeout(r, ms));
const remote = async () => (await (await fetch(BASE + '/__test/state')).json());
const doc = async () => { const s = await remote(); return s.files[0] ? s.files[0].doc : null; };
const live = (d, k) => Object.entries((d && d[k]) || {}).filter(([, e]) => !e.x).map(([id, e]) => (k === 'favorites' ? id : e.v));
const item = (id, name) => ({ id, name, url: 'https://www.allbirds.com/products/' + id, image: '', brand: '', store: 'Allbirds', price: 98, currency: 'USD', availability: 'instock', first: 98, low: 98, high: 98, history: [], added: Date.now(), checked: Date.now(), collection: '', notify: true });

app.whenReady().then(async () => {
  // Linux under xvfb has no keyring: let safeStorage use Electron's own key (the app uses Keychain and DPAPI)
  if (process.platform === 'linux') require('electron').safeStorage.setUsePlainTextEncryption(true);
  const M = require('../src/main.js');
  const G = require('../src/google').current;
  await wait(200);
  const tokenFile = path.join(PROF, 'google-account.bin');
  try {
    if (PHASE === 'A1') {
      ok(G.state().available && !G.state().signedIn, 'sign-in is offered (a client ID is set) and nobody is signed in');
      M.savedDoc.set([item('s-a1', 'Tree Runner')]); M.favDoc.set(['allbirds.com']); M.settings.patch({ minDropPct: 5, loginItem: true });
      const st = await G.signIn();
      ok(st.signedIn && st.profile.email === 'alex.rivera@example.com' && st.profile.name === 'Alex Rivera', 'signed in through the loopback with PKCE, name and email from Google');
      ok(/^data:image\/svg\+xml;base64,/.test(st.profile.avatar), 'the account picture is kept as a data URL');
      ok(fs.existsSync(tokenFile) && !fs.readFileSync(tokenFile, 'latin1').includes('1//r-'), 'the refresh token is stored encrypted (safeStorage), never in the clear');
      let d = await doc();
      ok(d && live(d, 'saved').some(s => s.id === 's-a1') && live(d, 'favorites').includes('allbirds.com'), 'the first sync wrote drop-sync.json to the app folder');
      ok(d && d.settings.minDropPct && d.settings.minDropPct.v === 5 && !d.settings.loginItem, 'settings sync, but not device-only ones (Open at login)');
      // a change on this device syncs by itself a few seconds later
      M.savedDoc.set([item('s-a2', 'Wool Lounger'), ...M.savedDoc.get()]);
      for (let i = 0; i < 40; i++) { await wait(300); d = await doc(); if (live(d, 'saved').some(s => s.id === 's-a2')) break; }
      ok(live(d, 'saved').some(s => s.id === 's-a2'), 'a change syncs by itself (debounced)');
      ok(G.state().status.state === 'idle' && G.state().status.last > 0, 'status: synced, with a time');
    }
    if (PHASE === 'B1') {
      M.savedDoc.set([item('s-b1', 'Tree Dasher')]);
      await G.signIn();
      const ids = M.savedDoc.get().map(s => s.id).sort();
      ok(JSON.stringify(ids) === JSON.stringify(['s-a1', 's-a2', 's-b1']), 'the second device gets the first one\'s items and keeps its own (' + ids.join(', ') + ')');
      ok(M.favDoc.get().includes('allbirds.com'), 'followed stores arrive');
      ok(M.settings.get().minDropPct === 5, 'the account\'s settings win over a fresh install\'s defaults');
      ok(M.settings.get().loginItem === false, 'Open at login stays this device\'s own');
      // now change things here: remove one, add an order, change a setting
      M.savedDoc.set(M.savedDoc.get().filter(s => s.id !== 's-a1'));
      M.ordersDoc.set([{ id: 'o-b1', number: '1Z999AA10123456784', carrier: 'ups', name: 'Runners', status: 'transit', events: [], added: Date.now() }]);
      M.settings.patch({ currency: 'EUR' });
      await G.sync('test');
      const d = await doc();
      ok(d.saved['s-a1'] && d.saved['s-a1'].x === 1, 'a removal syncs as a tombstone');
      ok(live(d, 'orders').some(o => o.id === 'o-b1') && d.settings.currency.v === 'EUR', 'the order and the setting are in Drive');
    }
    if (PHASE === 'A2') {
      ok(G.state().signedIn, 'still signed in after a restart (the token came back from safeStorage)');
      M.favDoc.set(['gymshark.com', ...M.favDoc.get()]);
      // another device writes while this one merges: Drop must read again and merge, not clobber it
      await fetch(BASE + '/__test/race', { method: 'POST', body: JSON.stringify({ favorites: { 'everlane.com': { u: Date.now(), v: 'everlane.com' } } }) });
      await G.sync('test');
      const ids = M.savedDoc.get().map(s => s.id).sort();
      ok(JSON.stringify(ids) === JSON.stringify(['s-a2', 's-b1']), 'the removal on the other device arrived (' + ids.join(', ') + ')');
      ok(M.ordersDoc.get().some(o => o.id === 'o-b1') && M.settings.get().currency === 'EUR', 'the order and the setting from the other device arrived');
      ok(M.settings.get().loginItem === true, 'Open at login was not touched');
      const d = await doc(), f = live(d, 'favorites');
      ok(f.includes('gymshark.com') && f.includes('everlane.com') && f.includes('allbirds.com'), 'a write during the merge is kept (fetch, merge, write): ' + f.join(', '));
      ok(M.favDoc.get().includes('everlane.com'), 'and it reached this device too');
      const before = await remote();
      const st = await G.signOut();
      const after = await remote();
      ok(!st.signedIn && !fs.existsSync(tokenFile), 'sign out deletes the local token');
      ok(after.revoked > before.revoked, 'sign out revokes the token at Google');
      ok(M.savedDoc.get().length === 2, 'signing out keeps the data on this device');
    }
    if (PHASE === 'B2') {
      ok(G.state().signedIn, 'the second device is still signed in');
      const st = await G.deleteRemote();
      const s = await remote();
      ok(s.files.length === 0, 'Delete synced data removes drop-sync.json from Google Drive');
      ok(!st.signedIn && !fs.existsSync(tokenFile), 'and signs out');
      ok(M.savedDoc.get().length === 2 && M.ordersDoc.get().length === 1, 'the data on this device stays');
    }
  } catch (e) { ok(false, 'threw ' + (e.stack || e)); }
  require('../src/db').flushAll();
  await wait(300);
  app.exit(fail ? 1 : 0);
});
