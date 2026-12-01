'use strict';
/* Drop on the web: window.drop, the same calls the app's preload gives the UI, built on fetch, localStorage and
   IndexedDB. Shopify stores answer their public JSON to any site (Access-Control-Allow-Origin: *), so Discover, store
   pages, product pages and Saved price checks work in the browser. What needs the app (reading any store page,
   background checks, orders found by themselves, the built-in browser) becomes: open the store in a new tab. */
(() => {
  const L = window.DropLib, SH = window.DropShopify, ST = L.stores, C = L.carriers, P = L.prices, O = L.orders;
  const ls = { get(k, d) { try { const v = localStorage.getItem('dropweb:' + k); return v == null ? d : JSON.parse(v); } catch { return d; } }, set(k, v) { try { localStorage.setItem('dropweb:' + k, JSON.stringify(v)); } catch {} } };
  const DEFAULTS = { notifyDrops: true, notifyStock: true, notifyDelivery: true, priceEveryH: 6, autoOrders: false, engine: 'google', loginItem: false, collections: [], searchStores: [], minDropPct: 1, currency: 'auto', personalise: true };
  const ev = {}; const on = (ch) => (fn) => { (ev[ch] = ev[ch] || []).push(fn); return () => {}; };
  const emit = (ch, d) => (ev[ch] || []).forEach(f => { try { f(d); } catch {} });
  const saved = () => ls.get('saved', []), orders = () => ls.get('orders', []);
  const setSaved = (l) => { ls.set('saved', l.slice(0, 1000)); emit('saved', l); return l; };
  const setOrders = (l) => { ls.set('orders', l); emit('orders', l.map(O.view)); return l; };
  // the cache: IndexedDB (big product lists), memory first
  // 1.10.2: the cache's schema version is in the database name: products kept before 1.10.2 carry the wrong currency for
  // some stores, so they are never read again and the old database is deleted
  const mem = new Map(); let dbp = null;
  try { indexedDB.deleteDatabase('drop-web'); } catch {}
  const db = () => dbp || (dbp = new Promise((res) => { try { const r = indexedDB.open('drop-web-2', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => res(r.result); r.onerror = () => res(null); } catch { res(null); } }));
  const cache = {
    async get(k) { if (mem.has(k)) return mem.get(k); const d = await db(); if (!d) return null; return new Promise(res => { try { const q = d.transaction('kv').objectStore('kv').get(k); q.onsuccess = () => { if (q.result) mem.set(k, q.result); res(q.result || null); }; q.onerror = () => res(null); } catch { res(null); } }); },
    async set(k, v) { const e = { t: Date.now(), v }; mem.set(k, e); const d = await db(); if (!d) return; try { d.transaction('kv', 'readwrite').objectStore('kv').put(e, k); } catch {} },
  };
  // a store that refuses other sites (a redirect without CORS, a firewall) is skipped for a day
  const blocked = ls.get('blocked', {});
  const skip = new Set((window.DROP_SKIP || []).map(d => new URL(SH.baseOf(d)).hostname));
  // 1.7.1: stores that redirect (scripts/web/redirect-hosts.json) are asked at the address they redirect to
  const redirect = new Map(Object.entries(window.DROP_REDIRECT || {}).map(([d, to]) => [SH.baseOf(d), to]));
  async function fetchJSON(url, ms = 9000) {
    for (const [from, to] of redirect) if (url.startsWith(from + '/')) { url = to + url.slice(from.length); break; }
    const host = new URL(url).hostname;
    if (skip.has(host)) return { status: 403, json: null };
    if (blocked[host] && Date.now() - blocked[host] < 864e5) return { status: 403, json: null };
    const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), ms);
    try {
      const r = await fetch(url, { signal: ctl.signal, credentials: 'omit', headers: { Accept: 'application/json' } });
      let json = null; if (r.ok && /json/.test(r.headers.get('content-type') || '')) { try { json = await r.json(); } catch {} }
      return { status: r.status, json };
    } catch (e) {
      if (navigator.onLine && e.name !== 'AbortError') { blocked[host] = Date.now(); ls.set('blocked', blocked); }
      throw e;
    } finally { clearTimeout(tm); }
  }
  // 1.10.2: a browser cannot read /cart.json (no CORS headers), so the currency is confirmed from one product's own .json
  const shop = SH.createClient({ fetchJSON, cache, storeOf: (d) => ST.byDomain(d), suggest: false, probe: 'product', toUSD: (n, c) => window.DropCurrency.convert(n, c, 'USD', rates.get()) });
  const shopifyStore = (d) => { const s = ST.byDomain(d); return s && s.shopify ? s : undefined; };
  let webSearch = null;
  const open = (u) => { if (/^https?:\/\//i.test(String(u))) window.open(String(u), '_blank', 'noopener'); };
  const today = () => new Date().toISOString().slice(0, 10);
  const favs = () => ls.get('favorites', []);

  function saveProduct(p, collection = '') {
    if (!p || !p.url || !p.name) throw new Error('Nothing to save');
    const was = saved().find(s => s.url === p.url); if (was) return was;
    const item = P.fromProduct(p, { store: p.store || '', collection });
    item.host = p.host || ''; if (p.shopify) item.shopify = p.shopify;
    setSaved([item, ...saved()]);
    return item;
  }
  async function checkPrices(ids) {
    const every = 6 * 3600e3;
    const list = saved().filter(s => s.shopify && (ids ? ids.includes(s.id) : Date.now() - (s.checked || 0) > every)).slice(0, 30);
    for (const s of list) {
      const d = ST.STORES.find(x => SH.baseOf(x.domain) === s.shopify.base);
      const p = await shop.product(d ? d.domain : new URL(s.shopify.base).hostname, s.shopify.handle).catch(() => null);
      const cur = saved().find(x => x.id === s.id); if (!cur) continue;
      const r = P.apply(cur, p ? SH.reading(p, s.shopify.variant) : null, Date.now());
      setSaved(saved().map(x => (x.id === s.id ? r.item : x)));
      for (const e of r.events) emit('toast', { msg: e.kind === 'drop' ? `${r.item.name} dropped ${e.pct}%` : `${r.item.name} is back in stock`, kind: 'ok', go: 'saved' });
    }
    return saved();
  }
  // 1.5: exchange rates, once a day (1.6.1: open.er-api.com for every currency, the ECB's via frankfurter.dev as the
  // fallback; both answer any site), kept in localStorage with their date
  const CU = window.DropCurrency;
  const rates = CU.createRates({ load: () => ls.get('rates', null), save: (r) => ls.set('rates', r), fetchJSON: async (u) => { const r = await fetch(u, { credentials: 'omit' }); return r.ok ? r.json() : null; } });
  setTimeout(() => rates.refresh().then(r => { if (r) emit('rates', r); }).catch(() => {}), 50);
  // 1.6.1: taste, what the person looks at, kept in this browser's localStorage only (taste.js)
  const TA = window.DropTaste;
  const taste = TA.createTaste({ load: () => ls.get('taste', []), save: (ev) => ls.set('taste', ev) });
  const sets = () => ({ ...DEFAULTS, ...ls.get('settings', {}) });
  const catOfDomain = (d) => (ST.byDomain(d) || {}).cat || '';
  const catOfItem = (p) => p.cat || catOfDomain(p.domain);
  const noApp = () => { throw new Error('That needs the Drop app'); };
  const nothing = async () => null;

  // 1.10: the big directory (src/stores-more.txt) comes in chunks (more/<n>.txt, written by build.js) once the page has
  // painted, one at a time, into the same store list; the Stores screen is told when each one lands
  setTimeout(async () => {
    await ST.load({ chunks: window.DROP_MORE || 0, onChunk: (n) => emit('stores', n), fetchText: async (i) => { const r = await fetch(`more/${i}.txt?v=${window.DROP_VERSION || ""}`, { credentials: 'omit' }); return r.ok ? r.text() : ''; } });
    // the search indexes over the whole directory, built once while the page is idle, so the first search is quick
    const warm = () => { try { window.DropSearch.pickStores(ST.STORES, 'warm', { n: 1 }); } catch {} };
    if (window.requestIdleCallback) requestIdleCallback(warm, { timeout: 5000 }); else setTimeout(warm, 500);
  }, 1200);
  const snapP = fetch('feed-snapshot.json', { credentials: 'same-origin' }).then(r => (r.ok ? r.json() : null)).catch(() => null);
  // 1.10.6: the bundled logos are the hand-made directory's stores (lib.js carries only the differences), worked out once
  let logosMade = null;
  const logoList = () => {
    if (logosMade) return logosMade;
    const L = window.DROP_LOGOS; if (Array.isArray(L)) return (logosMade = L);
    const miss = new Set((L && L.missing) || []), out = new Set((L && L.extra) || []);
    for (const s of ST.STORES) if (!s.mono) { const h = ST.hostOf(s.domain).replace(/^www\./, ''); if (!miss.has(h)) out.add(h); }
    return (logosMade = [...out]);
  };
  // 1.10.6: which stores sell which brands (search asks them first), read once the page has painted
  setTimeout(() => { if (!window.DROP_STOCKISTS) fetch(`stockists.json?v=${window.DROP_VERSION || ''}`).then(r => (r.ok ? r.json() : null)).then(j => { if (j) window.DROP_STOCKISTS = j; }).catch(() => {}); }, 1500);
  window.drop = {
    info: async () => ({ platform: /Mac|iPhone|iPad/.test(navigator.platform) ? 'darwin' : 'win32', arch: '', version: (window.DROP_VERSION || ''), dark: matchMedia('(prefers-color-scheme: dark)').matches, web: true, locale: navigator.language }),
    rates: async () => rates.get(),
    ready: nothing,
    stores: async () => ({ logos: logoList(), stores: ST.STORES, categories: ST.CATEGORIES, countries: ST.COUNTRIES, engines: Object.fromEntries(Object.entries(ST.ENGINES).map(([k, v]) => [k, v.name])) }),
    fav: nothing, pimg: async (u) => (/^https?:\/\//.test(u) ? u : null),
    favorites: async () => favs(),
    favorite: async (d, on) => { const l = favs().filter(x => x !== d); ls.set('favorites', on ? [d, ...l] : l); return ls.get('favorites', []); },
    settings: async () => ({ ...DEFAULTS, ...ls.get('settings', {}) }),
    setting: async (k, v) => { if (!(k in DEFAULTS)) throw new Error('unknown setting'); if (k === 'collections') v = [...new Set((Array.isArray(v) ? v : []).map(x => String(x).trim().slice(0, 40)).filter(Boolean))]; const s = { ...DEFAULTS, ...ls.get('settings', {}), [k]: v }; ls.set('settings', s); return s; },
    openTab: async (u) => { const url = ST.anyStoreURL(u); if (!url) throw new Error('Not a web address'); open(url); return 0; },
    closeTab: nothing, activate: nothing, tabs: async () => ({ tabs: [], active: null, split: false }), nav: nothing, go: async (_id, v) => { open(ST.anyStoreURL(v) || ST.productSearchURL(v)); },
    browserRect: nothing, split: async () => false, focusPage: nothing,
    saved: async () => saved(), save: noApp, saveRecent: noApp,
    updateSaved: async (id, patch) => { const ok = {}; if (patch && 'collection' in patch) ok.collection = String(patch.collection || '').slice(0, 40); if (patch && 'notify' in patch) ok.notify = !!patch.notify; return setSaved(saved().map(s => (s.id === id ? { ...s, ...ok } : s))); },
    removeSaved: async (id) => setSaved(saved().filter(s => s.id !== id)),
    checkSaved: async (ids) => checkPrices(Array.isArray(ids) ? ids : saved().map(s => s.id)),
    recent: async () => [],
    orders: async () => orders().map(O.view),
    parse: async (s) => { const f = C.parse(s); return f ? { ...f, carrierName: C.carrierName(f.carrier) } : null; },
    carriers: async () => C.LIST.map(([id, name, region]) => ({ id, name, region })),
    track: async (input, o = {}) => { const f = C.parse(input); if (!f) throw new Error("That doesn't look like a tracking number or tracking link"); const r = O.add(orders(), { number: f.number, carrier: f.carrier, link: f.link, name: o.name || '', source: 'manual' }); setOrders(r.list); return { ...O.view(r.entry), added: r.added }; },
    trackTab: noApp,
    updateOrder: async (id, patch) => { const ok = {}; if (patch && 'name' in patch) ok.name = String(patch.name || '').slice(0, 80) || 'Order'; if (patch && 'archived' in patch) ok.archived = !!patch.archived; if (patch && 'carrier' in patch && C.CARRIERS[patch.carrier]) ok.carrier = patch.carrier;
      let l = orders(); if (patch && patch.delivered === true) l = l.map(o => (o.id === id ? O.setStatus(o, { status: 'delivered', text: 'Delivered' }).entry : o)); setOrders(l.map(o => (o.id === id ? { ...o, ...ok } : o))); return true; },
    removeOrder: async (id) => { setOrders(orders().filter(o => o.id !== id)); return true; },
    refreshOrder: async () => orders().map(O.view),
    openOrder: async (id) => { const o = orders().find(x => x.id === id); if (o) open(O.openURL(o)); return null; },
    clipboard: async () => { try { const s = String(await navigator.clipboard.readText() || '').trim().slice(0, 2000); const f = C.parse(s); return f ? { ...f, carrierName: C.carrierName(f.carrier), text: s } : null; } catch { return null; } },
    searchUrls: async (q, domains) => { const st = (domains || []).map(d => ST.STORES.find(s => s.domain === d)).filter(Boolean); return { web: ST.productSearchURL(q), engine: 'Google Shopping', stores: st.map(s => ({ domain: s.domain, name: s.name, url: ST.searchURL(s, q), own: !!s.search })) }; },
    external: async (u) => open(u), copy: async (s) => { try { await navigator.clipboard.writeText(String(s || '')); } catch {} },
    checkNow: async () => { await checkPrices(null); },
    clear: async (what) => { if (what === 'saved' || what === 'all') setSaved([]); if (what === 'orders' || what === 'all') setOrders([]); if (what === 'taste' || what === 'all') taste.clear(); if (what === 'all') { ls.set('favorites', []); ls.set('settings', {}); } return true; },
    shopFeed: async (o = {}) => { const P = sets().personalise ? taste.profile() : null, f = favs(); const r = await shop.feed({ domains: TA.orderStores(SH.feedOrder(ST.STORES, f, { cat: ST.CAT_IDS.has(o.cat) ? o.cat : '', day: today() }), P, { catOf: catOfDomain, keep: f.length }), cursor: Math.max(0, o.cursor | 0), want: 24, perStore: o.cat ? 6 : 4 }); return { ...r, items: TA.personalise(r.items, P, { catOf: catOfItem }) }; },
    shopBecause: async () => { if (!sets().personalise) return null; const P = taste.profile(), kind = TA.topKind(P); if (!kind) return null; const got = await Promise.all(TA.shelfStores(ST.STORES, P, kind, { n: 8, seed: today() }).map(d => shop.products(d, 1, 30).catch(() => null))); const items = TA.shelf(got.flat().filter(Boolean), P, kind, { n: 12, catOf: catOfItem }); return items.length >= 3 ? { kind, label: TA.label(kind), items } : null; },
    tasteNote: async (p, how) => (sets().personalise && p ? taste.note(p, ['view', 'save', 'buy'].includes(how) ? how : 'view', catOfDomain(p.domain)) : 0),
    tasteClear: async () => taste.clear(),
    // 1.7: Undo, and export and import as a file (a download and a file picker; nothing leaves the browser)
    restoreSaved: async (it, at) => { if (!it || !it.id) throw new Error('not a saved item'); const l = saved().filter(s => s.id !== it.id); l.splice(Math.max(0, Math.min(l.length, at | 0)), 0, it); return setSaved(l); },
    restoreOrder: async (o, at) => { if (!o || !o.id) throw new Error('not an order'); o = { ...o }; for (const k of ['carrierName', 'step', 'open', 'track']) delete o[k]; const l = orders().filter(x => x.id !== o.id); l.splice(Math.max(0, Math.min(l.length, at | 0)), 0, o); setOrders(l); return true; },
    exportData: async () => { const d = window.DropData.pack({ saved: saved(), orders: orders(), favorites: favs(), settings: sets(), version: window.DROP_VERSION || '' }); const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(d, null, 1)], { type: 'application/json' })); a.download = `Drop data ${today()}.json`; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000); return { saved: d.saved.length, orders: d.orders.length, favorites: d.favorites.length }; },
    importData: () => new Promise((res, rej) => { const i = document.createElement('input'); i.type = 'file'; i.accept = '.json,application/json'; i.onchange = async () => { try { const f = i.files && i.files[0]; if (!f) return res(null); const j = JSON.parse(await f.text()); const m = window.DropData.merge({ saved: saved(), orders: orders(), favorites: favs() }, j); setSaved(m.saved); setOrders(m.orders); ls.set('favorites', m.favorites); res(m.added); } catch (e) { rej(e); } }; i.click(); }),
    tasteState: async () => { const P = taste.profile(); return { on: !!sets().personalise, events: taste.events().length, kinds: TA.top(P.kinds, 5), top: TA.topKind(P) }; },
    shopStore: async (domain, page = 1) => { if (!shopifyStore(domain)) throw new Error('Not a Shopify store'); const items = await shop.products(domain, Math.max(1, page | 0), 30); return { items: items || [], more: !!(items && items.length >= 30), failed: !items }; },
    // 1.10.6: the Discover snapshot (feed-snapshot.json, made daily on Drop's own site, preloaded by the page): a first
    // visit paints real products from it at once while the live feed is fetched behind it
    snapshot: () => snapP,
    shopBest: async (domain) => { if (!shopifyStore(domain)) return { items: [], count: 0 }; const [items, m] = await Promise.all([shop.bestSellers(domain, 12), shop.meta(domain).catch(() => ({}))]); return { items: items || [], count: (m && m.count) || 0 }; }, // 1.10.3
    shopProduct: async (domain, handle) => (shopifyStore(domain) ? shop.product(domain, String(handle || '')) : null),
    shopSearch: async (q, domain, within) => { q = String(q || '').trim().slice(0, 80); if (!q) return []; if (domain) { const SR = window.DropSearch; return shopifyStore(domain) ? shop.storeSearch(domain, q, 10, { deep: true, within: String(within || '').slice(0, 60), brands: SR.brandsIn(q, ST.STORES).brands.map(b => b.name), match: (items, x) => SR.rank(items, x) }) : []; } return shop.search(q, SH.searchOrder(ST.STORES, favs(), 8), 4); },
    // 1.7.1: search many stores at once, the same way as the app (src/search.js); each store's answer is emitted as it
    // arrives. 1.9.2: the same plan as the app (brand words, stores chosen by relevance, waves, an early stop). A browser
    // cannot use a store's own search (search/suggest.json sends no CORS headers), so each store's newest 250 products
    // and, for a brand, its brand collection (/collections/nike/products.json, which does) are searched here instead;
    // up to 72 stores, 12 at a time.
    shopSearchAll: async (q, id) => { q = String(q || '').trim().slice(0, 80); if (webSearch) webSearch.cancel(); if (!q) return { total: 0 };
      const SR = window.DropSearch, P = sets().personalise ? taste.profile() : null, mem = ls.get('stockists', {});
      const plan = SR.plan(ST.STORES.filter(s => !skip.has(new URL(SH.baseOf(s.domain)).hostname)), q, { favs: favs(), tasteCats: P ? TA.top(P.cats, 3) : [], kindOf: (x) => TA.kindOf({ title: x }).kind, related: TA.related, cats: ST.CATEGORIES, mem, known: window.DROP_STOCKISTS || null, n: 72 });
      const brands = plan.brands.map(b => b.name);
      const run = webSearch = SR.fanOut({ q, domains: plan.domains, conc: 12, enough: SR.enoughOf(q, { min: 24 }),
        ask: (d) => SR.askEach((dd, qq) => (qq === '*' ? shop.products(dd, 1, 30).then(l => l || []) : shop.storeSearch(dd, qq, 10, { brands, match: (items, x) => SR.rank(items, x) })), d, SR.queriesFor(plan, d)),
        onStore: (items, info) => { if (items.length) ls.set('stockists', SR.learn(ls.get('stockists', {}), items)); emit('search:batch', { id: String(id || ''), items, ...info }); } });
      run.done.then(() => { if (webSearch === run) webSearch = null; }).catch(() => {}); return { total: plan.domains.length, rest: plan.rest, brands }; },
    shopSave: async (p, variant, collection) => { if (!p || !p.handle || !ST.byBase(p.base)) throw new Error('Not a store product'); return saveProduct(SH.toSaved(p, variant), collection || ''); },
    shopBuy: async (base, variant, qty) => { if (!ST.byBase(base)) throw new Error('Not a store'); open(SH.cartURL(base, variant, qty)); return 0; },
    updState: async () => ({ status: 'idle' }), updCheck: nothing, updInstall: nothing, updCancel: nothing, appearance: nothing,
    onTabs: on('tabs'), onSaved: on('saved'), onOrders: on('orders'), onRecent: on('recent'), onToast: on('toast'), onGoto: on('goto'), onKey: on('key'), onBusy: on('busy'), onUpdater: on('updater'), onRates: on('rates'), onSearch: on('search:batch'), onStores: on('stores'),
  };
  // the download popup on the first visit (remembered once closed) and the Download button in the masthead, always there
  const MAC = 'https://github.com/mabdulhadi0208-afk/mabdulhadi0208-afk-cart/releases/latest/download/Drop-mac-arm64.dmg';
  const WIN = 'https://github.com/mabdulhadi0208-afk/mabdulhadi0208-afk-cart/releases/latest/download/Drop-win-x64.exe';
  try { if (localStorage.getItem('drop-welcomed') == null) localStorage.setItem('drop-welcomed', 'true'); } catch {} // the popup is the web welcome
  function download() {
    let d = document.getElementById('web-pop');
    if (!d) {
      d = document.createElement('div'); d.id = 'web-pop'; d.className = 'web-pop'; d.hidden = true;
      d.innerHTML = `<div class="wp-card" role="dialog" aria-modal="true" aria-labelledby="wp-t"><button class="ibtn wp-x" data-wp-close title="Close"><svg viewBox="0 0 24 24"><path d="M7 7l10 10M17 7L7 17"/></svg></button>
        <div class="wp-ic"><svg viewBox="0 0 64 64"><use href="#drop-mark"/></svg></div><h2 id="wp-t">Get Drop for your computer</h2>
        <p>This is Drop on the web: shop the stores, save things and track parcels right here. The app does more: it checks prices in the background and tells you when they drop, adds your orders by itself after checkout, and opens every other store too.</p>
        <div class="wp-btns"><a class="btn btn-solid big" href="${MAC}">Download for Mac</a><a class="btn big" href="${WIN}">Download for Windows</a></div>
        <button class="btn btn-ghost wp-stay" data-wp-close>Keep shopping on the web</button><div class="wp-fine">Free. No account. Mac with Apple Silicon, and Windows 10 or later.</div></div>`;
      document.body.appendChild(d);
      d.addEventListener('click', (e) => { if (e.target === d || e.target.closest('[data-wp-close]')) close(); });
      document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !d.hidden) close(); });
    }
    d.hidden = false; requestAnimationFrame(() => d.classList.add('on'));
    function close() { d.classList.remove('on'); d.hidden = true; ls.set('popupSeen', true); }
  }
  window.dropWeb = { download, store: { ls, DEFAULTS, taste, emit, view: O.view } }; // store: for sync-web.js (Sign in with Google)
  // the Download button (in the masthead since 1.6) goes to Drop's page on getlumen.info (what it does, and the Mac and Windows downloads);
  // 1.10.2: an absolute link, since the site lives at drop.getlumen.info
  const btn = document.createElement('a');
  btn.id = 'web-dl'; btn.className = 'btn btn-solid small web-dl'; btn.href = 'https://getlumen.info/#get-drop';
  btn.innerHTML = '<svg viewBox="0 0 24 24"><path d="M12 4v11M7 10.5l5 5 5-5M5 19.5h14"/></svg>Download';
  (document.getElementById('top-r') || document.body).appendChild(btn); // 1.6: in the masthead, on the right

  // 1.7.3 (audit D-08): never on a phone, where there is nothing to download
  const phone = matchMedia('(max-width: 760px), (pointer: coarse)').matches || /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent);
  if (!ls.get('popupSeen', false) && !phone) setTimeout(download, 600);
  // Saved prices: checked when the page opens (the app checks in the background)
  setTimeout(() => { checkPrices(null).catch(() => {}); }, 4000);
  // 1.10.6: the service worker (sw.js, written by build.js): a repeat visit paints from it at once, even offline
  if ('serviceWorker' in navigator && location.protocol !== 'file:') addEventListener('load', () => { setTimeout(() => navigator.serviceWorker.register('sw.js').catch(() => {}), 300); });
})();
