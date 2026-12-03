'use strict';
// Drop: shop any store, save anything, track every parcel. The main process.
//   window + UI (src/ui, through src/preload.js)       the shopping browser (WebContentsViews in one persistent session)
//   page reading (src/extract.js, isolated world)       saved items and price checks (src/prices.js)
//   orders and parcels (src/orders.js, carriers.js)     the store directory (src/stores.js)      updates (src/updater.js)
const { app, BrowserWindow, WebContentsView, ipcMain, shell, net, nativeTheme, session, Notification, clipboard, nativeImage, dialog } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const U = require('./util');
const DB = require('./db');
const C = require('./carriers');
const X = require('./extract');
const P = require('./prices');
const O = require('./orders');
const ST = require('./stores');
const SH = require('./shopify');
const CU = require('./currency');
const TA = require('./taste');
const SR = require('./search');
const SI = require('./shopimport');
const DATA = require('./data');
const LiveUI = require('./liveui');
const UIAPI = require('./uiapi');
const { pathToFileURL } = require('url');

const IS_MAC = process.platform === 'darwin';
const IS_WIN = process.platform === 'win32';
const SELFTEST = process.env.DROP_SELFTEST || '';
const UPDATE_ZIP = process.env.DROP_UPDATE_ZIP || '';
const HOOKED = !!process.env.DROP_HOOKS;          // scripts/shots.js drives the app itself
const OFFLINE = !!process.env.DROP_OFFLINE;        // tests and screenshots: no favicon fetches
// never pass test flags on to anything we launch (the relaunched app after an update)
delete process.env.DROP_SELFTEST; delete process.env.DROP_UPDATE_ZIP;
const PARTITION = 'persist:drop-shop';
const WORLD = 1307; // the isolated world Drop reads pages in: store scripts never see it
const UA = U.BROWSER_UA;

globalThis.__dropFetch = (url, opts) => net.fetch(url, opts);
if (!HOOKED && !app.requestSingleInstanceLock()) { app.quit(); process.exit(0); }

app.setAppLogsPath();
U.setLogFile(path.join(app.getPath('logs'), 'drop.log'));
U.log(`boot ${app.getVersion()} ${process.platform} ${process.arch}${SELFTEST ? ' selftest=' + SELFTEST : ''}`);
process.on('uncaughtException', e => U.log('UNCAUGHT', e));
process.on('unhandledRejection', e => U.log('UNHANDLED', e));

// ---------------------------------------------------------------- data
DB.setDir(path.join(app.getPath('userData'), 'data'));
const DEFAULTS = { notifyDrops: true, notifyStock: true, notifyDelivery: true, priceEveryH: 6, autoOrders: true, engine: 'google', loginItem: false, collections: [], searchStores: [], minDropPct: 1, currency: 'auto', personalise: true };
const settings = DB.doc('settings', DEFAULTS);
const savedDoc = DB.doc('saved', []);
const ordersDoc = DB.doc('orders', []);
const recentDoc = DB.doc('recent', []);
const favDoc = DB.doc('favorites', []);
const winDoc = DB.doc('window', null);
const S = () => settings.get();

let win = null, rendererReady = false, quitting = false;

// ---------------------------------------------------------------- 1.11: live interface updates (src/liveui.js, src/uiapi.js)
// The window's screens (src/ui plus the pure modules it loads) can arrive between releases as a verified bundle from the
// rolling `ui-live` prerelease; the main process, the preload and everything else only change with a signed release.
// Asked 5 s after the window first loads, every 10 minutes, and when Drop is focused (at most once per 2 minutes).
// Apply rule: a closed window opens on the new interface; a hidden or minimised one reloads on it once nothing is in
// progress; a visible one reloads quietly only after 60 s without input and with nothing in progress (no checkout or
// store tab on screen, no search running, no sheet, dialog, panel or intro open, no update downloading, nothing typed),
// and it comes back on the same screen (`route`). Never in the self test, screenshots or offline runs; tests and dev
// runs only ask a fake server given in DROP_LIVEUI_BASE.
const ROOT = path.join(__dirname, '..');
const LIVE_TESTABLE = !app.isPackaged || !!SELFTEST;
const LIVE_BASE = LIVE_TESTABLE ? (process.env.DROP_LIVEUI_BASE || '') : '';
const LIVE_IDLE = (LIVE_TESTABLE && +process.env.DROP_LIVEUI_IDLE_MS) || 60000;
const LIVE_POLL = (LIVE_TESTABLE && +process.env.DROP_LIVEUI_POLL_MS) || 15000;
const Live = LiveUI.create({
  app, appVersion: require('../package.json').version, repo: UIAPI.REPO, bundled: ROOT, uiDir: 'src/ui', uiApi: UIAPI.UI_API, livePaths: UIAPI.LIVE_PATHS, exclude: UIAPI.EXCLUDE, required: UIAPI.REQUIRED,
  log: (...a) => U.log(...a), network: LIVE_BASE ? true : (app.isPackaged && !SELFTEST && !HOOKED && !OFFLINE), base: LIVE_BASE || undefined,
  onReady: () => liveApply('a new interface arrived'), onBad: () => liveReload('the live interface misbehaved', true),
  // one strike: load it once more at once (a one-off passes; a broken bundle earns its second strike and is dropped)
  onStrike: () => setTimeout(() => { if (win && !win.isDestroyed() && Live.isLive()) { U.log('live ui: loading the window again after a strike'); loadMain(win, { live: '1' }); } }, 300),
}).init();
let liveStarted = false, liveT = null;
// the window's query: a live page reads the store logos from the app, which keeps them (they never travel in a bundle)
const liveQuery = (w, extra = {}) => ({ ...(w.__baseQuery || {}), ...(Live.isLive() ? { logos: pathToFileURL(path.join(__dirname, 'ui', 'logos')).href + '/' } : {}), ...extra });
function loadMain(w, extra) { return Live.load(w, 'index.html', { query: liveQuery(w, extra) }); }
// reload the window onto the current interface if the apply rule allows it now (force: the launch guard, Settings)
async function liveReload(why, force = false) {
  if (!win || win.isDestroyed() || !Live.isStale(win)) return true;
  let s = null;
  try { s = await win.webContents.executeJavaScript('window.__liveState ? window.__liveState() : null', true); } catch {}
  if (!win || win.isDestroyed() || !Live.isStale(win)) return true;
  const hidden = !win.isVisible() || win.isMinimized();
  if (!force) { if (!s || s.busy) return false; if (!hidden && !(s.idle >= LIVE_IDLE)) return false; }
  U.log('live ui: reloading the window,', why, force ? '(now)' : hidden ? '(hidden)' : '(idle)');
  loadMain(win, { live: '1', ...(s && s.route ? { route: JSON.stringify(s.route) } : {}) });
  return true;
}
// keep trying (every 15 s, unref'd) until the window is on the new interface or gone
function liveApply(why) {
  if (liveT) return;
  const tick = async () => { liveT = null; const done = await liveReload(why).catch(() => true); if (!done) { liveT = setTimeout(tick, LIVE_POLL); liveT.unref?.(); } };
  liveT = setTimeout(tick, 50); liveT.unref?.();
}
const send = (ch, data) => { try { if (win && !win.isDestroyed()) win.webContents.send(ch, data); } catch {} };

// ---------------------------------------------------------------- window
const appearanceFile = () => path.join(app.getPath('userData'), 'appearance.json');
function loadAppearance() { try { const m = JSON.parse(fs.readFileSync(appearanceFile(), 'utf8')).mode; if (['system', 'light', 'dark'].includes(m)) nativeTheme.themeSource = m; } catch {} }
const winColors = () => (nativeTheme.shouldUseDarkColors ? { bg: '#0e0d0b', fg: '#f2eee5' } : { bg: '#f7f4ee', fg: '#17150f' });
function paintWindow() {
  if (!win || win.isDestroyed()) return;
  const c = winColors();
  try { win.setBackgroundColor(c.bg); } catch {}
  if (IS_WIN) { try { win.setTitleBarOverlay({ color: c.bg, symbolColor: c.fg, height: 46 }); } catch {} }
}
function winBounds() {
  const b = winDoc.get();
  if (!b || !(b.width >= 980) || !(b.height >= 640)) return null;
  // only when it is still on a screen that is there now
  const { screen } = require('electron');
  const on = screen.getAllDisplays().some(d => { const a = d.workArea; return b.x < a.x + a.width - 80 && b.x + b.width > a.x + 80 && b.y >= a.y - 10 && b.y < a.y + a.height - 80; });
  return on ? { x: b.x, y: b.y, width: b.width, height: b.height, maximized: !!b.maximized } : { width: b.width, height: b.height, maximized: !!b.maximized };
}
function createWindow(opts = {}) {
  const c = winColors();
  const common = {
    width: opts.width || 1320, height: opts.height || 860, minWidth: 980, minHeight: 640, show: false, title: 'Drop', useContentSize: !!opts.width,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false },
  };
  const plat = IS_MAC
    ? { titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 20, y: 18 }, backgroundColor: c.bg }
    : { titleBarStyle: 'hidden', titleBarOverlay: { color: c.bg, symbolColor: c.fg, height: 46 }, backgroundColor: c.bg, icon: path.join(__dirname, 'icon.png') };
  // 1.7: Drop opens where it was left, at the size it had (not in the self test or for screenshots)
  const keep = !opts.width && !SELFTEST ? winBounds() : null;
  if (keep) Object.assign(common, keep);
  win = new BrowserWindow({ ...common, ...plat });
  if (keep && keep.maximized) win.maximize();
  if (!opts.width && !SELFTEST) { const saveB = () => { if (!win || win.isDestroyed() || win.isMinimized() || win.isFullScreen()) return; const b = win.isMaximized() ? (winDoc.get() || {}) : win.getNormalBounds(); winDoc.set({ x: b.x, y: b.y, width: b.width, height: b.height, maximized: win.isMaximized() }); }; let bt = null; const later = () => { clearTimeout(bt); bt = setTimeout(saveB, 400); }; win.on('resize', later); win.on('move', later); win.on('close', saveB); }
  win.__baseQuery = opts.query || {};
  loadMain(win);
  win.webContents.on('did-finish-load', () => { if (!liveStarted) { liveStarted = true; Live.start(); } if (Live.isStale(win)) liveApply('a newer interface is waiting'); });
  win.once('ready-to-show', () => { if (!SELFTEST || opts.show) win.show(); });
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/i.test(url)) openTab(url, { active: true }); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.webContents.on('console-message', (_e, level, message, line, src) => { if (level >= 2) U.log('renderer', level === 3 ? 'ERROR' : 'warn', message, src + ':' + line); });
  win.webContents.on('render-process-gone', (_e, d) => U.log('renderer gone', d.reason));
  win.on('resize', () => layout());
  win.on('closed', () => { win = null; for (const t of tabs.values()) { try { t.view.webContents.close(); } catch {} } tabs.clear(); activeId = null; });
  return win;
}

// ---------------------------------------------------------------- the shopping browser
// Every store opens in one persistent session, so sign-ins and carts stay. The store pages get no preload at all:
// Drop reads them from an isolated world (WORLD) after they load, and they cannot reach Drop.
let shopSes = null;
const tabs = new Map(); // id -> { id, view, url, title, fav, loading, product, order, tracking, store }
let activeId = null, pairId = null, split = false, viewRect = null, nextTab = 1;
function shopSession() {
  if (shopSes) return shopSes;
  shopSes = session.fromPartition(PARTITION);
  shopSes.setUserAgent(UA);
  const allowed = new Set(['fullscreen', 'clipboard-sanitized-write', 'pointerLock', 'payment-handler']);
  shopSes.setPermissionRequestHandler((_wc, perm, cb) => cb(allowed.has(perm)));
  shopSes.setPermissionCheckHandler((_wc, perm) => allowed.has(perm));
  shopSes.on('will-download', (_e, item) => { item.setSavePath(path.join(app.getPath('downloads'), item.getFilename())); });
  return shopSes;
}
const tabOut = (t) => ({ id: t.id, url: t.url, title: t.title || hostOf(t.url) || 'New tab', fav: t.fav || '', loading: !!t.loading, back: canNav(t, -1), fwd: canNav(t, 1),
  product: t.product || null, order: t.order ? { orderNo: t.order.orderNo, shop: t.order.shop } : null, tracking: t.tracking || [], saved: !!(t.product && savedFor(t.product.url || t.url)), store: storeLabel(t.url) });
function canNav(t, d) { try { const h = t.view.webContents.navigationHistory; return d < 0 ? h.canGoBack() : h.canGoForward(); } catch { try { return d < 0 ? t.view.webContents.canGoBack() : t.view.webContents.canGoForward(); } catch { return false; } } }
function tabsState() { return { tabs: [...tabs.values()].map(tabOut), active: activeId, split, pair: pairId }; }
let tabsT = null;
const pushTabs = () => { clearTimeout(tabsT); tabsT = setTimeout(() => send('tabs', tabsState()), 30); };
function hostOf(u) { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } }
function storeLabel(u) { const h = hostOf(u); if (!h) return ''; const s = ST.findByHost(h); return s ? s.name : C.shopName(h); }

function openTab(url, { active = true } = {}) {
  if (!win) return null;
  const id = nextTab++;
  const view = new WebContentsView({ webPreferences: { session: shopSession(), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: true } });
  try { view.setBackgroundColor('#ffffff'); } catch {}
  try { view.setBorderRadius && view.setBorderRadius(14); } catch {}
  const t = { id, view, url, title: '', fav: '', loading: true, product: null, order: null, tracking: [] };
  tabs.set(id, t);
  const wc = view.webContents;
  // payment and sign-in popups (window.open with a size) open as real popups in the same session; links that ask
  // for a new tab open as a Drop tab
  wc.setWindowOpenHandler(({ url: u, disposition }) => {
    if (!/^https?:/i.test(u) && u !== 'about:blank') return { action: 'deny' };
    if (disposition === 'new-window') return { action: 'allow', overrideBrowserWindowOptions: { width: 520, height: 720, parent: win, backgroundColor: '#ffffff', webPreferences: { session: shopSession(), contextIsolation: true, sandbox: true, nodeIntegration: false } } };
    openTab(u, { active: disposition !== 'background-tab' });
    return { action: 'deny' };
  });
  wc.on('did-start-loading', () => { t.loading = true; pushTabs(); });
  wc.on('did-stop-loading', () => { t.loading = false; pushTabs(); });
  wc.on('page-title-updated', (_e, title) => { t.title = title; pushTabs(); });
  wc.on('page-favicon-updated', (_e, favs) => { const f = (favs || []).find(x => /^https?:/.test(x)); if (f) { t.fav = f; pushTabs(); rememberFavicon(hostOf(t.url), f); } });
  wc.on('did-navigate', (_e, u) => { t.url = u; t.product = null; t.order = null; t.tracking = []; t.fav = ''; pushTabs(); });
  wc.on('did-navigate-in-page', (_e, u, main) => { if (main) { t.url = u; pushTabs(); scheduleRead(t, 1500); } });
  wc.on('did-finish-load', () => scheduleRead(t, 900));
  wc.on('did-fail-load', (_e, code, desc, u, main) => { if (main && code !== -3) U.log('tab load failed', code, desc, hostOf(u)); });
  wc.on('render-process-gone', () => { t.loading = false; pushTabs(); });
  wc.on('before-input-event', (e, input) => { // the app's own shortcuts still work while a store page has focus
    const mod = IS_MAC ? input.meta : input.control;
    if (input.type !== 'keyDown' || !mod) return;
    const k = String(input.key).toLowerCase();
    if (k === 't' || k === 'w' || k === 'l' || k === 'k' || (k === 'r' && !input.shift) || k === '[' || k === ']') { e.preventDefault(); send('key', { key: k, shift: input.shift }); }
  });
  wc.loadURL(url).catch(() => {});
  if (active) { if (activeId && activeId !== id) pairId = activeId; activeId = id; }
  layout(); pushTabs();
  return id;
}
function closeTab(id) {
  const t = tabs.get(id); if (!t) return;
  try { win && win.contentView.removeChildView(t.view); } catch {}
  try { t.view.webContents.close(); } catch {}
  tabs.delete(id);
  if (pairId === id) pairId = null;
  if (activeId === id) { const ids = [...tabs.keys()]; activeId = ids.length ? ids[ids.length - 1] : null; if (pairId === activeId) pairId = ids.length > 1 ? ids[ids.length - 2] : null; }
  layout(); pushTabs();
}
function activate(id) { if (!tabs.has(id) || id === activeId) return; if (activeId) pairId = activeId; activeId = id; layout(); pushTabs(); }
// place the views where the renderer's browser area is (null = hidden: another screen, or a dialog is open)
function layout() {
  if (!win || win.isDestroyed()) return;
  const shown = new Set();
  if (viewRect && activeId && tabs.has(activeId)) {
    const r = viewRect, gap = 10;
    const pair = split && pairId && tabs.has(pairId) && pairId !== activeId ? tabs.get(pairId) : null;
    if (pair) {
      const w = Math.floor((r.width - gap) / 2);
      place(tabs.get(activeId), { x: r.x, y: r.y, width: w, height: r.height }); place(pair, { x: r.x + w + gap, y: r.y, width: r.width - w - gap, height: r.height });
      shown.add(activeId); shown.add(pair.id);
    } else { place(tabs.get(activeId), r); shown.add(activeId); }
  }
  for (const t of tabs.values()) if (!shown.has(t.id)) { try { win.contentView.removeChildView(t.view); } catch {} }
}
function place(t, r) {
  try {
    if (!win.contentView.children.includes(t.view)) win.contentView.addChildView(t.view);
    t.view.setBounds({ x: Math.round(r.x), y: Math.round(r.y), width: Math.max(1, Math.round(r.width)), height: Math.max(1, Math.round(r.height)) });
  } catch (e) { U.log('place failed', e.message); }
}

// ---------------------------------------------------------------- reading pages
function scheduleRead(t, ms) { clearTimeout(t.readT); t.readT = setTimeout(() => readTab(t).catch(e => U.log('read failed', e.message)), ms); }
async function collect(wc) { if (!wc || wc.isDestroyed()) return null; return wc.executeJavaScriptInIsolatedWorld(WORLD, [{ code: X.COLLECT }]); }
async function readTab(t) {
  const wc = t.view.webContents;
  if (!/^https?:/.test(wc.getURL())) return;
  const raw = await collect(wc); if (!raw) return;
  const store = storeLabel(raw.url);
  t.product = X.product(raw);
  if (t.product) { t.product.store = store; t.product.host = hostOf(raw.url); remember(t.product); refreshSavedFrom(t.product); }
  t.tracking = X.tracking(raw);
  const ord = X.order(raw);
  t.order = ord;
  // an order page: save it (each parcel on it is one entry), or a page about something we already track: read its status
  if (ord && S().autoOrders) {
    const parcels = ord.parcels.length ? ord.parcels : [{ number: '', carrier: '', link: '' }];
    let added = 0;
    for (const p of parcels.slice(0, 3)) {
      const r = O.add(ordersDoc.get(), { ...p, orderNo: ord.orderNo, host: ord.host, shop: ord.shop, url: ord.url, items: ord.items, status: ord.status, eta: ord.eta, name: ord.items[0] ? ord.items[0].name : '', source: 'auto' });
      if (r.entry) { ordersDoc.set(r.list); if (r.added) added++; else if (ord.status) updateOrder(r.entry.id, ord.status, raw.text); }
    }
    if (added) { send('toast', { msg: `Order from ${ord.shop} added to Orders`, kind: 'ok', go: 'orders' }); pushOrders(); }
  }
  const here = stripHash(raw.url);
  for (const o of ordersDoc.get()) if (!o.archived && (stripHash(O.openURL(o)) === here || (o.url && stripHash(o.url) === here))) updateOrder(o.id, C.statusOf(raw.text), raw.text);
  pushTabs();
}
const stripHash = (u) => String(u || '').split('#')[0];

// ---------------------------------------------------------------- recently viewed + saved
function remember(p) {
  const list = recentDoc.get().filter(r => r.url !== p.url);
  recentDoc.set([{ url: p.url, name: p.name, image: p.image, price: p.price, currency: p.currency, store: p.store, host: p.host, t: Date.now() }, ...list].slice(0, 40));
  send('recent', recentDoc.get());
}
const savedFor = (url) => { const u = stripHash(url); return savedDoc.get().find(s => stripHash(s.url) === u); };
function refreshSavedFrom(p) { // seeing a saved product again counts as a price check
  const s = savedFor(p.url); if (!s) return;
  const r = P.apply(s, p, Date.now(), { minPct: S().minDropPct });
  savedDoc.set(savedDoc.get().map(x => (x.id === s.id ? r.item : x)));
  announce(r.item, r.events); pushSaved();
}
function saveProduct(p, collection = '') {
  if (!p || !p.url || !p.name) throw new Error('Nothing to save on this page');
  const was = savedFor(p.url); if (was) return was;
  const item = P.fromProduct(p, { store: p.store || storeLabel(p.url), collection });
  item.host = hostOf(p.url);
  if (p.shopify && /^https:\/\//.test(p.shopify.base || '')) item.shopify = { base: p.shopify.base, handle: String(p.shopify.handle || ''), variant: p.shopify.variant || null };
  savedDoc.set([item, ...savedDoc.get()].slice(0, 1000));
  pushSaved(); pushTabs();
  return item;
}
const pushSaved = () => send('saved', savedDoc.get());
const pushOrders = () => send('orders', ordersDoc.get().map(O.view));

// ---------------------------------------------------------------- notifications
const notes = new Set();
function notify(title, body, go) {
  if (SELFTEST || HOOKED) { U.log('notify', title, '|', body); return; }
  try {
    if (!Notification.isSupported()) return;
    const n = new Notification({ title, body, silent: false });
    n.on('click', () => { if (!win) createWindow(); win.show(); win.focus(); send('goto', go); });
    notes.add(n); n.on('close', () => notes.delete(n)); setTimeout(() => notes.delete(n), 3600e3);
    n.show();
  } catch (e) { U.log('notify failed', e.message); }
}
// 1.5: notifications show prices in the chosen currency (about, at today's rate) with the store's own price after it
const sysLocale = () => { try { return (app.getPreferredSystemLanguages && app.getPreferredSystemLanguages()[0]) || app.getSystemLocale() || app.getLocale(); } catch { return 'en-US'; } };
const money = (n, cur) => { const d = CU.display(n, cur, CU.resolve(S().currency, sysLocale()), rates.get()); return d.converted ? `about ${d.text} (${d.original})` : d.text; };
function announce(item, events) {
  for (const e of events) {
    if (e.kind === 'drop' && S().notifyDrops && item.notify !== false) { notify('Price drop', `${item.name}: ${money(e.from, item.currency)} to ${money(e.to, item.currency)} (${e.pct}% off) at ${item.store}`, { view: 'saved', id: item.id }); send('toast', { msg: `${item.name} dropped ${e.pct}%`, kind: 'ok', go: 'saved' }); }
    if (e.kind === 'back' && S().notifyStock && item.notify !== false) { notify('Back in stock', `${item.name} is back at ${item.store}`, { view: 'saved', id: item.id }); send('toast', { msg: `${item.name} is back in stock`, kind: 'ok', go: 'saved' }); }
  }
}
function updateOrder(id, st, text) {
  const o = ordersDoc.get().find(x => x.id === id); if (!o) return false;
  const r = O.setStatus(o, st, text);
  ordersDoc.set(ordersDoc.get().map(x => (x.id === id ? r.entry : x)));
  if (r.changed) {
    const msg = r.entry.status === 'delivered' ? `${r.entry.name} was delivered` : `${r.entry.name}: ${r.entry.statusText}`;
    if (S().notifyDelivery) notify(r.entry.status === 'delivered' ? 'Delivered' : 'Delivery update', msg, { view: 'orders', id });
    send('toast', { msg, kind: 'ok', go: 'orders' });
  }
  pushOrders();
  return r.changed;
}

// ---------------------------------------------------------------- background checks (only while Drop runs)
// Each check opens the page out of sight in the shop session (so signed-in order pages work), reads it, closes it.
let checking = false, hiddenWin = null;
async function readHidden(url, waitMs = 3200) {
  let w;
  try {
    w = hiddenWin = new BrowserWindow({ show: false, width: 1200, height: 900, webPreferences: { session: shopSession(), sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } });
    w.webContents.setAudioMuted(true);
    w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    await Promise.race([w.loadURL(url), new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 25000))]);
    await new Promise(r => setTimeout(r, waitMs));
    return await collect(w.webContents);
  } finally {
    hiddenWin = null;
    try { if (w && !w.isDestroyed()) { w.webContents.stop(); w.destroy(); } } catch {}
  }
}
async function fetchProduct(url, item) {
  if (item && item.shopify && item.shopify.handle) { // a Shopify item: its own JSON, no page to read
    const d = ST.byBase(item.shopify.base);
    const p = await shop.product(d ? d.domain : hostOf(item.shopify.base), item.shopify.handle).catch(() => null);
    if (p) return SH.reading(p, item.shopify.variant);
  }
  // fast path: the page's HTML usually carries the Product JSON-LD; slow path: render it like a browser would
  try {
    const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), 15000);
    const r = await shopSession().fetch(url, { headers: { 'User-Agent': UA, Accept: 'text/html,application/xhtml+xml', 'Accept-Language': 'en-US,en;q=0.9' }, signal: ctl.signal }).finally(() => clearTimeout(tm));
    if (r.ok && /html/.test(r.headers.get('content-type') || '')) { const p = X.product(X.fromHTML(await r.text(), r.url || url)); if (p && p.price != null) return p; }
  } catch {}
  try { return X.product(await readHidden(url, 2500)); } catch { return null; }
}
async function checkPrices(force = false, ids = null) {
  const every = Math.max(1, Number(S().priceEveryH) || 6) * 3600e3;
  const list = ids ? savedDoc.get().filter(s => ids.includes(s.id)) : P.due(savedDoc.get(), Date.now(), force ? 0 : every);
  let n = 0;
  for (const s of list.slice(0, ids ? 50 : 20)) {
    if (quitting) break;
    const p = await fetchProduct(s.url, s);
    const cur = savedDoc.get().find(x => x.id === s.id); if (!cur) continue;
    const r = P.apply(cur, p, Date.now(), { minPct: S().minDropPct });
    savedDoc.set(savedDoc.get().map(x => (x.id === s.id ? r.item : x)));
    announce(r.item, r.events); n++;
    pushSaved();
  }
  return n;
}
async function checkOrders(force = false, ids = null) {
  const { list, moved } = O.autoArchive(ordersDoc.get()); if (moved) ordersDoc.set(list);
  const due = ids ? ordersDoc.get().filter(o => ids.includes(o.id)) : O.due(ordersDoc.get(), Date.now(), force ? 0 : 2 * 3600e3);
  for (const o of due.slice(0, 10)) {
    if (quitting) break;
    const url = O.openURL(o); if (!url) continue;
    try {
      const raw = await readHidden(url);
      if (!raw) continue;
      // an order page may have grown a tracking number since: take it
      if (!o.number) { const ord = X.order(raw); const p = ord && ord.parcels[0]; if (p && p.number) { const r = O.add(ordersDoc.get(), { ...p, orderNo: o.orderNo, host: o.host, url: o.url, source: 'auto' }); ordersDoc.set(r.list); } }
      const fresh = ordersDoc.get().find(x => x.id === o.id) || o;
      if (!updateOrder(fresh.id, C.statusOf(raw.text), raw.text)) { const e = ordersDoc.get().find(x => x.id === o.id); if (e) ordersDoc.set(ordersDoc.get().map(x => (x.id === o.id ? { ...x, checked: Date.now() } : x))); }
    } catch (e) { ordersDoc.set(ordersDoc.get().map(x => (x.id === o.id ? { ...x, checked: Date.now() } : x))); U.log('order check failed', o.id, e.message); }
  }
  pushOrders();
}
async function backgroundChecks(force = false) {
  if (checking || quitting) return;
  checking = true; send('busy', true);
  try { await checkOrders(force); await checkPrices(force); } catch (e) { U.log('checks failed', e.message); } finally { checking = false; send('busy', false); }
}

// ---------------------------------------------------------------- favicons: the store's own, fetched from the store, cached
const favMem = new Map();
const favDir = () => { const d = path.join(app.getPath('userData'), 'favicons'); try { fs.mkdirSync(d, { recursive: true }); } catch {} return d; };
const favFile = (host) => path.join(favDir(), host.replace(/[^a-z0-9.-]/g, '_') + '.png');
async function imageFrom(url) {
  const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), 9000);
  try {
    const r = await shopSession().fetch(url, { headers: { 'User-Agent': UA, Accept: 'image/avif,image/webp,image/png,image/*;q=0.8,*/*;q=0.5' }, signal: ctl.signal });
    if (!r.ok) return null;
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length < 100 || buf.length > 2e6) return null;
    const img = nativeImage.createFromBuffer(buf);
    if (img.isEmpty()) return null;
    const sz = img.getSize(); if (sz.width < 16) return null;
    return img.resize({ width: 128, height: 128, quality: 'best' }).toPNG();
  } catch { return null; } finally { clearTimeout(tm); }
}
const MONO = new Set(ST.STORES.filter(s => s.mono).map(s => ST.hostOf(s.domain).replace(/^www\./, '')));
const BUNDLED = new Set((() => { try { return fs.readdirSync(path.join(__dirname, 'ui', 'logos')).filter(f => f.endsWith('.webp')).map(f => f.slice(0, -5)); } catch { return []; } })());
// the icons a store's home page links to (<link rel="icon" ...>), biggest first
async function pageIcons(base) {
  const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), 9000);
  try {
    const r = await shopSession().fetch(base + '/', { headers: { 'User-Agent': UA, Accept: 'text/html' }, signal: ctl.signal });
    if (!r.ok) return [];
    const html = (await r.text()).slice(0, 400000), out = [];
    for (const tag of html.match(/<link\b[^>]*>/gi) || []) {
      const rel = (tag.match(/rel\s*=\s*["']([^"']+)/i) || [])[1] || '', href = (tag.match(/href\s*=\s*["']([^"']+)/i) || [])[1];
      if (!href || !/icon/i.test(rel) || /mask/i.test(rel) || /\.svg(\?|$)/i.test(href)) continue;
      const size = Number(((tag.match(/sizes\s*=\s*["'](\d+)/i) || [])[1]) || (/apple/i.test(rel) ? 180 : 32));
      try { out.push([size, new URL(href.replace(/&amp;/g, '&'), r.url || base).href]); } catch {}
    }
    return out.sort((a, b) => b[0] - a[0]).map(x => x[1]).slice(0, 3);
  } catch { return []; } finally { clearTimeout(tm); }
}
function favicon(host) {
  host = String(host || '').toLowerCase().replace(/^www\./, '');
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(host)) return Promise.resolve(null);
  if (favMem.has(host)) return favMem.get(host);
  // every store in the directory ships with its logo inside Drop (src/ui/logos), so it shows at once, even offline
  for (let h = host; h.split('.').length >= 2; h = h.split('.').slice(1).join('.')) {
    if (BUNDLED.has(h)) { const r = Promise.resolve('logos/' + h + '.webp'); favMem.set(host, r); return r; }
  }
  // 1.10: the stores from stores-more.txt show a monogram drawn in the window; Drop never fetches a logo for them
  if (MONO.has(host)) { const r = Promise.resolve(null); favMem.set(host, r); return r; }
  const p = (async () => {
    const f = favFile(host);
    try { const st = fs.statSync(f); if (Date.now() - st.mtimeMs < 21 * 864e5) return st.size > 0 ? 'data:image/png;base64,' + fs.readFileSync(f).toString('base64') : null; } catch {}
    if (OFFLINE) return null;
    const base = ST.homeURL({ domain: host }).replace(/\/$/, '');
    for (const u of [base + '/apple-touch-icon.png', ...await pageIcons(base), base + '/favicon.ico']) {
      const png = await imageFrom(u);
      if (png) { try { fs.writeFileSync(f, png); } catch {} return 'data:image/png;base64,' + png.toString('base64'); }
    }
    try { fs.writeFileSync(f, ''); } catch {} // a miss is remembered too, so a store without an icon is not asked again for weeks
    return null;
  })();
  favMem.set(host, p);
  return p;
}
// ---------------------------------------------------------------- product pictures: fetched once through the shop session, kept on disk
// so every saved item, recent item and order shows its picture at once, offline too, even when a store blocks hotlinking
const pimgMem = new Map();
const pimgDir = () => { const d = path.join(app.getPath('userData'), 'pictures'); try { fs.mkdirSync(d, { recursive: true }); } catch {} return d; };
const PIMG_EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/avif': 'avif', 'image/gif': 'gif', 'image/svg+xml': 'svg' };
const sniff = (b) => b[0] === 0xff && b[1] === 0xd8 ? 'image/jpeg' : b[0] === 0x89 && b[1] === 0x50 ? 'image/png' : b.slice(8, 12).toString() === 'WEBP' ? 'image/webp' : b.slice(4, 12).toString().includes('ftypavi') ? 'image/avif' : b.slice(0, 3).toString() === 'GIF' ? 'image/gif' : /<svg[\s>]/i.test(b.slice(0, 400).toString()) ? 'image/svg+xml' : '';
function pimg(url) {
  url = String(url || '');
  if (!/^https?:\/\//.test(url) || url.length > 4000) return Promise.resolve(null);
  if (pimgMem.has(url)) return pimgMem.get(url);
  const p = (async () => {
    const key = require('crypto').createHash('sha1').update(url).digest('hex'), dir = pimgDir();
    for (const [mime, ext] of Object.entries(PIMG_EXT)) {
      try { const b = fs.readFileSync(path.join(dir, key + '.' + ext)); return 'data:' + mime + ';base64,' + b.toString('base64'); } catch {}
    }
    try { const st = fs.statSync(path.join(dir, key + '.miss')); if (Date.now() - st.mtimeMs < 864e5) return null; } catch {}
    if (OFFLINE && !/^http:\/\/127\.0\.0\.1[:/]/.test(url)) return null;
    const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), 12000);
    try {
      let ref = ''; try { ref = new URL(url).origin + '/'; } catch {}
      const r = await shopSession().fetch(url, { headers: { 'User-Agent': UA, Referer: ref, Accept: 'image/avif,image/webp,image/jpeg,image/png,image/*;q=0.8' }, signal: ctl.signal });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      let buf = Buffer.from(await r.arrayBuffer()), mime = sniff(buf);
      if (!mime || buf.length < 200 || buf.length > 8e6) throw new Error('not a picture');
      // big JPEG and PNG pictures are scaled down to 640 px; other kinds are kept as they came
      if ((mime === 'image/jpeg' || mime === 'image/png') && buf.length > 250e3) {
        const img = nativeImage.createFromBuffer(buf);
        if (!img.isEmpty()) { const sz = img.getSize(), k = Math.min(1, 640 / Math.max(sz.width, sz.height)); const sm = img.resize({ width: Math.round(sz.width * k), height: Math.round(sz.height * k), quality: 'best' }); buf = mime === 'image/jpeg' ? sm.toJPEG(86) : sm.toPNG(); }
      }
      try { fs.writeFileSync(path.join(dir, key + '.' + PIMG_EXT[mime]), buf); } catch {}
      return 'data:' + mime + ';base64,' + buf.toString('base64');
    } catch (e) {
      try { fs.writeFileSync(path.join(dir, key + '.miss'), ''); } catch {}
      pimgMem.delete(url); return null;
    } finally { clearTimeout(tm); }
  })();
  pimgMem.set(url, p);
  if (pimgMem.size > 600) pimgMem.delete(pimgMem.keys().next().value);
  return p;
}
async function rememberFavicon(host, url) {
  if (!host || OFFLINE) return;
  try { const st = fs.statSync(favFile(host)); if (st.size > 0) return; } catch {}
  const png = await imageFrom(url);
  if (png) { try { fs.writeFileSync(favFile(host), png); } catch {} favMem.set(host, Promise.resolve('data:image/png;base64,' + png.toString('base64'))); }
}

// ---------------------------------------------------------------- Shopify stores, natively (src/shopify.js)
// Their public JSON is fetched through the shop session (so it looks like the store's own visitor), with a timeout,
// and kept on disk (userData/shopify) with a TTL per kind; closed, password-protected and busy stores rest a while.
// 1.10.2: the cache's schema version. Products cached before 1.10.2 carry the wrong currency for some stores (meta.json's
// base currency), so a new version starts the cache fresh and removes the old folder once.
const SHOP_CACHE_V = 3;
let shopDirMade = '';
const shopDir = () => {
  if (shopDirMade) return shopDirMade;
  const d = path.join(app.getPath('userData'), 'shopify-v' + SHOP_CACHE_V); try { fs.mkdirSync(d, { recursive: true }); } catch {}
  fs.promises.rm(path.join(app.getPath('userData'), 'shopify'), { recursive: true, force: true }).catch(() => {});
  return (shopDirMade = d);
};
const shopMem = new Map();
// cache keys carry the fake-server base when tests point Drop at one, so test data and real store data never mix
const shopKey = (k) => (process.env.DROP_SHOPIFY_BASE ? process.env.DROP_SHOPIFY_BASE + '|' : '') + k;
const shopFile = (k) => path.join(shopDir(), require('crypto').createHash('sha1').update(k).digest('hex') + '.json');
const shopCache = {
  async get(k) { k = shopKey(k); if (shopMem.has(k)) return shopMem.get(k); try { const e = JSON.parse(fs.readFileSync(shopFile(k), 'utf8')); shopMem.set(k, e); return e; } catch { return null; } },
  async set(k, v) { k = shopKey(k); const e = { t: Date.now(), v }; shopMem.set(k, e); if (shopMem.size > 800) shopMem.delete(shopMem.keys().next().value); fs.promises.writeFile(shopFile(k), JSON.stringify(e)).catch(() => {}); },
};
async function shopFetchJSON(url, ms = 9000) {
  if (OFFLINE && !/^http:\/\/127\.0\.0\.1[:/]/.test(url) && !process.env.DROP_SHOPIFY_BASE) return null;
  if (SELFTEST && !process.env.DROP_SHOPIFY_BASE) return null; // the release gate never reaches real stores; it sets a local fake first
  const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await shopSession().fetch(shopRewrite(url), { headers: { 'User-Agent': UA, Accept: 'application/json', 'Accept-Language': 'en-US,en;q=0.9' }, signal: ctl.signal, redirect: 'follow' });
    let json = null;
    if (r.ok && /json/.test(r.headers.get('content-type') || '')) { try { json = await r.json(); } catch {} }
    return { status: r.status, json };
  } finally { clearTimeout(tm); }
}
// tests and screenshots point every store at a local fake Shopify server
const shopRewrite = (url) => { const b = process.env.DROP_SHOPIFY_BASE; if (!b) return url; const u = new URL(url); return b + '/' + u.hostname + u.pathname + u.search; };
// 1.10.2: the store's currency is confirmed with /cart.json, and prices that make no sense in dollars are re-checked (shopify.js)
const shop = SH.createClient({ fetchJSON: shopFetchJSON, cache: shopCache, storeOf: (d) => ST.byDomain(d), probe: 'cart', toUSD: (n, c) => CU.convert(n, c, 'USD', rates.get()) });
const shopifyStore = (d) => { const s = ST.byDomain(d); return s && s.shopify ? s : undefined; };
const today = () => new Date().toISOString().slice(0, 10);

// ---------------------------------------------------------------- exchange rates (1.5): once a day, kept on disk, display only
// The self test, screenshots and perf use fixed test rates and never reach the rates service.
const TEST_RATES = { base: 'USD', date: '2026-11-27', t: Date.now(), rates: { USD: 1, EUR: 0.9127, GBP: 0.7621, JPY: 159.54, CAD: 1.4245, AUD: 1.4996, CHF: 0.8357, INR: 93, SEK: 10.229, AED: 3.6725, SAR: 3.75, KWD: 0.3071, BHD: 0.376, NGN: 1531.2 } };
const ratesFile = () => path.join(app.getPath('userData'), 'rates.json');
const rates = CU.createRates({
  fixed: SELFTEST || HOOKED || process.env.DROP_SHOPIFY_BASE ? TEST_RATES : null, offline: OFFLINE,
  load: () => JSON.parse(fs.readFileSync(ratesFile(), 'utf8')),
  save: (r) => fs.promises.writeFile(ratesFile(), JSON.stringify(r)).catch(() => {}),
  fetchJSON: async (url) => { const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), 10000); try { const r = await net.fetch(url, { signal: ctl.signal }); return r.ok ? r.json() : null; } finally { clearTimeout(tm); } },
});
const refreshRates = () => rates.refresh().then(r => { if (r) send('rates', r); }).catch(() => {});

// ---------------------------------------------------------------- IPC for the UI
const updater = require('./updater');
const h = (ch, fn) => ipcMain.handle(ch, (e, ...a) => { if (!win || e.sender !== win.webContents) throw new Error('not allowed'); return fn(...a); });
h('info', () => ({ platform: process.platform, arch: process.arch, version: app.getVersion(), dark: nativeTheme.shouldUseDarkColors, selftest: !!SELFTEST, ns: process.env.DROP_SHOPIFY_BASE || '', locale: sysLocale() }));
h('rates', () => rates.get());
h('ready', () => { rendererReady = true; U.log('renderer ready'); });
// 1.10: the window gets the hand-made and checked directory first (16,000 stores, as objects) and the big directory
// (stores-more.txt) as one string once it has painted ('stores:more'), which it reads itself: one long string crosses
// to the window far faster than 100,000 objects
let baseStores = null;
h('stores:more', () => { try { return fs.readFileSync(path.join(__dirname, 'stores-more.txt'), 'utf8'); } catch { return ''; } });
// 1.10.6: the directory goes to the window as one JSON string and the logos as one line-separated string: copying
// 16,000 objects across IPC took about 230 ms on the way to the first paint, one string takes a few
let storesWire = null;
h('stores', () => ({ logos: (storesWire || (storesWire = { logos: [...BUNDLED].join('\n'), json: JSON.stringify(baseStores || (baseStores = ST.STORES.filter(s => !s.mono))) })).logos, json: storesWire.json, categories: ST.CATEGORIES, countries: ST.COUNTRIES, engines: Object.fromEntries(Object.entries(ST.ENGINES).map(([k, v]) => [k, v.name])) }));
h('fav', (host) => favicon(host));
h('pimg', (url) => pimg(url));
h('favorites', () => favDoc.get());
h('favorite', (domain, on) => { const list = favDoc.get().filter(d => d !== domain); favDoc.set(on ? [domain, ...list] : list); return favDoc.get(); });
h('settings', () => settings.get());
h('setting', (k, v) => {
  if (!(k in DEFAULTS)) throw new Error('unknown setting');
  if (k === 'priceEveryH') v = [1, 3, 6, 12, 24].includes(Number(v)) ? Number(v) : 6;
  if (k === 'engine' && !ST.ENGINES[v]) v = 'google';
  if (k === 'loginItem') { v = !!v; try { app.setLoginItemSettings({ openAtLogin: v, openAsHidden: true }); } catch {} }
  if (k === 'collections') v = [...new Set((Array.isArray(v) ? v : []).map(x => String(x).trim().slice(0, 40)).filter(Boolean))].slice(0, 40);
  if (k === 'currency') v = v === 'store' || CU.known(v) ? v : 'auto';
  if (k === 'searchStores') v = (Array.isArray(v) ? v : []).map(String).slice(0, 12);
  if (typeof DEFAULTS[k] === 'boolean') v = !!v;
  settings.patch({ [k]: v });
  return settings.get();
});
// tabs
h('tab:open', (u, o) => { const url = ST.anyStoreURL(u); if (!url) throw new Error('Not a web address'); return openTab(url, o || {}); });
h('tab:close', (id) => closeTab(id));
h('tab:activate', (id) => activate(id));
h('tabs', () => tabsState());
h('tab:nav', (id, what) => {
  const t = tabs.get(id); if (!t) return; const wc = t.view.webContents;
  if (what === 'back' && canNav(t, -1)) wc.goBack(); else if (what === 'fwd' && canNav(t, 1)) wc.goForward();
  else if (what === 'reload') wc.reload(); else if (what === 'stop') wc.stop();
  else if (what === 'external' && /^https?:/.test(t.url)) shell.openExternal(t.url);
  else if (what === 'copy') clipboard.writeText(t.url);
});
h('tab:go', (id, input) => {
  const t = tabs.get(id); const url = ST.anyStoreURL(input) || ST.productSearchURL(input, S().engine);
  if (t) t.view.webContents.loadURL(url).catch(() => {}); else return openTab(url);
  return id;
});
h('browser:rect', (r) => { viewRect = r && r.width > 20 && r.height > 20 ? r : null; layout(); });
h('browser:split', (on) => { split = !!on; if (split && !pairId) { const ids = [...tabs.keys()].filter(i => i !== activeId); pairId = ids.length ? ids[ids.length - 1] : null; } layout(); pushTabs(); return split; });
h('browser:focus', () => { const t = tabs.get(activeId); if (t) t.view.webContents.focus(); });
// saved
h('saved', () => savedDoc.get());
h('save', (tabId, collection) => { const t = tabs.get(tabId); return saveProduct(t && t.product && { ...t.product, url: t.product.url || t.url }, collection || ''); });
h('saveRecent', (url) => { const r = recentDoc.get().find(x => x.url === url); if (!r) throw new Error('not found'); return saveProduct(r); });
h('saved:update', (id, patch) => {
  const ok = {}; if (patch && 'collection' in patch) ok.collection = String(patch.collection || '').slice(0, 40); if (patch && 'notify' in patch) ok.notify = !!patch.notify; if (patch && 'name' in patch) ok.name = String(patch.name).slice(0, 160);
  savedDoc.set(savedDoc.get().map(s => (s.id === id ? { ...s, ...ok } : s))); pushTabs(); pushSaved(); return savedDoc.get();
});
// 1.7: Undo puts a removed item or order back where it was
h('saved:restore', (it, at) => { if (!it || typeof it !== 'object' || !it.id || !/^https?:\/\//.test(String(it.url || ''))) throw new Error('not a saved item'); const l = savedDoc.get().filter(s => s.id !== it.id); l.splice(Math.max(0, Math.min(l.length, at | 0)), 0, it); savedDoc.set(l); pushTabs(); pushSaved(); return savedDoc.get(); });
h('order:restore', (o, at) => { if (!o || typeof o !== 'object' || !o.id) throw new Error('not an order'); o = { ...o }; for (const k of ['carrierName', 'step', 'open', 'track']) delete o[k]; const l = ordersDoc.get().filter(x => x.id !== o.id); l.splice(Math.max(0, Math.min(l.length, at | 0)), 0, o); ordersDoc.set(l); pushOrders(); return true; });
// 1.7: export everything to a file and bring it back (another computer, a fresh install); nothing leaves the computer
h('data:export', async () => {
  const r = await dialog.showSaveDialog(win, { title: 'Export your Drop data', defaultPath: path.join(app.getPath('documents'), `Drop data ${today()}.json`), filters: [{ name: 'Drop data', extensions: ['json'] }] });
  if (r.canceled || !r.filePath) return null;
  const data = { drop: 1, version: app.getVersion(), exported: new Date().toISOString(), saved: savedDoc.get(), orders: ordersDoc.get(), favorites: favDoc.get(), settings: settings.get() };
  await fs.promises.writeFile(r.filePath, JSON.stringify(data, null, 1));
  return { saved: data.saved.length, orders: data.orders.length, favorites: data.favorites.length, file: path.basename(r.filePath) };
});
h('data:import', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Import Drop data', properties: ['openFile'], filters: [{ name: 'Drop data', extensions: ['json'] }] });
  if (r.canceled || !r.filePaths[0]) return null;
  const j = JSON.parse(await fs.promises.readFile(r.filePaths[0], 'utf8'));
  const m = DATA.merge({ saved: savedDoc.get(), orders: ordersDoc.get(), favorites: favDoc.get() }, j);
  savedDoc.set(m.saved); ordersDoc.set(m.orders); favDoc.set(m.favorites);
  if (j && j.settings && typeof j.settings === 'object') { const p = {}; for (const k of Object.keys(DEFAULTS)) if (k in j.settings && typeof j.settings[k] === typeof DEFAULTS[k]) p[k] = j.settings[k]; settings.patch(p); }
  pushSaved(); pushOrders(); pushTabs();
  return m.added;
});
h('saved:remove', (id) => { savedDoc.set(savedDoc.get().filter(s => s.id !== id)); pushTabs(); pushSaved(); return savedDoc.get(); });
h('saved:check', (ids) => checkPrices(true, Array.isArray(ids) ? ids : null).then(() => savedDoc.get()));
h('recent', () => recentDoc.get());
// orders
h('orders', () => ordersDoc.get().map(O.view));
h('parse', (s) => { const f = C.parse(s); return f ? { ...f, carrierName: C.carrierName(f.carrier) } : null; });
h('carriers', () => C.LIST.map(([id, name, region]) => ({ id, name, region })));
h('track', (input, o = {}) => {
  const f = C.parse(input); if (!f) throw new Error("That doesn't look like a tracking number or tracking link");
  const r = O.add(ordersDoc.get(), { number: f.number, carrier: C.CARRIERS[o.carrier] ? o.carrier : f.carrier, link: f.link, name: o.name || '', shop: o.shop || '', host: o.host || '', source: 'manual' });
  ordersDoc.set(r.list); pushOrders();
  setTimeout(() => checkOrders(false, [r.entry.id]).catch(() => {}), 300);
  return { ...O.view(r.entry), added: r.added };
});
h('trackTab', (tabId) => {
  const t = tabs.get(tabId); if (!t || !t.tracking.length) throw new Error('No tracking number on this page');
  let first = null;
  for (const f of t.tracking.slice(0, 3)) { const r = O.add(ordersDoc.get(), { ...f, host: hostOf(t.url), shop: storeLabel(t.url), url: t.url, source: 'manual' }); ordersDoc.set(r.list); first = first || r.entry; }
  pushOrders(); setTimeout(() => checkOrders(false, [first.id]).catch(() => {}), 300);
  return O.view(first);
});
h('order:update', (id, patch) => {
  const ok = {};
  if (patch && 'name' in patch) ok.name = String(patch.name || '').slice(0, 80) || 'Order';
  if (patch && 'archived' in patch) ok.archived = !!patch.archived;
  if (patch && 'carrier' in patch && C.CARRIERS[patch.carrier]) ok.carrier = patch.carrier;
  if (patch && patch.delivered === true) { const o = ordersDoc.get().find(x => x.id === id); if (o) { const r = O.setStatus(o, { status: 'delivered', text: 'Delivered' }); ordersDoc.set(ordersDoc.get().map(x => (x.id === id ? r.entry : x))); } }
  ordersDoc.set(ordersDoc.get().map(o => (o.id === id ? { ...o, ...ok } : o))); pushOrders(); return true;
});
h('order:remove', (id) => { ordersDoc.set(ordersDoc.get().filter(o => o.id !== id)); pushOrders(); return true; });
h('order:refresh', (id) => checkOrders(true, id ? [id] : null).then(() => ordersDoc.get().map(O.view)));
h('order:open', (id) => { const o = ordersDoc.get().find(x => x.id === id); const u = o && O.openURL(o); if (u) return openTab(u); return null; });
h('clipboard', () => { const s = String(clipboard.readText() || '').trim().slice(0, 2000); const f = C.parse(s); return f ? { ...f, carrierName: C.carrierName(f.carrier), text: s } : null; });
// search
h('search:urls', (q, domains) => {
  const stores = (Array.isArray(domains) ? domains : []).map(d => ST.byDomain(d)).filter(Boolean);
  return { web: ST.productSearchURL(q, S().engine), engine: ST.ENGINES[S().engine].name, stores: stores.map(s => ({ domain: s.domain, name: s.name, url: ST.searchURL(s, q, S().engine), own: !!s.search })) };
});
// native Shopify stores
// 1.4: the first page of Discover is asked for as Drop starts, before the window paints; the renderer's first ask
// gets that same answer (or the one in flight). Never in the self test or offline, so the release gate stays the same.
let feedWarm = null;
function feedPage(o = {}) {
  const cat = ST.CAT_IDS.has(o.cat) ? o.cat : '', cursor = Math.max(0, o.cursor | 0);
  if (feedWarm && !cat && !cursor) { const p = feedWarm; feedWarm = null; return p; }
  // 1.6.1: with Personalise Discover on, the stores and the products lean toward what the person looks at (taste.js)
  const P = S().personalise ? taste.profile() : null, favs = favDoc.get();
  const domains = TA.orderStores(SH.feedOrder(ST.STORES, favs, { cat, day: today() }), P, { catOf: catOfDomain, keep: favs.length });
  return shop.feed({ domains, cursor, want: 24, perStore: cat ? 6 : 4 }).then(r => ({ ...r, items: TA.personalise(r.items, P, { catOf: catOfItem }), ns: process.env.DROP_SHOPIFY_BASE || '' }));
}
// ---------------------------------------------------------------- taste (1.6.1): what the person looks at, on this computer only
const tasteFile = () => path.join(app.getPath('userData'), 'taste.json');
const taste = TA.createTaste({ load: () => JSON.parse(fs.readFileSync(tasteFile(), 'utf8')), save: (ev) => fs.promises.writeFile(tasteFile(), JSON.stringify(ev)).catch(() => {}) });
const catOfDomain = (d) => (ST.byDomain(d) || {}).cat || '';
const catOfItem = (p) => p.cat || catOfDomain(p.domain);
h('taste:note', (p, how) => { if (!S().personalise || !p || typeof p !== 'object') return 0; const q = { key: String(p.key || ''), title: String(p.title || ''), type: String(p.type || ''), tags: Array.isArray(p.tags) ? p.tags.slice(0, 12).map(String) : [], domain: String(p.domain || ''), cat: String(p.cat || '') }; return taste.note(q, ['view', 'save', 'buy'].includes(how) ? how : 'view', catOfDomain(q.domain)); });
h('taste:clear', () => taste.clear());
h('taste:state', () => { const P = taste.profile(); return { on: !!S().personalise, events: taste.events().length, kinds: TA.top(P.kinds, 5), top: TA.topKind(P) }; });
// "Because you looked at X": more of the top kind from other stores, and kinds like it
h('shop:because', async () => {
  if (!S().personalise) return null;
  const P = taste.profile(), kind = TA.topKind(P);
  if (!kind) return null;
  // the self test uses a fixed seed: with the day's seed, some days picked too few of its fake lamp stores (1.11.0)
  const domains = TA.shelfStores(ST.STORES, P, kind, { n: 10, seed: SELFTEST ? 'selftest' : today() });
  const got = await Promise.all(domains.map(d => shop.products(d, 1, 30).catch(() => null)));
  const items = TA.shelf(got.flat().filter(Boolean), P, kind, { n: 12, catOf: catOfItem });
  return items.length >= 3 ? { kind, label: TA.label(kind), items } : null;
});
function warmFeed() { if (SELFTEST || (OFFLINE && !process.env.DROP_SHOPIFY_BASE)) return; feedWarm = feedPage({}); feedWarm.catch(() => { feedWarm = null; }); }
h('shop:feed', (o = {}) => feedPage(o));
h('shop:store', async (domain, page = 1) => {
  const s = shopifyStore(domain); if (!s) throw new Error('Not a Shopify store');
  const items = await shop.products(domain, Math.max(1, page | 0), 30);
  return { items: items || [], more: !!(items && items.length >= 30), failed: !items };
});
// 1.10.6: the Discover snapshot on Drop's own site (drop.getlumen.info/feed-snapshot.json, made daily by a GitHub Action
// from the stores' public product data; nothing about the person is sent): asked for only on a first launch, when there
// is no feed of this computer's own to paint yet. Never in the self test, offline, or against the fake stores.
h('shop:snapshot', async () => {
  if (SELFTEST || OFFLINE || process.env.DROP_SHOPIFY_BASE) return null;
  try { const r = await net.fetch('https://drop.getlumen.info/feed-snapshot.json', { signal: AbortSignal.timeout(2500) }); return r.ok ? await r.json() : null; } catch { return null; }
});
// 1.10.3: a store's best sellers, for the store row on the search page
h('shop:best', async (domain) => { if (!shopifyStore(domain)) return { items: [], count: 0 }; const [items, m] = await Promise.all([shop.bestSellers(String(domain), 12), shop.meta(String(domain)).catch(() => ({}))]); return { items: items || [], count: (m && m.count) || 0 }; });
h('shop:product', async (domain, handle) => { if (!shopifyStore(domain)) return null; return shop.product(domain, String(handle || '')); });
// 1.10.5 (the owner: "i searched adidas in prodirect's store ... no result until i pressed load more"): a store's own
// search box searches its whole catalogue (deep), forgives a typo (SR.rank) and leans to the kind being looked at
h('shop:search', async (q, domain, within) => {
  q = String(q || '').trim().slice(0, 80); if (!q) return [];
  if (domain) return shopifyStore(domain) ? shop.storeSearch(domain, q, 10, { deep: true, within: String(within || '').slice(0, 60), brands: SR.brandsIn(q, ST.STORES).brands.map(b => b.name), match: (items, x) => SR.rank(items, x) }) : [];
  return shop.search(q, SH.searchOrder(ST.STORES, favDoc.get(), 12), 4);
});
// 1.7.1: search that finds real products, streamed to the window as each store answers ('search:batch'); the renderer
// ranks, filters and sorts. 1.9.2 (the owner: "fix the search cuz it definitely doesn't work"): a plain product search
// with the smarts underneath (src/search.js): the query's brand words are read ("nike mind 001" = Nike + "mind 001"),
// up to 150 Shopify stores are chosen by relevance (the brand's own store, stores known to sell that brand from
// src/stockists.json and from earlier searches, the query's and the brand's categories, followed stores, taste, how
// well known), asked 24 at a time in that order, each with the whole query and then without the brand words, and the
// search stops once 60 products with every word are in. A new search stops the one before.
let searchRun = null;
let stockKnown = null;
const stockistsKnown = () => stockKnown || (stockKnown = (() => { try { return require('./stockists.json'); } catch { return {}; } })());
const memFile = () => path.join(app.getPath('userData'), 'search-stockists.json');
let searchMem = null, memT = 0;
const memGet = () => searchMem || (searchMem = (() => { try { return JSON.parse(fs.readFileSync(memFile(), 'utf8')) || {}; } catch { return {}; } })());
const memLearn = (items) => { if (!items || !items.length) return; SR.learn(memGet(), items); clearTimeout(memT); memT = setTimeout(() => fs.promises.writeFile(memFile(), JSON.stringify(searchMem)).catch(() => {}), 2000); };
const searchPlan = (q, n = 150) => {
  const P = S().personalise ? taste.profile() : null;
  return SR.plan(ST.STORES, q, { favs: favDoc.get(), tasteCats: P ? TA.top(P.cats, 3) : [], kindOf: (x) => TA.kindOf({ title: x }).kind, related: TA.related, cats: ST.CATEGORIES, mem: memGet(), known: stockistsKnown(), n });
};
h('shop:searchAll', (q, id) => {
  q = String(q || '').trim().slice(0, 80); id = String(id || '');
  if (searchRun) searchRun.cancel();
  if (!q) return { total: 0 };
  const plan = searchPlan(q), wc = win && win.webContents;
  const send = (d) => { if (wc && !wc.isDestroyed()) wc.send('search:batch', d); };
  const brands = plan.brands.map(b => b.name);
  const run = searchRun = SR.fanOut({ q, domains: plan.domains, conc: 24, enough: SR.enoughOf(q),
    ask: (d) => SR.askEach((dd, qq) => (qq === '*' ? shop.products(dd, 1, 30).then(l => l || []) : shop.storeSearch(dd, qq, 10, { brands, match: (items, x) => SR.rank(items, x) })), d, SR.queriesFor(plan, d)),
    onStore: (items, info) => { memLearn(items); send({ id, items, ...info }); } });
  run.done.then(() => { if (searchRun === run) searchRun = null; }).catch(() => {});
  return { total: plan.domains.length, rest: plan.rest, brands };
});
// 1.7.3 Switch from Shop (src/shopimport.js): Drop opens shop.app (or a Shopify store's /account page) in its own
// browser, the person signs in there themselves, and Drop reads their own orders, followed stores and saved items from
// those pages in its isolated world. Drop never sees or keeps a password; what it finds stays on this computer, and it
// only visits shop.app when the person presses the button. DROP_SHOPAPP_BASE points it at a local fake (self test).
const SHOPAPP = () => (process.env.DROP_SHOPAPP_BASE || 'https://shop.app').replace(/\/$/, '');
let switchState = { tab: null, kind: '', found: null };
const loadIn = (wc, url, ms = 15000) => new Promise((res) => {
  let done = false; const fin = () => { if (done) return; done = true; clearTimeout(tm); wc.off('did-stop-loading', fin); setTimeout(res, 900); };
  const tm = setTimeout(fin, ms); wc.on('did-stop-loading', fin); wc.loadURL(url).catch(() => {});
});
const collectPage = async (wc, kind) => { const p = await wc.executeJavaScriptInIsolatedWorld(WORLD, [{ code: SI.COLLECT }]).catch(() => null); return p ? { ...p, kind } : null; };
h('switch:open', (kind, where) => {
  let url;
  if (kind === 'store') { const v = String(where || '').trim(); const host = SI.hostOf(v); if (!host || !/\./.test(host)) throw new Error('Type the store\'s address, like allbirds.com'); url = (/^https?:\/\//.test(v) ? new URL(v).origin : 'https://' + host) + '/account'; }
  else url = SHOPAPP() + '/account';
  const id = openTab(url, { active: true });
  switchState = { tab: id, kind: kind === 'store' ? 'store' : 'shop', found: null };
  return { id, url };
});
h('switch:read', async () => {
  const t = tabs.get(switchState.tab) || tabs.get(activeId);
  if (!t) throw new Error('The Shop tab was closed. Press Switch from Shop again.');
  const wc = t.view.webContents, pages = [];
  if (switchState.kind === 'store') {
    const acct = wc.getURL();
    const first = await collectPage(wc, 'account'); if (first) pages.push(first);
    const links = [...new Set(((first && first.links) || []).map(l => l.href).filter(h => /\/account\/orders\/[\w-]+/.test(h)))].slice(0, 10);
    for (const u of links) { await loadIn(wc, u); const p = await collectPage(wc, 'order'); if (p) pages.push(p); }
    if (links.length) await loadIn(wc, acct);
  } else {
    const base = SHOPAPP();
    for (const [kind, paths] of Object.entries(SI.SHOP_PAGES)) {
      for (const path of paths) {
        await loadIn(wc, base + path);
        const p = await collectPage(wc, kind); if (!p) continue;
        const r = SI.extract([p], C);
        if (r[kind].length) { pages.push(p); break; }
      }
    }
    await loadIn(wc, base + SI.SHOP_PAGES.orders[0]);
  }
  const found = SI.extract(pages, C);
  // which followed stores Drop's directory knows (the rest cannot be followed in Drop)
  for (const s of found.stores) s.inDrop = SI.toDirectory(s.domain, ST.STORES);
  switchState.found = found;
  const signedIn = !!pages.length || !/sign.?in|log.?in|accounts\./i.test(wc.getURL());
  return { signedIn, ...SI.summary(found), known: found.stores.filter(s => s.inDrop).length,
    orders: found.orders.slice(0, 40).map(o => ({ orderNo: o.orderNo, shop: o.shop || o.host, date: o.date, items: o.items.length, tracking: o.tracking.length })),
    stores: found.stores.slice(0, 40).map(s => ({ name: s.name, domain: s.domain, inDrop: s.inDrop })), saved: found.saved.slice(0, 40).map(s => ({ title: s.title, domain: s.domain })) };
});
h('switch:apply', (pick = {}) => {
  const F = switchState.found; if (!F) throw new Error('Nothing read yet');
  const added = { orders: 0, parcels: 0, stores: 0, saved: 0 }, newIds = [];
  if (pick.orders !== false) {
    let l = ordersDoc.get();
    for (const o of F.orders) {
      const name = o.items[0] ? o.items[0].name + (o.items.length > 1 ? ` and ${o.items.length - 1} more` : '') : `Order ${o.orderNo}${o.shop ? ' from ' + o.shop : ''}`;
      const base = { orderNo: o.orderNo, host: o.host, shop: o.shop || '', name, items: o.items.map(i => ({ name: i.name, image: i.image, qty: i.qty })), url: o.url, source: 'shop' };
      const parcels = o.tracking.length ? o.tracking : [null];
      parcels.forEach((tk, i) => {
        const r = O.add(l, { ...base, ...(tk ? { number: tk.number, carrier: tk.carrier, link: tk.url } : {}), ...(i ? { name: name + ' (parcel ' + (i + 1) + ')' } : {}) });
        l = r.list; if (r.added) { if (!i) added.orders++; if (tk) { added.parcels++; newIds.push(r.entry.id); } }
      });
    }
    ordersDoc.set(l); pushOrders();
    if (newIds.length) checkOrders(true, newIds).catch(() => {});
  }
  if (pick.stores !== false) {
    const fav = favDoc.get();
    for (const s of F.stores) { const d = SI.toDirectory(s.domain, ST.STORES); if (d && !fav.includes(d)) { fav.push(d); added.stores++; } }
    favDoc.set(fav);
  }
  if (pick.saved !== false) for (const s of F.saved) { if (savedFor(s.url)) continue; try { saveProduct({ url: s.url, name: s.title, image: s.image, price: s.price, currency: s.currency, store: s.store }); added.saved++; } catch {} }
  return added;
});
h('shop:save', (p, variant, collection) => {
  if (!p || !p.handle || !/^https:\/\//.test(p.base || '') || !ST.byBase(p.base)) throw new Error('Not a store product');
  return saveProduct(SH.toSaved(p, variant), collection || '');
});
h('shop:buy', (base, variant, qty) => {
  if (!ST.byBase(base)) throw new Error('Not a store');
  return openTab(SH.cartURL(base, variant, qty), { active: true });
});
// ---------------------------------------------------------------- account and sync: Sign in with Google (src/google.js, src/sync.js)
// Only when the person signs in: their data syncs through their own Google Drive app folder. No servers of ours.
const account = require('./google').install({
  h, send, log: (...a) => U.log(...a), userData: app.getPath('userData'), selftest: !!SELFTEST, defaults: DEFAULTS, taste, onChange: DB.onChange,
  electron: { shell, net, safeStorage: require('electron').safeStorage },
  docs: { saved: savedDoc, orders: ordersDoc, favorites: favDoc, settings },
  push: { saved: () => pushSaved(), orders: () => pushOrders(), tabs: () => pushTabs() },
});
// misc
h('external', (url) => { if (/^https?:\/\//i.test(String(url))) shell.openExternal(String(url)); });
h('copy', (s) => clipboard.writeText(String(s || '').slice(0, 2000)));
h('checkNow', () => backgroundChecks(true));
h('clear', async (what) => {
  if (what === 'saved' || what === 'all') savedDoc.set([]);
  if (what === 'orders' || what === 'all') ordersDoc.set([]);
  if (what === 'recent' || what === 'all') recentDoc.set([]);
  if (what === 'taste' || what === 'all') taste.clear();
  if (what === 'site' || what === 'all') { await shopSession().clearStorageData(); await shopSession().clearCache(); }
  if (what === 'all') { favDoc.set([]); settings.set({ ...DEFAULTS }); }
  pushSaved(); pushOrders(); send('recent', recentDoc.get()); pushTabs();
  return true;
});
h('liveui:state', () => Live.info());
h('liveui:builtin', (on) => { const r = Live.useBuiltIn(!!on); if (r.changed) setTimeout(() => liveReload('chosen in Settings', true), 30); return r; });
h('upd:state', () => updater.state());
h('upd:check', () => updater.check(true));
h('upd:install', () => updater.install());
h('upd:cancel', () => updater.cancel());
h('appearance', (mode) => {
  if (!['system', 'light', 'dark'].includes(mode)) return;
  nativeTheme.themeSource = mode;
  try { fs.writeFileSync(appearanceFile(), JSON.stringify({ mode })); } catch {}
  paintWindow();
});

// ---------------------------------------------------------------- lifecycle
let timer = null;
app.on('second-instance', () => { if (!win) { if (app.isReady()) createWindow(); return; } if (win.isMinimized()) win.restore(); win.show(); win.focus(); });
app.on('window-all-closed', () => { if (!IS_MAC || SELFTEST) app.quit(); });
app.on('activate', () => { if (!win && app.isReady() && !HOOKED) createWindow(); else if (win) win.show(); Live.poke('activated'); });
app.on('browser-window-focus', () => Live.poke('focused'));
app.on('before-quit', () => { quitting = true; DB.flushAll(); try { if (hiddenWin && !hiddenWin.isDestroyed()) hiddenWin.destroy(); } catch {} });

function start() {
  loadAppearance();
  nativeTheme.on('updated', paintWindow);
  shopSession();
  warmFeed();
  // 1.10: the search indexes over the whole directory (well over 100,000 stores), built once a few seconds after start
  setTimeout(() => { try { SR.pickStores(ST.STORES, 'warm', { n: 1 }); } catch {} }, 4000);
  refreshRates(); setInterval(refreshRates, 6 * 3600e3);
  if (!HOOKED) createWindow();
  updater.start(send, { autoCheck: !SELFTEST && !HOOKED });
  if (!HOOKED) account.start();
  if (!SELFTEST && !HOOKED) {
    setTimeout(() => backgroundChecks(false), 20000);
    timer = setInterval(() => backgroundChecks(false), 20 * 60e3); // each item still waits for its own interval
  }
  if (SELFTEST) require('./selftest').run({ get win() { return win; }, tabs, openTab, closeTab, savedDoc, ordersDoc, settings, updater, UPDATE_ZIP, SELFTEST, U, ST, layout, checkPrices, checkOrders }).catch(e => { U.log('SELFTEST CRASH', e); app.exit(1); });
}
app.whenReady().then(start);

module.exports = { Live, liveReload, createWindow, get win() { return win; }, tabs, openTab, closeTab, activate, savedDoc, ordersDoc, recentDoc, favDoc, settings, send, pushTabs, layout, readTab, checkPrices, checkOrders, updater };
