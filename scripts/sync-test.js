'use strict';
// Unit tests for sync (src/sync.js) and the account's pieces in src/google.js: stamps, merge, tombstones, conflicts,
// dedupe, the toggles, taste, the debounce and the offline queue (fake timers, a fake Drive), the encrypted token
// store (a mocked safeStorage) and the client ID config. Plain Node: node scripts/sync-test.js
const fs = require('fs');
const os = require('os');
const path = require('path');
const SY = require('../src/sync');
const GG = require('../src/google');

let pass = 0, fail = 0;
function ok(cond, msg) { if (cond) { pass++; console.log('PASS ' + msg); } else { fail++; console.log('FAIL ' + msg); } }
function eq(a, b, msg) { ok(JSON.stringify(a) === JSON.stringify(b), `${msg} (got ${JSON.stringify(a)})`); }
const it = (id, extra = {}) => ({ id, name: 'Item ' + id, url: 'https://shop.example/' + id, price: 10, ...extra });
const ids = (l) => l.map(x => x.id || x);

const DEFAULTS = { engine: 'google', minDropPct: 1, loginItem: false };
// a fake device: its data, its meta, and a sync against a shared in-memory "Drive" document
function device(data = {}) { return { local: { saved: [], orders: [], favorites: [], settings: {}, taste: [], ...data }, meta: null }; }
function syncWith(dev, drive, now, kinds) {
  const mine = SY.stamp(dev.local, dev.meta, now, kinds, DEFAULTS).doc;
  const merged = SY.prune(SY.dedupe(SY.merge(mine, drive.doc || SY.emptyDoc(), kinds)), now);
  const ch = SY.toLocal(merged, dev.local, kinds);
  for (const k of ['saved', 'orders', 'favorites', 'taste']) if (ch[k]) dev.local[k] = ch[k];
  if (ch.settings) dev.local.settings = { ...dev.local.settings, ...ch.settings };
  dev.meta = SY.metaOf(merged, kinds); drive.doc = JSON.parse(JSON.stringify(merged));
  return ch;
}

// ---------------------------------------------------------------- fingerprints
ok(SY.hash({ a: 1, b: [1, 2] }) === SY.hash({ b: [1, 2], a: 1 }), 'hash: key order does not matter');
ok(SY.hash({ a: 1 }) !== SY.hash({ a: 2 }), 'hash: values do');

// ---------------------------------------------------------------- stamp
{
  const s1 = SY.stamp({ saved: [it('a'), it('b')], orders: [], favorites: ['x.com'], settings: { engine: 'bing', loginItem: true }, taste: [] }, null, 1000);
  ok(s1.dirty && s1.doc.saved.a.u === 1000 && s1.doc.favorites['x.com'].v === 'x.com', 'stamp: a first sync stamps everything now');
  ok(s1.doc.settings.engine.u === 1 && SY.stamp({ settings: { engine: 'google' } }, null, 1000, null, DEFAULTS).doc.settings.engine.u === 0 && !s1.doc.settings.loginItem, 'stamp: a first sync counts settings as old (defaults older still), and leaves device-only ones out');
  const meta = SY.metaOf(s1.doc);
  const s2 = SY.stamp({ saved: [it('a'), it('b')], orders: [], favorites: ['x.com'], settings: { engine: 'bing' }, taste: [] }, meta, 2000);
  ok(!s2.dirty && s2.doc.saved.a.u === 1000, 'stamp: nothing changed, nothing dirty, the old times kept');
  const s3 = SY.stamp({ saved: [it('a', { price: 8 })], orders: [], favorites: ['x.com'], settings: { engine: 'ddg' }, taste: [] }, meta, 3000);
  ok(s3.dirty && s3.doc.saved.a.u === 3000 && s3.doc.saved.b.x === 1 && s3.doc.saved.b.u === 3000, 'stamp: a change is stamped now, and a missing item becomes a tombstone');
  ok(s3.doc.settings.engine.u === 3000, 'stamp: a changed setting is stamped now');
  const s4 = SY.stamp({ saved: [it('a'), it('a'), { id: 'bad', url: 'javascript:x' }], orders: [], favorites: ['../etc'], settings: {}, taste: [] }, null, 1);
  eq(Object.keys(s4.doc.saved), ['a'], 'stamp: duplicate ids and items without a web address are skipped');
  eq(Object.keys(s4.doc.favorites), [], 'stamp: odd store domains are skipped');
}

// ---------------------------------------------------------------- merge and conflicts
{
  const A = { ...SY.emptyDoc(), saved: { a: { u: 5, v: it('a', { name: 'old' }) }, b: { u: 9, x: 1 } } };
  const B = { ...SY.emptyDoc(), saved: { a: { u: 7, v: it('a', { name: 'new' }) }, b: { u: 8, v: it('b') }, c: { u: 1, v: it('c') } } };
  const m = SY.merge(A, B);
  ok(m.saved.a.v.name === 'new', 'merge: the newer edit wins (last writer wins)');
  ok(m.saved.b.x === 1, 'merge: a newer removal beats an older edit');
  ok(m.saved.c.v.id === 'c', 'merge: items only one side has are kept');
  eq(SY.merge(A, B), SY.merge(B, A), 'merge: the same answer whichever side goes first');
  const tie = SY.merge({ ...SY.emptyDoc(), saved: { a: { u: 5, x: 1 } } }, { ...SY.emptyDoc(), saved: { a: { u: 5, v: it('a') } } });
  ok(tie.saved.a.x === 1, 'merge: on a tie, the removal wins');
  const t1 = SY.merge({ ...SY.emptyDoc(), saved: { a: { u: 5, v: it('a', { name: 'x' }) } } }, { ...SY.emptyDoc(), saved: { a: { u: 5, v: it('a', { name: 'y' }) } } });
  const t2 = SY.merge({ ...SY.emptyDoc(), saved: { a: { u: 5, v: it('a', { name: 'y' }) } } }, { ...SY.emptyDoc(), saved: { a: { u: 5, v: it('a', { name: 'x' }) } } });
  eq(t1, t2, 'merge: two edits at the same moment settle the same way on every device');
  const junk = SY.merge({ drop: 'nope' }, { drop: 'sync', saved: { a: { u: 'x' }, b: { u: 2, v: it('b') } } });
  eq(Object.keys(junk.saved), ['b'], 'merge: a broken document or entry is ignored');
}

// ---------------------------------------------------------------- two devices converge
{
  const drive = { doc: null };
  const A = device({ saved: [it('a1')], favorites: ['allbirds.com'], settings: { engine: 'bing', minDropPct: 5 } });
  const B = device({ saved: [it('b1')], settings: { engine: 'google', minDropPct: 1 } });
  syncWith(A, drive, 100);
  syncWith(B, drive, 200);
  eq(ids(B.local.saved).sort(), ['a1', 'b1'], 'devices: B gets A\'s items and keeps its own');
  eq(B.local.settings, { engine: 'bing', minDropPct: 5 }, 'devices: a fresh device takes the account\'s settings');
  eq(B.local.favorites, ['allbirds.com'], 'devices: followed stores arrive');
  syncWith(A, drive, 300);
  eq(ids(A.local.saved).sort(), ['a1', 'b1'], 'devices: and A gets B\'s');
  // B removes a1 and changes a setting; A edits b1 at the same time, later
  B.local.saved = B.local.saved.filter(s => s.id !== 'a1'); B.local.settings.engine = 'ddg';
  A.local.saved = A.local.saved.map(s => (s.id === 'b1' ? { ...s, collection: 'Shoes' } : s));
  syncWith(B, drive, 400); syncWith(A, drive, 500); syncWith(B, drive, 600);
  eq(ids(A.local.saved), ['b1'], 'devices: the removal reaches A (a tombstone)');
  ok(A.local.saved[0].collection === 'Shoes' && B.local.saved[0].collection === 'Shoes', 'devices: A\'s later edit reaches B');
  ok(A.local.settings.engine === 'ddg', 'devices: the setting reaches A');
  eq(A.local, B.local, 'devices: both end up the same');
  // the same product saved on both, with two ids
  A.local.saved = [it('a9', { url: 'https://shop.example/same' }), ...A.local.saved];
  B.local.saved = [it('b9', { url: 'https://shop.example/same' }), ...B.local.saved];
  syncWith(A, drive, 700); syncWith(B, drive, 800); syncWith(A, drive, 900);
  ok(A.local.saved.filter(s => s.url === 'https://shop.example/same').length === 1 && B.local.saved.filter(s => s.url === 'https://shop.example/same').length === 1, 'devices: the same product saved twice ends up once');
  eq(ids(A.local.saved), ids(B.local.saved), 'devices: the same one on both');
  // new items from elsewhere come first, newest first
  B.local.saved = [it('n2'), it('n1'), ...B.local.saved]; syncWith(B, drive, 1000); syncWith(A, drive, 1100);
  eq(ids(A.local.saved).slice(0, 2), ['n2', 'n1'], 'devices: items from the other device go first');
  // old tombstones are pruned after 90 days
  syncWith(A, drive, 1100 + SY.KEEP_TOMBS + 10);
  ok(!drive.doc.saved.a1, 'tombstones: pruned after 90 days');
}

// ---------------------------------------------------------------- what syncs
{
  const drive = { doc: null };
  const A = device({ saved: [it('a')], orders: [{ id: 'o1', number: '1Z1' }] });
  syncWith(A, drive, 10);
  const off = { saved: true, orders: false, favorites: true, settings: true, taste: true };
  const B = device({ orders: [{ id: 'o2', number: '1Z2' }] });
  syncWith(B, drive, 20, off);
  eq(ids(B.local.orders), ['o2'], 'toggles: with Orders off, the account\'s orders do not arrive');
  ok(drive.doc.orders.o1 && !drive.doc.orders.o2, 'toggles: and this device\'s orders are not sent');
  B.local.orders = []; syncWith(B, drive, 30, off);
  ok(drive.doc.orders.o1 && !drive.doc.orders.o1.x, 'toggles: removing orders here while Orders is off removes nothing from the account');
  B.local.orders = [{ id: 'o2', number: '1Z2' }]; syncWith(B, drive, 40);
  eq(ids(B.local.orders).sort(), ['o1', 'o2'], 'toggles: switched back on, it is a union, never a removal');
}

// ---------------------------------------------------------------- taste
{
  const drive = { doc: null };
  const e = (t, key) => ({ t, w: 1, key, k: 'lamp' });
  const A = device({ taste: [e(1, 'p1'), e(2, 'p2')] }), B = device({ taste: [e(3, 'p3')] });
  syncWith(A, drive, 10); syncWith(B, drive, 20); syncWith(A, drive, 30);
  eq(A.local.taste.map(x => x.key), ['p1', 'p2', 'p3'], 'taste: events from both devices, in time order');
  eq(B.local.taste, A.local.taste, 'taste: the same on both');
  A.local.taste = []; syncWith(A, drive, 40); syncWith(B, drive, 50);
  eq(B.local.taste, [], 'taste: Clear what Drop learned clears it everywhere');
  B.local.taste = [e(60, 'p6')]; syncWith(B, drive, 70); syncWith(A, drive, 80);
  eq(A.local.taste.map(x => x.key), ['p6'], 'taste: and learning starts again after');
  const big = device({ taste: Array.from({ length: 400 }, (_, i) => e(i + 1, 'k' + i)) });
  syncWith(big, { doc: null }, 1000);
  ok(big.local.taste.length === 300 && big.local.taste[0].key === 'k100', 'taste: at most 300 events, the newest');
}

// ---------------------------------------------------------------- the syncer: debounce, interval, offline queue, races
async function syncerTests() {
  let now = 1000; const q = []; let id = 0;
  const timers = { set: (fn, ms) => { const t = { id: ++id, fn, at: now + ms }; q.push(t); return t; }, clear: (t) => { const i = q.indexOf(t); if (i >= 0) q.splice(i, 1); }, every: (fn, ms) => ({ every: fn, ms }), stop: () => {} };
  const advance = async (ms) => { now += ms; for (;;) { const due = q.filter(t => t.at <= now).sort((a, b) => a.at - b.at)[0]; if (!due) break; q.splice(q.indexOf(due), 1); due.fn(); await new Promise(r => setImmediate(r)); await new Promise(r => setImmediate(r)); } };
  const store = { file: null, version: 0, reads: 0, writes: 0, offline: false, race: null };
  const drive = {
    async read() { if (store.offline) throw Object.assign(new Error('Offline'), { offline: true }); store.reads++; return store.file ? { id: 'f1', version: String(store.version), doc: JSON.parse(store.file) } : null; },
    async head() { if (store.race) { const d = JSON.parse(store.file); d.favorites['other.com'] = { u: now, v: 'other.com' }; store.file = JSON.stringify(d); store.version++; store.race = null; } return { id: 'f1', version: String(store.version) }; },
    async create(doc) { store.file = JSON.stringify(doc); store.version = 1; store.writes++; return { id: 'f1' }; },
    async update(_id, doc) { store.file = JSON.stringify(doc); store.version++; store.writes++; return { id: 'f1' }; },
  };
  const dev = device({ saved: [it('a')] }); let saved = null, statuses = [];
  const s = SY.createSyncer({ drive, read: () => dev.local, write: (ch) => { for (const k of ['saved', 'orders', 'favorites', 'taste']) if (ch[k]) dev.local[k] = ch[k]; }, state: { load: () => saved, save: (v) => { saved = JSON.parse(JSON.stringify(v)); } }, now: () => now, timers, onStatus: (st) => statuses.push(st.state), debounceMs: 4000 });
  await s.start();
  ok(store.writes === 1 && s.status().state === 'idle' && s.status().last === now, 'syncer: the first sync uploads');
  ok(!s.changed(), 'syncer: no change, nothing scheduled');
  dev.local.saved = [it('b'), ...dev.local.saved];
  ok(s.changed(), 'syncer: a change schedules a sync');
  s.changed(); s.changed();
  ok(q.length === 1, 'syncer: many changes in a row, one timer (debounced)');
  await advance(3000); ok(store.writes === 1, 'syncer: nothing before the debounce runs out');
  await advance(1500); ok(store.writes === 2 && JSON.parse(store.file).saved.b, 'syncer: one sync after it, with the change');
  const r = await s.sync('again');
  ok(r && !r.uploaded && store.writes === 2, 'syncer: nothing new, nothing uploaded');
  // offline: it keeps the change and tries again
  store.offline = true; dev.local.saved = [it('c'), ...dev.local.saved];
  await s.sync('now');
  ok(s.status().state === 'offline' && s.status().pending, 'syncer: offline, the status says it will sync later');
  ok(q.some(t => t.at - now === 60000), 'syncer: and it tries again in a minute');
  store.offline = false; await advance(60000);
  ok(s.status().state === 'idle' && JSON.parse(store.file).saved.c, 'syncer: back online, the queued change goes up');
  // a write from elsewhere during the merge
  store.race = true; dev.local.favorites = ['mine.com'];
  await s.sync('now');
  const fav = Object.keys(JSON.parse(store.file).favorites).sort();
  eq(fav, ['mine.com', 'other.com'], 'syncer: a write during the merge is merged again, not overwritten');
  ok(dev.local.favorites.includes('other.com'), 'syncer: and reaches this device');
  // two syncs asked at once run one after the other
  const p1 = s.sync('a'), p2 = s.sync('b');
  ok(p1 === p2, 'syncer: one sync at a time');
  await p1;
  s.reset(); ok(saved && saved.meta === null && s.status().last === 0, 'syncer: reset forgets the meta (signed out)');
  ok(statuses.includes('syncing') && statuses.includes('offline'), 'syncer: statuses are reported');
}

// ---------------------------------------------------------------- the Drive client against a fake fetch
async function driveTests() {
  const calls = []; let tokenAsks = 0, first401 = true;
  const files = [];
  const fetch = async (url, o = {}) => {
    calls.push(o.method + ' ' + url.replace('https://www.googleapis.com', ''));
    if (first401) { first401 = false; return { ok: false, status: 401, text: async () => '' }; }
    const res = (j, status = 200) => ({ ok: status < 300, status, json: async () => j, text: async () => JSON.stringify(j) });
    if (/\/drive\/v3\/files\?spaces=appDataFolder/.test(url)) return res({ files });
    if (/uploadType=multipart/.test(url)) { ok(/multipart\/related; boundary=/.test(o.headers['Content-Type']) && /"parents":\["appDataFolder"\]/.test(o.body), 'drive: a new file goes in the app folder'); files.push({ id: 'f1', version: '1' }); return res({ id: 'f1', version: '1' }); }
    if (/alt=media/.test(url)) return res({ drop: 'sync', v: 1 });
    if (o.method === 'DELETE') { files.length = 0; return { ok: true, status: 204 }; }
    return res({ id: 'f1', version: '2' });
  };
  const d = SY.createDrive({ fetch, token: async ({ force }) => { tokenAsks++; return force ? 'fresh' : 'stale'; } });
  eq(await d.read(), null, 'drive: no file yet');
  ok(tokenAsks === 2, 'drive: a 401 asks for a fresh token once and tries again');
  ok(calls[0].includes("q=name%3D'drop-sync.json'"), 'drive: it only looks for drop-sync.json');
  await d.create({ drop: 'sync' });
  const r = await d.read(); ok(r && r.id === 'f1' && r.doc.drop === 'sync', 'drive: reads the document back');
  eq(await d.remove(), 1, 'drive: deletes it');
  const off = SY.createDrive({ fetch: async () => { throw new TypeError('fetch failed'); }, token: async () => 't' });
  let e = null; try { await off.read(); } catch (x) { e = x; } ok(e && e.offline, 'drive: no network is reported as offline');
}

// ---------------------------------------------------------------- the encrypted token store (mocked safeStorage)
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'drop-sync-test-')), file = path.join(dir, 'g.bin');
  const safe = { on: true, isEncryptionAvailable() { return this.on; }, encryptString: (s) => Buffer.from('ENC:' + Buffer.from(s).toString('base64').split('').reverse().join('')), decryptString: (b) => { const s = b.toString(); if (!s.startsWith('ENC:')) throw new Error('bad'); return Buffer.from(s.slice(4).split('').reverse().join(''), 'base64').toString(); } };
  const T = GG.createTokenStore({ safeStorage: safe, file });
  eq(T.load(), null, 'tokens: nothing at first');
  T.save({ refresh: '1//secret-token', email: 'a@b.c' });
  ok(fs.existsSync(file) && !fs.readFileSync(file, 'utf8').includes('secret-token'), 'tokens: written encrypted, the token is not in the file');
  const T2 = GG.createTokenStore({ safeStorage: safe, file });
  eq(T2.load(), { refresh: '1//secret-token', email: 'a@b.c' }, 'tokens: read back after a restart');
  fs.writeFileSync(file, 'garbage'); eq(GG.createTokenStore({ safeStorage: safe, file }).load(), null, 'tokens: a broken file reads as signed out');
  T2.clear(); ok(!fs.existsSync(file) && T2.load() === null, 'tokens: sign out deletes them');
  safe.on = false; const T3 = GG.createTokenStore({ safeStorage: safe, file });
  ok(T3.save({ refresh: 'r' }) === false && !fs.existsSync(file) && T3.load().refresh === 'r', 'tokens: without encryption, kept in memory only, never written in the clear');
  fs.rmSync(dir, { recursive: true, force: true });
}

// ---------------------------------------------------------------- the client ID, PKCE and the sign-in address
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'drop-cfg-'));
  eq(GG.loadConfig({ env: {}, root: dir }), null, 'config: no client ID, no sign in (the card stays hidden)');
  eq(GG.loadConfig({ env: { DROP_GOOGLE_CLIENT_ID: '123-abc.apps.googleusercontent.com', DROP_GOOGLE_CLIENT_SECRET: 's' }, root: dir }), { clientId: '123-abc.apps.googleusercontent.com', clientSecret: 's' }, 'config: from the env');
  eq(GG.loadConfig({ env: { DROP_GOOGLE_CLIENT_ID: 'not a client id' }, root: dir }), null, 'config: a malformed one is ignored');
  fs.writeFileSync(path.join(dir, 'google.local.json'), JSON.stringify({ clientId: '9-x.apps.googleusercontent.com' }));
  ok(GG.loadConfig({ env: {}, root: dir }).clientId === '9-x.apps.googleusercontent.com', 'config: from google.local.json');
  eq(GG.loadConfig({ env: { DROP_GOOGLE_CLIENT_ID: '123-abc.apps.googleusercontent.com' }, root: dir, selftest: true }), null, 'config: the self test never signs in to Google');
  fs.rmSync(dir, { recursive: true, force: true });
  const { verifier, challenge } = GG.pkce();
  ok(/^[\w-]{43,128}$/.test(verifier) && challenge === require('crypto').createHash('sha256').update(verifier).digest('base64url'), 'pkce: an S256 challenge of a random verifier');
  const u = new URL(GG.authURL(GG.endpoints(''), { clientId: 'c', redirect: 'http://127.0.0.1:5000', challenge, state: 'st' }));
  ok(u.origin === 'https://accounts.google.com' && u.searchParams.get('code_challenge_method') === 'S256' && u.searchParams.get('access_type') === 'offline', 'auth url: Google, PKCE, a refresh token');
  eq(u.searchParams.get('scope').split(' '), ['openid', 'email', 'profile', 'https://www.googleapis.com/auth/drive.appdata'], 'auth url: only the app folder scope, nothing else in Drive');
}

// ---------------------------------------------------------------- no emojis in the new files
{
  const files = ['src/sync.js', 'src/google.js', 'src/ui/account.js', 'scripts/web/sync-web.js', 'docs/google-setup.md'];
  for (const f of files) { const p = path.join(__dirname, '..', f); if (!fs.existsSync(p)) continue; ok(!/\p{Extended_Pictographic}/u.test(fs.readFileSync(p, 'utf8')), 'no emojis in ' + f); }
}

syncerTests().catch(e => { fail++; console.log('FAIL [syncer] threw ' + e.stack); }).then(driveTests).catch(e => { fail++; console.log('FAIL [drive] threw ' + e.stack); }).then(() => {
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
});
