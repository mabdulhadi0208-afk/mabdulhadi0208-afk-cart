'use strict';
// The release gate and the local smoke test (DROP_SELFTEST=1): boots the real app, then drives it like a person would.
//   the welcome shows on first run; the directory loads; a local fake store page with a Product JSON-LD opens in Shop,
//   gets saved and shows up in Saved; its price falls and the drop is seen; a fake order confirmation page with a
//   tracking number shows up in Orders; a pasted Royal Mail number is tracked; and the UI logs no errors.
// DROP_SELFTEST=swap: the self-update swap for CI (stages DROP_UPDATE_ZIP and installs it), as in Grab.
const http = require('http');
const fs = require('fs');
const path = require('path');
const { app } = require('electron');

function server() {
  const st = { price: '129.00', avail: 'InStock' };
  const dir = path.join(__dirname, 'selftest');
  let PORT = 0;
  const srv = http.createServer(async (req, res) => {
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/img/throw.svg') { res.writeHead(200, { 'Content-Type': 'image/svg+xml' }); return res.end(fs.readFileSync(path.join(dir, 'throw.svg'))); }
    if (u.pathname === '/store.html' || u.pathname === '/order.html') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end(fs.readFileSync(path.join(dir, u.pathname.slice(1)), 'utf8').replace(/__PRICE__/g, st.price).replace(/__AVAIL__/g, st.avail));
    }
    // 1.7.3 Switch from Shop: a fake shop.app (/shopapp/...) and a fake Shopify store account (/account, /account/orders/<id>)
    const page = (f) => { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); return res.end(fs.readFileSync(path.join(dir, f), 'utf8')); };
    const SHOPAPP = { '/shopapp/account': null, '/shopapp/account/orders': 'shop-orders.html', '/shopapp/account/following': 'shop-following.html', '/shopapp/account/saved': 'shop-saved.html' };
    if (u.pathname in SHOPAPP) { if (!SHOPAPP[u.pathname]) { res.writeHead(200, { 'Content-Type': 'text/html' }); return res.end('<!doctype html><title>Shop</title><h1>Hi Sam</h1><a href="/shopapp/account/orders">Orders</a>'); } return page(SHOPAPP[u.pathname]); }
    if (u.pathname === '/account') return page('store-account.html');
    if (/^\/account\/orders\/[\w-]+$/.test(u.pathname)) return page('store-order.html');
    // a fake Shopify: /shopify/<host>/products.json, /products/<handle>.json, /meta.json, /search/suggest.json
    const m = /^\/shopify\/([^/]+)(\/.*)$/.exec(u.pathname);
    if (m) {
      const fx = (n) => JSON.parse(fs.readFileSync(path.join(dir, n), 'utf8').replace(/https:\/\/cdn\.shopify\.com\/[^"]+/g, `http://127.0.0.1:${PORT}/img/throw.svg`));
      const send = (j) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(j)); };
      if (m[1] === 'www.closedshop.com') { res.writeHead(404); return res.end(); }
      // 1.6.1: a third of the fake stores sell lamps and a third hoodies (same handles and variants), so Discover has
      // kinds of things to learn from
      const flavor = [...m[1]].reduce((a, c) => a + c.charCodeAt(0), 0) % 3;
      const kinds = [null, ['Linen Table Lamp', 'Arc Floor Lamp', 'Lamps'], ['Heavyweight Hoodie', 'Zip Hoodie', 'Hoodies']][flavor];
      // 1.9.2: each fake store is its own brand (vendor), so search does not take their pieces for one product sold twice
      const dress = (p, i) => ({ ...(kinds ? { ...p, title: kinds[i % 2] + ' ' + (i + 1), product_type: kinds[2] } : p), vendor: 'Maker ' + [...m[1]].reduce((a, c) => a * 31 + c.charCodeAt(0) >>> 0, 7) });
      if (m[2] === '/products.json') return send(+u.searchParams.get('page') > 1 ? { products: [] } : { products: fx('shopify-products.json').products.map(dress) });
      if (m[2] === '/meta.json') return send(fx('shopify-meta.json'));
      // 1.7.1: the fake search answers like a real store (only what matches the words), and every fourth store has
      // its search turned off (404), so Drop falls back to matching its product list
      if (m[2] === '/search/suggest.json') {
        const q = String(u.searchParams.get('q') || '').toLowerCase();
        if (!q) return send(fx('shopify-suggest.json'));
        if ([...m[1]].reduce((a, c) => a + c.charCodeAt(0), 0) % 4 === 0) { res.writeHead(404); return res.end(); }
        const ws = q.split(/\s+/).filter(Boolean).map(w => w.replace(/s$/, ''));
        // some stores answer slowly, so the results can be seen streaming in
        if ([...m[1]].reduce((a, c) => a + c.charCodeAt(0), 0) % 3 === 1) await new Promise(r => setTimeout(r, 1500));
        const all = fx('shopify-products.json').products.map(dress).filter(p => ws.some(w => (p.title + ' ' + p.product_type).toLowerCase().includes(w)));
        return send({ resources: { results: { products: all.map(p => ({ id: p.id, title: p.title, handle: p.handle, vendor: p.vendor, type: p.product_type, available: true, price: p.variants[0].price, compare_at_price_max: p.variants[0].compare_at_price, image: p.images[0] && p.images[0].src, body: '' })) } } });
      }
      if (/^\/products\/[\w-]+\.json$/.test(m[2])) { const h = m[2].slice(10, -5); const all = fx('shopify-products.json').products, i = all.findIndex(x => x.handle === h); if (i >= 0) return send({ product: dress(all[i], i) }); }
    }
    res.writeHead(404); res.end('not found');
  });
  // 1.7.2: the port is kept once the server listens, so a slow fake store that answers after the self test has closed
  // the server does not throw
  return new Promise(r => srv.listen(0, '127.0.0.1', () => { PORT = srv.address().port; r({ srv, st, base: `http://127.0.0.1:${PORT}` }); }));
}

async function run(ctx) {
  const { U } = ctx;
  let failed = false;
  const errors = [];
  const wait = (ms) => new Promise(r => setTimeout(r, ms));
  async function waitFor(fn, ms, label) { const t0 = Date.now(); while (Date.now() - t0 < ms) { let v; try { v = await fn(); } catch {} if (v) return v; await wait(200); } throw new Error('timeout: ' + label); }
  const check = (cond, msg) => { if (!cond) throw new Error('FAIL ' + msg); U.log('PASS ' + msg); };
  async function T(name, fn) { try { await fn(); } catch (e) { failed = true; U.log('FAIL [' + name + '] ' + (e && e.message)); } }

  if (ctx.SELFTEST === 'swap') {
    await T('swap', async () => { check(ctx.UPDATE_ZIP && fs.existsSync(ctx.UPDATE_ZIP), 'update zip present'); await ctx.updater.selfTestSwap(ctx.UPDATE_ZIP); });
    if (failed) app.exit(1);
    return;
  }
  const { srv, st, base } = await server();
  const win = await waitFor(() => ctx.win, 15000, 'window');
  win.webContents.on('console-message', (_e, level, message) => { if (level >= 3) errors.push(message); });
  const js = (code) => win.webContents.executeJavaScript(code);
  const ui = (code) => js(`(async () => { ${code} })()`);

  await T('boot', async () => {
    await waitFor(() => js('!!window.__drop'), 20000, 'renderer');
    check(true, 'UI booted');
    const intro = await waitFor(() => js(`!document.getElementById('intro').hidden && !!document.querySelector('.in-title')`), 5000, 'welcome');
    check(intro, 'first-run welcome shows');
    await js(`document.querySelector('[data-intro-done]').click()`);
    await waitFor(() => js(`document.getElementById('intro').hidden`), 3000, 'welcome closes');
    check(true, 'welcome closes');
  });
  await T('directory', async () => {
    const S = ctx.ST.STORES;
    check(S.length >= 500, `directory has ${S.length} stores`);
    check(new Set(S.map(s => s.domain)).size === S.length, 'no duplicate domains');
    await js(`document.querySelector('[data-view="stores"]').click()`);
    const n = await waitFor(() => js(`document.querySelectorAll('.stile').length`), 5000, 'store tiles');
    check(n >= 100, `Stores shows the directory (${n} tiles)`);
    await ui(`const q = document.getElementById('store-q'); q.value = 'etsy'; q.dispatchEvent(new Event('input', { bubbles: true }));`);
    const hit = await waitFor(() => js(`[...document.querySelectorAll('.stile b')].some(b => b.textContent === 'Etsy') && document.querySelectorAll('.stile').length < 10`), 3000, 'store search');
    check(hit, 'store search finds Etsy');
  });
  let tabId = null;
  await T('product', async () => {
    tabId = ctx.openTab(base + '/store.html');
    await js(`window.__drop.go('shop')`);
    const p = await waitFor(() => { const t = ctx.tabs.get(tabId); return t && t.product; }, 20000, 'product detected');
    check(p.name === 'Aurora Linen Throw' && p.price === 129 && p.currency === 'USD' && p.availability === 'in', `product read from JSON-LD (${p.name}, ${p.price} ${p.currency}, ${p.availability})`);
    check(/\/img\/throw\.svg$/.test(p.image), 'product image resolved to a full URL');
    const shown = await waitFor(() => { const t = ctx.tabs.get(tabId); return t && t.view.getBounds().width > 200 && ctx.win.contentView.children.includes(t.view); }, 5000, 'page shown');
    check(shown, 'store page is placed in the browser area');
    await waitFor(() => js(`!!document.querySelector('.pchip.save')`), 5000, 'save chip');
    await js(`document.querySelector('.pchip.save').click()`);
    await waitFor(() => ctx.savedDoc.get().length === 1, 5000, 'saved');
    check(ctx.savedDoc.get()[0].price === 129, 'saved with its price');
    await waitFor(() => js(`!!document.querySelector('.pchip.saved')`), 5000, 'saved chip');
    check(true, 'Save turns into Saved');
    await js(`document.querySelector('[data-view="saved"]').click()`);
    const card = await waitFor(() => js(`[...document.querySelectorAll('.pcard .p-name')].map(e => e.textContent).join('|')`), 5000, 'saved card');
    check(card.includes('Aurora Linen Throw'), 'the item shows in Saved');
  });
  await T('price drop', async () => {
    st.price = '99.00';
    await ctx.checkPrices(true);
    const it = ctx.savedDoc.get()[0];
    check(it.price === 99 && it.low === 99 && it.history.length === 2, `background check sees the new price (${it.price}, ${it.history.length} points)`);
    check(!!it.droppedAt, 'the drop is recorded');
    await waitFor(() => js(`!!document.querySelector('.pcard.dropped .p-badge')`), 5000, 'drop badge');
    check(true, 'Saved shows the drop badge');
    st.avail = 'OutOfStock'; await ctx.checkPrices(true);
    st.avail = 'InStock'; await ctx.checkPrices(true);
    check(ctx.savedDoc.get()[0].availability === 'in', 'stock changes are followed');
  });
  await T('order', async () => {
    ctx.openTab(base + '/order.html');
    const o = await waitFor(() => ctx.ordersDoc.get().find(x => x.number === '1Z999AA10123456784'), 20000, 'order detected');
    check(o.carrier === 'ups' && o.orderNo === 'FH-20418' && o.status === 'transit', `order read from the page (${o.carrier}, ${o.orderNo}, ${o.status})`);
    check(/Dec/.test(o.eta), `delivery date read (${o.eta})`);
    check(o.items.length === 1 && o.items[0].name === 'Aurora Linen Throw', 'ordered items read');
    await js(`window.__drop.go('orders')`);
    const txt = await waitFor(() => js(`[...document.querySelectorAll('.ocard')].map(e => e.textContent).join('|')`), 5000, 'order card');
    check(txt.includes('1Z999AA10123456784') && txt.includes('UPS'), 'the order shows in Orders');
    check(await js(`document.querySelectorAll('.ocard .tl-st.done').length >= 1`), 'the timeline shows progress');
  });
  await T('paste', async () => {
    await ui(`const i = document.getElementById('track-in'); i.value = 'RR123456789GB'; i.dispatchEvent(new Event('input', { bubbles: true }));`);
    const det = await waitFor(() => js(`document.getElementById('track-det').textContent`), 3000, 'carrier shown while typing');
    check(det === 'Royal Mail', `carrier detected while typing (${det})`);
    await js(`document.getElementById('track-f').requestSubmit()`);
    const o = await waitFor(() => ctx.ordersDoc.get().find(x => x.number === 'RR123456789GB'), 5000, 'pasted number tracked');
    check(o.carrier === 'royalmail', 'pasted number tracked with Royal Mail');
  });
  await T('native stores', async () => {
    process.env.DROP_SHOPIFY_BASE = base + '/shopify';
    await js(`window.__drop.S.feed = { cat: '', items: [], cursor: 0, done: false, loading: false, err: false }; window.__drop.go('settings'); window.__drop.go('home')`);
    const n = await waitFor(() => js(`document.querySelectorAll('#feed .pc:not(.skel)').length`), 15000, 'feed');
    check(n >= 4, `Discover shows products from Shopify stores (${n})`);
    const stores = await js(`new Set([...document.querySelectorAll('#feed .pc-store span')].map(e => e.textContent)).size`);
    check(stores >= 2, `the feed mixes stores (${stores})`);
    // the feed's order mixes stores and changes with time, so open whichever product it shows first (one with sizes, when there is one)
    const want = await js(`(() => { const all = [...document.querySelectorAll('#feed .pc-open')]; const b = all.find(x => /Breezer/.test(x.title)) || all[0]; b.click(); return b.title; })()`);
    const title = await waitFor(() => js(`!document.querySelector('.pp-info .pill:not(.off)')?.textContent.includes('Checking') && document.querySelector('.pp h1')?.textContent`), 8000, 'product page');
    check(!!title && String(want).includes(title.trim().slice(0, 12)), `the product page opens natively (${title})`);
    check(await js(`document.querySelectorAll('.pp .ov').length >= 2 && document.querySelectorAll('.pp-track img').length >= 1`), 'sizes and pictures show');
    const before = ctx.tabs.size;
    await js(`document.querySelector('[data-ov]:not(.na)') && document.querySelector('[data-ov]:not(.na)').click()`);
    await js(`document.querySelector('.pp [data-psave]').click()`);
    const sv = await waitFor(() => ctx.savedDoc.get().find(x => x.shopify), 5000, 'saved natively');
    check(sv.price > 0 && sv.currency === 'USD' && !!sv.image && sv.shopify.handle, `Save keeps the product, price and picture (${sv.name}, ${sv.price})`);
    const buyOk = await js(`!document.querySelector('[data-buy]').disabled`);
    if (buyOk) {
      await js(`document.querySelector('[data-buy]').click()`);
      const tab = await waitFor(() => [...ctx.tabs.values()].find(t => /\/cart\/\d+:1$/.test(t.url)), 8000, 'checkout tab');
      check(ctx.tabs.size === before + 1 && !!tab, `Buy opens the store's cart with the item (${tab.url.replace(/^.*\/cart/, '/cart')})`);
    } else check(true, 'Buy is disabled for a sold-out product');
    await js(`window.__drop.go('home'); window.__drop.openNativeStore('allbirds.com')`);
    const g = await waitFor(() => js(`document.querySelectorAll('#sgrid .pc:not(.skel)').length`), 8000, 'store grid');
    check(g >= 2 && await js(`document.querySelector('.st-head h1').textContent === 'Allbirds'`), `the store page lists its products natively (${g})`);
    const tabs0 = ctx.tabs.size;
    await js(`window.__drop.openNativeStore('amazon.com')`); await wait(400);
    check(ctx.tabs.size === tabs0 && await js(`/does not share/.test(document.querySelector('.view').textContent)`), 'a store without a product feed gets a native page, its site does not open');
    // 1.10.3: a store's name as the search: its banner, its best sellers, and the banner opens Drop's own store page
    const tabs1 = ctx.tabs.size;
    await js(`(() => { const d = window.__drop; d.S.srch = null; d.S.searchQ = 'allbirds'; d.go('search'); })()`);
    const ban = await waitFor(() => js(`(document.querySelector('.srb .srb-name') || {}).textContent`), 8000, 'store banner');
    const best = await waitFor(() => js(`document.querySelectorAll('#sr-best .pc').length`), 8000, 'best sellers');
    check(ban === 'Allbirds' && best >= 2, `searching a store's name shows its banner and best sellers (${ban}, ${best})`);
    await js(`document.querySelector('.srb').click()`);
    const sv3 = await waitFor(() => js(`window.__drop.S.view === 'store' && window.__drop.S.st.domain`), 8000, 'store page from the banner');
    check(sv3 === 'allbirds.com' && ctx.tabs.size === tabs1, `the banner opens the store's page in Drop, not its site (${sv3})`);
    const sv2 = ctx.savedDoc.get().find(x => x.shopify);
    await ctx.checkPrices(true, [sv2.id]);
    check(!ctx.savedDoc.get().find(x => x.id === sv2.id).lastError, 'a Shopify item is price-checked from its JSON');
  });
  await T('currency', async () => {
    await ui(`window.__drop.S.settings = await window.drop.setting('currency', 'EUR'); window.__drop.go('settings'); window.__drop.go('home')`);
    const eur = await waitFor(() => js(`(() => { const c = document.querySelector('#feed .pc-pr .cv'); return c && c.textContent.includes('€') && /charges/.test(c.title) ? c.textContent : ''; })()`), 8000, 'converted feed prices');
    check(!!eur, `feed prices show in euros, marked as converted (${eur})`);
    check(ctx.savedDoc.get().every(x => !x.shopify || x.currency === 'USD'), 'saved items keep the store currency');
    await ui(`window.__drop.S.settings = await window.drop.setting('currency', 'store'); window.__drop.render()`);
    check(await waitFor(() => js(`!document.querySelector('#feed .cv') && /\$/.test(document.querySelector('#feed .pc-pr').textContent)`), 4000, 'store currency'), "Store's own currency shows the store price");
  });
  // 1.6.1: open a few lamps; the Discover shelf for lamps appears and the feed leans toward them
  await T('taste', async () => {
    await js(`window.drop.tasteClear()`);
    const kindShare = (items) => items.length ? items.slice(0, 12).filter(p => /Lamp/.test(p.title)).length / Math.min(12, items.length) : 0;
    const f0 = await js(`window.drop.shopFeed({}).then(r => r.items.map(p => ({ key: p.key, title: p.title })))`);
    const lamps = await js(`window.drop.shopFeed({}).then(r => { const l = r.items.filter(p => /Lamp/.test(p.title)).slice(0, 4); for (const p of l) window.__drop.S.pmap.set(p.key, p); return l.map(p => p.key); })`);
    check(lamps.length >= 3, `the fake stores sell lamps (${lamps.length})`);
    for (const k of lamps) { await js(`window.__drop.openProduct(${JSON.stringify(k)})`); await waitFor(() => js(`window.__drop.S.pp && !window.__drop.S.pp.loading`), 6000, 'product'); }
    const st = await waitFor(() => js(`window.drop.tasteState().then(s => s.top === 'lamps' ? s : null)`), 4000, 'taste');
    check(st.events >= 3, `Drop learned the lamps on this computer (${st.events} looks, top: ${st.top})`);
    const f1 = await js(`window.drop.shopFeed({}).then(r => r.items.map(p => ({ key: p.key, title: p.title })))`);
    check(kindShare(f1) > kindShare(f0), `the feed mix shifts toward lamps (${kindShare(f0).toFixed(2)} to ${kindShare(f1).toFixed(2)})`);
    check(!f1.some(p => lamps.includes(p.key)), 'products already looked at are not repeated');
    check(kindShare(f1) < 1, 'the feed still mixes in other things');
    await js(`window.__drop.S.feed = { cat: '', items: [], cursor: 0, done: false, loading: false, err: false }; window.__drop.S.because = null; window.__drop.go('settings'); window.__drop.go('home')`);
    const sh = await waitFor(() => js(`(() => { const s = document.querySelector('#because'); const n = s ? s.querySelectorAll('.pc').length : 0; return n >= 3 ? { n, h: s.querySelector('h2').textContent } : null; })()`), 10000, 'because shelf');
    check(/Because you looked at lamps/.test(sh.h), `Discover shows "${sh.h}" (${sh.n} pieces)`);
    await js(`window.drop.tasteClear()`);
    check((await js(`window.drop.tasteState()`)).events === 0, 'Clear what Drop learned empties it');
  });
  // 1.7: undo, the Saved filter, the shortcut sheet and the section shortcuts
  await T('qol', async () => {
    await js(`window.__drop.go('saved')`); await wait(400);
    const n0 = ctx.savedDoc.get().length, first = ctx.savedDoc.get()[0];
    check(n0 >= 1, `there is something saved (${n0})`);
    await js(`document.querySelector('[data-unsave="${first.id}"]').click()`);
    await waitFor(() => ctx.savedDoc.get().length === n0 - 1, 4000, 'removed');
    check(await waitFor(() => js(`!!document.querySelector('.toast .t-act')`), 3000, 'undo toast'), 'removing shows Undo, with no "are you sure" first');
    await js(`document.querySelector('.toast .t-act').click()`);
    await waitFor(() => ctx.savedDoc.get().length === n0, 4000, 'restored');
    check(ctx.savedDoc.get()[0].id === first.id, 'Undo puts it back where it was');
    const name = String(first.name || '').split(/\s+/)[0].toLowerCase();
    await js(`(() => { const q = document.getElementById('saved-q'); q.value = 'zzzz-nothing'; q.dispatchEvent(new Event('input')); })()`);
    check(await waitFor(() => js(`!document.querySelector('.pgrid') && /Nothing saved matches/.test(document.querySelector('.view').textContent)`), 3000, 'filter'), 'the Saved filter narrows the list, with a way back');
    await js(`document.querySelector('[data-savedq-clear]').click()`); await wait(300);
    await js(`(() => { const q = document.getElementById('saved-q'); q.value = ${JSON.stringify(name)}; q.dispatchEvent(new Event('input')); })()`);
    check(await waitFor(() => js(`document.querySelectorAll('.pgrid .pcard').length >= 1`), 3000, 'filter match'), `the Saved filter finds "${name}"`);
    await js(`window.__drop.S.savedQ = ''; document.activeElement && document.activeElement.blur(); 1`);
    await js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: '?' }))`);
    check(await waitFor(() => js(`document.querySelectorAll('#dlg .key-r').length >= 6`), 3000, 'shortcut sheet'), 'pressing ? shows the keyboard shortcuts');
    await js(`document.querySelector('#dlg [data-dlg]').click()`); await wait(500);
    const mod = process.platform === 'darwin' ? 'metaKey' : 'ctrlKey';
    await js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: '2', ${mod}: true }))`);
    check(await waitFor(() => js(`window.__drop.S.view === 'stores'`), 2000, 'shortcut'), 'Cmd 2 (Ctrl 2) opens Stores');
    await js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: ',', ${mod}: true }))`);
    check(await waitFor(() => js(`window.__drop.S.view === 'settings'`), 2000, 'shortcut'), 'Cmd comma opens Settings');
    check(await js(`!!document.querySelector('[data-export]') && !!document.querySelector('[data-import]') && !document.querySelector('[data-accent]')`), 'Settings has export and import, and no colour picker');
  });
  // 1.7.1: search finds real products from many stores at once, streams them in, and filters and sorts them
  await T('search', async () => {
    await js(`window.__drop.S.srch = null; window.__drop.S.searchQ = 'Lamps'; window.__drop.S.view = 'search'; window.__drop.render()`);
    const first = await waitFor(() => js(`(() => { const R = window.__drop.S.srch; return R && R.answered > 0 && document.querySelectorAll('#sr-results .pc:not(.skel)').length > 0 ? { answered: R.answered, total: R.total, done: R.done, n: document.querySelectorAll('#sr-results .pc:not(.skel)').length } : null; })()`), 15000, 'first search results');
    check(first.total >= 20, `the search asks many stores at once (${first.total})`);
    check(first.n > 0 && !first.done, `results show as stores answer, before every store has (${first.n} pieces after ${first.answered} of ${first.total} stores${first.done ? '' : ', still looking'})`);
    const done = await waitFor(() => js(`(() => { const R = window.__drop.S.srch; return R && R.done ? { stores: new Set(R.ranked.map(p => p.domain)).size, n: R.ranked.length, lamps: R.ranked.every(p => /lamp/i.test(p.title + ' ' + p.type)), cnt: document.getElementById('sr-count').textContent } : null; })()`), 30000, 'search done');
    check(done.n >= 4 && done.stores >= 2, `every answer is ranked into one list (${done.cnt})`);
    check(done.lamps, '"Lamps" finds lamps (plurals do not matter), and nothing that does not match');
    check(/from \d+ stores?/.test(done.cnt), `the header counts pieces and stores ("${done.cnt}")`);
    check(await js(`document.querySelectorAll('#sr-filters [data-sf^="store:"]').length >= 2 && !!document.querySelector('#sr-filters [data-sf="sale"]') && !!document.querySelector('#sr-filters [data-sf="stock"]')`), 'store, on sale and in stock filters show');
    const st = await js(`(() => { const b = document.querySelector('#sr-filters [data-sf^="store:"]'); const d = b.dataset.sf.slice(6); b.click(); return d; })()`); await wait(200);
    check(await js(`(() => { const ds = [...document.querySelectorAll('#sr-results .pc:not(.skel) .pc-store')].map(b => b.dataset.sopen); return ds.length > 0 && ds.every(d => d === ${JSON.stringify(st)}); })()`), 'a store chip narrows the results to that store');
    await js(`document.querySelector('#sr-filters [data-sf="clear"]').click()`); await wait(200);
    await js(`document.querySelector('[data-srsort="low"]').click()`); await wait(200);
    const prices = await js(`window.__drop.S.srch && (() => { const R = window.__drop.S.srch; return [...document.querySelectorAll('#sr-results .pc:not(.skel) [data-pp]')].map(b => R.ranked.find(p => p.key === b.dataset.pp)).filter(Boolean).map(p => p.price); })()`);
    check(prices.length >= 3 && prices.every((p, i) => i === 0 || p >= prices[i - 1] - 0.001), `Price, low sorts cheapest first (${prices.slice(0, 5).join(', ')})`);
    await js(`window.__drop.S.srch = null; window.__drop.S.searchQ = 'zzqx nothing'; window.__drop.render()`);
    await waitFor(() => js(`window.__drop.S.srch && window.__drop.S.srch.done`), 30000, 'empty search');
    check(await js(`/No pieces for/.test(document.getElementById('sr-results').textContent)`), 'a search with no results says so and suggests other searches');
  });
  // 1.7.3 Switch from Shop: the button, the bar in the browser, reading a (fake) signed-in shop.app and a store account,
  // and bringing the orders, followed stores and saved items over without duplicates
  await T('switch from shop', async () => {
    process.env.DROP_SHOPAPP_BASE = base + '/shopapp';
    await js(`window.__drop.go('settings')`); await wait(300);
    check(await js(`!!document.querySelector('[data-switch="shop"] .shop-mark') && !!document.querySelector('[data-switch="store"] img[src$="shopify-bag.svg"]')`), 'Settings has Switch from Shop, with the Shop and Shopify marks');
    const o = await js(`window.drop.switchOpen('shop').then(r => { window.__drop.S.switching = { kind: 'shop' }; window.__drop.go('shop'); window.__drop.render(); return r; })`);
    check(/\/shopapp\/account$/.test(o.url), 'it opens shop.app in Drop\'s own browser, where the person signs in');
    check(await waitFor(() => js(`!!document.querySelector('.sw-bar [data-switch-read]')`), 3000, 'switch bar'), 'the browser shows Bring them over');
    await wait(800);
    const r = await js(`window.drop.switchRead()`);
    check(r.orders.length === 3 && r.stores.length === 4 && r.saved.length === 2, `it reads the person's own pages (${r.orders.length} orders, ${r.stores.length} stores, ${r.saved.length} saved items)`);
    check(r.parcels === 2 && r.known >= 2, `tracking numbers and stores Drop knows are found (${r.parcels} parcels, ${r.known} stores in the directory)`);
    const n0 = ctx.ordersDoc.get().length;
    const a = await js(`window.drop.switchApply({ orders: true, stores: true, saved: true })`);
    const ords = ctx.ordersDoc.get();
    check(a.orders === 3 && ords.length === n0 + 3, `the orders come over (${a.orders})`);
    const ups = ords.find(x => x.number === '1Z12345E0205271688');
    check(!!ups && ups.carrier === 'ups' && ups.orderNo === '#4821' && ups.host === 'allbirds.com', 'an order with a tracking number becomes a tracked parcel with its carrier');
    const favs = await js(`window.drop.favorites()`);
    check(a.stores >= 2 && favs.includes('allbirds.com'), `followed stores Drop knows are followed in Drop (${a.stores})`);
    check(a.saved === 2 && ctx.savedDoc.get().some(x => /mens-tree-dashers/.test(x.url)), 'saved items come over and their prices are watched');
    const again = await js(`window.drop.switchApply({ orders: true, stores: true, saved: true })`);
    check(again.orders === 0 && again.stores === 0 && again.saved === 0 && ctx.ordersDoc.get().length === n0 + 3, 'bringing them over twice adds nothing twice');
    // a plain Shopify store's customer account
    await js(`window.drop.switchOpen('store', ${JSON.stringify(base)})`); await wait(1200);
    const r2 = await js(`window.drop.switchRead()`);
    check(r2.orders.length === 2 && r2.parcels === 1, `a Shopify store account: its order history and the tracking on each order (${r2.orders.length} orders, ${r2.parcels} parcel)`);
    const a2 = await js(`window.drop.switchApply({ orders: true })`);
    // (Drop may already have found the order page by itself while reading it, so count what is there, not what was added)
    const ol = ctx.ordersDoc.get();
    check(ol.some(x => x.orderNo === '#4821' && x.host === '127.0.0.1') && ol.some(x => x.number === 'JJD000390007827429' && x.carrier === 'dhl') && a2.orders >= 1, `the store's orders come over, the DHL parcel tracked (${a2.orders} new)`);
    await js(`window.__drop.S.switching = null; window.__drop.go('home')`);
  });
  await T('views', async () => {
    for (const v of ['home', 'search', 'settings', 'stores', 'orders', 'saved', 'shop', 'home']) { await js(`window.__drop.go('${v}')`); await wait(250); }
    await js(`window.__drop.S.searchQ = 'linen throw'; window.__drop.S.view = 'search'; window.__drop.render()`);
    // 1.9.2 (the owner: "just a normal search bar"): the search screen shows products only, no store cards or store search pages
    await waitFor(() => js(`!!document.getElementById('sr-results')`), 4000, 'search results');
    check(await js(`document.querySelectorAll('.scard, .srx-web, [data-open-all]').length === 0`), 'Search shows products only, no store cards or store search pages');
    await js(`void window.__drop.intro('whatsnew'); 1`); await wait(400);
    check(await js(`document.querySelectorAll('.in-card').length >= 3`), "What's new shows this version's items");
    await js(`document.querySelector('[data-intro-done]').click()`); await wait(700);
  });
  await T('console', async () => { check(errors.length === 0, `no console errors in the UI${errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''}`); });
  srv.close();
  U.log(failed ? 'SELFTEST FAILED' : 'SELFTEST PASS');
  setTimeout(() => app.exit(failed ? 1 : 0), 300);
}

module.exports = { run, server };
