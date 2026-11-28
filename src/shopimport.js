/* Switch from Shop (1.7.3, the owner). Brings a person's orders, followed stores and saved items over from Shop
   (shop.app, Shopify's shopping app) and from any Shopify store's customer account, the Drop way: the person signs in
   to shop.app (or the store) in Drop's own browser themselves, Drop reads their own pages there, and everything stays
   on this computer. Drop never sees or keeps a password. There is no public API, so this reads what the pages carry:
   the JSON a page embeds (__NEXT_DATA__, Apollo or Relay state, other application/json scripts), then the page itself
   (text, links, table rows) as a fallback. Pure (UMD): main runs it on what the isolated-world collector returns, and
   the unit tests run it on fixtures through pageFromHTML.

   A page: { url, kind: 'orders' | 'stores' | 'saved' | 'account' | 'order', scripts: [text], text, links: [{ href, text }], rows: [[cell]] }
   The result: { orders: [{ orderNo, shop, host, date, total, currency, url, items: [{ name, qty, image }], tracking: [{ number, carrier, url }] }],
                 stores: [{ name, domain }], saved: [{ title, url, image, price, currency, store, domain }] } */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.DropShopImport = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  // the pages Drop visits on shop.app, in order; the first that carries something wins for each kind
  const SHOP_PAGES = {
    orders: ['/account/orders', '/orders', '/purchases'],
    stores: ['/account/following', '/following', '/account/stores'],
    saved: ['/account/saved', '/saved', '/favorites', '/account/favorites'],
  };
  // what the isolated world runs on a page (no page script can see it): the embedded JSON scripts, the text, the links
  // and the table rows, all capped
  const COLLECT = `(() => {
    const cap = (s, n) => String(s || '').slice(0, n);
    const scripts = [...document.scripts].filter(s => /json/i.test(s.type) || /__NEXT_DATA__|__APOLLO|__RELAY|__INITIAL|__remixContext|window\\.__[A-Z_]+\\s*=/.test(s.textContent.slice(0, 400)) || s.id === '__NEXT_DATA__')
      .map(s => cap(s.textContent, 3000000)).slice(0, 40);
    const links = [...document.querySelectorAll('a[href]')].slice(0, 3000).map(a => ({ href: a.href, text: cap(a.innerText || a.textContent, 160).trim() }));
    const rows = [...document.querySelectorAll('tr')].slice(0, 500).map(r => [...r.children].map(c => cap(c.innerText || c.textContent, 200).trim()));
    return { url: location.href, title: document.title, scripts, text: cap(document.body ? document.body.innerText : '', 400000), links, rows };
  })()`;

  // ---------------------------------------------------------------- helpers
  const str = (v, n = 200) => (v == null ? '' : String(v)).replace(/\s+/g, ' ').trim().slice(0, n);
  const hostOf = (u) => { try { return new URL(/^https?:/i.test(u) ? u : 'https://' + u).hostname.replace(/^www\./, '').toLowerCase(); } catch { return ''; } };
  const isDomain = (s) => /^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(String(s || '')) && !/^\d+(\.\d+)+$/.test(String(s || ''));
  const num = (v) => { if (v == null || v === '') return null; if (typeof v === 'number') return isFinite(v) ? v : null; const n = parseFloat(String(v).replace(/[^\d.,-]/g, '').replace(/,(?=\d{3}\b)/g, '').replace(',', '.')); return isFinite(n) ? n : null; };
  const list = (v) => (Array.isArray(v) ? v : v && Array.isArray(v.edges) ? v.edges.map(e => e && (e.node || e)) : v && Array.isArray(v.nodes) ? v.nodes : null);
  const first = (o, keys) => { for (const k of keys) if (o && o[k] != null && o[k] !== '') return o[k]; return null; };
  const money = (v) => {
    if (v == null) return { amount: null, currency: '' };
    if (typeof v === 'number' || typeof v === 'string') return { amount: num(v), currency: (/[A-Z]{3}/.exec(String(v)) || [''])[0] };
    if (v.shopMoney) return money(v.shopMoney);
    if (v.presentmentMoney) return money(v.presentmentMoney);
    let amount = num(first(v, ['amount', 'value'])); if (amount == null && v.cents != null) amount = num(v.cents) / 100;
    return { amount, currency: str(first(v, ['currencyCode', 'currency', 'currency_code']), 3).toUpperCase() };
  };
  // pulls JSON out of a script: plain JSON, or `window.__X__ = {...};`
  function blobs(page) {
    const out = [];
    for (const s of (page && page.scripts) || []) {
      const t = String(s || '').trim(); if (!t) continue;
      try { out.push(JSON.parse(t)); continue; } catch {}
      const m = /=\s*(\{[\s\S]*\}|\[[\s\S]*\])\s*;?\s*$/.exec(t);
      if (m) try { out.push(JSON.parse(m[1])); } catch {}
    }
    return out;
  }
  // every object in a blob, with the path of keys that led to it (the path says what a list is: "following", "saved")
  function walk(o, fn, path = '', depth = 0, seen = { n: 0 }) {
    if (!o || typeof o !== 'object' || depth > 16 || ++seen.n > 300000) return;
    if (Array.isArray(o)) { for (const x of o) walk(x, fn, path, depth + 1, seen); return; }
    fn(o, path);
    for (const k of Object.keys(o)) { const v = o[k]; if (v && typeof v === 'object') walk(v, fn, path + '/' + k, depth + 1, seen); }
  }

  // ---------------------------------------------------------------- what an object is
  const ORDER_NO = /^#?[A-Z0-9][A-Z0-9-]{2,24}$/i;
  function storeOf(o) {
    const s = first(o, ['shop', 'store', 'merchant', 'seller', 'vendorShop']) || {};
    const name = str(typeof s === 'string' ? s : first(s, ['name', 'displayName', 'title']) || first(o, ['shopName', 'storeName', 'merchantName']), 80);
    let dom = '';
    for (const c of [s.primaryDomain && (s.primaryDomain.host || s.primaryDomain.url), s.domain, s.websiteUrl, s.url, s.storefrontUrl, s.myshopifyDomain, o.shopDomain, o.storeDomain, o.shopUrl, o.storeUrl]) { if (c && (isDomain(c) || /^https?:/.test(c))) { dom = hostOf(c); if (dom) break; } }
    return { name, host: dom };
  }
  function trackingIn(o, C) {
    const out = [], seen = new Set();
    walk(o, (x, p) => {
      const n = first(x, ['trackingNumber', 'tracking_number', 'trackingCode']) || (/track|fulfil|shipment|parcel/i.test(p) && first(x, ['number', 'code']));
      if (!n || typeof n !== 'string') return;
      const number = C && C.clean ? C.clean(n) : str(n, 40);
      if (!number || number.length < 6 || seen.has(number)) return;
      seen.add(number);
      const company = str(first(x, ['company', 'carrier', 'trackingCompany', 'tracking_company', 'carrierName']), 60);
      const url = str(first(x, ['url', 'trackingUrl', 'tracking_url']), 400);
      out.push({ number, carrierName: company, url: /^https?:\/\//.test(url) ? url : '' });
    });
    return out;
  }
  function itemsIn(o) {
    const L = list(first(o, ['lineItems', 'line_items', 'items', 'products', 'orderItems'])) || [];
    return L.filter(Boolean).slice(0, 30).map(i => {
      const v = i.variant || i.productVariant || {}, p = i.product || v.product || {};
      const im = first(i, ['image', 'imageUrl', 'image_url', 'featuredImage']) || v.image || p.featuredImage || p.image;
      return { name: str(first(i, ['title', 'name', 'productTitle', 'product_title']) || p.title || v.title, 120), qty: num(first(i, ['quantity', 'qty'])) || 1, image: str(im && typeof im === 'object' ? first(im, ['url', 'src', 'originalSrc', 'transformedSrc']) : im, 500) };
    }).filter(i => i.name);
  }
  function asOrder(o, path, C) {
    let no = first(o, ['orderNumber', 'order_number', 'orderName', 'confirmationNumber', 'orderNo']);
    const typed = /order/i.test(String(o.__typename || ''));
    if (no == null && (typed || /orders?$/i.test(path))) no = first(o, ['name', 'number']);
    if (no == null) return null;
    no = str(no, 30); if (!ORDER_NO.test(no.replace(/\s/g, ''))) return null;
    const items = itemsIn(o), total = money(first(o, ['totalPrice', 'totalPriceSet', 'total', 'total_price', 'currentTotalPrice', 'totalAmount', 'grandTotal']));
    if (!items.length && total.amount == null && !typed) return null;
    const st = storeOf(o);
    const date = str(first(o, ['processedAt', 'createdAt', 'created_at', 'orderDate', 'placedAt', 'date']), 40);
    const url = str(first(o, ['statusUrl', 'orderStatusUrl', 'status_url', 'url', 'orderUrl']), 500);
    return { orderNo: no.startsWith('#') ? no : (/^\d+$/.test(no) ? '#' + no : no), shop: st.name, host: st.host, date, total: total.amount, currency: total.currency, url: /^https?:\/\//.test(url) ? url : '', items, tracking: trackingIn(o, C) };
  }
  function asStore(o, path, kind) {
    if (!(kind === 'stores' || /follow|favou?rite.?(shop|store)|saved.?(shop|store)|my.?stores/i.test(path))) return null;
    if (first(o, ['orderNumber', 'lineItems', 'price', 'priceRange'])) return null;
    const name = str(first(o, ['name', 'displayName', 'title']), 80);
    let dom = '';
    for (const c of [o.primaryDomain && (o.primaryDomain.host || o.primaryDomain.url), o.domain, o.websiteUrl, o.storefrontUrl, o.url, o.myshopifyDomain]) { if (c && typeof c === 'string' && (isDomain(c) || /^https?:/.test(c))) { dom = hostOf(c); if (dom && !/shop\.app$/.test(dom)) break; dom = ''; } }
    return name && dom ? { name, domain: dom } : null;
  }
  function asSaved(o, path, kind) {
    if (!(kind === 'saved' || /saved|favou?rite|wish|liked|bookmark/i.test(path))) return null;
    if (first(o, ['orderNumber', 'lineItems'])) return null;
    const title = str(first(o, ['title', 'name', 'productTitle']), 160);
    let url = str(first(o, ['onlineStoreUrl', 'productUrl', 'url', 'link']), 600);
    const st = storeOf(o);
    if (!/^https?:\/\//.test(url) && o.handle && st.host) url = 'https://' + st.host + '/products/' + o.handle;
    if (!title || !/^https?:\/\//.test(url) || /shop\.app/.test(hostOf(url)) && !o.handle) return null;
    const pr = money(first(o, ['price', 'priceRange', 'minPrice', 'priceV2']) && (o.priceRange ? o.priceRange.minVariantPrice : first(o, ['price', 'minPrice', 'priceV2'])));
    const im = first(o, ['image', 'featuredImage', 'imageUrl']);
    return { title, url, image: str(im && typeof im === 'object' ? first(im, ['url', 'src', 'originalSrc']) : im, 500), price: pr.amount, currency: pr.currency, store: st.name, domain: st.host || hostOf(url) };
  }

  // ---------------------------------------------------------------- the page itself, when it carries no JSON
  function fromDOM(page, C) {
    const out = { orders: [], stores: [], saved: [] };
    const kind = page.kind || '';
    // a Shopify customer account: a table of orders (Order, Date, Payment, Fulfillment, Total)
    for (const r of page.rows || []) {
      if (!r || r.length < 3 || !/^#?[A-Z0-9-]*\d[A-Z0-9-]*$/i.test(r[0] || '') || r[0].replace('#', '').length < 3) continue;
      const total = money(r[r.length - 1]);
      const link = (page.links || []).find(l => l.text.replace(/\s/g, '') === r[0].replace(/\s/g, '') && /\/orders?\//.test(l.href));
      out.orders.push({ orderNo: r[0].startsWith('#') ? r[0] : '#' + r[0], shop: '', host: hostOf(page.url), date: str(r[1], 40), total: total.amount, currency: total.currency, url: link ? link.href : '', items: [], tracking: [] });
    }
    // order detail pages and order lists in plain text: "Order #1001", tracking numbers next to "Tracking"
    if (kind === 'order' || (kind === 'orders' && !out.orders.length)) {
      const text = String(page.text || '');
      const m = /order\s*(?:number|no\.?)?\s*[:#]?\s*(#?[A-Z0-9-]{3,24})/i.exec(text);
      const tracking = [];
      if (C && C.parse) for (const t of text.split(/[\s,;()]+/).filter(w => w.length >= 8 && /\d/.test(w)).slice(0, 4000)) { const f = C.parse(t); if (f && !tracking.some(x => x.number === f.number)) tracking.push({ number: f.number, carrierName: '', carrier: f.carrier, url: '' }); }
      if (m && kind === 'order') out.orders.push({ orderNo: m[1].startsWith('#') ? m[1] : '#' + m[1], shop: '', host: hostOf(page.url), date: '', total: null, currency: '', url: page.url, items: [], tracking: tracking.slice(0, 4) });
    }
    if (kind === 'stores') for (const l of page.links || []) { const h = hostOf(l.href); if (h && !/shop\.app$|shopify\.com$/.test(h) && l.text && l.text.length <= 60 && !out.stores.some(s => s.domain === h)) out.stores.push({ name: str(l.text, 60), domain: h }); }
    if (kind === 'saved') for (const l of page.links || []) { if (/\/products\/[\w-]+/.test(l.href) && l.text && !out.saved.some(s => s.url === l.href)) out.saved.push({ title: str(l.text.split('\n')[0].replace(/\s*([$€£¥]\s?[\d.,]+|[\d.,]+\s?(USD|EUR|GBP|CAD|AUD))\s*$/, ''), 160), url: l.href.split('?')[0], image: '', price: num((/[$€£¥]\s?[\d.,]+|[\d.,]+\s?(USD|EUR|GBP|CAD|AUD)/.exec(l.text) || [''])[0]), currency: '', store: '', domain: hostOf(l.href) }); }
    return out;
  }

  // ---------------------------------------------------------------- all pages together
  const orderKey = (o) => (o.host || o.shop || '').toLowerCase() + '|' + String(o.orderNo).replace(/^#/, '').toLowerCase();
  function extract(pages, C) {
    const R = { orders: [], stores: [], saved: [] };
    const addOrder = (o) => {
      const k = orderKey(o), was = R.orders.find(x => orderKey(x) === k || (!x.host && !o.host && x.orderNo === o.orderNo));
      if (!was) { R.orders.push(o); return; }
      // the same order from two pages: keep what each knows
      for (const f of ['shop', 'host', 'date', 'total', 'currency', 'url']) if (!was[f] && o[f]) was[f] = o[f];
      if (!was.items.length) was.items = o.items;
      for (const t of o.tracking) if (!was.tracking.some(x => x.number === t.number)) was.tracking.push(t);
    };
    for (const page of pages || []) {
      if (!page) continue;
      const kind = page.kind || '';
      const B = blobs(page);
      let got = 0;
      for (const b of B) walk(b, (o, path) => {
        const or = asOrder(o, path, C); if (or) { addOrder(or); got++; return; }
        const st = asStore(o, path, kind); if (st) { if (!R.stores.some(x => x.domain === st.domain)) R.stores.push(st); got++; return; }
        const sv = asSaved(o, path, kind); if (sv) { if (!R.saved.some(x => x.url === sv.url)) R.saved.push(sv); got++; }
      });
      if (!got || kind === 'order' || kind === 'account') { const d = fromDOM(page, C); d.orders.forEach(addOrder); for (const s of d.stores) if (!R.stores.some(x => x.domain === s.domain)) R.stores.push(s); for (const s of d.saved) if (!R.saved.some(x => x.url === s.url)) R.saved.push(s); }
    }
    // tracking numbers get their carrier from Drop's carriers (the name the page gave, else the number's shape)
    if (C) for (const o of R.orders) for (const t of o.tracking) { if (!t.carrier) { const f = C.parse && C.parse(t.number); t.carrier = (f && f.carrier) || (C.detect ? C.detect(t.number) : ''); } }
    return R;
  }
  const summary = (R) => ({ orders: R.orders.length, stores: R.stores.length, saved: R.saved.length, parcels: R.orders.reduce((n, o) => n + o.tracking.length, 0) });
  // the plain text of a page, as the unit tests and fixtures see it (the app reads the live page instead)
  function pageFromHTML(url, html, kind = '') {
    const h = String(html || '');
    const scripts = []; h.replace(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi, (_, a, body) => { if (/json/i.test(a) || /__NEXT_DATA__/.test(a) || /window\.__[A-Z_]+\s*=/.test(body.slice(0, 400))) scripts.push(body); return ''; });
    const strip = (s) => String(s).replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&nbsp;/g, ' ').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/[ \t]+/g, ' ');
    const links = []; h.replace(/<a\b[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi, (_, href, body) => { try { links.push({ href: new URL(href, url).href, text: strip(body).trim() }); } catch {} return ''; });
    const rows = []; h.replace(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi, (_, body) => { const cells = []; body.replace(/<t[hd]\b[^>]*>([\s\S]*?)<\/t[hd]>/gi, (__, c) => { cells.push(strip(c).trim()); return ''; }); rows.push(cells); return ''; });
    return { url, kind, scripts, text: strip(h), links, rows };
  }
  // which Drop directory store a domain is (shop.example.com and example.com both find example.com)
  function toDirectory(domain, stores) {
    const h = String(domain || '').replace(/^www\./, '').toLowerCase(); if (!h) return '';
    const parts = h.split('.');
    for (let i = 0; i < parts.length - 1; i++) { const d = parts.slice(i).join('.'); const s = stores.find(x => x.domain === d); if (s) return s.domain; }
    return '';
  }
  return { SHOP_PAGES, COLLECT, blobs, walk, extract, fromDOM, summary, pageFromHTML, toDirectory, hostOf };
});
