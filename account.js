'use strict';
/* Settings, Account and sync: Sign in with Google, and sync through the person's own Google Drive (src/google.js in
   the app, scripts/web/sync-web.js on the web). Kept apart from app.js: app.js calls DropAccount.init() once, puts
   DropAccount.card() at the top of Settings and hands clicks to DropAccount.click(). Hidden when sign-in is not set
   up (no client ID in this build), so it never shows broken. */
(() => {
  let X = null, A = null, tick = null;
  const KINDS = [
    ['saved', 'Saved items', 'Everything you saved, its price history and which collection it is in.'],
    ['orders', 'Orders and parcels', 'Every order you track and where its parcel is.'],
    ['favorites', 'Followed stores', 'The stores you follow come first on every computer.'],
    ['settings', 'Settings', 'Notifications, checking, search, currency and your collection names. Open at login stays on each computer.'],
    ['taste', 'What Discover learned', 'The kinds of things you look at, so Discover feels the same everywhere. Optional.'],
  ];
  const here = () => (X && X.WEB() ? 'browser' : 'computer');
  function ago(t) {
    if (!t) return '';
    const s = Math.max(0, (Date.now() - t) / 1000);
    if (s < 45) return 'just now';
    if (s < 3600) return Math.max(1, Math.round(s / 60)) + ' min ago';
    if (s < 86400) { const h = Math.round(s / 3600); return h + (h === 1 ? ' hour ago' : ' hours ago'); }
    return new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  }
  function statusLine() {
    const st = (A && A.status) || {};
    if (A && A.lost) return ['bad', 'Google signed Drop out. Sign in again to keep syncing.'];
    if (A && A.signingIn && !A.signedIn) return ['busy', 'Waiting for Google in your browser'];
    if (st.state === 'syncing') return ['busy', 'Syncing'];
    if (st.state === 'offline') return ['warn', 'Offline, will sync later'];
    if (st.state === 'auth') return ['warn', st.error || 'Sign in again to keep syncing.'];
    if (st.state === 'error') return ['warn', 'Could not sync just now. Drop will try again.'];
    if (st.pending) return ['wait', 'Changes waiting to sync'];
    if (st.last) return ['ok', 'Synced ' + ago(st.last)];
    return ['wait', 'Getting ready to sync'];
  }
  const gsi = () => `<button class="gsi" data-acct="signin" type="button" aria-label="Sign in with Google"><img class="gsi-l" src="google/signin-light.svg" alt="Sign in with Google" width="180" height="40"><img class="gsi-d" src="google/signin-dark.svg" alt="" width="180" height="40"></button>`;
  function avatar(p) {
    const letter = X.esc(((p && (p.name || p.email)) || '?').trim().charAt(0).toUpperCase());
    return p && p.avatar ? `<img class="acct-av" src="${X.esc(p.avatar)}" alt="" referrerpolicy="no-referrer">` : `<span class="acct-av acct-lt">${letter}</span>`;
  }
  function body() {
    const { esc, I } = X;
    if (!A.signedIn) {
      const waiting = A.signingIn;
      return `<div class="acct-hero">
          <div class="acct-copy"><b>Your Drop on every ${here()}</b><span>Sign in with Google and your saved items, orders, followed stores and settings stay the same everywhere you use Drop. They are kept in a hidden folder in your own Google Drive that only Drop can open. No servers of ours, and Drop never sees your other files.</span></div>
          <div class="acct-cta">${waiting ? `<span class="acct-wait"><i class="acct-spin"></i>Waiting for Google in your browser</span><button class="btn btn-ghost small" data-acct="cancel">Cancel</button>` : gsi()}</div>
        </div>
        <ul class="acct-points"><li><em>01</em>Only when you sign in</li><li><em>02</em>Your own Google Drive</li><li><em>03</em>Sign out or delete it any time</li></ul>`;
    }
    const p = A.profile || {}, [k, line] = statusLine(), n = A.counts;
    return `<div class="acct-id">
        ${avatar(p)}
        <div class="acct-who"><b>${esc(p.name || p.email || 'Google account')}</b><span>${esc(p.email || '')}</span></div>
        <div class="acct-state ${k}" id="acct-st"><i></i><span>${esc(line)}</span></div>
        ${A.lost ? gsi() : `<button class="btn" data-acct="sync"${A.status && A.status.state === 'syncing' ? ' disabled' : ''}>${I.reload}Sync now</button>`}
      </div>
      ${n ? `<div class="acct-n"><span><b>${n.saved || 0}</b> saved</span><span><b>${n.orders || 0}</b> orders</span><span><b>${n.favorites || 0}</b> stores</span><span class="acct-where">In your Google Drive, in Drop's own folder</span></div>` : ''}
      ${KINDS.map(([key, t, d]) => `<div class="set"><div><b>${t}</b><span>${d}</span></div><button class="tg${A.kinds && A.kinds[key] !== false ? ' on' : ''}" data-acct-kind="${key}" role="switch" aria-checked="${!!(A.kinds && A.kinds[key] !== false)}" aria-label="Sync ${t.toLowerCase()}"><i></i></button></div>`).join('')}
      ${A.persistent === false ? `<div class="set"><div><b>Signed in for now</b><span>This ${here()} cannot keep the sign-in safely, so you will sign in again next time.</span></div></div>` : ''}
      <div class="set"><div><b>Sign out</b><span>Stops syncing on this ${here()}. Everything here stays here.</span></div><button class="btn" data-acct="signout">Sign out</button></div>
      <div class="set"><div><b>Delete synced data from Google Drive</b><span>Removes Drop's copy from your Google Drive and signs you out. What is on this ${here()} stays.</span></div><button class="btn btn-warn" data-acct="delete">${I.trash}Delete from Google Drive</button></div>`;
  }
  function card() {
    if (!X || !A || !A.available) return '';
    return `<div class="set-card"><h3>Account and sync</h3><div class="acct${A.signedIn ? ' in' : ''}" id="acct-body">${body()}</div></div>`;
  }
  // patch the card in place (no rebuild of Settings, the scroll stays), and keep "Synced 2 min ago" fresh while it shows
  function paint() {
    const el = document.getElementById('acct-body');
    if (!el) { if (X && X.S.view === 'settings' && A && A.available) X.render(); return; }
    el.className = 'acct' + (A.signedIn ? ' in' : ''); el.innerHTML = body();
    clearTimeout(tick); tick = setTimeout(function again() { const s = document.getElementById('acct-st'); if (!s) return; const [k, line] = statusLine(); s.className = 'acct-state ' + k; s.lastElementChild.textContent = line; tick = setTimeout(again, 30000); }, 30000);
  }
  async function reload(what) {
    const { G, S } = X;
    if (what.includes('favorites')) S.favs = await G.favorites();
    if (what.includes('settings')) S.settings = await G.settings();
    if (what.includes('favorites') || what.includes('taste')) { S.because = null; S.feed = { cat: S.feed.cat, items: [], cursor: 0, done: false, loading: false, err: false }; }
    if (S.view !== 'settings') X.render();
  }
  function set(st) { const was = A; A = st; if (st && st.reload) reload(st.reload).catch(() => {}); if (!was || was.available !== st.available || was.signedIn !== st.signedIn) { if (X.S.view === 'settings') X.render(); } else paint(); }
  async function run(what, t) {
    const { G, toast, dialog, I, errText } = X;
    try {
      if (what === 'signin') {
        if (window.UISounds) UISounds.play('click'); // Google's button is not one of the flow buttons the sounds listen to
        set({ ...A, signingIn: true });
        const st = await G.acctSignIn(); set(st);
        toast(st.profile && st.profile.email ? `Signed in as ${st.profile.email}. Your Drop is synced.` : 'Signed in. Your Drop is synced.', 'ok');
      } else if (what === 'cancel') set(await G.acctCancel());
      else if (what === 'sync') { t.disabled = true; t.classList.add('spinning'); const st = await G.acctSync(); set(st); if (st.status && st.status.state === 'idle') toast('Synced with your Google Drive'); else if (st.status && st.status.state === 'offline') toast('Offline. Drop will sync when you are back online.', 'info'); }
      else if (what === 'signout') {
        const ok = await dialog({ icon: I.x || I.trash, title: 'Sign out of Google?', lead: `Drop stops syncing on this ${here()}. Your saved items, orders and settings stay here, and stay in your Google Drive for your other ${here()}s.`, buttons: [{ label: 'Cancel', cls: 'btn-ghost', value: null }, { label: 'Sign out', cls: 'btn-solid', value: true }] });
        if (!ok) return true;
        set(await G.acctSignOut()); toast('Signed out. Everything stays on this ' + here() + '.');
      } else if (what === 'delete') {
        const ok = await dialog({ ic: 'var(--bad)', icon: I.trash, title: 'Delete synced data?', lead: `This removes Drop's copy of your data from your Google Drive and signs you out. Your other ${here()}s stop syncing. What is on this ${here()} stays.`, buttons: [{ label: 'Cancel', cls: 'btn-ghost', value: null }, { label: 'Delete from Google Drive', cls: 'btn-warn', value: true }] });
        if (!ok) return true;
        set(await G.acctDelete()); toast('Deleted from your Google Drive and signed out');
      }
    } catch (e) {
      const msg = errText(e);
      try { set(await G.acctState()); } catch {}
      if (!/cancelled|Started again/i.test(msg)) toast(msg, 'bad'); else if (/cancelled/i.test(msg)) toast('Sign in cancelled', 'info');
    } finally { if (t && t.isConnected) { t.disabled = false; t.classList.remove('spinning'); } }
    return true;
  }
  // a click in Settings: true when it was ours
  function click(t, d) {
    if (!X || !t.closest('#acct-body')) return false;
    if (d.acct) { run(d.acct, t); return true; }
    if (d.acctKind) {
      const on = !t.classList.contains('on'); t.classList.toggle('on', on); t.setAttribute('aria-checked', String(on));
      X.G.acctKind(d.acctKind, on).then(st => { A = st; }).catch(e => X.toast(X.errText(e), 'bad'));
      return true;
    }
    return false;
  }
  // ctx from app.js: { G, S, esc, errText, toast, dialog, render, go, I, WEB, sound? }
  function init(ctx) {
    X = ctx; const { G } = X;
    if (!G.acctState) return;
    const returning = localStorage.getItem('drop-welcomed') === 'true'; // read now: the first-run welcome sets it
    G.acctState().then((st) => {
      set(st);
      // a first-run hint, once, on a later launch (the welcome is enough the first time)
      if (st.available && !st.signedIn && st.hint && returning) {
        setTimeout(() => {
          const intro = document.getElementById('intro'); if (intro && !intro.hidden) return;
          G.acctHint().catch(() => {});
          X.toast(`Use Drop on more than one ${here()}? Sign in with Google to sync.`, 'info', '', { label: 'Set up', run: () => { X.go('settings'); setTimeout(() => { const c = document.getElementById('sc-account-and-sync'); if (c) c.scrollIntoView({ block: 'start' }); }, 80); } });
        }, 5000);
      }
    }).catch(() => {});
    if (G.onAcct) G.onAcct((st) => set(st));
    // 1.7.1 sounds: a soft tick when the pointer reaches Google's button too
    document.addEventListener('pointerover', (e) => { const b = e.target && e.target.closest && e.target.closest('.gsi'); if (b && window.UISounds && !(e.relatedTarget && b.contains(e.relatedTarget))) UISounds.hover(b); }, { passive: true });
  }
  window.DropAccount = { init, card, click, state: () => A };
})();
