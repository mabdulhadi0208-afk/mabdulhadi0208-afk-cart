'use strict';
// Unit tests: carriers and tracking numbers, product and price reading from sample HTML, order detection,
// the store directory, price-drop logic and the order timeline. Plain Node, no Electron: node scripts/unit-test.js
const fs = require('fs');
const path = require('path');
const C = require('../src/carriers');
const X = require('../src/extract');
const P = require('../src/prices');
const O = require('../src/orders');
const ST = require('../src/stores');

let pass = 0, fail = 0;
function ok(cond, msg) { if (cond) { pass++; console.log('PASS ' + msg); } else { fail++; console.log('FAIL ' + msg); } }
function eq(a, b, msg) { ok(JSON.stringify(a) === JSON.stringify(b), `${msg} (got ${JSON.stringify(a)})`); }
const fx = (n) => fs.readFileSync(path.join(__dirname, '..', 'src', 'selftest', n), 'utf8');
const T = (name, fn) => { try { fn(); } catch (e) { fail++; console.log(`FAIL [${name}] threw ${e.stack}`); } };

T('carriers', () => {
  const cases = [
    ['1Z999AA10123456784', 'ups'], ['1z 999 aa1 0123 4567 84', 'ups'], ['9400111899223197428490', 'usps'], ['9205590164917312751089', 'usps'],
    ['TBA123456789012', 'amazon'], ['RR123456789GB', 'royalmail'], ['LX123456789DE', 'deutschepost'], ['EE123456789CN', 'chinapost'], ['CP123456789JP', 'japanpost'],
    ['RA123456789AU', 'auspost'], ['RR123456789CA', 'canadapost'], ['RR123456789IN', 'indiapost'], ['RR123456789FR', 'laposte'], ['RR123456789NL', 'postnl'],
    ['JJD000390007899999999', 'dhl'], ['H00A0A0000000000', 'evri'], ['C1112345678901234', 'ontrac'], ['1LS7300000000000', 'lasership'], ['01234567890123', 'dpd'],
    ['123456789012', 'fedex'], ['1234567890', 'dhl'], ['YT2000000000000000', 'yunexpress'], ['SF1234567890123', 'sfexpress'],
  ];
  for (const [n, c] of cases) eq(C.detect(n), c, `detect ${n} -> ${c}`);
  for (const c of ['ups', 'fedex', 'usps', 'dhl', 'royalmail', 'canadapost', 'auspost', 'postnl', 'dpd', 'gls', 'evri', 'hermesde', 'laposte', 'japanpost', 'chinapost', 'ems', 'amazon', 'ontrac', 'lasership', 'purolator', 'indiapost']) ok(!!C.CARRIERS[c], `carrier known: ${C.carrierName(c)}`);
  ok(Object.keys(C.CARRIERS).length >= 400, `${Object.keys(C.CARRIERS).length} carriers`);
  eq(C.trackURL({ number: '1Z999AA10123456784', carrier: 'ups' }), 'https://www.ups.com/track?tracknum=1Z999AA10123456784', 'UPS tracking page');
  ok(/duckduckgo\.com/.test(C.trackURL({ number: 'RR123456789IN', carrier: 'indiapost' })), 'a carrier without a known page goes to its own site via a search');
});

T('tracking numbers and links', () => {
  eq(C.parse('1Z999AA10123456784'), { number: '1Z999AA10123456784', carrier: 'ups', link: '' }, 'parse a UPS number');
  eq(C.parse('  rr 123 456 789 gb '), { number: 'RR123456789GB', carrier: 'royalmail', link: '' }, 'parse a spaced, lower-case number');
  const L = [
    ['https://www.ups.com/track?loc=en_US&tracknum=1Z999AA10123456784', '1Z999AA10123456784', 'ups'],
    ['https://www.fedex.com/fedextrack/?trknbr=123456789012', '123456789012', 'fedex'],
    ['https://tools.usps.com/go/TrackConfirmAction?tLabels=9400111899223197428490', '9400111899223197428490', 'usps'],
    ['https://jouw.postnl.nl/track-and-trace/3SABCD1234567', '3SABCD1234567', 'postnl'],
    ['https://www.evri.com/track/parcel/H00A0A0000000000', 'H00A0A0000000000', 'evri'],
    ['https://shop.example.com/apps/tracking?tracking_number=1Z999AA10123456784', '1Z999AA10123456784', 'ups'],
  ];
  for (const [u, n, c] of L) { const f = C.parse(u); ok(f && f.number === n && f.carrier === c && f.link === u, `link ${new URL(u).hostname} -> ${c} ${n}${f ? '' : ' (null)'}`); }
  eq(C.parse('hello world'), null, 'plain words are not a tracking number');
  eq(C.parse('12345'), null, 'a short number is not a tracking number');
  eq(C.parse('https://www.example.com/about-us'), null, 'an ordinary link is not a tracking link');
  ok(!C.looksLikeTracking('2026-11-27'), 'a date is not a tracking number');
});

T('status from carrier pages', () => {
  eq(C.statusOf('Your package\nDelivered\nFriday, Nov 21 at 2:14 PM, front door'), { status: 'delivered', text: 'Delivered' }, 'delivered');
  eq(C.statusOf('Out for Delivery\nYour package is on the truck'), { status: 'out', text: 'Out for delivery' }, 'out for delivery');
  eq(C.statusOf('In Transit: departed facility in Louisville, KY'), { status: 'transit', text: 'On the way' }, 'in transit');
  eq(C.statusOf('Label Created. We have your shipment information.'), { status: 'placed', text: 'Order placed' }, 'label created');
  ok((C.statusOf('Estimated delivery: Friday') || {}).status !== 'delivered', '"estimated delivery" is not delivered');
  eq(C.etaOf('Estimated delivery: Friday, November 28'), 'Friday, November 28', 'delivery date');
  eq(C.etaOf('Arriving tomorrow by 9pm'), 'Tomorrow', 'arriving tomorrow');
  eq(C.schemaStatus('http://schema.org/OrderInTransit'), { status: 'transit', text: 'On the way' }, 'schema.org in transit');
  eq(C.schemaStatus('https://schema.org/OrderDelivered').status, 'delivered', 'schema.org delivered');
});

T('prices', () => {
  const cases = [['129.00', 129], ['1,299.99', 1299.99], ['1.299,99', 1299.99], ['1 299,99 kr', 1299.99], ['$19', 19], ['19,99 €', 19.99], ['1,299', 1299], [49.5, 49.5], ['', null], ['Free', null], ['¥12,800', 12800]];
  for (const [v, n] of cases) eq(X.parsePrice(v), n, `price ${JSON.stringify(v)} -> ${n}`);
  eq(X.currencyOf('£24.00'), 'GBP', 'currency from a symbol'); eq(X.currencyOf('EUR'), 'EUR', 'currency code');
  eq(X.availabilityOf('https://schema.org/InStock'), 'in', 'in stock'); eq(X.availabilityOf('http://schema.org/OutOfStock'), 'out', 'out of stock');
  eq(X.availabilityOf('PreOrder'), 'pre', 'pre-order'); eq(X.availabilityOf({ '@id': 'https://schema.org/SoldOut' }), 'out', 'sold out as an object');
});

T('product pages', () => {
  const store = fx('store.html').replace(/__PRICE__/g, '129.00').replace(/__AVAIL__/g, 'InStock');
  const p = X.product(X.fromHTML(store, 'https://fernhill.example/store.html'));
  ok(p && p.name === 'Aurora Linen Throw' && p.price === 129 && p.currency === 'USD' && p.availability === 'in' && p.brand === 'Fernhill' && p.source === 'jsonld', 'JSON-LD Product in @graph');
  eq(p && p.image, 'https://fernhill.example/img/throw.svg', 'relative image made absolute');
  eq(p && p.url, 'https://fernhill.example/store.html', 'canonical URL');
  const agg = `<script type="application/ld+json">[{"@type":"Product","name":"Trail Runner 4","offers":{"@type":"AggregateOffer","lowPrice":"89.95","highPrice":"120","priceCurrency":"EUR","offerCount":3}}]</script>`;
  const a = X.product(X.fromHTML(agg, 'https://shoes.example/p/1'));
  ok(a && a.price === 89.95 && a.currency === 'EUR', 'AggregateOffer low price');
  const multi = `<script type="application/ld+json">{"@context":"https://schema.org","@type":"Product","name":"Desk Lamp","offers":[{"@type":"Offer","price":"59.00","priceCurrency":"GBP","availability":"OutOfStock"},{"@type":"Offer","price":"64.00","priceCurrency":"GBP","availability":"InStock"}]}</script>`;
  const m = X.product(X.fromHTML(multi, 'https://lamps.example/'));
  ok(m && m.price === 64 && m.availability === 'in', 'several offers: the one in stock wins');
  const spec = `<script type="application/ld+json">{"@type":"Product","name":"Kettle","offers":{"@type":"Offer","priceSpecification":{"@type":"UnitPriceSpecification","price":34.5,"priceCurrency":"CAD"}}}</script>`;
  ok((X.product(X.fromHTML(spec, 'https://k.example/')) || {}).price === 34.5, 'price inside priceSpecification');
  const group = `<script type="application/ld+json">{"@type":"ProductGroup","name":"Merino Crew","hasVariant":[{"@type":"Product","name":"Merino Crew S","offers":{"@type":"Offer","price":"75","priceCurrency":"USD","availability":"InStock"}}]}</script>`;
  const g = X.product(X.fromHTML(group, 'https://w.example/'));
  ok(g && g.name === 'Merino Crew' && g.price === 75, 'ProductGroup with variants');
  const broken = `<script type="application/ld+json">{"@type":"Product","name":"Mug
  Large","offers":{"price":"12.00","priceCurrency":"USD"}}</script>`;
  ok((X.product(X.fromHTML(broken, 'https://m.example/')) || {}).price === 12, 'JSON-LD with a raw newline inside a string');
  const micro = `<div itemscope itemtype="https://schema.org/Product"><h1 itemprop="name">Ceramic Planter</h1><img itemprop="image" src="/p.jpg"><div itemprop="offers" itemscope itemtype="https://schema.org/Offer"><meta itemprop="priceCurrency" content="AUD"><span itemprop="price" content="42.00">$42</span><link itemprop="availability" href="https://schema.org/InStock"></div></div>`;
  const mi = X.product(X.fromHTML(micro, 'https://plants.example/planter'));
  ok(mi && mi.name === 'Ceramic Planter' && mi.price === 42 && mi.currency === 'AUD' && mi.availability === 'in' && mi.image === 'https://plants.example/p.jpg' && mi.source === 'microdata', 'microdata Product');
  const og = `<meta property="og:type" content="product"><meta property="og:title" content="Wool Beanie"><meta property="product:price:amount" content="24.00"><meta property="product:price:currency" content="GBP"><meta property="og:image" content="https://cdn.example/b.jpg">`;
  const o = X.product(X.fromHTML(og, 'https://hats.example/beanie'));
  ok(o && o.name === 'Wool Beanie' && o.price === 24 && o.currency === 'GBP' && o.source === 'opengraph', 'OpenGraph product tags');
  eq(X.product(X.fromHTML('<html><head><title>About us</title></head><body>We love hats</body></html>', 'https://hats.example/about')), null, 'a page that is not a product');
  const ent = `<script type="application/ld+json">{"@type":"Product","name":"Salt &amp; Pepper Set","offers":{"price":"18","priceCurrency":"USD"}}</script>`;
  eq((X.product(X.fromHTML(ent, 'https://e.example/')) || {}).name, 'Salt & Pepper Set', 'HTML entities decoded');
});

T('orders', () => {
  const page = X.fromHTML(fx('order.html'), 'https://fernhill.example/checkout/thank-you');
  const o = X.order(page);
  ok(o && o.orderNo === 'FH-20418' && o.shop === 'Fernhill Home' && o.source === 'schema', 'schema.org Order');
  ok(o && o.parcels.length >= 1 && o.parcels[0].number === '1Z999AA10123456784' && o.parcels[0].carrier === 'ups', 'ParcelDelivery tracking number and carrier');
  ok(o && o.status.status === 'transit', 'order status from the page');
  ok(o && /Dec/.test(o.eta), `expected arrival (${o && o.eta})`);
  ok(o && o.items[0] && o.items[0].name === 'Aurora Linen Throw', 'ordered items');
  const text = X.fromHTML(`<html><head><meta property="og:site_name" content="Northwind Outdoor"></head><body><h1>Thanks for your order!</h1><p>Order number: NW-778812</p><p>Your tracking number is 9400111899223197428490. Estimated delivery: Friday, December 5</p></body></html>`, 'https://northwind.example/order-confirmation');
  const t = X.order(text);
  ok(t && t.orderNo === 'NW-778812' && t.shop === 'Northwind Outdoor' && t.source === 'text', 'text-only confirmation page');
  ok(t && t.parcels[0] && t.parcels[0].number === '9400111899223197428490' && t.parcels[0].carrier === 'usps', 'tracking number in the text');
  eq(t && t.eta, 'Friday, December 5', 'delivery date in the text');
  const shopify = X.fromHTML(`<body><h2>Thank you, Sam!</h2><p>Order #1042 confirmed</p><a href="https://www.fedex.com/fedextrack/?trknbr=771234567890">Track your order</a></body>`, 'https://store.example/checkouts/cn/abc/thank-you');
  const s = X.order(shopify);
  ok(s && s.parcels[0] && s.parcels[0].number === '771234567890' && s.parcels[0].carrier === 'fedex', 'tracking link on a thank-you page');
  eq(X.order(X.fromHTML('<body><h1>Order history</h1><p>Sign in to see your orders.</p></body>', 'https://x.example/help')), null, 'a page about orders is not an order');
  eq(X.order(X.fromHTML('<body>Our order of service: number one is you.</body>', 'https://x.example/')), null, 'the word order alone is not an order');
  const tr = X.tracking(X.fromHTML(`<p>Shipped with Royal Mail, tracking: RR123456789GB</p><a href="https://www.ups.com/track?tracknum=1Z999AA10123456784">UPS</a>`, 'https://x.example/'));
  ok(tr.some(f => f.number === 'RR123456789GB' && f.carrier === 'royalmail') && tr.some(f => f.number === '1Z999AA10123456784' && f.link), 'tracking numbers and links on any page');
});

T('order list and timeline', () => {
  let list = [];
  let r = O.add(list, { number: '1Z999AA10123456784', source: 'manual' }, 1000); list = r.list;
  ok(r.added && r.entry.carrier === 'ups' && r.entry.status === 'placed' && r.entry.events.length === 1, 'add a parcel');
  r = O.add(list, { number: '1z999aa10123456784', name: 'Lamp', source: 'manual' }, 2000); list = r.list;
  ok(!r.added && list.length === 1 && list[0].name === 'Lamp', 'the same number merges (and a name you give wins)');
  r = O.add(list, { orderNo: 'A-1', host: 'shop.example', url: 'https://shop.example/o/1', source: 'auto' }, 3000); list = r.list;
  ok(r.added && list.length === 2 && !r.entry.number, 'an order without tracking yet');
  r = O.add(list, { orderNo: 'A-1', host: 'shop.example', number: 'RR123456789GB', source: 'auto' }, 4000); list = r.list;
  ok(!r.added && list.length === 2 && list.find(o => o.orderNo === 'A-1').number === 'RR123456789GB', 'the order picks up its tracking number later');
  let e = list.find(o => o.number === '1Z999AA10123456784');
  let s = O.setStatus(e, { status: 'transit', text: 'On the way' }, 'Estimated delivery: Monday, December 1', 5000);
  ok(s.changed && s.entry.status === 'transit' && s.entry.events.length === 2 && s.entry.eta === 'Monday, December 1', 'status moves forward, with a date');
  s = O.setStatus(s.entry, { status: 'placed', text: 'Label created' }, '', 6000);
  ok(!s.changed && s.entry.status === 'transit', 'a stale page never moves a parcel backwards');
  s = O.setStatus(s.entry, { status: 'delivered', text: 'Delivered' }, '', 7000);
  ok(s.changed && s.entry.delivered === 7000, 'delivered');
  list = list.map(o => (o.id === s.entry.id ? s.entry : o));
  eq(O.sorted(list)[0].number, 'RR123456789GB', 'active parcels sort before delivered ones');
  const aa = O.autoArchive(list, 7000 + 4 * 864e5);
  ok(aa.moved === 1 && aa.list.find(o => o.id === s.entry.id).archived, 'delivered parcels archive themselves after a few days');
  eq(O.view(s.entry).step, 3, 'timeline step for delivered');
  eq(O.due(list, 1e13).length, 1, 'only active parcels are checked');
});

T('price tracking', () => {
  const base = P.fromProduct({ name: 'Lamp', url: 'https://x.example/lamp', price: 100, currency: 'USD', availability: 'in' }, { t: 1000, store: 'X' });
  ok(base.first === 100 && base.history.length === 1, 'new saved item');
  let r = P.apply(base, { price: 100, currency: 'USD', availability: 'in' }, 2000);
  ok(!r.events.length && r.item.history.length === 1, 'same price: nothing to say, no new point');
  r = P.apply(r.item, { price: 79.99, currency: 'USD', availability: 'in' }, 3000);
  ok(r.events.length === 1 && r.events[0].kind === 'drop' && r.events[0].pct === 20 && r.item.low === 79.99, 'a 20% drop');
  r = P.apply(r.item, { price: 79.5, currency: 'USD', availability: 'in' }, 4000, { minPct: 1 });
  ok(!r.events.length && r.item.price === 79.5, 'a drop smaller than the minimum is recorded, not announced');
  r = P.apply(r.item, { price: 90, currency: 'USD', availability: 'in' }, 5000);
  ok(!r.events.length && r.item.high === 100, 'a rise is not a drop');
  r = P.apply(r.item, { price: 50, currency: 'EUR', availability: 'in' }, 6000);
  ok(!r.events.some(e => e.kind === 'drop'), 'a different currency is never called a drop');
  r = P.apply({ ...r.item, currency: 'USD', availability: 'out' }, { price: 90, currency: 'USD', availability: 'in' }, 7000);
  ok(r.events.some(e => e.kind === 'back'), 'back in stock');
  r = P.apply(r.item, null, 8000);
  ok(!r.events.length && r.item.lastError && r.item.price === 90, 'an unreadable page keeps the last price');
  const tr = P.trend({ ...r.item, first: 100, price: 75 });
  ok(tr.dir === 'down' && tr.pct === 25, 'trend since saving');
  eq(P.due([{ url: 'u', checked: 0 }, { url: 'u', checked: 1e13 }], 1e13 + 1000, 3600e3).length, 1, 'only items due are checked');
  const sp = P.spark([{ t: 0, p: 10 }, { t: 10, p: 5 }], 100, 20, 0);
  ok(sp.length === 2 && sp[0][1] === 0 && sp[1][1] === 20, 'sparkline points');
  let h = base; for (let i = 0; i < 400; i++) h = P.apply(h, { price: 100 + (i % 2), currency: 'USD', availability: 'in' }, 10000 + i).item;
  ok(h.history.length === P.HISTORY_MAX, 'history is capped');
});

T('store directory', () => {
  const S = ST.STORES;
  ok(S.length >= 1680, `${S.length} stores`);
  ok(S.every(s => typeof s.name === 'string' && s.name.length && !s.name.includes('|')), 'every line is well formed (name)');
  const hosts = S.map(s => ST.hostOf(s.domain).replace(/^www\./, '') + s.domain.slice(ST.hostOf(s.domain).length));
  eq(hosts.filter((h, i) => hosts.indexOf(h) !== i), [], 'no duplicate hosts');
  const sh = S.filter(s => s.shopify);
  ok(sh.length >= 300 && sh.every(s => s.shopify === true), `${sh.length} stores tagged as Shopify`);
  ok(S.filter(s => !s.shopify).every(s => !('shopify' in s)), 'stores without the flag have no shopify field');
  ok(S.every(s => Object.keys(s).every(k => ['name', 'domain', 'cat', 'countries', 'search', 'shopify'].includes(k))), 'no stray fields');
  const dom = new Map(); let dup = [];
  for (const s of S) { if (dom.has(s.domain)) dup.push(s.domain); dom.set(s.domain, s); }
  eq(dup, [], 'no duplicate domains');
  ok(S.every(s => ST.CAT_IDS.has(s.cat)), 'every category is valid');
  ok(S.every(s => s.countries.length && s.countries.every(c => ST.COUNTRIES[c])), 'every country code is known');
  ok(S.every(s => /^[a-z0-9.-]+\.[a-z]{2,}(\/[\w./-]*)?$/.test(s.domain)), 'every domain is well formed');
  ok(S.every(s => s.name && !/[^\x20-\x7e]/.test(s.name)), 'names are plain text (no emojis or odd symbols)');
  ok(S.every(s => !s.search || s.search.includes('{q}')), 'every search template has a {q}');
  for (const c of ST.CATEGORIES) ok(S.filter(s => s.cat === c[0]).length >= 8, `category ${c[1]} has stores`);
  const countries = new Set(S.flatMap(s => s.countries)); ok(countries.size >= 40, `${countries.size} countries covered`);
  eq(ST.searchURL(S.find(s => s.domain === 'amazon.com'), 'red shoes'), 'https://www.amazon.com/s?k=red%20shoes', "a store's own search page");
  eq(ST.searchURL(S.find(s => s.domain === 'aliexpress.com'), 'usb c'), 'https://www.aliexpress.com/w/wholesale-usb-c.html', 'a search template with dashes');
  ok(/google\.com\/search\?q=site%3Azara\.com%20coat/.test(ST.searchURL(S.find(s => s.domain === 'zara.com'), 'coat')), 'a site: web search otherwise');
  eq(ST.homeURL(S.find(s => s.domain === 'amazon.co.uk')), 'https://www.amazon.co.uk/', 'home page with www');
  eq(ST.homeURL(S.find(s => s.domain === 'shop.mango.com')), 'https://shop.mango.com/', 'home page of a subdomain');
  eq(ST.anyStoreURL('nike.com'), 'https://nike.com/', 'any store: a bare domain');
  eq(ST.anyStoreURL('https://www.zara.com/us/'), 'https://www.zara.com/us/', 'any store: a full URL');
  eq(ST.anyStoreURL('red shoes'), null, 'words are not a store');
  eq(ST.anyStoreURL('javascript:alert(1)'), null, 'only web addresses open');
  eq(ST.find('etsy')[0].domain, 'etsy.com', 'directory search');
  ok(ST.find('', { country: 'JP' }).every(s => s.countries.includes('JP') || s.countries.includes('WW')), 'country filter');
  eq((ST.findByHost('www.etsy.com') || {}).name, 'Etsy', 'store by host');
});

T('no emojis anywhere in the app', () => {
  const files = [];
  const walk = (d) => { for (const f of fs.readdirSync(d)) { const p = path.join(d, f); if (fs.statSync(p).isDirectory()) walk(p); else if (/\.(js|html|css|json|md)$/.test(f)) files.push(p); } };
  walk(path.join(__dirname, '..', 'src')); files.push(path.join(__dirname, '..', 'README.md'));
  const EMOJI = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{1F000}-\u{1F2FF}\u{2B50}\u{2B55}\u{FE0F}]/u;
  const bad = files.filter(f => fs.existsSync(f) && EMOJI.test(fs.readFileSync(f, 'utf8')));
  eq(bad.map(f => path.relative(path.join(__dirname, '..'), f)), [], 'no emoji characters in src or README');
});

T('every product gets a picture', () => {
  const ld = (o) => `<script type="application/ld+json">${JSON.stringify({ '@type': 'Product', name: 'Mug', offers: { price: '12', priceCurrency: 'USD' }, ...o })}</script>`;
  eq(X.product(X.fromHTML(`<html><head>${ld({})}<meta name="twitter:image" content="/t.jpg"></head></html>`, 'https://a.example/p')).image, 'https://a.example/t.jpg', 'no named picture: twitter:image');
  eq(X.product(X.fromHTML(`<html><head>${ld({})}<link rel="image_src" href="https://cdn.example/i.jpg"></head></html>`, 'https://a.example/p')).image, 'https://cdn.example/i.jpg', 'no named picture: image_src');
  eq(X.product(X.fromHTML(`<html><body>${ld({})}<img src="/logo.png" alt="Shop"><img src="/sprite.png" width="400" height="400"><img src="/p/mug-big.jpg" alt="Mug" width="600" height="600"></body></html>`, 'https://a.example/p')).image, 'https://a.example/p/mug-big.jpg', 'no named picture: the big product picture, not the logo or sprite');
  eq(X.product(X.fromHTML(`<html><head>${ld({ image: 'https://cdn.example/own.jpg' })}<meta property="og:image" content="https://cdn.example/og.jpg"></head></html>`, 'https://a.example/p')).image, 'https://cdn.example/own.jpg', 'the named picture still wins');
  const r = P.apply({ id: 'x', name: 'Mug', url: 'https://a.example/p', image: '', price: 12, currency: 'USD', history: [{ t: 1, p: 12, a: 'in' }] }, { name: 'Mug', price: 12, currency: 'USD', availability: 'in', image: 'https://cdn.example/new.jpg' }, 2);
  eq(r.item.image, 'https://cdn.example/new.jpg', 'a saved item without a picture picks one up on its next check');
});

T('every store has a logo inside Drop', () => {
  const dir = path.join(__dirname, '..', 'src', 'ui', 'logos');
  const have = new Set(fs.existsSync(dir) ? fs.readdirSync(dir).map(f => f.replace(/\.webp$/, '')) : []);
  const hosts = [...new Set(ST.STORES.map(s => s.domain.split('/')[0].replace(/^www\./, '')))];
  const missing = hosts.filter(h => !have.has(h));
  ok(missing.length === 0, `${hosts.length - missing.length} of ${hosts.length} stores have a logo${missing.length ? ' (missing: ' + missing.slice(0, 20).join(', ') + ')' : ''}`);
});

T("What's new is for this version", () => {
  const app = fs.readFileSync(path.join(__dirname, '..', 'src', 'ui', 'app.js'), 'utf8');
  const m = /const WHATS_NEW = \{ version: '([\d.]+)'/.exec(app);
  const v = require('../package.json').version.split('.').slice(0, 2).join('.');
  ok(m && m[1] === v, `WHATS_NEW is for this version (${m && m[1]} = ${v})`);
});

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
