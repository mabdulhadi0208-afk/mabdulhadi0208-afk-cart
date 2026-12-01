'use strict';
// Shopify stores, natively: their public JSON (products.json, products/<handle>.json, search/suggest.json, meta.json)
// turned into Drop products, plus a small client with a cache. Pure: the network and the cache are passed in, so the
// same file runs in the main process (net fetch + files on disk), in the web version (fetch + IndexedDB) and in the
// unit tests (recorded JSON, no network).
//   product: { key, host, base, handle, id, title, vendor, type, price, compare, currency, available, image, images,
//              options: [{ name, values }], variants: [{ id, title, price, compare, available, options, image }],
//              desc, url, store, domain, cat }
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.DropShopify = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const H = 3600e3;
  const TTL = { list: 6 * H, product: 1 * H, search: 2 * H, meta: 7 * 24 * H, dead: 12 * H, busy: 0.5 * H };

  // where a store lives: the same rule as stores.js homeURL (bare two-part domains get www.)
  function baseOf(domain) {
    const host = String(domain || '').split('/')[0].toLowerCase();
    const p = host.split('.'), bare = p.length === 2 || (p.length === 3 && /^(co|com|org|net|ne|or)$/.test(p[1]) && p[2].length === 2);
    return 'https://' + (bare ? 'www.' : '') + host;
  }
  const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return String(u || '').split('/')[0].replace(/^www\./, ''); } };
  const num = (v) => { if (v == null || v === '') return null; const n = typeof v === 'number' ? v : parseFloat(String(v).replace(/[^0-9.]/g, '')); return Number.isFinite(n) ? n : null; };

  // a smaller picture from Shopify's image CDN (it resizes on the fly): big feeds stay light
  function img(src, w = 480) {
    let s = String(src || ''); if (!s) return '';
    if (s.startsWith('//')) s = 'https:' + s;
    if (!/^https?:\/\//.test(s)) return '';
    if (!/cdn\.shopify\.com\/|\/cdn\/shop\//.test(s) || !w) return s;
    return s.replace(/([?&])width=\d+&?/, '$1').replace(/[?&]$/, '') + (s.includes('?') ? '&' : '?') + 'width=' + w;
  }

  // product descriptions are HTML: keep the words, lose everything else (never rendered as HTML)
  const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '-', mdash: '-', rsquo: "'", lsquo: "'", rdquo: '"', ldquo: '"', hellip: '...', bull: '-', middot: '-', trade: '', reg: '', copy: '' };
  function toPlain(html, max = 4000) {
    let s = String(html || '');
    s = s.replace(/<(script|style|iframe|noscript|svg|template)[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<\s*br\s*\/?>/gi, '\n').replace(/<\s*li[^>]*>/gi, '\n- ').replace(/<\/\s*(p|div|h[1-6]|li|ul|ol|tr|table|section)\s*>/gi, '\n')
      .replace(/<[^>]*>/g, ' ')
      .replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e) => {
        if (e[0] === '#') { const c = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return c > 31 && c < 0x2000 ? String.fromCharCode(c) : ' '; }
        const v = ENT[e.toLowerCase()]; return v == null ? ' ' : v;
      })
      // no emoji or pictographs from store copy (Drop shows plain words only)
      .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0F}\u{200D}]/gu, '')
      .replace(/[ \t ]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();
    if (s.length > max) s = s.slice(0, max).replace(/\s+\S*$/, '') + '...';
    return s;
  }
  const clean = (s, max = 160) => toPlain(s, max).replace(/\n+/g, ' ');

  const DEFAULT_TITLE = /^default( title)?$/i;
  function variantOf(v, imgById) {
    const opts = [v.option1, v.option2, v.option3].filter(x => x != null && x !== '');
    const price = num(v.price), cmp = num(v.compare_at_price);
    const im = v.featured_image ? v.featured_image.src : (v.image_id && imgById[v.image_id]) || '';
    return { id: v.id, title: DEFAULT_TITLE.test(v.title || '') ? '' : clean(v.title, 80), price, compare: cmp != null && price != null && cmp > price ? cmp : null, available: v.available !== false, options: opts.map(o => clean(o, 60)), image: im ? img(im, 960) : '' };
  }
  // one product from products.json or products/<handle>.json
  function parseProduct(p, ctx = {}) {
    if (!p || !p.handle || !p.title) return null;
    const base = ctx.base || baseOf(ctx.domain || '');
    const imgById = {}; for (const i of p.images || []) if (i && i.id) imgById[i.id] = i.src;
    const variants = (p.variants || []).slice(0, 100).map(v => variantOf(v, imgById)).filter(v => v.id);
    const avail = variants.filter(v => v.available && v.price != null);
    const pick = (avail.length ? avail : variants).reduce((a, v) => (a && a.price != null && a.price <= (v.price ?? Infinity) ? a : v), null);
    const images = (p.images || []).map(i => i && i.src).filter(Boolean).slice(0, 12).map(s => img(s, 960));
    const options = (p.options || []).filter(o => o && o.name && Array.isArray(o.values) && !(o.values.length === 1 && DEFAULT_TITLE.test(o.values[0])))
      .map(o => ({ name: clean(o.name, 40), values: o.values.slice(0, 60).map(x => clean(x, 60)) }));
    const host = hostOf(base);
    return {
      key: host + '/' + p.handle, host, base, handle: String(p.handle), id: p.id, domain: ctx.domain || host, store: ctx.store || '', cat: ctx.cat || '',
      title: clean(p.title, 160), vendor: clean(p.vendor || '', 60), type: clean(p.product_type || '', 60),
      tags: (Array.isArray(p.tags) ? p.tags : String(p.tags || '').split(',')).map(t => clean(String(t), 40)).filter(t => t && !/[:=>]/.test(t)).slice(0, 12),
      price: pick ? pick.price : null, compare: pick ? pick.compare : null, currency: ctx.currency || '', available: avail.length > 0,
      image: images[0] || '', images, options, variants: options.length ? variants : variants.slice(0, 1),
      desc: toPlain(p.body_html || '', ctx.descMax || 4000), url: base + '/products/' + p.handle,
    };
  }
  function parseProducts(json, ctx = {}) {
    const list = json && Array.isArray(json.products) ? json.products : null;
    if (!list) return null;
    return list.map(p => parseProduct(p, ctx)).filter(Boolean);
  }
  // search/suggest.json: lighter results (no variants: the product page loads those)
  function parseSuggest(json, ctx = {}) {
    const list = json && json.resources && json.resources.results && json.resources.results.products;
    if (!Array.isArray(list)) return null;
    const base = ctx.base || baseOf(ctx.domain || ''), host = hostOf(base);
    return list.filter(p => p && p.handle && p.title).map(p => {
      const price = num(p.price_min != null ? p.price_min : p.price), cmp = num(p.compare_at_price_max);
      const im = (p.featured_image && p.featured_image.url) || p.image || '';
      return { key: host + '/' + p.handle, host, base, handle: String(p.handle), id: p.id, domain: ctx.domain || host, store: ctx.store || '', cat: ctx.cat || '',
        title: clean(p.title, 160), vendor: clean(p.vendor || '', 60), type: clean(p.type || '', 60), price, compare: cmp && price != null && cmp > price ? cmp : null,
        currency: ctx.currency || '', available: p.available !== false, image: img(im, 960), images: im ? [img(im, 960)] : [], options: [], variants: [], desc: toPlain(p.body || '', 300), url: base + '/products/' + p.handle, partial: true };
    });
  }
  // Shopify's cart permalink: the store's own cart with this item in it, one step from checkout
  function cartURL(base, variantId, qty = 1) {
    const q = Math.max(1, Math.min(99, Math.round(Number(qty) || 1)));
    if (!/^\d+$/.test(String(variantId))) return base + '/cart';
    return base.replace(/\/$/, '') + '/cart/' + variantId + ':' + q;
  }
  // a Drop product (the shape prices.js and the Saved list use) for one variant of a Shopify product
  function toSaved(p, variantId) {
    const v = (p.variants || []).find(x => String(x.id) === String(variantId)) || null;
    const price = v && v.price != null ? v.price : p.price;
    const avail = v ? v.available : p.available;
    return {
      url: p.url + (v && p.variants.length > 1 ? '?variant=' + v.id : ''), name: p.title + (v && v.title ? ' - ' + v.title : ''),
      image: (v && v.image) || p.image || '', brand: p.vendor || '', price, currency: p.currency || '', availability: avail ? 'in' : 'out',
      store: p.store || '', host: p.host, shopify: { base: p.base, handle: p.handle, variant: v ? v.id : null },
    };
  }
  // a fresh reading for a saved Shopify item from products/<handle>.json (for prices.apply)
  function reading(p, variantId) {
    if (!p) return null;
    const s = toSaved(p, variantId);
    return { price: s.price, currency: s.currency, availability: s.availability, image: s.image };
  }

  // the feed mixes stores: a few products from each, round robin, no near-duplicates (the same style in five colours)
  const family = (t) => String(t || '').toLowerCase().split(/ [-|] |, | in /)[0].replace(/[^a-z0-9 ]/g, '').trim();
  function pickFrom(items, n) {
    const out = [], seen = new Set();
    for (const p of [...items.filter(x => x.available), ...items.filter(x => !x.available)]) { if (!p.image || !(p.price > 0)) continue; const f = family(p.title); if (seen.has(f)) continue; seen.add(f); out.push(p); if (out.length >= n) break; }
    return out;
  }
  function interleave(lists) {
    const out = []; const L = lists.map(l => [...l]);
    while (L.some(l => l.length)) for (const l of L) if (l.length) out.push(l.shift());
    return out;
  }
  // search without the store's search (the web version: suggest.json does not allow other sites): match words
  function localMatch(items, q) {
    // 1.7.1: accents and plurals do not matter ("Lamps" finds "lamp", "cafe" finds "Café")
    const fold = (x) => String(x || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const words = fold(q).split(/\s+/).map(w => w.replace(/[^a-z0-9]/g, '')).filter(w => w.length > 1).map(w => (w.length > 4 && /ies$/.test(w) ? w.slice(0, -3) + 'y' : w.length > 3 && /[^s]s$/.test(w) ? w.slice(0, -1) : w));
    if (!words.length) return [];
    const scored = [];
    for (const p of items) {
      const t = fold(p.title + ' ' + p.type + ' ' + p.vendor + ' ' + (p.tags || []).join(' '));
      let s = 0; for (const w of words) { if (!t.includes(w)) { s = -1; break; } s += fold(p.title).includes(w) ? 2 : 1; }
      if (s > 0) scored.push([s, p]);
    }
    return scored.sort((a, b) => b[0] - a[0]).map(x => x[1]);
  }


  // which stores the feed walks through: followed Shopify stores first, then the best known ones (shuffled each day so
  // the feed changes), then the rest; cat narrows it to one category
  function seeded(list, seed) {
    let h = 2166136261; for (const c of String(seed)) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
    const rnd = () => ((h = Math.imul(h ^ (h >>> 15), 2246822507) ^ Math.imul(h ^ (h >>> 13), 3266489909)) >>> 0) / 4294967296;
    const a = [...list]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a;
  }
  function feedOrder(stores, favs = [], { cat = '', day = '', top = 120 } = {}) {
    const sh = stores.filter(s => s.shopify && (!cat || s.cat === cat));
    const fav = favs.map(d => sh.find(s => s.domain === d)).filter(Boolean);
    const rest = sh.filter(s => !favs.includes(s.domain));
    return [...fav, ...seeded(rest.slice(0, top), day + cat), ...rest.slice(top)].map(s => s.domain);
  }
  // where Search everywhere looks natively: followed Shopify stores, then well-known ones
  function searchOrder(stores, favs = [], n = 12) {
    const sh = stores.filter(s => s.shopify);
    const fav = favs.filter(d => sh.some(s => s.domain === d));
    const by = {}; for (const s of sh) (by[s.cat] = by[s.cat] || []).push(s.domain); // a spread over the categories
    return [...new Set([...fav, ...interleave(Object.values(by))])].slice(0, Math.max(n, fav.length));
  }

  // ---------------------------------------------------------------- 1.10.2: the store's currency
  // meta.json's domain is the shop's primary domain; a store asked at another host may be a Shopify Markets domain
  const bare = (h) => String(h || '').toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/^www\./, '');
  const marketDomain = (primary, domain) => !!primary && bare(primary) !== bare(hostOf(baseOf(domain)));
  // the money_format's symbol, when meta.json names no currency ("{{amount}} Ft" -> HUF); a bare $ or kr says too little
  const FORMAT_CUR = [[/Ft\b/, 'HUF'], [/€|&euro;/, 'EUR'], [/£|&pound;/, 'GBP'], [/zł/, 'PLN'], [/Kč/, 'CZK'], [/₹|Rs\.?/, 'INR'], [/¥|円/, 'JPY'], [/₩/, 'KRW'], [/₺/, 'TRY'], [/R\$/, 'BRL'], [/A\$|AU\$/, 'AUD'], [/C\$|CA\$/, 'CAD'], [/NZ\$/, 'NZD'], [/CHF/, 'CHF'], [/lei\b/, 'RON'], [/₱/, 'PHP'], [/₫/, 'VND'], [/R\s?\{\{/, 'ZAR']];
  // a country domain's currency, only for a Markets domain (never for the shop's own primary domain)
  const TLD_CUR = { sk: 'EUR', de: 'EUR', fr: 'EUR', it: 'EUR', es: 'EUR', nl: 'EUR', be: 'EUR', at: 'EUR', ie: 'EUR', fi: 'EUR', pt: 'EUR', gr: 'EUR', si: 'EUR', ee: 'EUR', lv: 'EUR', lt: 'EUR', lu: 'EUR', hr: 'EUR', mt: 'EUR', cy: 'EUR', eu: 'EUR', uk: 'GBP', hu: 'HUF', cz: 'CZK', pl: 'PLN', ro: 'RON', bg: 'BGN', se: 'SEK', dk: 'DKK', no: 'NOK', ch: 'CHF', ca: 'CAD', au: 'AUD', nz: 'NZD', jp: 'JPY', in: 'INR', sg: 'SGD', hk: 'HKD', ae: 'AED', za: 'ZAR', mx: 'MXN', br: 'BRL', kr: 'KRW', tr: 'TRY', il: 'ILS' };
  function curOfFormat(f) { f = String(f || '').replace(/<[^>]+>/g, ''); for (const [re, c] of FORMAT_CUR) if (re.test(f)) return c; return ''; }
  // prices that cannot be right in that currency: the store's median under $1 or over $50,000, or clothes and shoes
  // under $2 (HUF 166 is $0.45; EUR 166 is a real pair of slides)
  const CHEAP_IS_ODD = new Set(['fashion', 'shoes', 'sport', 'dept']);
  function plausible(list, ctx, toUSD) {
    const ps = list.map(p => Number(p.price)).filter(n => Number.isFinite(n) && n > 0).sort((a, b) => a - b);
    if (!ps.length) return true;
    const med = toUSD(ps[Math.floor(ps.length / 2)], ctx.currency);
    if (med == null || !Number.isFinite(med)) return true; // no rates: nothing to judge by
    if (med < 1 || med > 50000) return false;
    if (CHEAP_IS_ODD.has(ctx.cat) && med < 2) return false;
    return true;
  }

  // ---------------------------------------------------------------- the client
  // fetchJSON(url, ms) -> { status, json } (json null when the answer is not JSON); cache: { get(k) -> {t, v} | null, set(k, v) }
  // 1.10.2: probe: how the checkout currency is confirmed ('cart': /cart.json, the app; 'product': a product's own .json
  // with price_currency, the web, where /cart.json sends no CORS headers); toUSD(amount, cur): the sanity guard's rates
  function createClient({ fetchJSON, cache, now = () => Date.now(), storeOf = () => null, suggest = true, probe = 'cart', toUSD = null }) {
    const inflight = new Map();
    const memo = (k, fn) => { if (inflight.has(k)) return inflight.get(k); const p = Promise.resolve().then(fn).finally(() => inflight.delete(k)); inflight.set(k, p); return p; };
    const fresh = (e, ttl) => e && e.t != null && now() - e.t < ttl;
    async function cached(key, ttl, fn) {
      const e = await cache.get(key);
      if (fresh(e, ttl)) return e.v;
      return memo(key, async () => {
        const v = await fn();
        if (v !== undefined) await cache.set(key, v);
        else if (e) return e.v; // the network failed: an older copy is better than nothing
        return v;
      });
    }
    // a store that answers 401/403/404 (closed, password page, not Shopify any more) is left alone for a while; 429 briefly
    async function isDead(domain) { const e = await cache.get('dead:' + domain); return !!(e && now() - e.t < (e.v === 429 ? TTL.busy : TTL.dead)); }
    const markDead = (domain, status) => cache.set('dead:' + domain, status || 0);
    const ctxOf = async (domain) => { const s = storeOf(domain) || {}; return { domain, base: baseOf(domain), store: s.name || hostOf(domain), cat: s.cat || '', currency: await meta(domain).then(m => m.currency).catch(() => '') }; };
    // 1.10.2: the sanity guard: a list whose prices make no sense in dollars is re-checked, then shown without conversion
    async function guard(domain, list, ctx) {
      if (!list || !list.length || !toUSD || !ctx.currency || ctx.currency === 'XXX') return list;
      if (plausible(list, ctx, toUSD)) return list;
      const cur = await confirmCurrency(domain, list[0] && list[0].handle).catch(() => '');
      const fix = (c) => list.map(p => ({ ...p, currency: c }));
      if (cur && cur !== ctx.currency) { const l2 = fix(cur); if (plausible(l2, { ...ctx, currency: cur }, toUSD)) { await cache.set(METAK + domain, { ...((await cache.get(METAK + domain)) || {}).v, currency: cur, how: 'guard' }); return l2; } }
      return fix('XXX');
    }
    // keepAlive: a 404 on this path says nothing about the store (1.7.1: a store with search/suggest.json turned off)
    async function get(domain, path, ms = 9000, keepAlive = false) {
      if (await isDead(domain)) return null;
      let r;
      try { r = await fetchJSON(baseOf(domain) + path, ms); } catch { return undefined; }
      if (!r) return undefined;
      if (r.status === 200 && r.json) return r.json;
      if (keepAlive && r.status === 404) return null;
      if ([401, 402, 403, 404, 410, 423, 429].includes(r.status) || (r.status === 200 && !r.json)) await markDead(domain, r.status);
      return r.status >= 500 || r.status === 0 ? undefined : null;
    }
    // 1.10.2: the currency the store's products.json prices are in. meta.json says the shop's BASE currency, but a store
    // on a Shopify Markets domain (onsize.sk, a Hungarian shop selling in euros) prices its JSON in that market's
    // currency: Drop showed EUR 166 as HUF 166. So the cart's currency wins (the app asks /cart.json alongside meta.json,
    // in the same round trip); the web cannot read /cart.json (no CORS headers), so it reads one product's .json, whose
    // variants carry price_currency. Then meta.json, then the
    // money_format symbol. Cached per store for a week (a new key, so the wrong answers cached before 1.10.2 are gone).
    // A check of 54 real stores (1.10.2) found the same on a store's own domain: Shopify prices the JSON in the visitor's
    // local currency (napapijri.com: meta EUR, cart and products GBP; waterford.com: meta USD, prices EUR), so the web
    // always asks the product (in the same round trip as meta.json, plus one hop, once a week per store).
    const METAK = 'meta3:';
    async function confirmCurrency(domain, handle) {
      if (probe === 'cart') { const r = await fetchJSON(baseOf(domain) + '/cart.json', 6000).catch(() => null); const c = r && r.status === 200 && r.json && r.json.currency; if (/^[A-Z]{3}$/.test(c || '')) return c; }
      if (!handle) { const r = await fetchJSON(baseOf(domain) + '/products.json?limit=1', 6000).catch(() => null); handle = r && r.json && r.json.products && r.json.products[0] && r.json.products[0].handle; }
      if (!handle) return '';
      const r = await fetchJSON(baseOf(domain) + '/products/' + encodeURIComponent(handle) + '.json', 6000).catch(() => null);
      const v = r && r.json && r.json.product && (r.json.product.variants || [])[0];
      return v && /^[A-Z]{3}$/.test(v.price_currency || '') ? v.price_currency : '';
    }
    function meta(domain) {
      return cached(METAK + domain, TTL.meta, async () => {
        if (await isDead(domain)) return { currency: '' };
        // asked alongside meta.json: the app's cart, or (web) one product's own price_currency
        const cart = probe === 'cart' ? fetchJSON(baseOf(domain) + '/cart.json', 6000).catch(() => null) : null;
        const own = probe === 'cart' ? null : confirmCurrency(domain).catch(() => '');
        let r; try { r = await fetchJSON(baseOf(domain) + '/meta.json', 6000); } catch { return undefined; }
        const j = r && r.status === 200 && r.json;
        if (!j) return r && r.status ? { currency: '' } : undefined;
        const m = { currency: /^[A-Z]{3}$/.test(j.currency || '') ? j.currency : '', name: clean(j.name || '', 60), how: 'meta', count: j.published_products_count > 0 ? j.published_products_count | 0 : 0 };
        if (cart) { const c = await cart; const cc = c && c.status === 200 && c.json && c.json.currency; if (/^[A-Z]{3}$/.test(cc || '')) return { ...m, currency: cc, how: 'cart' }; }
        else { const c = await own; if (c) return { ...m, currency: c, how: 'product' }; }
        // a Markets domain whose product could not be read: its country domain's currency (onsize.sk: EUR)
        if (marketDomain(j.domain, domain)) { const t = TLD_CUR[bare(hostOf(baseOf(domain))).split('.').pop()]; if (t && t !== m.currency) return { ...m, currency: t, how: 'tld' }; }
        if (!m.currency) { const h = curOfFormat(j.money_format); if (h) return { ...m, currency: h, how: 'format' }; }
        return m;
      });
    }
    async function products(domain, page = 1, limit = 30) {
      const v = await cached(`p3:${domain}:${page}:${limit}`, TTL.list, async () => {
        // the products and the store's currency are asked for at the same time (one round trip, not two)
        const [j, ctx] = await Promise.all([get(domain, `/products.json?limit=${limit}&page=${page}`), ctxOf(domain)]);
        if (!j) return j === null ? null : undefined;
        const list = parseProducts(j, { ...ctx, descMax: 280 });
        return list ? (await guard(domain, list, ctx)).map(slim) : null;
      });
      return v || null;
    }
    async function product(domain, handle) {
      if (!/^[\w.%-]+$/.test(String(handle))) return null;
      return (await cached(`one3:${domain}:${handle}`, TTL.product, async () => {
        const [j, ctx] = await Promise.all([get(domain, `/products/${encodeURIComponent(handle)}.json`), ctxOf(domain)]);
        if (!j) return j === null ? null : undefined;
        const v = j.product && j.product.variants && j.product.variants[0];
        if (v && /^[A-Z]{3}$/.test(v.price_currency || '') && v.price_currency !== ctx.currency) ctx.currency = v.price_currency; // 1.10.2: the product says which currency it is priced in
        const one = parseProduct(j.product, ctx);
        return one ? (await guard(domain, [one], ctx))[0] : one;
      })) || null;
    }
    // 1.9.2: a brand's collection (/collections/<brand>/products.json: most multi-brand stores keep one per brand, and
    // it answers any site, so the web can search a store's Nike shoes, not just its newest 250 products)
    async function collection(domain, handle, limit = 250) {
      if (!/^[a-z0-9-]{2,60}$/.test(String(handle))) return null;
      const v = await cached(`c3:${domain}:${handle}:${limit}`, TTL.list, async () => {
        const [j, ctx] = await Promise.all([get(domain, `/collections/${handle}/products.json?limit=${limit}`, 9000, true), ctxOf(domain)]);
        if (!j) return j === null ? null : undefined;
        const list = parseProducts(j, { ...ctx, descMax: 280 });
        return list ? (await guard(domain, list, ctx)).map(slim) : null;
      });
      return v || null;
    }
    // 1.10.3: a store's best sellers (the search page shows them under a store that matches the query): Shopify's own
    // best-selling order of its whole catalogue (/collections/all/products.json?sort_by=best-selling, which answers any
    // site), else its newest products
    async function bestSellers(domain, limit = 12) {
      const v = await cached(`b3:${domain}:${limit}`, TTL.list, async () => {
        const [j, ctx] = await Promise.all([get(domain, `/collections/all/products.json?sort_by=best-selling&limit=${limit}`, 9000, true), ctxOf(domain)]);
        if (!j) return j === null ? null : undefined;
        const list = parseProducts(j, { ...ctx, descMax: 200 });
        return list ? (await guard(domain, list, ctx)).map(slim) : null;
      });
      if (v && v.length) return v;
      return products(domain, 1, limit);
    }
    const handleOf = (b) => String(b || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    // o.brands: brand names in the query (their collections are searched too); o.match(items, q): how products are
    // matched without the store's own search (default localMatch: every word)
    // 1.10.4: the store's collection list (/collections.json, any site may read it). Big stores split a brand over many
    // collections (Pro:Direct: football-adidas-boots, running-adidas-shoes...) and keep no plain /collections/adidas
    async function collectionList(domain) {
      const v = await cached(`cl3:${domain}`, TTL.meta, async () => {
        const out = [];
        for (let page = 1; page <= 4; page++) {
          const j = await get(domain, `/collections.json?limit=250&page=${page}`, 9000, true);
          if (!j) { if (page === 1) return j === null ? null : undefined; break; }
          const c = Array.isArray(j.collections) ? j.collections : [];
          for (const x of c) if (x && /^[a-z0-9-]{2,80}$/.test(String(x.handle))) out.push([x.handle, Number(x.products_count) || 0]);
          if (c.length < 250) break;
        }
        return out;
      });
      return v || [];
    }
    // the collections whose handle holds every word of a term (a brand, or the query), biggest first; sale lists last
    // 1.10.5: one typo is forgiven in words of five letters or more ("addidas" finds football-adidas-boots)
    const near1 = (a, b) => {
      if (a === b) return true;
      if (a.length < 5 || b.length < 5 || /\d/.test(a + b) || Math.abs(a.length - b.length) > 1) return false;
      let i = 0, j = 0, d = 0;
      while (i < a.length && j < b.length) {
        if (a[i] === b[j]) { i++; j++; continue; }
        if (++d > 1) return false;
        if (a.length > b.length) i++; else if (b.length > a.length) j++;
        else if (a[i + 1] === b[j] && a[i] === b[j + 1]) { i += 2; j += 2; } else { i++; j++; }
      }
      return d + (a.length - i) + (b.length - j) <= 1;
    };
    const stemW = (w) => (w.length > 4 && /ies$/.test(w) ? w.slice(0, -3) + 'y' : w.length > 3 && /[^s]s$/.test(w) ? w.slice(0, -1) : w);
    function collectionsFor(list, term, n = 3) {
      const words = handleOf(term).split('-').filter(w => w.length > 1).map(stemW); if (!words.length) return [];
      const has = (h) => { const parts = h.split('-').map(stemW); return words.every(w => parts.some(x => near1(x, w))); };
      return list.filter(([h, c]) => c !== 0 && has(h))
        .sort((a, b) => (a[0] === words.join('-') ? -1 : 0) - (b[0] === words.join('-') ? -1 : 0) || (/-sale$/.test(a[0]) - /-sale$/.test(b[0])) || b[1] - a[1])
        .slice(0, n).map(x => x[0]);
    }
    // o.within: words of what the person is looking at in the store (1.10.5: a kind like "Goalkeeper Gloves"), so the
    // collections for "adidas" in Gloves are the adidas goalkeeper gloves first
    async function listSearch(domain, q, o = {}) {
      const terms = [...(o.brands || []).slice(0, 2)]; if (!terms.some(b => handleOf(b) === handleOf(q))) terms.push(q);
      if (o.within) terms.unshift(q + ' ' + o.within);
      const all = await collectionList(domain).catch(() => []);
      const handles = new Set(); for (const t of terms) { if (t !== terms[0] || !o.within) handles.add(handleOf(t)); for (const h of collectionsFor(all, t, o.deep ? 4 : 3)) handles.add(h); }
      const lists = await Promise.all([...[...handles].slice(0, o.deep ? 8 : 6).map(h => collection(domain, h).catch(() => null)), products(domain, 1, 250).catch(() => null)]);
      const seen = new Set(), items = [];
      for (const p of lists.flat()) if (p && !seen.has(p.key)) { seen.add(p.key); items.push(p); }
      return (o.match || localMatch)(items, q).slice(0, o.max || 60);
    }
    async function storeSearch(domain, q, limit = 10, o = {}) {
      q = String(q || '').trim().slice(0, 80); if (!q) return [];
      // 1.10.5: o.deep (the search box on a store's own page): the store's whole catalogue, never only what was shown;
      // its own search (the app) and its collections and product list, together, up to 120 products
      if (o.deep) {
        const [a, b] = await Promise.all([suggest ? storeSearch(domain, q, limit, { ...o, deep: false }).catch(() => []) : [], listSearch(domain, q, { ...o, max: 120 }).catch(() => [])]);
        const seen = new Set(), out = [];
        for (const p of [...(a || []), ...(b || [])]) if (p && !seen.has(p.key)) { seen.add(p.key); out.push(p); }
        return out;
      }
      if (!suggest) return listSearch(domain, q, o);
      const r = await cached(`s3:${domain}:${q.toLowerCase()}:${limit}`, TTL.search, async () => {
        const j = await get(domain, `/search/suggest.json?q=${encodeURIComponent(q)}&resources[type]=product&resources[limit]=${limit}`, 7000, true);
        if (!j) return j === null ? null : undefined;
        const ctx = await ctxOf(domain), list = parseSuggest(j, ctx);
        return list && list.length ? guard(domain, list, ctx) : list;
      });
      // 1.7.1: a store without its search (suggest.json off) is searched in its product list instead
      if (r === null && !(await isDead(domain))) return listSearch(domain, q, o);
      return r || [];
    }
    // the feed: domains in order (followed stores first), a cursor into that list, a few products from each store
    async function feed({ domains, cursor = 0, want = 24, perStore = 4, limit = 16, batch = 8 }) {
      const lists = []; let i = cursor, tries = 0;
      while (i < domains.length && lists.flat().length < want && tries < 4) {
        const slice = domains.slice(i, i + batch); i += slice.length; tries++;
        const got = await Promise.all(slice.map(d => products(d, 1, limit).catch(() => null)));
        for (const g of got) if (g && g.length) lists.push(pickFrom(g, perStore));
      }
      return { items: interleave(lists), cursor: i, done: i >= domains.length };
    }
    async function search(q, domains, per = 6) {
      const got = await Promise.all(domains.map(d => storeSearch(d, q, per).catch(() => [])));
      return interleave(got.map(g => (g || []).filter(p => p.image).slice(0, per)));
    }
    return { meta, products, product, collection, collectionList, bestSellers, storeSearch, feed, search, isDead };
  }
  // list entries keep what a card and a first look need; the product page loads the rest
  const slim = (p) => ({ ...p, images: p.images.slice(0, 6), variants: p.variants.slice(0, 60) });

  return { TTL, baseOf, curOfFormat, marketDomain, plausible, img, toPlain, parseProduct, parseProducts, parseSuggest, cartURL, toSaved, reading, pickFrom, interleave, localMatch, family, feedOrder, searchOrder, seeded, createClient };
});
