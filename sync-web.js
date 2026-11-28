'use strict';
/* Drop on the web: Sign in with Google and sync, the same as the app (src/sync.js does the merging), through the
   person's own Google Drive app folder. Google Identity Services' token client gives a short-lived access token
   (no refresh token in the browser, nothing of Google's kept in storage); after a reload, sync picks up again on the
   next Sync now or sign-in click if Google needs one. Only when the build has a Web OAuth client ID
   (DROP_GOOGLE_WEB_CLIENT_ID, put in lib.js by scripts/web/build.js): without one, window.drop has no acct calls and
   Settings shows no Account and sync card. */
(() => {
  const CLIENT = window.DROP_GOOGLE_WEB_CLIENT_ID, SY = window.DropSync, W = window.dropWeb && window.dropWeb.store;
  if (!CLIENT || !SY || !W || !window.drop) return;
  const { ls, DEFAULTS, taste, emit, view } = W;
  const SCOPE = SY.SCOPES.join(' ');
  let gis = null, access = null, acct = ls.get('acct', null), prefs = { kinds: { saved: true, orders: true, favorites: true, settings: true, taste: true }, ...ls.get('syncPrefs', {}) }, signingIn = false;
  const listeners = []; const tell = () => { const st = pub(); listeners.forEach(f => { try { f(st); } catch {} }); };

  function loadGIS() {
    if (gis) return gis;
    gis = new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'https://accounts.google.com/gsi/client'; s.async = true; s.onload = () => res(window.google.accounts.oauth2); s.onerror = () => { gis = null; rej(new Error('Could not reach Google')); }; document.head.appendChild(s); });
    return gis;
  }
  // a token from Google (a popup the first time; later usually without one)
  async function ask(prompt) {
    const oa = await loadGIS();
    return new Promise((res, rej) => {
      const c = oa.initTokenClient({ client_id: CLIENT, scope: SCOPE, prompt, hint: acct && acct.email, callback: (r) => {
        if (r.error) return rej(Object.assign(new Error(r.error === 'access_denied' ? 'Sign in was cancelled' : 'Google said no: ' + r.error), { cancelled: true, auth: true }));
        if (!oa.hasGrantedAllScopes(r, 'https://www.googleapis.com/auth/drive.appdata')) return rej(new Error('Drop needs its own folder in your Google Drive to sync. Sign in again and leave that box ticked.'));
        access = { token: r.access_token, exp: Date.now() + (Number(r.expires_in) || 3600) * 1000 }; res(access.token);
      }, error_callback: (e) => rej(Object.assign(new Error(e && e.type === 'popup_closed' ? 'Sign in was cancelled' : 'Sign in did not finish'), { cancelled: true, auth: true })) });
      c.requestAccessToken();
    });
  }
  async function token({ force } = {}) {
    if (!acct) throw Object.assign(new Error('Signed out'), { auth: true });
    if (access && !force && access.exp > Date.now() + 60e3) return access.token;
    throw Object.assign(new Error('Press Sync now to keep syncing'), { auth: true });
  }
  const drive = SY.createDrive({ fetch: (u, o) => fetch(u, { ...o, credentials: 'omit' }), token });
  const syncable = () => { const s = { ...DEFAULTS, ...ls.get('settings', {}) }, o = {}; for (const k of Object.keys(DEFAULTS)) if (!SY.DEVICE_ONLY.has(k)) o[k] = s[k]; return o; };
  const read = () => ({ saved: ls.get('saved', []), orders: ls.get('orders', []), favorites: ls.get('favorites', []), settings: syncable(), taste: taste.events() });
  let applying = false;
  function write(ch) {
    applying = true;
    try {
      if (ch.saved) { ls.set('saved', ch.saved.slice(0, 1000)); emit('saved', ch.saved); }
      if (ch.orders) { ls.set('orders', ch.orders); emit('orders', ch.orders.map(view)); }
      if (ch.favorites) ls.set('favorites', ch.favorites);
      if (ch.settings) { const p = {}; for (const [k, v] of Object.entries(ch.settings)) if (k in DEFAULTS && typeof v === typeof DEFAULTS[k]) p[k] = v; ls.set('settings', { ...ls.get('settings', {}), ...p }); }
      if (ch.taste && taste.replace) taste.replace(ch.taste);
    } finally { applying = false; }
    const reload = ['favorites', 'settings', 'taste'].filter(k => ch[k]);
    if (reload.length) { const st = { ...pub(), reload }; listeners.forEach(f => { try { f(st); } catch {} }); }
  }
  const syncer = SY.createSyncer({ drive, read, write, kinds: () => prefs.kinds, defaults: DEFAULTS, state: { load: () => ls.get('syncState', null), save: (s) => ls.set('syncState', s) }, onStatus: tell });
  function pub() {
    const st = syncer.status(), s = syncer.state();
    return { available: true, signedIn: !!acct, signingIn, persistent: true, lost: false, profile: acct ? { name: acct.name || '', email: acct.email || '', avatar: acct.picture || '' } : null, status: acct && !access && st.state !== 'syncing' ? { ...st, state: 'auth', error: 'Press Sync now to keep syncing in this browser.', last: s.last || 0 } : { ...st, last: s.last || 0 }, counts: s.n || null, kinds: prefs.kinds, hint: !prefs.hintSeen };
  }
  async function signIn() {
    signingIn = true; tell();
    try {
      const t = await ask(acct ? '' : 'consent select_account');
      if (!acct) {
        const r = await fetch('https://openidconnect.googleapis.com/v1/userinfo', { headers: { Authorization: 'Bearer ' + t }, credentials: 'omit' });
        const me = r.ok ? await r.json() : {};
        acct = { name: String(me.name || '').slice(0, 80), email: String(me.email || '').slice(0, 120), picture: /^https:\/\//.test(me.picture || '') ? me.picture : '' };
        ls.set('acct', acct);
      }
      prefs.hintSeen = true; ls.set('syncPrefs', prefs);
    } finally { signingIn = false; }
    await syncer.start(); return pub();
  }
  async function signOut() {
    syncer.stop();
    if (access) { try { const oa = await loadGIS(); oa.revoke(access.token, () => {}); } catch {} }
    access = null; acct = null; ls.set('acct', null); syncer.reset(); tell(); return pub();
  }
  // a change from the page: sync a few seconds later (the syncer waits for it to settle)
  let chT = null;
  const changed = () => { if (applying || !acct || !access || chT) return; chT = setTimeout(() => { chT = null; syncer.changed(); }, 1500); };
  for (const k of Object.keys(window.drop)) {
    const f = window.drop[k];
    if (typeof f !== 'function' || /^on|^(info|ready|stores|fav|pimg|rates|saved|orders|settings|favorites|recent|parse|carriers|tabs|tasteState|shop(Feed|Store|Product|Search|Because))$/.test(k)) continue;
    window.drop[k] = (...a) => { const r = f(...a); Promise.resolve(r).then(changed, () => {}); return r; };
  }
  Object.assign(window.drop, {
    acctState: async () => pub(),
    acctSignIn: () => signIn(),
    acctCancel: async () => { signingIn = false; tell(); return pub(); },
    acctSignOut: () => signOut(),
    acctSync: async () => { if (!acct) throw new Error('Not signed in'); if (!access || access.exp < Date.now() + 60e3) await ask(''); await syncer.sync('now'); if (!syncer.state().meta) await syncer.start(); return pub(); },
    acctKind: async (k, on) => { if (!SY.KINDS.includes(k)) throw new Error('unknown'); prefs.kinds = { ...prefs.kinds, [k]: !!on }; ls.set('syncPrefs', prefs); if (acct && on && access) syncer.sync('kind'); return pub(); },
    acctHint: async () => { prefs.hintSeen = true; ls.set('syncPrefs', prefs); return pub(); },
    acctDelete: async () => { if (!acct) throw new Error('Not signed in'); if (!access || access.exp < Date.now() + 60e3) await ask(''); await drive.remove(); return signOut(); },
    onAcct: (fn) => { listeners.push(fn); return () => {}; },
  });
  // back online: catch up
  window.addEventListener('online', () => { if (acct && access) syncer.sync('online'); });
})();
