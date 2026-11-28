'use strict';
// Sync through your own Google Drive (Settings, Account and sync). Pure (UMD): used by main (src/google.js), the web
// shim and the unit tests. There are no servers of ours: the one document, drop-sync.json, lives in the hidden app
// folder (appDataFolder) of the person's own Google Drive, which only Drop can see, and only after they sign in.
//
// The document: { drop: 'sync', v: 1, saved: { id: entry }, orders: { id: entry }, favorites: { domain: entry },
//   settings: { key: entry }, taste: { c: clearedAt, e: [events] } }, where an entry is { u: updatedAt, v: value } or,
//   for something removed, a tombstone { u: removedAt, x: 1 } (so removals sync too; tombstones go after 90 days).
// Nothing in Drop has to stamp its own writes: each sync compares the data with a fingerprint of what was synced last
// time (the "meta", kept on this device), so a changed item gets updatedAt = now and a missing one becomes a tombstone.
// Then the two sides merge per item, the newer updatedAt winning (last writer wins), and both get the result.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.DropSync = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const FILE = 'drop-sync.json';
  const COLLS = ['saved', 'orders', 'favorites'];
  const KINDS = ['saved', 'orders', 'favorites', 'settings', 'taste'];
  const DEVICE_ONLY = new Set(['loginItem']); // settings that belong to one computer
  const KEEP_TOMBS = 90 * 864e5;
  const TASTE_MAX = 300;
  const SCOPES = ['openid', 'email', 'profile', 'https://www.googleapis.com/auth/drive.appdata'];

  // ---------------------------------------------------------------- fingerprints
  function stable(v) {
    if (v === null || typeof v !== 'object') return JSON.stringify(v === undefined ? null : v);
    if (Array.isArray(v)) return '[' + v.map(stable).join(',') + ']';
    return '{' + Object.keys(v).filter(k => v[k] !== undefined).sort().map(k => JSON.stringify(k) + ':' + stable(v[k])).join(',') + '}';
  }
  function hash(v) { // FNV-1a, 32 bit, twice with different seeds: short, fast and the same in Node and the browser
    const s = stable(v); let a = 0x811c9dc5, b = 0x01000193 ^ s.length;
    for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 16777619); b = Math.imul(b ^ c, 2246822519); }
    return (a >>> 0).toString(36) + (b >>> 0).toString(36);
  }
  const idOf = { saved: (x) => (x && typeof x.id === 'string' && x.id ? x.id : null), orders: (x) => (x && typeof x.id === 'string' && x.id ? x.id : null), favorites: (d) => (typeof d === 'string' && /^[a-z0-9][a-z0-9-]*(\.[a-z0-9-]+)+(\/[\w-]+)?$/i.test(d) ? d : null) };
  const valid = { saved: (x) => !!(x && typeof x === 'object' && /^https?:\/\//.test(String(x.url || ''))), orders: (x) => !!(x && typeof x === 'object'), favorites: (d) => typeof d === 'string' };
  const emptyDoc = () => ({ drop: 'sync', v: 1, saved: {}, orders: {}, favorites: {}, settings: {}, taste: { c: 0, e: [] } });
  const kindsOn = (kinds) => new Set(kinds ? KINDS.filter(k => kinds[k] !== false) : KINDS);
  const tKey = (e) => e.t + '|' + e.key + '|' + e.w;

  // ---------------------------------------------------------------- stamp: this device's data as a document
  // local = { saved: [], orders: [], favorites: [], settings: {}, taste: [] }; meta = what the last sync saw
  // ({ saved: { id: { h, u, x } }, ..., settings: { key: { h, u, x } }, tasteN, tasteC }). Returns { doc, dirty }.
  // defaults: the app's default settings. Before a device's first sync its settings count as older than any in the
  // account (and its untouched defaults older still), so a fresh install never resets what someone already has.
  function stamp(local, meta, now, kinds, defaults) {
    meta = meta || {}; const on = kindsOn(kinds), doc = emptyDoc(); let dirty = !meta.synced;
    for (const k of COLLS) {
      if (!on.has(k)) continue;
      const m = meta[k] || {}, seen = new Set();
      for (const it of Array.isArray(local[k]) ? local[k] : []) {
        const id = idOf[k](it); if (!id || seen.has(id) || !valid[k](it)) continue; seen.add(id);
        const h = hash(it), was = m[id];
        if (was && !was.x && was.h === h) doc[k][id] = { u: was.u, v: it };
        else { doc[k][id] = { u: Math.max(now, was ? was.u + 1 : 0), v: it }; dirty = true; }
      }
      for (const id of Object.keys(m)) if (!seen.has(id)) {
        if (m[id].x) doc[k][id] = { u: m[id].u, x: 1 };
        else { doc[k][id] = { u: Math.max(now, m[id].u + 1), x: 1 }; dirty = true; }
      }
    }
    if (on.has('settings')) {
      const first = !meta.settings, m = meta.settings || {}, s = local.settings && typeof local.settings === 'object' ? local.settings : {};
      for (const key of Object.keys(s)) {
        if (DEVICE_ONLY.has(key) || s[key] === undefined) continue;
        const h = hash(s[key]), was = m[key];
        if (was && was.h === h) doc.settings[key] = { u: was.u, v: s[key] };
        else { doc.settings[key] = { u: first ? (defaults && key in defaults && hash(defaults[key]) === h ? 0 : 1) : Math.max(now, was ? was.u + 1 : 0), v: s[key] }; dirty = true; }
      }
    }
    if (on.has('taste')) {
      const ev = Array.isArray(local.taste) ? local.taste.filter(e => e && e.key && e.t > 0) : [];
      const m = meta.taste || { c: 0, n: 0, h: '' }; let c = m.c || 0;
      if (!ev.length && m.n > 0) { c = now; dirty = true; } // cleared on this device since the last sync
      doc.taste = { c, e: ev.filter(e => e.t > c) };
      if (!meta.taste || hash(doc.taste.e.map(tKey)) !== m.h) dirty = true;
    }
    return { doc, dirty };
  }

  // ---------------------------------------------------------------- merge: per item, the newer one wins
  function pick(a, b) {
    if (!a) return b; if (!b) return a;
    if (a.u !== b.u) return a.u > b.u ? a : b;
    if (!!a.x !== !!b.x) return a.x ? a : b; // a tie: the removal wins, everywhere the same
    return stable(a.v) >= stable(b.v) ? a : b; // a tie on the same moment: the same answer on every device
  }
  function cleanDoc(d) {
    const out = emptyDoc(); if (!d || typeof d !== 'object' || d.drop !== 'sync') return out;
    for (const k of [...COLLS, 'settings']) {
      const src = d[k] && typeof d[k] === 'object' ? d[k] : {};
      for (const id of Object.keys(src)) { const e = src[id]; if (e && typeof e === 'object' && typeof e.u === 'number' && (e.x || 'v' in e)) out[k][id] = e.x ? { u: e.u, x: 1 } : { u: e.u, v: e.v }; }
    }
    if (d.taste && typeof d.taste === 'object') out.taste = { c: +d.taste.c || 0, e: Array.isArray(d.taste.e) ? d.taste.e.filter(e => e && e.key && e.t > 0) : [] };
    return out;
  }
  // kinds that are off on this device are left as the other side has them (b is the account's copy)
  function merge(a, b, kinds) {
    a = cleanDoc(a); b = cleanDoc(b); const on = kindsOn(kinds), out = emptyDoc();
    for (const k of [...COLLS, 'settings']) {
      if (!on.has(k)) { out[k] = b[k]; continue; }
      for (const id of new Set([...Object.keys(a[k]), ...Object.keys(b[k])])) out[k][id] = pick(a[k][id], b[k][id]);
    }
    if (!on.has('taste')) out.taste = b.taste;
    else {
      const c = Math.max(a.taste.c, b.taste.c), seen = new Map();
      for (const e of [...b.taste.e, ...a.taste.e]) if (e.t > c) seen.set(tKey(e), e);
      out.taste = { c, e: [...seen.values()].sort((x, y) => x.t - y.t || (tKey(x) < tKey(y) ? -1 : 1)).slice(-TASTE_MAX) };
    }
    return out;
  }
  // the same product saved on two computers (two ids, one address), or the same parcel: keep the newer one, and
  // remove the other everywhere with a tombstone just newer than it
  function dedupe(doc) {
    const by = { saved: (v) => v.url, orders: (v) => (v.number ? 'n:' + v.number : '') };
    for (const k of Object.keys(by)) {
      const best = new Map();
      for (const [id, e] of Object.entries(doc[k])) {
        if (e.x) continue; const key = by[k](e.v); if (!key) continue;
        const cur = best.get(key);
        if (!cur) { best.set(key, id); continue; }
        const ce = doc[k][cur], win = e.u > ce.u || (e.u === ce.u && id > cur);
        const lose = win ? cur : id; doc[k][lose] = { u: doc[k][lose].u + 1, x: 1 };
        if (win) best.set(key, id);
      }
    }
    return doc;
  }
  function prune(doc, now) {
    for (const k of [...COLLS, 'settings']) for (const id of Object.keys(doc[k])) if (doc[k][id].x && now - doc[k][id].u > KEEP_TOMBS) delete doc[k][id];
    return doc;
  }

  // ---------------------------------------------------------------- back to this device
  // Returns what changed: { saved, orders, favorites } as lists (or null when unchanged), settings as a patch (or
  // null), taste as a list (or null). Items this device already has keep their place; new ones go first, newest first.
  function toLocal(doc, local, kinds) {
    const on = kindsOn(kinds), out = { saved: null, orders: null, favorites: null, settings: null, taste: null };
    for (const k of COLLS) {
      if (!on.has(k)) continue;
      const cur = Array.isArray(local[k]) ? local[k] : [], live = new Map();
      for (const [id, e] of Object.entries(doc[k])) if (!e.x && valid[k](e.v)) live.set(id, e);
      const list = [], had = new Set();
      for (const it of cur) { const id = idOf[k](it); const e = id && live.get(id); if (e && !had.has(id)) { had.add(id); list.push(e.v); } }
      const fresh = [...live.entries()].filter(([id]) => !had.has(id)).sort((x, y) => y[1].u - x[1].u).map(([, e]) => e.v);
      const next = [...fresh, ...list];
      if (hash(next) !== hash(cur)) out[k] = next;
    }
    if (on.has('settings')) {
      const s = local.settings || {}, p = {};
      for (const [key, e] of Object.entries(doc.settings)) if (!e.x && !DEVICE_ONLY.has(key) && hash(e.v) !== hash(s[key])) p[key] = e.v;
      if (Object.keys(p).length) out.settings = p;
    }
    if (on.has('taste')) {
      const cur = Array.isArray(local.taste) ? local.taste : [];
      if (hash(doc.taste.e.map(tKey)) !== hash(cur.map(tKey))) out.taste = doc.taste.e;
    }
    return out;
  }
  // the fingerprint of a document, kept on this device for the next stamp. Only for the kinds that sync here: one
  // that is switched on later starts again as a first sync (a union), so it never removes what the account has.
  function metaOf(doc, kinds) {
    const on = kindsOn(kinds), m = { synced: true };
    for (const k of [...COLLS, 'settings']) { if (!on.has(k)) continue; m[k] = {}; for (const [id, e] of Object.entries(doc[k])) m[k][id] = e.x ? { u: e.u, x: 1 } : { u: e.u, h: hash(e.v) }; }
    if (on.has('taste')) m.taste = { c: doc.taste.c, n: doc.taste.e.length, h: hash(doc.taste.e.map(tKey)) };
    return m;
  }
  function counts(doc) { const n = {}; for (const k of COLLS) n[k] = Object.values(doc[k]).filter(e => !e.x).length; n.taste = doc.taste.e.length; return n; }

  // ---------------------------------------------------------------- Google Drive, the app folder only (REST v3)
  // fetch: the platform's fetch; token({ force }): an access token. base: Google's API host, or a fake in tests.
  function createDrive({ fetch, token, base = 'https://www.googleapis.com', file = FILE }) {
    async function req(method, url, body, headers = {}) {
      let r;
      for (let tries = 0; tries < 2; tries++) {
        let t;
        try { t = await token({ force: tries > 0 }); } catch (e) { throw e; }
        try { r = await fetch(url, { method, headers: { Authorization: 'Bearer ' + t, ...headers }, body }); } catch (e) { const x = new Error('Offline'); x.offline = true; throw x; }
        if (r.status !== 401) break;
      }
      if (!r.ok && r.status !== 404) { const x = new Error(`Google Drive answered ${r.status}`); x.status = r.status; try { x.detail = await r.text(); } catch {} throw x; }
      return r;
    }
    const q = encodeURIComponent(`name='${file}'`);
    async function list() {
      const r = await req('GET', `${base}/drive/v3/files?spaces=appDataFolder&q=${q}&fields=files(id,version,modifiedTime)&orderBy=modifiedTime&pageSize=10`);
      if (r.status === 404) return [];
      const j = await r.json(); return Array.isArray(j.files) ? j.files : [];
    }
    async function head(id) { const r = await req('GET', `${base}/drive/v3/files/${encodeURIComponent(id)}?fields=id,version,modifiedTime`); return r.status === 404 ? null : r.json(); }
    async function read() {
      const files = await list(); const f = files[0]; if (!f) return null;
      const r = await req('GET', `${base}/drive/v3/files/${encodeURIComponent(f.id)}?alt=media`);
      if (r.status === 404) return null;
      let doc = null; try { doc = await r.json(); } catch {}
      return { id: f.id, version: String(f.version || ''), modifiedTime: f.modifiedTime || '', doc, extra: files.slice(1).map(x => x.id) };
    }
    async function create(doc) {
      const b = 'drop' + Math.random().toString(36).slice(2);
      const body = `--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ name: file, parents: ['appDataFolder'], mimeType: 'application/json' })}\r\n--${b}\r\nContent-Type: application/json\r\n\r\n${JSON.stringify(doc)}\r\n--${b}--`;
      const r = await req('POST', `${base}/upload/drive/v3/files?uploadType=multipart&fields=id,version,modifiedTime`, body, { 'Content-Type': 'multipart/related; boundary=' + b });
      return r.json();
    }
    async function update(id, doc) {
      const r = await req('PATCH', `${base}/upload/drive/v3/files/${encodeURIComponent(id)}?uploadType=media&fields=id,version,modifiedTime`, JSON.stringify(doc), { 'Content-Type': 'application/json' });
      if (r.status === 404) { const x = new Error('gone'); x.gone = true; throw x; }
      return r.json();
    }
    async function remove() { let n = 0; for (const f of await list()) { await req('DELETE', `${base}/drive/v3/files/${encodeURIComponent(f.id)}`); n++; } return n; }
    return { list, head, read, create, update, remove };
  }

  // ---------------------------------------------------------------- the syncer: when to sync, one at a time
  // read(): this device's data; write(changes): put a toLocal() result in place; state: { load(), save(s) } for the
  // meta, the file id and when it last synced; kinds(): what syncs. Syncs on start, every 10 minutes, a few seconds
  // after a change, and again as soon as it is back online.
  function createSyncer({ drive, read, write, state, kinds = () => null, defaults = null, now = () => Date.now(), onStatus = () => {}, debounceMs = 4000, everyMs = 600000, timers = { set: setTimeout, clear: clearTimeout, every: setInterval, stop: clearInterval }, log = () => {} }) {
    let st = null, running = null, again = false, deb = null, tick = null, retry = null, status = { state: 'idle', last: 0, error: '', pending: false };
    const S = () => st || (st = { meta: null, last: 0, ...(state.load() || {}) });
    status.last = S().last || 0;
    const set = (p) => { status = { ...status, ...p }; try { onStatus(status); } catch {} };
    async function once(reason) {
      const s = S(); const local = read(); const k = kinds();
      for (let attempt = 0; attempt < 4; attempt++) {
        const mine = stamp(local, s.meta, now(), k, defaults).doc;
        const remote = await drive.read();
        const theirs = remote && remote.doc && remote.doc.drop === 'sync' ? remote.doc : null;
        const merged = prune(dedupe(merge(mine, theirs || emptyDoc(), k)), now());
        const same = theirs && hash(cleanDoc(theirs)) === hash(merged);
        if (!same) {
          if (remote) {
            // fetch, merge, write: if someone else wrote while this device was merging, start again with theirs
            const h = await drive.head(remote.id);
            if (h && String(h.version || '') !== remote.version) { log('sync: the file changed while merging, again'); continue; }
            try { await drive.update(remote.id, merged); } catch (e) { if (e.gone) continue; throw e; }
          } else await drive.create(merged);
        }
        const changes = toLocal(merged, local, k);
        if (Object.values(changes).some(Boolean)) write(changes);
        s.meta = metaOf(merged, k); s.last = now(); s.n = counts(merged);
        state.save(s);
        return { uploaded: !same, changes, counts: s.n, reason };
      }
      throw new Error('Google Drive kept changing; will try again');
    }
    function sync(reason = 'now') {
      if (running) { again = true; return running; }
      timers.clear(deb); deb = null;
      set({ state: 'syncing', error: '' });
      timers.clear(retry); retry = null;
      running = once(reason).then((r) => { set({ state: 'idle', last: S().last, error: '', pending: false }); return r; }, (e) => {
        if (e.offline) set({ state: 'offline', pending: true, error: '' });
        else if (e.auth) set({ state: 'auth', pending: true, error: e.message });
        else set({ state: 'error', pending: true, error: e.message || String(e) });
        // offline, it queues: the changes stay here and it tries again in a minute (five after an error)
        if (!e.auth && tick) retry = timers.set(() => { retry = null; sync('retry'); }, e.offline ? 60000 : 300000);
        log('sync failed', e.message); return null;
      }).finally(() => { running = null; if (again) { again = false; changed(); } });
      return running;
    }
    // something changed on this device: sync a few seconds later, once it has settled
    function changed() {
      const s = S(); if (!s.meta) return false;
      if (!stamp(read(), s.meta, now(), kinds(), defaults).dirty) return false;
      if (!status.pending) set({ pending: true });
      timers.clear(deb); deb = timers.set(() => { deb = null; sync('change'); }, debounceMs);
      return true;
    }
    function start() { stop(); tick = timers.every(() => sync('timer'), everyMs); return sync('start'); }
    function stop() { if (tick) timers.stop(tick); tick = null; timers.clear(deb); deb = null; timers.clear(retry); retry = null; }
    function reset() { stop(); st = { meta: null, last: 0 }; state.save(st); set({ state: 'idle', last: 0, error: '', pending: false }); }
    return { sync, changed, start, stop, reset, status: () => status, state: () => S() };
  }

  return { FILE, KINDS, COLLS, DEVICE_ONLY, SCOPES, KEEP_TOMBS, stable, hash, emptyDoc, stamp, merge, dedupe, prune, toLocal, metaOf, counts, cleanDoc, createDrive, createSyncer };
});
