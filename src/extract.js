'use strict';
// Reading a store page: is it a product (name, price, currency, image, availability), an order (number, items,
// tracking), or a page with tracking numbers on it?
// Two collectors feed the same readers:
//   COLLECT      runs inside the page (an isolated world, so the store's own scripts never see it) and gathers the raw bits
//   fromHTML()   does the same from plain HTML, for the background price checks and for the tests
// The readers (product, order, tracking) never touch a DOM, so they are tested in plain Node.
const C = require('./carriers');

const COLLECT = `(() => {
  const q = (s, r = document) => [...r.querySelectorAll(s)];
  const jsonld = q('script[type="application/ld+json"]').slice(0, 25).map(s => (s.textContent || '').slice(0, 300000));
  const meta = {};
  for (const m of q('meta[property],meta[name],meta[itemprop]')) {
    const k = (m.getAttribute('property') || m.getAttribute('name') || m.getAttribute('itemprop') || '').toLowerCase();
    if (k && !(k in meta)) meta[k] = (m.getAttribute('content') || '').slice(0, 2000);
  }
  const micro = {};
  const p = document.querySelector('[itemtype*="schema.org/Product" i]');
  if (p) for (const el of q('[itemprop]', p)) {
    const k = el.getAttribute('itemprop');
    if (!k || k in micro) continue;
    micro[k] = (el.getAttribute('content') || el.getAttribute('href') || el.getAttribute('src') || el.textContent || '').trim().slice(0, 2000);
  }
  const canon = document.querySelector('link[rel="canonical"]');
  const links = [...new Set(q('a[href]').map(a => a.href).filter(h => /^https?:/.test(h) && /\\d{6,}/.test(h)))].slice(0, 150);
  // picture candidates for pages that name no product image: image_src, then the biggest pictures on screen
  const isrc = document.querySelector('link[rel="image_src"]');
  const imgs = q('img').map(i => { const r = i.getBoundingClientRect(); return [r.width * r.height, i.currentSrc || i.src, r.width, r.height, i]; })
    .filter(x => x[2] >= 160 && x[3] >= 160 && /^https?:/.test(x[1]) && !/\\.svg(\\?|$)|sprite|logo|icon|avatar|banner/i.test(x[1] + ' ' + (x[4].alt || '') + ' ' + (x[4].className || '')))
    .sort((a, b) => b[0] - a[0]).slice(0, 3).map(x => x[1]);
  const images = [...(isrc && isrc.href ? [isrc.href] : []), ...imgs];
  return { url: location.href, title: document.title, canonical: canon ? canon.href : '', jsonld, meta, micro, links, images,
    text: (document.body && document.body.innerText || '').slice(0, 30000) };
})()`;

// ---------------------------------------------------------------- plain HTML -> the same raw bits
const ent = (s) => String(s || '').replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos|nbsp|#39);/gi, (m, e) => {
  const k = e.toLowerCase();
  if (k[0] === '#') { const n = k[1] === 'x' ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10); return Number.isFinite(n) ? String.fromCodePoint(n) : m; }
  return { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }[k] || m;
});
function attrs(tag) {
  const o = {};
  for (const m of tag.matchAll(/([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*("([^"]*)"|'([^']*)'|([^\s"'>]+))/g)) o[m[1].toLowerCase()] = ent(m[3] ?? m[4] ?? m[5] ?? '');
  return o;
}
function fromHTML(html, url = '') {
  html = String(html || '').slice(0, 3000000);
  const jsonld = [...html.matchAll(/<script[^>]*type\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi)].slice(0, 25).map(m => m[1]);
  const meta = {};
  for (const m of html.matchAll(/<meta\b[^>]*>/gi)) {
    const a = attrs(m[0]); const k = (a.property || a.name || a.itemprop || '').toLowerCase();
    if (k && !(k in meta)) meta[k] = a.content || '';
  }
  const micro = {};
  const pi = html.search(/itemtype\s*=\s*["'][^"']*schema\.org\/Product["']/i);
  if (pi >= 0) {
    for (const m of html.slice(pi).matchAll(/<([a-z0-9]+)\b([^>]*\bitemprop\s*=\s*["']([^"']+)["'][^>]*)>(?:([^<]*))?/gi)) {
      const k = m[3]; if (k in micro) continue;
      const a = attrs(m[2]);
      micro[k] = (a.content || a.href || a.src || ent(m[4] || '')).trim();
    }
  }
  const t = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  const canon = /<link[^>]*rel\s*=\s*["']canonical["'][^>]*>/i.exec(html);
  const links = [];
  for (const m of html.matchAll(/<a\b[^>]*href\s*=\s*["']([^"']+)["']/gi)) { let h = ent(m[1]); try { h = new URL(h, url || undefined).href; } catch { continue; } if (/^https?:/.test(h) && /\d{6,}/.test(h) && !links.includes(h)) links.push(h); if (links.length >= 150) break; }
  const body = html.replace(/<(script|style|noscript|template)[\s\S]*?<\/\1>/gi, ' ').replace(/<br\s*\/?>|<\/(p|div|li|h\d|tr|section|article|header|footer)>/gi, '\n').replace(/<[^>]+>/g, ' ');
  const text = ent(body).replace(/[ \t ]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim().slice(0, 30000);
  const images = [];
  const isrc = /<link[^>]*rel\s*=\s*["']image_src["'][^>]*>/i.exec(html);
  if (isrc && attrs(isrc[0]).href) images.push(attrs(isrc[0]).href);
  for (const m of html.matchAll(/<img\b[^>]*>/gi)) {
    if (images.length >= 3) break;
    const a = attrs(m[0]), src = a.src || a['data-src'] || '', w = Number(a.width) || 0, h = Number(a.height) || 0;
    if (!src || /^data:|\.svg(\?|$)|sprite|logo|icon|avatar|banner|pixel|spacer/i.test(src + ' ' + (a.alt || '') + ' ' + (a.class || ''))) continue;
    if ((w && w < 160) || (h && h < 160) || (!w && !a.alt)) continue;
    try { images.push(new URL(src, url || undefined).href); } catch {}
  }
  return { url, title: t ? ent(t[1]).trim() : '', canonical: canon ? attrs(canon[0]).href || '' : '', jsonld, meta, micro, links, images, text };
}

// ---------------------------------------------------------------- JSON-LD
function parseLD(s) {
  try { return JSON.parse(s); } catch {}
  try { return JSON.parse(String(s).replace(/[\u0000-\u001f]+/g, ' ')); } catch {} // raw newlines inside strings
  return null;
}
// every object in every JSON-LD block, flattened (@graph, arrays, nested values)
function nodes(raw) {
  const out = [], seen = new Set();
  const walk = (v, d) => {
    if (!v || typeof v !== 'object' || d > 8 || seen.has(v) || out.length > 400) return;
    seen.add(v);
    if (Array.isArray(v)) { for (const x of v) walk(x, d + 1); return; }
    out.push(v);
    for (const k of Object.keys(v)) if (k !== '@context') walk(v[k], d + 1);
  };
  for (const s of raw.jsonld || []) walk(parseLD(s), 0);
  return out;
}
const types = (n) => [].concat(n && n['@type'] || []).map(t => String(t).replace(/^https?:\/\/schema\.org\//i, '').toLowerCase());
const is = (n, t) => types(n).includes(t);
const str = (v) => {
  if (v == null) return '';
  if (Array.isArray(v)) return str(v[0]);
  if (typeof v === 'object') return str(v.name || v['@value'] || v.url || v['@id'] || '');
  return ent(String(v)).replace(/\s+/g, ' ').trim();
};
const imageOf = (v) => {
  if (!v) return '';
  if (Array.isArray(v)) return imageOf(v[0]);
  if (typeof v === 'object') return str(v.url || v.contentUrl || v['@id']);
  return String(v).trim();
};

// ---------------------------------------------------------------- prices
// "1,299.99" "1.299,99" "1 299,99 kr" "$19" "19.99 USD" 2499 -> a number (null when there is none)
function parsePrice(v) {
  if (typeof v === 'number') return Number.isFinite(v) && v >= 0 ? v : null;
  let s = String(v == null ? '' : v).replace(/[\s  ']/g, '');
  const m = s.match(/\d[\d.,]*/); if (!m) return null;
  s = m[0].replace(/[.,]$/, '');
  const lastDot = s.lastIndexOf('.'), lastComma = s.lastIndexOf(',');
  if (lastDot >= 0 && lastComma >= 0) {
    s = lastDot > lastComma ? s.replace(/,/g, '') : s.replace(/\./g, '').replace(',', '.');
  } else if (lastComma >= 0) {
    const parts = s.split(',');
    s = parts.length > 2 || parts[parts.length - 1].length === 3 ? parts.join('') : parts.join('.');
  } else if (lastDot >= 0 && s.split('.').length > 2) {
    s = s.replace(/\./g, '');
  }
  const n = parseFloat(s);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
}
const SYM = { '$': 'USD', 'US$': 'USD', 'C$': 'CAD', 'CA$': 'CAD', 'A$': 'AUD', 'AU$': 'AUD', 'NZ$': 'NZD', '£': 'GBP', '€': 'EUR', '¥': 'JPY', '₹': 'INR', '₩': 'KRW', 'R$': 'BRL', 'kr': 'SEK', 'zł': 'PLN', '₺': 'TRY', 'CHF': 'CHF', 'AED': 'AED', 'SAR': 'SAR', 'ر.س': 'SAR', 'د.إ': 'AED' };
function currencyOf(v, fallback = '') {
  const s = String(v || '').trim();
  if (/^[A-Z]{3}$/.test(s)) return s;
  const code = s.match(/\b([A-Z]{3})\b/); if (code) return code[1];
  for (const k of Object.keys(SYM).sort((a, b) => b.length - a.length)) if (s.includes(k)) return SYM[k];
  return fallback;
}
function availabilityOf(v) {
  const s = str(v).toLowerCase().replace(/^https?:\/\/schema\.org\//, '');
  if (!s) return 'unknown';
  if (/outofstock|soldout|discontinued|out of stock|sold out|unavailable/.test(s.replace(/\s+/g, ' ')) || /^(oos|false|0)$/.test(s)) return 'out';
  if (/preorder|presale|backorder/.test(s)) return 'pre';
  if (/instock|in stock|limitedavailability|onlineonly|instoreonly|available|^true$|^1$/.test(s)) return 'in';
  return 'unknown';
}

// ---------------------------------------------------------------- product
function offerOf(o) {
  if (!o) return null;
  if (Array.isArray(o)) { const all = o.map(offerOf).filter(Boolean); return all.find(x => x.price != null && x.availability === 'in') || all.find(x => x.price != null) || all[0] || null; }
  if (typeof o !== 'object') return null;
  if (o.offers && (is(o, 'aggregateoffer') || !('price' in o))) { const inner = offerOf(o.offers); if (inner && inner.price != null) return inner; }
  const spec = [].concat(o.priceSpecification || [])[0] || {};
  const price = parsePrice(o.price ?? spec.price ?? o.lowPrice ?? o.highPrice);
  return { price, currency: currencyOf(o.priceCurrency || spec.priceCurrency || ''), availability: availabilityOf(o.availability), url: str(o.url) };
}
function product(raw) {
  if (!raw) return null;
  const meta = raw.meta || {};
  let p = null;
  const all = nodes(raw);
  let prod = all.find(n => is(n, 'product') && n.name) || null;
  const group = all.find(n => is(n, 'productgroup') && n.name);
  if (!prod && group) prod = [].concat(group.hasVariant || []).find(v => v && v.offers) ? { ...group, ...[].concat(group.hasVariant).find(v => v && v.offers), name: group.name } : group;
  if (prod && group && prod !== group && [].concat(group.hasVariant || []).includes(prod)) prod = { ...prod, name: group.name, image: prod.image || group.image, brand: prod.brand || group.brand };
  if (prod) {
    const off = offerOf(prod.offers) || {};
    p = { name: str(prod.name), price: off.price ?? null, currency: off.currency || '', availability: off.availability || 'unknown', image: imageOf(prod.image), brand: str(prod.brand), sku: str(prod.sku || prod.mpn || prod.gtin13 || prod.gtin), source: 'jsonld' };
  }
  const mi = raw.micro || {};
  if ((!p || p.price == null) && mi.name) {
    const mp = { name: str(mi.name), price: parsePrice(mi.price || mi.lowPrice), currency: currencyOf(mi.priceCurrency || ''), availability: availabilityOf(mi.availability), image: imageOf(mi.image), brand: str(mi.brand), sku: str(mi.sku), source: 'microdata' };
    p = p ? { ...mp, ...Object.fromEntries(Object.entries(p).filter(([, v]) => v != null && v !== '' && v !== 'unknown')), price: p.price ?? mp.price, currency: p.currency || mp.currency } : mp;
  }
  const ogPrice = meta['product:price:amount'] || meta['og:price:amount'] || meta['product:sale_price:amount'] || meta['twitter:data1'] && /\d/.test(meta['twitter:data1']) && /price/i.test(meta['twitter:label1'] || '') && meta['twitter:data1'];
  const ogType = String(meta['og:type'] || '').toLowerCase();
  if (!p && (ogPrice || /product/.test(ogType))) {
    p = { name: str(meta['og:title'] || meta['twitter:title'] || raw.title), price: parsePrice(ogPrice), currency: currencyOf(meta['product:price:currency'] || meta['og:price:currency'] || '', currencyOf(ogPrice || '')), availability: availabilityOf(meta['product:availability'] || meta['og:availability'] || ''), image: meta['og:image'] || meta['twitter:image'] || '', brand: str(meta['product:brand'] || meta['og:brand'] || ''), sku: str(meta['product:retailer_item_id'] || ''), source: 'opengraph' };
  } else if (p) {
    if (p.price == null && ogPrice) { p.price = parsePrice(ogPrice); p.currency = p.currency || currencyOf(meta['product:price:currency'] || meta['og:price:currency'] || ''); }
    if (!p.image) p.image = meta['og:image'] || '';
    if (p.availability === 'unknown') p.availability = availabilityOf(meta['product:availability'] || meta['og:availability'] || '');
  }
  if (!p || !p.name) return null;
  p.name = p.name.slice(0, 160);
  // every product gets a picture: the one it names, else the page's share picture, else the biggest picture on the page
  if (!p.image) p.image = meta['og:image'] || meta['og:image:url'] || meta['og:image:secure_url'] || meta['twitter:image'] || meta['twitter:image:src'] || (raw.images || [])[0] || '';
  if (p.image) { try { p.image = new URL(p.image, raw.url || undefined).href; } catch { p.image = ''; } if (!/^https?:/.test(p.image)) p.image = ''; }
  p.url = raw.canonical && /^https?:/.test(raw.canonical) ? raw.canonical : raw.url || '';
  return p;
}

// ---------------------------------------------------------------- tracking numbers on any page
const STRONG = /\b(1Z[0-9A-Z]{16}|TB[ACM]\d{12}|[A-Z]{2}\d{9}[A-Z]{2}|9[1-5]\d{18,20}|JJD\d{10,}|H[0-9A-Z]{15})\b/g;
function tracking(raw) {
  const found = [], seen = new Set();
  const add = (f) => { if (f && f.number && !seen.has(f.number)) { seen.add(f.number); found.push(f); } };
  for (const h of raw.links || []) { const f = C.fromLink(h); if (f) add({ ...f, link: h }); }
  const text = String(raw.text || '');
  for (const m of text.matchAll(STRONG)) { const n = C.clean(m[1]); if (C.looksLikeTracking(n)) add({ number: n, carrier: C.detect(n), link: '' }); }
  for (const m of text.matchAll(/(?:tracking|track(?:ing)? (?:number|no\.?|#|id)|airway ?bill|awb|sendungsnummer|numéro de suivi|رقم التتبع|رقم الشحنة)[^\n\dA-Z]{0,30}([A-Z0-9][A-Z0-9 -]{8,30}[0-9])/gi)) {
    const n = C.clean(m[1]); if (n.length >= 9 && n.length <= 34 && /\d{6,}/.test(n)) add({ number: n, carrier: C.detect(n), link: '' });
  }
  return found.slice(0, 6);
}

// ---------------------------------------------------------------- orders
const ORDER_URL = /(order[-_ ]?(confirm\w*|complete\w*|success|received|details?|placed|status|summary|history)|thank[-_ ]?you|checkout\/(success|complete|thank\w*)|purchase\/(complete|success)|\/orders?\/[\w-]{4,}|order-?id=|orderid=|\/account\/orders)/i;
const ORDER_TEXT = /(thank(s| you) for (your )?(order|purchase|shopping)|your order (has been |is )?(placed|confirmed|received|on its way|shipped)|order (has been )?(placed|confirmed|shipped)|order (number|no\.?|#|id)\s*[:#]?\s*#?\s*[A-Z0-9-]*\d[A-Z0-9-]*|تم تأكيد طلبك|رقم الطلب|شكرا لطلبك)/i;
function orderNumberIn(text) {
  for (const m of String(text).matchAll(/(?:order|confirmation|طلب)\s*(?:number|no\.?|#|id|رقم)?\s*[:#]?\s*#?\s*([A-Z0-9][A-Z0-9-]{3,30})/gi)) if (/\d/.test(m[1])) return m[1];
  return '';
}
function order(raw) {
  if (!raw) return null;
  const all = nodes(raw);
  const host = (() => { try { return new URL(raw.url).hostname.replace(/^www\./, ''); } catch { return ''; } })();
  const meta = raw.meta || {};
  const storeName = str(meta['og:site_name'] || meta['application-name'] || '') || C.shopName(host);
  const o = all.find(n => is(n, 'order'));
  const deliveries = all.filter(n => is(n, 'parceldelivery'));
  if (o || deliveries.length) {
    const parcels = [];
    let eta = '', status = o ? C.schemaStatus(o.orderStatus) : null;
    for (const d of deliveries) {
      const link = /^https?:/.test(str(d.trackingUrl)) ? str(d.trackingUrl) : '';
      const fromL = link ? C.fromLink(link) : null;
      const number = C.clean(str(d.trackingNumber)) || (fromL ? fromL.number : '');
      const carrier = number ? (fromL && fromL.number === number ? fromL.carrier : guessCarrier(str(d.carrier || d.provider), number)) : '';
      if (number || link) parcels.push({ number, carrier, link });
      eta = eta || str(d.expectedArrivalUntil || d.expectedArrivalFrom);
      const ds = C.schemaStatus(d.deliveryStatus && (d.deliveryStatus.name || d.deliveryStatus['@type'] || d.deliveryStatus) || d.orderStatus);
      if (ds && (!status || C.stepIndex(ds.status) > C.stepIndex(status.status))) status = ds;
    }
    const items = [];
    for (const it of [].concat((o && o.orderedItem) || [])) {
      const inner = it && (it.orderedItem || it.item || it);
      const name = str(inner && inner.name); if (name) items.push({ name: name.slice(0, 120), image: imageOf(inner.image), qty: Number(it.orderQuantity) || 1 });
    }
    for (const t of tracking(raw)) if (!parcels.some(p => p.number === t.number)) parcels.push(t);
    const total = o ? (offerOf(o.acceptedOffer) || {}).price ?? parsePrice(o.price || (o.totalPaymentDue && o.totalPaymentDue.price)) : null;
    return { orderNo: str(o && (o.orderNumber || o.confirmationNumber)) || orderNumberIn(raw.text), shop: str(o && (o.merchant || o.seller)) || storeName, host, items: items.slice(0, 12), parcels: parcels.slice(0, 4), status: status || C.statusOf(raw.text) || { status: 'placed', text: 'Order placed' }, eta: eta ? niceDate(eta) : C.etaOf(raw.text), total: total ?? null, currency: o ? currencyOf(o.priceCurrency || (o.acceptedOffer && [].concat(o.acceptedOffer)[0] && [].concat(o.acceptedOffer)[0].priceCurrency) || '') : '', url: raw.url, source: 'schema' };
  }
  const text = String(raw.text || '');
  const urlHit = ORDER_URL.test(raw.url || '');
  const textHit = ORDER_TEXT.test(text);
  if (!textHit || (!urlHit && !/thank(s| you) for (your )?(order|purchase)/i.test(text))) return null;
  return { orderNo: orderNumberIn(text), shop: storeName, host, items: [], parcels: tracking(raw).slice(0, 4), status: C.statusOf(text) || { status: 'placed', text: 'Order placed' }, eta: C.etaOf(text), total: null, currency: '', url: raw.url, source: 'text' };
}
function guessCarrier(name, number) {
  const n = String(name || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  if (n) {
    for (const [id, cname] of C.LIST) { const c = cname.toLowerCase().replace(/[^a-z0-9]/g, ''); if (c === n || id === n || (n.length >= 3 && c.startsWith(n))) return id; }
    if (/hermes/.test(n)) return 'evri';
    if (/royalmail/.test(n)) return 'royalmail';
  }
  return C.detect(number);
}
// "2026-12-03T12:00:00-05:00" -> "Thu, Dec 3"
function niceDate(s) {
  const d = new Date(s);
  if (!Number.isFinite(d.getTime())) return String(s).slice(0, 40);
  return d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
}

module.exports = { COLLECT, fromHTML, product, order, tracking, parsePrice, currencyOf, availabilityOf, nodes, orderNumberIn };
