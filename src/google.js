'use strict';
// Sign in with Google, and sync through the person's own Google Drive (main process). src/sync.js is the pure part.
//   OAuth: Google's installed-app flow with PKCE and a loopback redirect (http://127.0.0.1:<random port>), in the
//   system browser (Google blocks sign-in in embedded windows). Scopes: openid email profile drive.appdata, nothing
//   else: Drop can only see its own hidden folder in that Drive, never the person's files.
//   The refresh token (and the name, email and picture) are kept encrypted with Electron safeStorage in userData;
//   the access token only in memory. Sign out revokes the token at Google and deletes them.
//   The client ID comes from the build (src/google.config.json, written in CI from the DROP_GOOGLE_CLIENT_ID and
//   DROP_GOOGLE_CLIENT_SECRET secrets), or locally from those env vars or a gitignored google.local.json. Without
//   one, the whole Account and sync card stays hidden. The self test never reaches Google.
//   Tests point every Google address at a local fake with DROP_GOOGLE_BASE (scripts/sync-e2e.js).
const fs = require('fs');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const SY = require('./sync');

const SCOPE = SY.SCOPES.join(' ');
const GOOGLE = {
  auth: 'https://accounts.google.com/o/oauth2/v2/auth', token: 'https://oauth2.googleapis.com/token', revoke: 'https://oauth2.googleapis.com/revoke',
  userinfo: 'https://openidconnect.googleapis.com/v1/userinfo', api: 'https://www.googleapis.com',
};
function endpoints(base) {
  if (!base) return GOOGLE;
  return { auth: base + '/o/oauth2/v2/auth', token: base + '/token', revoke: base + '/revoke', userinfo: base + '/v1/userinfo', api: base };
}

// ---------------------------------------------------------------- the client ID
function loadConfig({ env = process.env, root = path.join(__dirname, '..'), selftest = false } = {}) {
  if (selftest && !env.DROP_GOOGLE_BASE) return null; // the release gate never contacts Google
  const tidy = (c) => (c && typeof c.clientId === 'string' && /^[\w.-]+\.apps\.googleusercontent\.com$|^test-/.test(c.clientId.trim()) ? { clientId: c.clientId.trim(), clientSecret: String(c.clientSecret || '').trim() } : null);
  if (env.DROP_GOOGLE_CLIENT_ID) return tidy({ clientId: env.DROP_GOOGLE_CLIENT_ID, clientSecret: env.DROP_GOOGLE_CLIENT_SECRET });
  for (const f of [path.join(__dirname, 'google.config.json'), path.join(root, 'google.local.json')]) {
    try { const c = tidy(JSON.parse(fs.readFileSync(f, 'utf8'))); if (c) return c; } catch {}
  }
  return null;
}

// ---------------------------------------------------------------- the encrypted token store
// safeStorage: Electron's (Keychain on Mac, DPAPI on Windows). Without encryption the token is kept in memory only,
// for this session, and never written in the clear.
function createTokenStore({ safeStorage, file, fsx = fs }) {
  let mem = null;
  const can = () => { try { return !!(safeStorage && safeStorage.isEncryptionAvailable()); } catch { return false; } };
  return {
    persistent: can,
    load() {
      if (mem) return mem;
      if (!can()) return null;
      try { mem = JSON.parse(safeStorage.decryptString(fsx.readFileSync(file))); } catch { mem = null; }
      return mem && mem.refresh ? mem : (mem = null);
    },
    save(v) {
      mem = v;
      if (!can()) return false;
      const tmp = file + '.tmp';
      fsx.writeFileSync(tmp, safeStorage.encryptString(JSON.stringify(v)), { mode: 0o600 }); fsx.renameSync(tmp, file);
      return true;
    },
    clear() { mem = null; try { fsx.unlinkSync(file); } catch {} },
  };
}

// ---------------------------------------------------------------- OAuth pieces
const b64u = (buf) => Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
function pkce() { const verifier = b64u(crypto.randomBytes(48)); return { verifier, challenge: b64u(crypto.createHash('sha256').update(verifier).digest()) }; }
function authURL(ep, { clientId, redirect, challenge, state, hint }) {
  const q = new URLSearchParams({ client_id: clientId, redirect_uri: redirect, response_type: 'code', scope: SCOPE, code_challenge: challenge, code_challenge_method: 'S256', state, access_type: 'offline', prompt: 'consent select_account' });
  if (hint) q.set('login_hint', hint);
  return ep.auth + '?' + q;
}
const form = (o) => new URLSearchParams(Object.entries(o).filter(([, v]) => v != null && v !== '')).toString();
const page = (title, text) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Drop</title><meta name="viewport" content="width=device-width, initial-scale=1"><style>
  :root{color-scheme:light dark;--bg:#f7f4ee;--fg:#17150f;--mu:#6b6659;--ac:#1f6b52}@media (prefers-color-scheme:dark){:root{--bg:#0e0d0b;--fg:#f2eee5;--mu:#a39d8e;--ac:#5fae8f}}
  body{margin:0;min-height:100vh;display:grid;place-items:center;background:var(--bg);color:var(--fg);font:16px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}
  main{max-width:440px;padding:40px;text-align:center}h1{font:400 40px/1.1 "Instrument Serif",Georgia,serif;margin:0 0 12px}p{color:var(--mu);margin:0}
  i{display:block;width:44px;height:44px;margin:0 auto 22px;border-radius:50%;background:var(--ac)}</style></head>
  <body><main><i></i><h1>${title}</h1><p>${text}</p></main></body></html>`;

// ---------------------------------------------------------------- the account and the syncer
// ctx: { h (the IPC helper), send, log, userData, electron: { shell, safeStorage, net }, docs: { saved, orders,
//   favorites, settings }, defaults, taste, push: { saved, orders, tabs }, onChange, selftest }
let current = null;
function install(ctx) {
  const { h, send, log = () => {}, userData, electron, docs, defaults, taste, push = {}, onChange } = ctx;
  const cfg = loadConfig({ selftest: ctx.selftest });
  const base = process.env.DROP_GOOGLE_BASE || '';
  const ep = endpoints(base);
  const doFetch = (u, o) => (electron.net && electron.net.fetch ? electron.net.fetch(u, o) : fetch(u, o));
  const tokens = createTokenStore({ safeStorage: electron.safeStorage, file: path.join(userData, 'google-account.bin') });
  const prefsFile = path.join(userData, 'sync-prefs.json'), stateFile = path.join(userData, 'sync-state.json');
  const readJSON = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
  const writeJSON = (f, v) => { try { const t = f + '.tmp'; fs.writeFileSync(t, JSON.stringify(v)); fs.renameSync(t, f); } catch (e) { log('sync: could not write', path.basename(f), e.message); } };
  let prefs = { kinds: { saved: true, orders: true, favorites: true, settings: true, taste: true }, ...readJSON(prefsFile, {}) };
  prefs.kinds = { saved: true, orders: true, favorites: true, settings: true, taste: true, ...(prefs.kinds || {}) };
  let access = null, flow = null, acct = tokens.load(); // acct: { refresh, sub, name, email, picture, avatar }

  async function token({ force } = {}) {
    if (!acct || acct.lost) { const e = new Error(acct ? 'Google signed Drop out. Sign in again to keep syncing.' : 'Signed out'); e.auth = true; throw e; }
    if (access && !force && access.exp > Date.now() + 60e3) return access.token;
    let r;
    try { r = await doFetch(ep.token, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: form({ client_id: cfg.clientId, client_secret: cfg.clientSecret, refresh_token: acct.refresh, grant_type: 'refresh_token' }) }); } catch { const e = new Error('Offline'); e.offline = true; throw e; }
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.access_token) {
      if (j.error === 'invalid_grant') { // revoked at Google, or expired: sign in again
        const e = new Error('Google signed Drop out. Sign in again to keep syncing.'); e.auth = true; acct.lost = true; throw e;
      }
      const e = new Error('Google did not answer (' + r.status + ')'); e.status = r.status; throw e;
    }
    access = { token: j.access_token, exp: Date.now() + (Number(j.expires_in) || 3600) * 1000 };
    return access.token;
  }
  const drive = SY.createDrive({ fetch: doFetch, token, base: ep.api });

  // this device's data, and putting the merged result back
  const syncable = (s) => { const o = {}; for (const k of Object.keys(defaults)) if (k in s && !SY.DEVICE_ONLY.has(k)) o[k] = s[k]; return o; };
  const read = () => ({ saved: docs.saved.get(), orders: docs.orders.get(), favorites: docs.favorites.get(), settings: syncable(docs.settings.get()), taste: taste ? taste.events() : [] });
  let applying = false;
  function write(ch) {
    applying = true;
    try {
      if (ch.saved) docs.saved.set(ch.saved.slice(0, 1000));
      if (ch.orders) docs.orders.set(ch.orders);
      if (ch.favorites) docs.favorites.set(ch.favorites);
      if (ch.settings) { const p = {}; for (const [k, v] of Object.entries(ch.settings)) if (k in defaults && !SY.DEVICE_ONLY.has(k) && typeof v === typeof defaults[k] && Array.isArray(v) === Array.isArray(defaults[k])) p[k] = v; if (Object.keys(p).length) docs.settings.patch(p); }
      if (ch.taste && taste && taste.replace) taste.replace(ch.taste);
    } finally { applying = false; }
    if (ch.saved && push.saved) push.saved();
    if (ch.orders && push.orders) push.orders();
    if ((ch.saved || ch.orders) && push.tabs) push.tabs();
    const reload = ['favorites', 'settings', 'taste'].filter(k => ch[k]);
    if (reload.length) send('acct', { ...pub(), reload });
  }
  const syncer = SY.createSyncer({
    drive, read, write, kinds: () => prefs.kinds, defaults, log: (...a) => log(...a),
    state: { load: () => readJSON(stateFile, null), save: (s) => writeJSON(stateFile, s) },
    onStatus: () => send('acct', pub()),
  });

  function pub() {
    const st = syncer.status(), s = syncer.state();
    return {
      available: !!cfg, signedIn: !!acct, lost: !!(acct && acct.lost), persistent: tokens.persistent(), signingIn: !!flow,
      profile: acct ? { name: acct.name || '', email: acct.email || '', avatar: acct.avatar || '' } : null,
      status: { ...st, last: s.last || st.last || 0 }, counts: s.n || null, kinds: prefs.kinds, hint: !prefs.hintSeen,
    };
  }

  // the sign-in: a one-time server on 127.0.0.1 catches Google's answer
  function signIn() {
    if (!cfg) throw new Error('Sign in is not set up in this copy of Drop');
    if (flow) flow.cancel('again');
    let done, fail; const p = new Promise((res, rej) => { done = res; fail = rej; });
    const { verifier, challenge } = pkce(), state = b64u(crypto.randomBytes(24));
    const srv = http.createServer();
    let timer = null, port = 0;
    const end = () => { clearTimeout(timer); try { srv.close(); } catch {} if (flow && flow.state === state) flow = null; send('acct', pub()); };
    flow = { state, cancel: (why) => { fail(Object.assign(new Error(why === 'again' ? 'Started again' : 'Sign in was cancelled'), { cancelled: true })); end(); } };
    srv.on('request', async (req, res) => {
      const u = new URL(req.url, 'http://127.0.0.1');
      if (u.pathname !== '/' || (!u.searchParams.has('code') && !u.searchParams.has('error'))) { res.writeHead(404); return res.end(); }
      const reply = (ok, title, text) => { res.writeHead(ok ? 200 : 400, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(page(title, text)); };
      if (u.searchParams.get('state') !== state) { reply(false, 'That did not work', 'This sign-in link is out of date. Go back to Drop and try again.'); return; }
      if (u.searchParams.get('error')) { reply(false, 'Not signed in', 'You can close this tab and go back to Drop.'); fail(Object.assign(new Error(u.searchParams.get('error') === 'access_denied' ? 'Sign in was cancelled' : 'Google said no: ' + u.searchParams.get('error')), { cancelled: true })); end(); return; }
      try {
        const redirect = `http://127.0.0.1:${port}`;
        const r = await doFetch(ep.token, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: form({ code: u.searchParams.get('code'), client_id: cfg.clientId, client_secret: cfg.clientSecret, code_verifier: verifier, grant_type: 'authorization_code', redirect_uri: redirect }) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok || !j.access_token || !j.refresh_token) throw new Error('Google did not sign you in (' + (j.error || r.status) + ')');
        if (!String(j.scope || '').split(' ').includes('https://www.googleapis.com/auth/drive.appdata')) {
          try { await doFetch(ep.revoke, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: form({ token: j.refresh_token }) }); } catch {}
          throw new Error('Drop needs its own folder in your Google Drive to sync. Sign in again and leave that box ticked.');
        }
        access = { token: j.access_token, exp: Date.now() + (Number(j.expires_in) || 3600) * 1000 };
        let me = {};
        try { const ur = await doFetch(ep.userinfo, { headers: { Authorization: 'Bearer ' + j.access_token } }); if (ur.ok) me = await ur.json(); } catch {}
        const avatar = await picture(me.picture);
        acct = { refresh: j.refresh_token, sub: String(me.sub || ''), name: String(me.name || me.given_name || '').slice(0, 80), email: String(me.email || '').slice(0, 120), avatar };
        tokens.save(acct);
        reply(true, 'You are signed in', 'Drop is syncing with your Google Drive. You can close this tab and go back to Drop.');
        done(acct); end();
      } catch (e) { reply(false, 'That did not work', 'Go back to Drop and try again.'); fail(e); end(); }
    });
    srv.listen(0, '127.0.0.1', () => {
      port = srv.address().port;
      const url = authURL(ep, { clientId: cfg.clientId, redirect: `http://127.0.0.1:${port}`, challenge, state });
      timer = setTimeout(() => flow && flow.state === state && flow.cancel('timeout'), 5 * 60e3);
      // tests: the fake Google approves at once, so following its redirect is the whole browser
      if (base) doFetch(url, { redirect: 'follow' }).catch(() => {});
      else electron.shell.openExternal(url).catch(e => flow && flow.cancel(e.message));
      send('acct', pub());
    });
    return p.then(async () => { prefs.hintSeen = true; writeJSON(prefsFile, prefs); await syncer.start(); return pub(); });
  }
  // the account picture, kept as a small data URL so Settings never waits on it
  async function picture(url) {
    if (!url || !/^https?:\/\//.test(url)) return '';
    try {
      const r = await doFetch(url); if (!r.ok) return '';
      const type = r.headers.get('content-type') || 'image/png'; if (!/^image\//.test(type)) return '';
      const buf = Buffer.from(await r.arrayBuffer()); if (buf.length > 200000) return '';
      return 'data:' + type.split(';')[0] + ';base64,' + buf.toString('base64');
    } catch { return ''; }
  }
  async function signOut({ revoke = true } = {}) {
    const a = acct; syncer.stop();
    if (a && revoke) { try { await doFetch(ep.revoke, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: form({ token: a.refresh }) }); } catch (e) { log('sync: revoke failed', e.message); } }
    acct = null; access = null; tokens.clear(); syncer.reset();
    send('acct', pub());
    return pub();
  }
  async function deleteRemote() {
    if (!acct) throw new Error('Not signed in');
    const n = await drive.remove();
    log('sync: deleted the synced data from Google Drive', n);
    return signOut();
  }

  // a change on this device: tell the syncer (it waits for things to settle); writes from a sync do not count
  let chT = null;
  if (onChange) onChange((name) => { if (applying || !acct || !['saved', 'orders', 'favorites', 'settings'].includes(name)) return; if (chT) return; chT = setTimeout(() => { chT = null; syncer.changed(); }, 1500); });

  h('acct:state', () => pub());
  h('acct:signin', () => signIn());
  h('acct:cancel', () => { if (flow) flow.cancel('user'); return pub(); });
  h('acct:signout', () => signOut());
  h('acct:sync', async () => { if (!acct) throw new Error('Not signed in'); await syncer.sync('now'); return pub(); });
  h('acct:kind', (k, on) => { if (!SY.KINDS.includes(k)) throw new Error('unknown'); prefs.kinds = { ...prefs.kinds, [k]: !!on }; writeJSON(prefsFile, prefs); if (acct && on) syncer.sync('kind'); return pub(); });
  h('acct:hint', () => { prefs.hintSeen = true; writeJSON(prefsFile, prefs); return pub(); });
  h('acct:delete', () => deleteRemote());

  function start() { if (cfg && acct && !acct.lost) setTimeout(() => syncer.start(), 3000); }
  current = { start, signIn, signOut, deleteRemote, sync: (r) => syncer.sync(r), syncer, state: pub, drive, config: cfg };
  return current;
}

module.exports = { install, loadConfig, createTokenStore, pkce, authURL, endpoints, SCOPE, get current() { return current; } };
