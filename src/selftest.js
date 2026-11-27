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
  const srv = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/img/throw.svg') { res.writeHead(200, { 'Content-Type': 'image/svg+xml' }); return res.end(fs.readFileSync(path.join(dir, 'throw.svg'))); }
    if (u.pathname === '/store.html' || u.pathname === '/order.html') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end(fs.readFileSync(path.join(dir, u.pathname.slice(1)), 'utf8').replace(/__PRICE__/g, st.price).replace(/__AVAIL__/g, st.avail));
    }
    res.writeHead(404); res.end('not found');
  });
  return new Promise(r => srv.listen(0, '127.0.0.1', () => r({ srv, st, base: `http://127.0.0.1:${srv.address().port}` })));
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
  await T('views', async () => {
    for (const v of ['home', 'search', 'settings', 'stores', 'orders', 'saved', 'shop']) { await js(`window.__drop.go('${v}')`); await wait(250); }
    await js(`window.__drop.S.searchQ = 'linen throw'; window.__drop.S.view = 'search'; window.__drop.render()`);
    const n = await waitFor(() => js(`document.querySelectorAll('.scard').length`), 4000, 'search cards');
    check(n >= 3, `Search everywhere lists the web and the stores (${n})`);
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
