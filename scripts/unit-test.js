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
const SH = require('../src/shopify');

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
  ok(S.every(s => Object.keys(s).every(k => ['name', 'domain', 'cat', 'countries', 'search', 'shopify', 'mono'].includes(k))), 'no stray fields');
  const pm = ST.parseMore('Some Shop|someshop.example|fashion|US,CA\n# a note\nBad|bad.example|nope|US\n\nNo Countries|nocountries.example|home|');
  ok(pm.length === 2 && pm[0].shopify === true && pm[0].mono === true && pm[0].search === '/search?q={q}' && pm[0].countries.join() === 'US,CA' && pm[1].countries[0] === 'WW', 'stores-more.txt lines read as Shopify stores with a runtime monogram (bad categories skipped)');
  ok(typeof ST.load === 'function' && ST.load() === ST.load(), 'one loader for the whole directory (stores.load), asked once');
  ok(S.filter(s => s.mono).every(s => s.shopify && s.search === '/search?q={q}'), `${S.filter(s => s.mono).length} stores from stores-more.txt, all Shopify`);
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

T('currency', () => {
  const CU = require('../src/currency');
  const R = CU.parseRates({ amount: 1, base: 'USD', date: '2026-11-27', rates: { EUR: 0.9, GBP: 0.8, JPY: 150, BAD: -1, xx: 2 } }, 1000);
  eq([R.base, R.date, R.rates.USD, R.rates.EUR, 'BAD' in R.rates, 'xx' in R.rates], ['USD', '2026-11-27', 1, 0.9, false, false], 'rates parsed, junk dropped');
  eq(CU.parseRates({ error: 'nope' }), null, 'a non-answer is not rates');
  eq(CU.convert(100, 'USD', 'EUR', R), 90, 'USD to EUR');
  ok(Math.abs(CU.convert(90, 'EUR', 'GBP', R) - 80) < 1e-9, 'EUR to GBP through the base');
  eq(CU.convert(10, 'USD', 'USD', null), 10, 'same currency needs no rates');
  eq(CU.convert(10, 'USD', 'EUR', null), null, 'no rates: no conversion');
  eq(CU.convert(10, 'AED', 'EUR', R), null, 'unknown currency: no conversion');
  eq(CU.format(1500, 'JPY', { locale: 'en-US', whole: false }), '¥1,500', 'yen has no decimals');
  eq(CU.format(12, 'USD', { locale: 'en-US' }), '$12', 'whole store prices drop .00');
  eq(CU.format(12.5, 'EUR', { locale: 'en-US' }), '€12.50', 'two decimals for euros');
  const d = CU.display(100, 'USD', 'JPY', R, { locale: 'en-US' });
  eq([d.text, d.converted, d.original], ['¥15,000', true, '$100'], 'display converts and keeps the store price');
  eq(CU.display(100, 'USD', 'EUR', null, { locale: 'en-US' }), { text: '$100', converted: false, original: '$100' }, 'no rates ever fetched: the store price shows');
  eq(CU.display(100, 'USD', '', R, { locale: 'en-US' }).text, '$100', "store's own currency");
  eq([CU.defaultCurrency('en-GB'), CU.defaultCurrency('de-DE'), CU.defaultCurrency('ja_JP'), CU.defaultCurrency('en'), CU.defaultCurrency('xx-ZZ')], ['GBP', 'EUR', 'JPY', 'USD', 'USD'], 'locale to currency');
  eq([CU.resolve('auto', 'fr-FR'), CU.resolve('store', 'fr-FR'), CU.resolve('CHF', 'fr-FR'), CU.resolve('NOPE', 'en-GB')], ['EUR', '', 'CHF', 'GBP'], 'the choice resolves');
});
T('currency: every currency (1.6.1)', () => {
  const CU = require('../src/currency');
  const er = { result: 'success', base_code: 'USD', time_last_update_unix: 1795824151, rates: { USD: 1, AED: 3.6725, SAR: 3.75, KWD: 0.3071, JPY: 155.2, EUR: 0.92 } };
  const R = CU.parseRates(er, 1);
  eq([R.base, R.date, R.rates.AED, R.source], ['USD', '2026-11-28', 3.6725, 'er-api'], 'open.er-api.com answer read, date from its update time');
  eq(CU.parseRates({ result: 'error', 'error-type': 'quota' }), null, 'an er-api error is not rates');
  const mirror = CU.parseRates({ date: '2026-11-28', usd: { eur: 0.92, aed: 3.67, kwd: 0.307 } });
  eq([mirror.rates.EUR, mirror.rates.KWD, mirror.source], [0.92, 0.307, 'currency-api'], 'the currency-api mirror shape is read too');
  ok(Math.abs(CU.convert(100, 'AED', 'SAR', R) - 102.110) < 0.01, 'a store priced in dirhams converts to riyals');
  eq(CU.format(1.2345, 'KWD', { locale: 'en-US', whole: false }).replace(/\s/g, ' '), 'KWD 1.235', 'three decimals for the Kuwaiti dinar');
  eq(CU.format(1500.4, 'JPY', { locale: 'en-US', whole: false }), '¥1,500', 'no decimals for the yen');
  eq(CU.digits('BHD'), 3, 'Bahraini dinar has three decimals');
  const L = CU.pickerList('en-US', 'AED');
  ok(L.length >= 150 && CU.CODES.length >= 150, `the picker lists every currency (${L.length})`);
  eq(L.slice(0, 3).map(o => o.code), ['AED', 'USD', 'EUR'], "this computer's currency first, then the common ones");
  eq(new Set(L.map(o => o.code)).size, L.length, 'no currency twice');
  ok(L.every(o => o.name && o.name !== o.code), 'every currency has a name');
  eq(L.filter(o => CU.matches(o, '₹')).map(o => o.code), ['INR'], 'search by symbol');
  ok(L.filter(o => CU.matches(o, 'dirham')).some(o => o.code === 'AED'), 'search by name');
  eq(L.filter(o => CU.matches(o, 'kwd')).map(o => o.code), ['KWD'], 'search by code');
  eq([CU.defaultCurrency('ar-SA'), CU.defaultCurrency('es-AR'), CU.defaultCurrency('en-NG'), CU.defaultCurrency('fr-SN')], ['SAR', 'ARS', 'NGN', 'XOF'], 'every region has its currency');
  eq(CU.resolve('KWD', 'en-US'), 'KWD', 'an exotic choice is kept');
});
T('taste: Discover learns what you like (1.6.1)', () => {
  const TA = require('../src/taste');
  eq(TA.kindOf({ title: "Men's Wool Runner NZ Mid", type: 'Shoes' }).kind, 'running shoes', 'kind from the title');
  eq(TA.kindOf({ title: 'Vitamin C Serum 30ml' }).kind, 'serums', 'the head noun wins (a serum, not a vitamin)');
  eq(TA.kindOf({ title: 'Linen Table Lamp' }).kind, 'lamps', 'a table lamp is a lamp');
  eq(TA.kindOf({ title: 'The Weekender', type: 'Duffel Bags' }).kind, 'bags', 'kind from the product type');
  eq(TA.kindOf({ title: 'The Weekender', type: '', tags: ['backpack', 'allbirds::cfId => x'] }).kind, 'backpacks', 'kind from the tags, junk tags ignored');
  eq(TA.kindOf({ title: 'Mystery', type: '' }, 'home').kind, 'home', "else the store's category");
  ok(TA.related('sneakers').includes('boots') && TA.related('sneakers').includes('running shoes') && !TA.related('sneakers').includes('sneakers'), 'sneakers lead to boots and running shoes');
  ok(!TA.related('serums').includes('boots'), 'related kinds stay in their family');
  // scoring and weights
  const D = 864e5, now = 100 * D;
  let ev = [];
  const mk = (i, title, domain, cat) => ({ key: domain + '/' + i, title, domain, cat });
  ev = TA.note(ev, mk(1, 'Court Sneaker', 'a.com', 'shoes'), 'view', { now });
  ev = TA.note(ev, mk(1, 'Court Sneaker', 'a.com', 'shoes'), 'view', { now: now + 1000 });
  eq(ev.length, 1, 'a second look within the hour adds nothing');
  ev = TA.note(ev, mk(2, 'Canvas Sneaker', 'b.com', 'shoes'), 'save', { now });
  ev = TA.note(ev, mk(3, 'Desk Lamp', 'c.com', 'home'), 'view', { now });
  let P = TA.profile(ev, now);
  eq([P.kinds.sneakers, P.kinds.lamps], [4, 1], 'a view counts 1, a save 3');
  ev = TA.note(ev, mk(4, 'Desk Lamp', 'c.com', 'home'), 'buy', { now });
  eq(TA.profile(ev, now).kinds.lamps, 6, 'a Buy click counts 5');
  ok(Math.abs(TA.profile(ev, now + 14 * D).kinds.sneakers - 2) < 1e-9, 'weights halve in 14 days');
  ok(!TA.profile(ev, now + 400 * D).total, 'and fade away');
  let many = []; for (let i = 0; i < 500; i++) many = TA.note(many, mk(i, 'Tee', 'a.com', 'clothing'), 'view', { now: i * 4e6 });
  eq(many.length, TA.MAX, 'the history is capped');
  P = TA.profile(ev.slice(0, 3), now);
  ok(TA.score({ title: 'High Top Sneaker' }, P) > TA.score({ title: 'Chelsea Boot' }, P) && TA.score({ title: 'Chelsea Boot' }, P) > TA.score({ title: 'Face Serum' }, P), 'the same kind scores most, a related kind next, others least');
  eq(TA.topKind(P), 'sneakers', 'the top kind');
  eq(TA.topKind(TA.profile([], now)), '', 'nothing learned: no top kind');
  // the feed: leans in, stays varied
  const kinds = ['Sneaker', 'Lamp', 'Serum', 'Hoodie', 'Mug', 'Candle', 'Boot', 'Jacket', 'Watch', 'Tote Bag'];
  const items = []; for (let i = 0; i < 40; i++) items.push({ key: 'x' + i, title: 'Item ' + kinds[i % 10], domain: 's' + (i % 7) + '.com', image: 'i' });
  const P2 = TA.profile([0, 1, 2, 3, 4].map(i => ({ t: now, w: 1, key: 'seen' + i, k: 'sneakers', c: '', s: 's0.com', g: [] })).concat([{ t: now, w: 1, key: 'x0', k: 'sneakers', c: '', s: '', g: [] }]), now);
  const out = TA.personalise(items, P2);
  ok(out.length === 39 && !out.some(p => p.key === 'x0'), 'products already seen are not repeated');
  const before = TA.share(items.slice(0, 10), 'sneakers'), after = TA.share(out.slice(0, 10), 'sneakers');
  ok(after > before, `the top of the feed leans toward sneakers (${before} to ${after})`);
  const top10 = out.slice(0, 10).map(p => TA.kindOf(p).kind);
  ok(new Set(top10).size >= 4, `the top of the feed stays varied (${new Set(top10).size} kinds in 10)`);
  const wild = out.filter(p => !['sneakers', ...TA.related('sneakers')].includes(TA.kindOf(p).kind)).length / out.length;
  ok(wild >= 0.3, `about 30% or more is exploration (${Math.round(wild * 100)}%)`);
  const first20 = out.slice(0, 20); const ex = first20.filter((p, i) => Math.floor((i + 1) * 0.3) > Math.floor(i * 0.3)).filter(p => !['sneakers'].includes(TA.kindOf(p).kind)).length;
  eq(ex, 6, 'every exploration slot in the first 20 holds something else');
  eq(TA.personalise(items, TA.profile([], now)), items, 'nothing learned: the feed is unchanged');
  eq(TA.personalise(items, null), items, 'personalise off: the feed is unchanged');
  const doms = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j'];
  const ord = TA.orderStores(doms, TA.profile([{ t: now, w: 3, key: 'k', k: 'lamps', c: 'home', s: 'h', g: [] }], now), { catOf: (d) => ('hj'.includes(d) ? 'home' : 'x'), keep: 1 });
  ok(ord[0] === 'a' && ord.indexOf('h') < 3 && ord.indexOf('j') < 4 && ord.length === 10 && new Set(ord).size === 10, `followed stores stay first, then stores that sell it (${ord.join('')})`);
  // the shelf
  const pool = [
    { key: 'a/1', title: 'Court Sneaker', domain: 'a.com', image: 'i' }, { key: 'd/1', title: 'Retro Sneaker', domain: 'd.com', image: 'i' }, { key: 'e/1', title: 'Trail Sneaker', domain: 'e.com', image: 'i' },
    { key: 'd/2', title: 'Chelsea Boot', domain: 'd.com', image: 'i' }, { key: 'e/2', title: 'Running Shoe', domain: 'e.com', image: 'i' }, { key: 'e/3', title: 'Face Serum', domain: 'e.com', image: 'i' },
    { key: 'a.com/1', title: 'Court Sneaker', domain: 'a.com', image: 'i' },
  ];
  const sh = TA.shelf(pool, P, 'sneakers');
  ok(sh.length === 5 && !sh.some(p => p.key === 'a.com/1') && !sh.some(p => /Serum/.test(p.title)), 'the shelf: more of the kind and kinds like it, nothing seen, nothing unrelated');
  ok(sh.some(p => /Boot|Running/.test(p.title)) && new Set(sh.map(p => p.domain)).size >= 2, 'the shelf mixes related kinds and stores');
  eq(sh[0].domain === 'a.com', false, 'other stores come before the one it was seen in');
  const st = TA.shelfStores([{ domain: 'a.com', cat: 'shoes', shopify: true }, { domain: 'z.com', cat: 'shoes', shopify: true }, { domain: 'y.com', cat: 'beauty', shopify: true }], P, 'sneakers', { seed: 'x' });
  ok(st[0] === 'z.com' && !st.includes('y.com'), 'shelf stores: the kind\'s categories, unopened stores first');
  // the history keeps itself
  let disk = null; const t = TA.createTaste({ load: () => disk, save: (e) => { disk = e; }, now: () => now });
  t.note(mk(9, 'Sneaker', 'a.com', 'shoes'), 'view'); eq(disk.length, 1, 'kept on disk');
  eq(TA.createTaste({ load: () => disk }).events().length, 1, 'read back on the next start');
  t.clear(); eq([disk.length, t.profile().total], [0, 0], 'Clear what Drop learned empties it');
  eq(TA.createTaste({ load: () => { throw new Error('bad'); } }).events(), [], 'a broken file starts fresh');
});
T('export and import (1.7)', () => {
  const DA = require('../src/data');
  const cur = { saved: [{ id: 's1', url: 'https://a.example/1', name: 'Mug' }], orders: [{ id: 'o1', number: '1Z' }], favorites: ['allbirds.com'] };
  const file = DA.pack({ saved: [{ id: 's1', url: 'https://a.example/1', name: 'Mug, changed' }, { id: 's2', url: 'https://b.example/2', name: 'Lamp' }, { id: 'bad', url: 'javascript:alert(1)' }], orders: [{ id: 'o2' }, { id: 'o1' }], favorites: ['allbirds.com', 'kith.com', 'not a domain!'], settings: { currency: 'EUR' } });
  const m = DA.merge(cur, JSON.parse(JSON.stringify(file)));
  eq(m.added, { saved: 1, orders: 1, favorites: 1 }, 'adds only what is missing');
  eq(m.saved.find(s => s.id === 's1').name, 'Mug', 'what is already here is kept as it is');
  ok(!m.saved.some(s => s.id === 'bad') && !m.favorites.includes('not a domain!'), 'bad entries are skipped');
  eq(m.saved.length + m.orders.length + m.favorites.length, 6, 'nothing is removed');
  let threw = false; try { DA.merge(cur, { saved: [] }); } catch { threw = true; }
  ok(threw, 'a file that is not Drop data is refused');
  const CU = require('../src/currency');
  eq([CU.tag('en_US.UTF-8'), CU.tag('C'), CU.tag(''), CU.tag('de-DE')], ['en-US', 'en', 'en', 'de-DE'], 'system locales become usable tags (1.7 fix)');
  eq([CU.nameOf('CAD', 'en_US.UTF-8').toLowerCase(), CU.symbolOf('INR', 'en_US')], ['canadian dollar', '₹'], 'currency names and symbols on any system locale');
});
async function ratesTests() {
  const CU = require('../src/currency');
  let disk = null, calls = 0, t = 5 * 864e5, answer = { base: 'USD', date: '2026-11-27', rates: { EUR: 0.9, GBP: 0.8 } };
  const mk = (o = {}) => CU.createRates({ load: () => disk, save: (r) => { disk = r; }, fetchJSON: async () => { calls++; if (answer === 'fail') throw new Error('offline'); return answer; }, now: () => t, ...o });
  let r = mk(); eq(r.get(), null, 'nothing before the first fetch');
  await r.refresh(); eq([calls, disk && disk.rates.EUR, r.get().t], [1, 0.9, t], 'fetched and kept on disk with the time');
  await r.refresh(); eq(calls, 1, 'not fetched again the same day');
  r = mk(); eq(r.get() && r.get().rates.GBP, 0.8, 'a new start reads the kept rates');
  t += 2 * 864e5; answer = 'fail'; await r.refresh(); eq([calls, r.get().rates.EUR], [3, 0.9, ], 'offline: the last rates stay (both sources tried)');
  answer = { base: 'USD', date: '2026-11-29', rates: { EUR: 0.95, GBP: 0.8 } }; await r.refresh(); eq(r.get().rates.EUR, 0.95, 'the next day takes new rates');
  const off = mk({ offline: true }); const c0 = calls; await off.refresh(); eq(calls, c0, 'offline mode never fetches');
  // 1.6.1: the full list first, the ECB's as the fallback
  { let asked = []; const fb = CU.createRates({ load: () => null, save: () => {}, now: () => 1, fetchJSON: async (u) => { asked.push(u); if (u === CU.URL) throw new Error('down'); return { base: 'USD', date: '2026-11-28', rates: { EUR: 0.9, GBP: 0.8 } }; } });
    await fb.refresh(); eq([asked, fb.get() && fb.get().source], [[CU.URL, CU.FALLBACK], 'ecb'], 'er-api down: the ECB rates are the fallback');
    asked = []; const pr = CU.createRates({ load: () => null, save: () => {}, now: () => 1, fetchJSON: async (u) => { asked.push(u); return { result: 'success', base_code: 'USD', rates: { USD: 1, AED: 3.67, EUR: 0.9 } }; } });
    await pr.refresh(); eq([asked.length, pr.get().rates.AED], [1, 3.67], 'er-api up: one request, every currency'); }
  const fx = mk({ fixed: { base: 'USD', date: 'x', rates: { USD: 1, EUR: 2 } } }); await fx.refresh(); eq([calls, fx.get().rates.EUR], [c0, 2], 'fixed test rates never fetch');
}
// 1.10.2: the web's Download button keeps its label and icon (a comment once swallowed the line that sets them)
T('web: the Download button has its label', () => {
  const src = require('fs').readFileSync(require('path').join(__dirname, 'web', 'shim.js'), 'utf8');
  const line = src.split('\n').find(l => /btn\.innerHTML\s*=/.test(l)) || '';
  ok(line && !line.slice(0, line.indexOf('btn.innerHTML')).includes('//') && /Download/.test(line), 'web: shim.js sets the Download button\'s label, outside any comment');
  ok(/btn\.href = 'https:\/\/getlumen\.info\/#get-drop';\s*$/m.test(src), 'web: the Download link is https://getlumen.info/#get-drop');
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
  // 1.10: the big directory (stores-more.txt) has no files: its monograms are drawn at runtime (logoHTML), never fetched
  const hosts = [...new Set(ST.STORES.filter(s => !s.mono).map(s => s.domain.split('/')[0].replace(/^www\./, '')))];
  const missing = hosts.filter(h => !have.has(h));
  ok(ST.STORES.filter(s => s.mono).every(s => !have.has(s.domain.replace(/^www\./, ''))), 'stores with a runtime monogram ship no logo file');
  ok(missing.length === 0, `${hosts.length - missing.length} of ${hosts.length} stores have a logo${missing.length ? ' (missing: ' + missing.slice(0, 20).join(', ') + ')' : ''}`);
});

T("What's new is for this version", () => {
  const app = fs.readFileSync(path.join(__dirname, '..', 'src', 'ui', 'app.js'), 'utf8');
  const m = /const WHATS_NEW = \{ version: '([\d.]+)'/.exec(app);
  const v = require('../package.json').version.split('.').slice(0, 2).join('.');
  ok(m && m[1] === v, `WHATS_NEW is for this version (${m && m[1]} = ${v})`);
});

const fixJSON = (n) => JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'src', 'selftest', n), 'utf8'));
T('shopify: products.json', () => {
  const list = SH.parseProducts(fixJSON('shopify-products.json'), { domain: 'allbirds.com', store: 'Allbirds', cat: 'shoes', currency: 'USD' });
  eq(list.length, 2, 'two products read');
  const [a, b] = list;
  eq([a.title, a.price, a.compare, a.available, a.currency], ["Men's Wool Runner NZ Mid Waterproof - Natural Black (Natural Black Sole)", 112, 160, false, 'USD'], 'title, price, compare-at price, sold out, currency');
  eq([b.price, b.compare, b.available], [73.5, 105, true], 'an available product');
  eq(b.url, 'https://www.allbirds.com/products/womens-tree-breezer-warm-camel-dark', 'product URL on the store');
  eq(b.key, 'allbirds.com/womens-tree-breezer-warm-camel-dark', 'product key');
  eq(b.options.map(o => o.name), ['Size'], 'options');
  ok(b.variants.length === 4 && b.variants.every(v => /^\d+$/.test(String(v.id)) && v.price === 73.5), 'variants with ids and prices');
  ok(b.images.length === 3 && b.images.every(u => /^https:\/\/cdn\.shopify\.com\/.+[?&]width=960$/.test(u)), 'pictures, sized down by the CDN');
  ok(!/[<>]|alert/.test(b.desc), `description is plain text, scripts and tags gone (${JSON.stringify(b.desc)})`);
  ok(/Soft & light\./.test(b.desc) && /- Merino wool/.test(b.desc), 'entities decoded, list items kept as lines');
  eq(SH.parseProducts({ nope: 1 }), null, 'not a products answer');
  eq(SH.parseProducts({ products: [{ handle: 'x' }] }), [], 'a product without a title is skipped');
  const one = SH.parseProduct({ handle: 'tee', title: 'Tee', variants: [{ id: 5, title: 'Default Title', price: '20.00', available: true }], options: [{ name: 'Title', values: ['Default Title'] }], images: [] }, { domain: 'shop.example.com' });
  eq([one.options.length, one.variants.length, one.variants[0].title, one.base], [0, 1, '', 'https://shop.example.com'], 'a single default variant has no picker');
});
T('shopify: suggest, links, saving', () => {
  const s = SH.parseSuggest(fixJSON('shopify-suggest.json'), { domain: 'allbirds.com', store: 'Allbirds' });
  eq(s.length, 3, 'search results read');
  eq([s[1].price, s[1].compare, s[1].partial], [50, 100, true], 'search result price and compare-at price');
  eq(SH.parseSuggest({}), null, 'not a search answer');
  eq(SH.cartURL('https://www.allbirds.com', 41271011967056, 2), 'https://www.allbirds.com/cart/41271011967056:2', 'cart permalink');
  eq(SH.cartURL('https://x.com', 'abc'), 'https://x.com/cart', 'a bad variant id goes to the cart');
  eq(SH.cartURL('https://x.com', 7, 500), 'https://x.com/cart/7:99', 'quantity is capped');
  eq(SH.img('https://cdn.shopify.com/a.png?v=1&width=4000', 400), 'https://cdn.shopify.com/a.png?v=1&width=400', 'picture width replaced');
  eq(SH.img('//cdn.shopify.com/a.png', 200), 'https://cdn.shopify.com/a.png?width=200', 'protocol-relative picture');
  eq(SH.img('https://other.cdn/a.png', 200), 'https://other.cdn/a.png', 'other hosts are left alone');
  eq(SH.img('javascript:alert(1)'), '', 'only https pictures');
  const b = SH.parseProducts(fixJSON('shopify-products.json'), { domain: 'allbirds.com', store: 'Allbirds', currency: 'USD' })[1];
  const sv = SH.toSaved(b, b.variants[2].id);
  eq([sv.name, sv.price, sv.availability, sv.shopify.handle, sv.shopify.variant], ["Women's Tree Breezer - Warm Camel (Dark Anthracite Sole) - 6", 73.5, 'in', b.handle, b.variants[2].id], 'a variant saved as a Drop product');
  ok(/\?variant=\d+$/.test(sv.url), 'saved URL points at the variant');
  const item = P.fromProduct(sv, { store: 'Allbirds' });
  eq([item.price, item.currency, item.image ? 'img' : ''], [73.5, 'USD', 'img'], 'the price tracker takes it, picture included');
  const r = P.apply(item, SH.reading({ ...b, variants: b.variants.map(v => ({ ...v, price: 60 })) }, b.variants[2].id), Date.now() + 1000);
  ok(r.events.some(e => e.kind === 'drop' && e.to === 60), 'a cheaper products/<handle>.json reading is a price drop');
  eq(SH.toPlain('<p>A&nbsp;B</p><style>x{}</style><b>C</b> &#39;D&#39; \u{1F600}'), "A B\nC 'D'", 'plain text from HTML');
  const fam = SH.pickFrom([{ title: 'Runner - Red', image: 'i', price: 1 }, { title: 'Runner - Blue', image: 'i', price: 1 }, { title: 'Hat', image: 'i', price: 2 }, { title: 'No pic', image: '', price: 2 }], 5);
  eq(fam.map(x => x.title), ['Runner - Red', 'Hat'], 'the feed skips other colours of the same style and items without pictures');
  eq(SH.interleave([[1, 2, 3], [4], [5, 6]]), [1, 4, 5, 2, 6, 3], 'stores are mixed round robin');
  eq(SH.localMatch([{ title: 'Wool Runner', type: 'Shoes', vendor: 'A' }, { title: 'Tree Dasher', type: 'Shoes', vendor: 'A' }], 'runner shoes').map(p => p.title), ['Wool Runner'], 'search by words without the store search');
});
async function asyncTests() {
  const fixtures = { '/products.json': fixJSON('shopify-products.json'), '/meta.json': fixJSON('shopify-meta.json'), '/search/suggest.json': fixJSON('shopify-suggest.json') };
  let t = 1e12, calls = [], down = false;
  const status = { 'www.closed.com': 404, 'www.busy.com': 429, 'www.locked.com': 'html' };
  const fetchJSON = async (url) => {
    calls.push(url); if (down) throw new Error('offline');
    const u = new URL(url), st = status[u.hostname];
    if (st === 'html') return { status: 200, json: null };
    if (st) return { status: st, json: null };
    if (u.pathname.startsWith('/products/') && u.pathname.endsWith('.json')) return { status: 200, json: { product: fixtures['/products.json'].products[1] } };
    const j = fixtures[u.pathname]; return j ? { status: 200, json: JSON.parse(JSON.stringify(j)) } : { status: 404, json: null };
  };
  const mem = new Map();
  const cache = { get: async (k) => mem.get(k) || null, set: async (k, v) => { mem.set(k, { t, v }); } };
  const c = SH.createClient({ fetchJSON, cache, now: () => t, storeOf: (d) => ({ name: d.split('.')[0], cat: 'shoes' }) });
  const a = await c.products('allbirds.com', 1, 30);
  ok(a.length === 2 && a[0].currency === 'USD' && a[0].store === 'allbirds', 'client: products with the store currency from meta.json');
  const n = calls.length; await c.products('allbirds.com', 1, 30);
  eq(calls.length, n, 'client: a second look comes from the cache');
  t += SH.TTL.list + 1; await c.products('allbirds.com', 1, 30);
  ok(calls.length > n, 'client: after the TTL it asks the store again');
  t += SH.TTL.list + 1; down = true; const stale = await c.products('allbirds.com', 1, 30); down = false;
  eq(stale && stale.length, 2, 'client: offline, the older copy is used');
  eq(await c.products('closed.com'), null, 'client: a 404 store gives nothing');
  const k = calls.length; await c.products('closed.com', 2);
  eq(calls.length, k, 'client: and is not asked again for a while');
  eq(await c.products('locked.com'), null, 'client: a password page (HTML, not JSON) gives nothing');
  eq(await c.products('busy.com'), null, 'client: a 429 gives nothing');
  t += SH.TTL.busy + 1; const k2 = calls.length; await c.products('busy.com', 3);
  ok(calls.length > k2, 'client: a busy store is tried again after half an hour');
  const p = await c.product('allbirds.com', 'womens-tree-breezer-warm-camel-dark');
  ok(p && p.variants.length === 4 && p.desc.includes('Merino'), 'client: one product with its full description');
  eq(await c.product('allbirds.com', '../etc'), null, 'client: odd handles are refused');
  const f = await c.feed({ domains: ['closed.com', 'allbirds.com', 'shop.two.com', 'busy.com'], want: 3, perStore: 2 });
  ok(f.items.length === 4 && f.items[0].host === 'allbirds.com' && f.items[1].host === 'shop.two.com', `client: the feed mixes stores and skips closed ones (${f.items.map(x => x.host).join(', ')})`);
  ok(f.done && f.cursor === 4, 'client: the feed cursor moves on');
  const s = await c.search('runner', ['allbirds.com', 'closed.com']);
  ok(s.length === 3 && s.every(x => x.host === 'allbirds.com'), 'client: search through the stores');
  const cl = SH.createClient({ fetchJSON, cache, now: () => t, suggest: false });
  const ls = await cl.storeSearch('allbirds.com', 'breezer');
  ok(ls.length === 1 && /Breezer/.test(ls[0].title), 'client: search without suggest.json matches words in the products');
}

// 1.10.2: the store's currency (the owner's screenshot: OnSize, a Hungarian shop on onsize.sk selling in euros, showed
// EUR 166 as HUF 166, about $0.49). meta.json gives the shop's base currency; the cart and the product say what the
// prices are in.
async function currencyTests() {
  const SH = require('../src/shopify'), CU = require('../src/currency');
  const R = { base: 'USD', rates: { USD: 1, EUR: 0.92, HUF: 365, JPY: 155, GBP: 0.78 } };
  const toUSD = (n, c) => CU.convert(n, c, 'USD', R);
  const prod = (title, price, cur) => ({ id: 1, title, handle: title.toLowerCase().replace(/\W+/g, '-'), vendor: 'Nike', product_type: 'Shoes', images: [{ src: 'https://cdn.shopify.com/a.jpg' }], options: [{ name: 'Size', values: ['42'] }], variants: [{ id: 9, title: '42', option1: '42', price: String(price), compare_at_price: null, available: true, ...(cur ? { price_currency: cur } : {}) }] });
  const shops = {
    'onsize.sk': { meta: { currency: 'HUF', domain: 'onsize.eu', name: 'OnSize', money_format: '{{ amount_no_decimals }} Ft' }, cart: { currency: 'EUR' }, list: [prod('Nike Mind 001 Slide', 166), prod('Air Max 90', 149)], cur: 'EUR' },
    'plain.com': { meta: { currency: 'USD', domain: 'plain.com' }, cart: { currency: 'USD' }, list: [prod('Tee', 30)], cur: 'USD' },
    'noisy.hu': { meta: { currency: 'HUF', domain: 'noisy.hu' }, cart: { currency: 'HUF' }, list: [prod('Slide', 2), prod('Runner', 3)], cur: 'HUF' }, // prices that cannot be forints, and nothing says otherwise
    'fmt.jp': { meta: { domain: 'fmt.jp', money_format: '¥{{amount_no_decimals}}' }, list: [prod('Bowl', 3200)] },
  };
  const calls = [];
  const fetchJSON = async (url) => {
    calls.push(url); const u = new URL(url), sh = shops[u.hostname.replace(/^www\./, '')]; if (!sh) return { status: 404, json: null };
    if (u.pathname === '/meta.json') return { status: 200, json: sh.meta };
    if (u.pathname === '/cart.json') return sh.cart ? { status: 200, json: sh.cart } : { status: 404, json: null };
    if (u.pathname === '/products.json') return { status: 200, json: { products: sh.list } };
    const m = /^\/products\/(.+)\.json$/.exec(u.pathname); if (m) { const p = sh.list.find(x => x.handle === m[1]); return p ? { status: 200, json: { product: prod(p.title, p.variants[0].price, sh.cur) } } : { status: 404, json: null }; }
    return { status: 404, json: null };
  };
  const mk = (probe) => { const mem = new Map(); return SH.createClient({ fetchJSON, cache: { get: async (k) => mem.get(k) || null, set: async (k, v) => { mem.set(k, { t: Date.now(), v }); } }, storeOf: (d) => ({ name: d, cat: 'shoes' }), probe, toUSD }); };
  const app = mk('cart'), web = mk('product');
  eq((await app.products('onsize.sk'))[0].currency, 'EUR', 'currency 1.10.2: the app takes the cart currency over meta.json (HUF base, EUR market)');
  eq((await web.products('onsize.sk'))[0].currency, 'EUR', 'currency 1.10.2: the web, on a Markets domain, takes the product\'s price_currency');
  eq((await app.meta('onsize.sk')).how, 'cart', 'currency 1.10.2: and says where it came from');
  eq((await web.product('onsize.sk', 'nike-mind-001-slide')).currency, 'EUR', 'currency 1.10.2: a product page uses its own price_currency');
  eq((await web.products('plain.com'))[0].currency, 'USD', 'currency 1.10.2: a store on its own domain keeps meta.json');
  shops['geo.com'] = { meta: { currency: 'EUR', domain: 'geo.com' }, cart: { currency: 'GBP' }, list: [prod('Jacket', 220)], cur: 'GBP' }; // napapijri.com: priced in the visitor's currency on its own domain
  eq((await web.products('geo.com'))[0].currency, 'GBP', 'currency 1.10.2: the web trusts the product over meta.json on the store\'s own domain too');
  eq((await app.products('geo.com'))[0].currency, 'GBP', 'currency 1.10.2: and so does the app (the cart)');
  eq((await app.products('noisy.hu'))[0].currency, 'XXX', 'currency 1.10.2: shoes at 2 forints are not believed: shown without a conversion');
  eq(CU.display(166, 'XXX', 'USD', R).text, '166', 'currency 1.10.2: an unconfirmed price is the bare number, never converted');
  eq((await web.meta('fmt.jp')).currency, 'JPY', 'currency 1.10.2: no currency in meta.json: the money format\'s symbol');
  eq(SH.curOfFormat('<span class=transcy-money>{{ amount_no_decimals }} Ft</span>'), 'HUF', 'currency 1.10.2: Ft is forints');
  eq(SH.curOfFormat('${{amount}}'), '', 'currency 1.10.2: a bare $ says too little');
  shops['onsize.de'] = { meta: { currency: 'HUF', domain: 'onsize.eu' }, list: [] }; // a Markets domain with no product to read
  eq((await web.meta('onsize.de')).currency, 'EUR', 'currency 1.10.2: a Markets domain with no product: its country domain\'s currency');
  ok(SH.marketDomain('onsize.eu', 'onsize.sk') && !SH.marketDomain('www.plain.com', 'plain.com'), 'currency 1.10.2: a Markets domain is told from the primary');
  ok(!SH.plausible([{ price: 166 }], { currency: 'HUF', cat: 'shoes' }, toUSD), 'currency 1.10.2 guard: shoes at $0.45 are implausible');
  ok(SH.plausible([{ price: 166 }], { currency: 'EUR', cat: 'shoes' }, toUSD), 'currency 1.10.2 guard: shoes at EUR 166 are fine');
  ok(SH.plausible([{ price: 300 }], { currency: 'HUF', cat: 'grocery' }, toUSD) === false && SH.plausible([{ price: 600 }], { currency: 'HUF', cat: 'grocery' }, toUSD), 'currency 1.10.2 guard: any store whose median is under $1 is re-checked');
  ok(!SH.plausible([{ price: 9e9 }], { currency: 'USD', cat: 'tech' }, toUSD), 'currency 1.10.2 guard: over $50,000 is re-checked');
  ok(SH.plausible([{ price: 166 }], { currency: 'HUF', cat: 'shoes' }, () => null), 'currency 1.10.2 guard: without rates nothing is judged');
}

// 1.10.3: stores by name, over the whole directory (the owner: "when you search stores like this, add the store and more
// stuff like prodirect"), and the best sellers and every page of a store
T('stores by name 1.10.3', () => {
  const SR = require('../src/search'), ST = require('../src/stores');
  if (!ST.more()) ST.addMore(require('fs').readFileSync(require('path').join(__dirname, '..', 'src', 'stores-more.txt'), 'utf8')); // the whole directory, as the app has it once loaded
  const ix = SR.storeIndex().add(ST.STORES);
  const top = (q, o) => SR.matchStores(ix, q, o).map(m => m.store);
  eq(top('prodirect')[0] && top('prodirect')[0].domain, 'prodirectsport.com', 'stores by name: "prodirect" finds Pro:Direct Sport');
  ok(['pro direct', 'Pro:Direct', 'PRODIRECT SPORT', 'prodirectsport'].every(q => (top(q)[0] || {}).domain === 'prodirectsport.com'), 'stores by name: spaces, punctuation, case and the domain do not matter');
  eq((top('prodirect boots')[0] || {}).domain, 'prodirectsport.com', 'stores by name: the store\'s name, then a product');
  ok(top('jd', { country: 'GB' }).slice(0, 3).some(s => /^jdsports\./.test(s.domain)), 'stores by name: a name word ("jd") finds JD Sports');
  const z = SR.matchStores(ix, 'zalando', { country: 'DE' });
  ok(z[0] && /zalando/.test(z[0].store.domain) && z[0].alts > 0 && z.filter(m => /zalando/.test(m.store.domain)).length === 1, `stores by name: one brand's regional stores show once (${z[0] && z[0].store.domain}, ${z[0] && z[0].alts} more)`);
  eq((top('gymshrak')[0] || {}).domain, 'gymshark.com', 'stores by name: one typo in a long name');
  let seed = 11; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647; const miss = [];
  for (let i = 0; i < 200; i++) { const s = ST.STORES[Math.floor(rnd() * ST.STORES.length)]; const r = SR.matchStores(ix, s.name, { n: 3 }); if (!r.some(m => m.store.domain === s.domain || SR.domainKey(m.store.domain) === SR.domainKey(s.domain) || SR.compact(m.store.name) === SR.compact(s.name))) miss.push(s.name); }
  eq(miss.length, 0, `stores by name: 200 random stores of ${ST.STORES.length} are each in the top 3 for their own name ${miss.slice(0, 5).join(', ')}`);
  for (const q of ['warm', 'up']) SR.matchStores(ix, q);
  const times = ['p', 'pr', 'pro', 'prod', 'prodi', 'prodir', 'prodire', 'prodirec', 'prodirect', 'nike', 'zalando', 'jd sports'].map(q => { const t = process.hrtime.bigint(); SR.matchStores(ix, q); return Number(process.hrtime.bigint() - t) / 1e6; }).sort((a, b) => a - b);
  ok(times[Math.floor(times.length / 2)] < 20, `stores by name: a keystroke over ${ST.STORES.length} stores takes ${times[Math.floor(times.length / 2)].toFixed(1)} ms (median, under 20)`);
  const sim = SR.similarStores(ST.STORES, ST.byDomain('prodirectsport.com'));
  ok(sim.length >= 5 && sim.every(s => s.cat === 'sport' && s.domain !== 'prodirectsport.com'), `similar stores: the same kind of store (${sim.slice(0, 4).map(s => s.name).join(', ')})`);
  eq((SR.closestStores(ix, 'prodirekt')[0] || {}).domain, 'prodirectsport.com', 'closest stores: a misspelt name with nothing else gets suggestions');
});
async function bestAndPages() {
  const SH = require('../src/shopify'), { fakeShopify } = require('./sample');
  const big = Array.from({ length: 70 }, (_, i) => ({ id: i + 1, title: 'Piece ' + (i + 1), handle: 'piece-' + (i + 1), product_type: i % 2 ? 'Boots' : 'Shirts', images: [{ src: 'https://cdn.shopify.com/p.jpg' }], options: [], variants: [{ id: 900 + i, price: '20', available: true }] }));
  const fetchJSON = async (url) => {
    const u = new URL(url);
    if (u.hostname.endsWith('big.com') && u.pathname === '/products.json') { const lim = +u.searchParams.get('limit'), pg = +u.searchParams.get('page') || 1; return { status: 200, json: { products: big.slice((pg - 1) * lim, pg * lim) } }; }
    const j = fakeShopify('https://cdn.shopify.com/fake', u.hostname, u.pathname, u.searchParams); return j ? { status: 200, json: j } : { status: 404, json: null };
  };
  const mem = new Map(); const c = SH.createClient({ fetchJSON, cache: { get: async (k) => mem.get(k) || null, set: async (k, v) => { mem.set(k, { t: Date.now(), v }); } }, storeOf: (d) => ({ name: d, cat: 'shoes' }) });
  const best = await c.bestSellers('fake-a.com', 12), first = await c.products('fake-a.com', 1, 16);
  ok(best.length === 6 && best[0].title === first[first.length - 1].title, 'best sellers: the store\'s best-selling order (collections/all, sort_by=best-selling)');
  const pages = []; for (let p = 1; p < 6; p++) { const l = await c.products('big.com', p, 30); pages.push(l.length); if (l.length < 30) break; }
  eq(pages, [30, 30, 10], 'store page: every page of products.json, until a short page says that is all');
  // 1.10.4: a brand split over many collections (Pro:Direct: football-adidas-boots, running-adidas-shoes; no /collections/adidas)
  const mk = (t, i) => ({ id: 5000 + i, title: t, handle: 'p-' + i, vendor: /adidas/i.test(t) ? 'adidas' : 'Puma', product_type: 'Boots', images: [{ src: 'https://cdn.shopify.com/p.jpg' }], options: [], variants: [{ id: 7000 + i, price: '90', available: true }] });
  const cols = { 'football-adidas-boots': ['adidas Predator Elite FG', 'adidas F50 Pro FG'], 'running-adidas-shoes': ['adidas Adizero Evo SL'], 'football-adidas-boots-sale': ['adidas Copa Pure Sale'], 'football-puma-boots': ['Puma Future 8'] };
  const fetch2 = async (url) => {
    const u = new URL(url); let n = 0;
    if (u.pathname === '/collections.json') return { status: 200, json: { collections: Object.entries(cols).map(([h, l]) => ({ handle: h, products_count: l.length })).concat([{ handle: 'adidas', products_count: 0 }]) } };
    const m = /^\/collections\/([a-z0-9-]+)\/products\.json$/.exec(u.pathname);
    if (m) return { status: 200, json: { products: (cols[m[1]] || []).map(t => mk(t, ++n + m[1].length * 10)) } };
    if (u.pathname === '/products.json') return { status: 200, json: { products: [mk('Puma Future 8', 1)] } };
    if (u.pathname === '/meta.json') return { status: 200, json: { currency: 'GBP' } };
    return { status: 404, json: null };
  };
  const mem2 = new Map(); const c2 = SH.createClient({ fetchJSON: fetch2, suggest: false, probe: 'product', cache: { get: async (k) => mem2.get(k) || null, set: async (k, v) => { mem2.set(k, { t: Date.now(), v }); } }, storeOf: () => ({ name: 'Split', cat: 'sport' }) });
  const ad = await c2.storeSearch('split.com', 'adidas', 10, { brands: ['adidas'] });
  ok(ad.length >= 3 && ad.every(p => /adidas/i.test(p.title)) && ad.some(p => /Adizero/.test(p.title)), `web search: a brand spread over a store's collections is found (${ad.map(p => p.title).join(', ')})`);
  const pr = await c2.storeSearch('split.com', 'adidas predator', 10, { brands: ['adidas'] });
  ok(pr.length && /Predator/.test(pr[0].title), 'web search: a brand and a model find the model in the brand\'s collections');
  // 1.10.5: a store's own search box: the whole catalogue (deep), one typo forgiven, nothing needs loading first
  const SR2 = require('../src/search');
  const deep = await c2.storeSearch('split.com', 'addidas', 10, { deep: true, within: 'Boots', brands: [], match: (items, x) => SR2.rank(items, x) });
  ok(deep.length >= 3 && deep.every(p => /adidas/i.test(p.title)), `store search: "addidas" (a typo) finds the store's adidas without loading its pages (${deep.length})`);
}

// 1.7.1: search (src/search.js): normalising, ranking, dedupe, the store pool, filters and the fan out
T('search', () => {
  const SR = require('../src/search');
  const TA = require('../src/taste');
  eq(SR.norm('Café  Crème & Co.'), 'cafe creme and co', 'norm: accents, case, symbols');
  eq(SR.terms('Running Shoes for the beach'), ['running', 'shoe', 'beach'], 'terms: plurals stemmed, small words left out');
  eq(['lamps', 'boxes', 'berries', 'glass', 'dress'].map(SR.stem), ['lamp', 'box', 'berry', 'glass', 'dress'], 'stem: plurals, not words ending in ss');
  const P = (title, o = {}) => ({ key: o.key || 'a.com/' + title.toLowerCase().replace(/\W+/g, '-'), domain: o.domain || 'a.com', store: o.store || 'A', title, type: o.type || '', tags: o.tags || [], price: 'price' in o ? o.price : 50, image: 'image' in o ? o.image : 'x.jpg', available: o.available !== false, compare: o.compare || null, cat: o.cat || 'home', currency: 'USD' });
  const items = [P('Desk with a lamp shade holder'), P('Brass Table Lamp'), P('Table Lamp, Brass'), P('Lamp Oil'), P('Linen Shirt'), P('Table Lamp No Picture', { image: '' }), P('Table Lamp Free', { price: 0 })];
  const r = SR.rank(items, 'table lamps');
  eq(r[0].title, 'Brass Table Lamp', 'rank: every word, in order, ending on the thing asked for, first');
  ok(!r.some(p => p.title === 'Linen Shirt'), 'rank: a product without the words is left out');
  ok(r.findIndex(p => /No Picture/.test(p.title)) > r.findIndex(p => p.title === 'Table Lamp, Brass'), 'rank: no picture ranks lower');
  ok(r.findIndex(p => /Free/.test(p.title)) > r.findIndex(p => p.title === 'Table Lamp, Brass'), 'rank: no price ranks lower');
  ok(SR.rank([P('Crème Brûlée Candle')], 'creme brulee candles').length === 1, 'rank: accents and plurals do not matter');
  ok(SR.rank([P('Wool Runner', { type: 'Shoes' })], 'wool shoes').length === 1, 'rank: the product type counts');
  ok(SR.rank([P('Everyday Tote', { tags: ['canvas'] })], 'canvas tote').length === 1, 'rank: tags count');
  const d = SR.dedupe([P('Arc Lamp', { key: 'a.com/arc' }), P('Arc Lamp', { key: 'a.com/arc' }), P('Arc Lamp', { key: 'a.com/arc-2' }), P('Arc Lamp', { key: 'b.com/arc', domain: 'b.com', store: 'B' })]);
  eq(d.map(p => p.key), ['a.com/arc', 'b.com/arc'], 'dedupe: the same handle, or the same title, store and price, shows once; other stores stay');
  const stores = [{ domain: 'f.com', cat: 'home', shopify: true }, ...Array.from({ length: 30 }, (_, i) => ({ domain: 'shoe' + i + '.com', cat: 'shoes', shopify: true })), ...Array.from({ length: 30 }, (_, i) => ({ domain: 'home' + i + '.com', cat: 'home', shopify: true })), { domain: 'nosh.com', cat: 'shoes' }];
  const pool = SR.pickStores(stores, 'running shoes', { favs: ['f.com'], kindOf: (x) => TA.kindOf({ title: x }).kind, related: TA.related, n: 20 });
  ok(pool.length === 20 && pool[0] === 'f.com', `pool: capped, followed stores first (${pool.length})`);
  ok(pool.filter(x => x.startsWith('shoe')).length === 19 && !pool.includes('nosh.com'), 'pool: then the stores in the query\'s category, Shopify only');
  const pool2 = SR.pickStores(stores, 'running shoes', { kindOf: (x) => TA.kindOf({ title: x }).kind, related: TA.related, n: 40 });
  ok(pool2.slice(0, 30).every(x => x.startsWith('shoe')) && pool2.slice(30).every(x => !x.startsWith('shoe')), 'pool: ranked by relevance, the rest after (never at random)');
  eq(SR.pickStores(stores, 'running shoes', { kindOf: (x) => TA.kindOf({ title: x }).kind, related: TA.related, n: 40 }), pool2, 'pool: the same query picks the same stores');
  const f = [P('A', { price: 30, compare: 60 }), P('B', { price: 10 }), P('C', { price: 20, available: false, compare: 25 })];
  eq(SR.apply(f, {}, 'low').map(p => p.title), ['B', 'C', 'A'], 'sort: price, low');
  eq(SR.apply(f, {}, 'high').map(p => p.title), ['A', 'C', 'B'], 'sort: price, high');
  eq(SR.apply(f, {}, 'drop').map(p => p.title), ['A', 'C', 'B'], 'sort: biggest drop');
  eq(SR.apply(f, { sale: true, stock: true }).map(p => p.title), ['A'], 'filter: on sale and in stock');
  eq(SR.apply(f, { min: 15, max: 25 }).map(p => p.title), ['C'], 'filter: a price band');
  eq(SR.priceBands([5, 10, 20, 30, 45, 60, 90, 120, 200]).length, 3, 'price bands from what came back');
});
// 1.9.2: search that works (the owner: "fix the search cuz it definitely doesn't work"): brands, the store plan,
// exact model numbers, one typo, the same product at two stores once, suggestions only from real titles
T('search 1.9.2', () => {
  const SR = require('../src/search'), TA = require('../src/taste'), ST = require('../src/stores');
  const KO = { kindOf: (x) => TA.kindOf({ title: x }).kind, related: TA.related, cats: ST.CATEGORIES };
  // brands
  const b = SR.brandsIn('nike mind 001', ST.STORES);
  ok(b.brands.length === 1 && b.brands[0].name === 'nike' && b.brands[0].domain === 'nike.com' && b.brands[0].cats.includes('shoes'), 'brand: "nike" is Nike, the store and the categories that sell it');
  eq(b.rest, 'mind 001', 'brand: the rest of the query without the brand words');
  eq(SR.brandsIn('New Balance 550', ST.STORES).brands.map(x => x.name), ['new balance'], 'brand: two-word brands');
  eq(SR.brandsIn('New Balance 550', ST.STORES).rest, '550', 'brand: a model number is what is left');
  const ab = SR.brandsIn('allbirds wool runner', ST.STORES).brands[0];
  ok(ab && ab.domain === 'allbirds.com' && ab.shopify, 'brand: a store in the directory is a brand too (Allbirds, on Shopify)');
  eq(SR.brandsIn('black linen dress', ST.STORES).brands, [], 'brand: plain words are not brands');
  const pd = SR.plan(ST.STORES, 'prodirect', KO);
  ok(pd.brands[0] && pd.brands[0].domain === 'prodirectsport.com' && pd.domains[0] === 'prodirectsport.com', 'brand: a store name typed as one word ("prodirect" is Pro:Direct Sport), its store asked first');
  eq(SR.queriesFor(pd, 'prodirectsport.com'), ['*', 'prodirect'], "plan: only the store's name asks for its newest products");
  ok(SR.rank([{ title: 'adidas Predator Elite FG', vendor: 'adidas', store: 'Pro:Direct Sport', domain: 'prodirectsport.com', key: 'p/1', price: 200, image: 'x' }], 'prodirect').full === 1, 'rank: everything the store sells matches its name');
  eq(SR.brandsIn('dress', ST.STORES).brands, [], 'brand: a word is not a store just because a shop name starts with it');
  eq(SR.brandsIn('mind 001', ST.STORES).brands, [], 'brand: nor numbers or words like "mind"');
  // the plan
  const pn = SR.plan(ST.STORES, 'nike mind 001', { ...KO, known: { nike: ['undefeated.com', 'kith.com'] }, n: 150 });
  ok(pn.domains.length === 150 && pn.domains.slice(0, 2).sort().join() === 'kith.com,undefeated.com', `plan: up to 150 stores, the stores known to sell the brand first (${pn.domains.slice(0, 3).join(', ')})`);
  const cats = new Set(pn.domains.slice(0, 60).map(d => ST.STORES.find(s => s.domain === d).cat));
  ok([...cats].every(c => ['shoes', 'sport', 'fashion'].includes(c)), `plan: then the categories that sell the brand (${[...cats].join(', ')})`);
  ok(pn.domains.every(d => ST.STORES.find(s => s.domain === d).shopify), 'plan: Shopify stores only');
  const pa = SR.plan(ST.STORES, 'allbirds wool runner', KO);
  eq(pa.domains[0], 'allbirds.com', "plan: the brand's own Shopify store first");
  eq(SR.queriesFor(pa, 'allbirds.com'), ['wool runner', 'allbirds wool runner'], 'plan: the brand store is asked without its own name first');
  eq(SR.queriesFor(pn, 'kith.com'), ['nike mind 001', 'mind 001'], 'plan: other stores get the whole query, then without the brand');
  eq(SR.queriesFor(SR.plan(ST.STORES, 'linen shirt', KO), 'x.com'), ['linen shirt'], 'plan: no brand, one query');
  const lamp = SR.plan(ST.STORES, 'table lamp', KO).domains.slice(0, 20).map(d => ST.STORES.find(s => s.domain === d).cat);
  ok(lamp.filter(c => c === 'home').length >= 15, `plan: "table lamp" asks home stores first (${lamp.join(',')})`);
  // learning which stores sell a brand, on this device
  const mem = SR.learn({}, [{ vendor: 'Nike', domain: 'a.com', store: 'A' }, { vendor: 'Nike', domain: 'a.com', store: 'A' }, { vendor: 'B Store', domain: 'b.com', store: 'B Store' }]);
  ok(mem.nike['a.com'] === 2 && !mem['b store'], "learn: brands each store sold (not a store's own name)");
  ok(SR.stockists(mem, [{ name: 'nike' }])['a.com'] === 2, 'learn: read back for a brand');
  // ranking
  const P = (title, o = {}) => ({ key: (o.domain || 'a.com') + '/' + title.toLowerCase().replace(/\W+/g, '-'), domain: o.domain || 'a.com', store: o.store || 'A', title, vendor: o.vendor || '', type: '', tags: [], price: o.price || 100, image: 'x.jpg', available: true, currency: 'USD' });
  const items = [P('Nike Mind 002 Flyknit - Black', { vendor: 'Nike' }), P('Mind 0012 Candle'), P('Mind 001 - Sail', { vendor: 'Nike', domain: 'k.com', store: 'Kith' }), P('Nike Mind 001 - Black', { vendor: 'Nike' }), P('Linen Shirt')];
  const r = SR.rank(items, 'nike mind 001');
  eq(r.slice(0, 2).map(p => p.title).sort(), ['Mind 001 - Sail', 'Nike Mind 001 - Black'], 'rank: every word first (the brand may be the vendor)');
  eq(r.full, 2, 'rank: the list says how many have every word');
  ok(r[2] && r[2].title === 'Nike Mind 002 Flyknit - Black' && !r.some(p => /0012|Linen/.test(p.title)), 'rank: a model number matches exactly ("002" is a close match after, "0012" is not "001")');
  ok(SR.near('sneakers', 'snekers') && SR.near('hoodie', 'hoodei') && !SR.near('001', '002') && !SR.near('lamp', 'lamb'), 'one typo in longer words, never in numbers or short words');
  ok(SR.rank([P('Leather Sneakers')], 'lether sneakers').length === 1, 'rank: a typo still finds it');
  const dup = SR.rank([P('Nike Mind 001 - Sail', { vendor: 'Nike', domain: 'a.com', store: 'A' }), P('Nike Mind 001 - Sail', { vendor: 'Nike', domain: 'b.com', store: 'B', price: 120 }), P('Gift Card', { domain: 'a.com' }), P('Gift Card', { domain: 'b.com', store: 'B' })], 'nike mind 001 sail');
  ok(dup.length === 1 && dup[0].also === 1, 'dedupe: the same branded product at two stores shows once, with the other store counted');
  ok(SR.rank([P('Gift Card', { domain: 'a.com' }), P('Gift Card', { domain: 'b.com', store: 'B' })], 'gift card').length === 2, "dedupe: two stores' own unbranded products stay two");
  // suggestions: real titles only
  const sg = SR.suggest('nike mind 001', items);
  ok(sg.length >= 1 && sg.every(x => /mind/.test(x)) && !sg.some(x => /squishy|linen|candle/.test(x)), `suggest: from close product titles (${sg.join(', ')})`);
  eq(SR.suggest('nike mind 001', []), [], 'suggest: nothing came back, nothing suggested (no old searches, no guesses)');
});
// 1.7.3 Switch from Shop (src/shopimport.js): the extractors on realistic, made-up pages (src/selftest/shop-*.html, store-*.html)
T('switch from shop', () => {
  const SI = require('../src/shopimport'), C = require('../src/carriers'), ST = require('../src/stores');
  const f = (n) => fs.readFileSync(path.join(__dirname, '..', 'src', 'selftest', n), 'utf8');
  const orders = SI.extract([SI.pageFromHTML('https://shop.app/account/orders', f('shop-orders.html'), 'orders')], C);
  eq(orders.orders.map(o => o.orderNo), ['#4821', '#1093', '#20577'], 'Shop orders from __NEXT_DATA__ (GraphQL edges and nodes)');
  const o = orders.orders[0];
  ok(o.shop === 'Allbirds' && o.host === 'allbirds.com' && o.total === 110 && o.currency === 'USD' && /^2026-11-02/.test(o.date), 'an order keeps its store, domain, total, currency and date');
  ok(o.items.length === 1 && o.items[0].name === 'Wool Runner' && /wool-runner\.jpg$/.test(o.items[0].image), 'its items, with pictures');
  ok(o.tracking.length === 1 && o.tracking[0].number === '1Z12345E0205271688' && o.tracking[0].carrier === 'ups', 'its tracking number and carrier');
  ok(orders.orders[1].tracking[0].carrier === 'usps' && orders.orders[2].tracking.length === 0, 'a USPS parcel, and an order not shipped yet');
  const st = SI.extract([SI.pageFromHTML('https://shop.app/account/following', f('shop-following.html'), 'stores')], C).stores;
  eq(st.map(s => s.domain), ['allbirds.com', 'rothys.com', 'tiny-studio-made-up.example', 'glossier.com'], 'followed stores from Apollo state (window.__APOLLO_STATE__), by their own domain');
  ok(SI.toDirectory('allbirds.com', ST.STORES) === 'allbirds.com' && SI.toDirectory('tiny-studio-made-up.example', ST.STORES) === '', 'stores map to Drop\'s directory by domain; unknown ones do not');
  const sv = SI.extract([SI.pageFromHTML('https://shop.app/account/saved', f('shop-saved.html'), 'saved')], C).saved;
  ok(sv.length === 2 && sv[0].title === 'Tree Dasher 2' && sv[0].price === 135 && sv[0].url === 'https://www.allbirds.com/products/mens-tree-dashers', `saved items from the page itself when it carries no JSON (${sv.map(s => s.title).join(', ')})`);
  const acct = SI.extract([SI.pageFromHTML('https://www.allbirds.com/account', f('store-account.html'), 'account'), SI.pageFromHTML('https://www.allbirds.com/account/orders/1b2c3d', f('store-order.html'), 'order')], C);
  eq(acct.orders.map(x => x.orderNo), ['#4821', '#4377'], 'a Shopify store account: its order table, header row skipped');
  ok(acct.orders[1].tracking.length === 1 && acct.orders[1].tracking[0].carrier === 'dhl' && acct.orders[0].total === 110, 'an order page adds its tracking number (DHL); totals read from the table');
  const both = SI.extract([SI.pageFromHTML('https://shop.app/account/orders', f('shop-orders.html'), 'orders'), SI.pageFromHTML('https://www.allbirds.com/account', f('store-account.html'), 'account')], C);
  ok(both.orders.filter(x => x.orderNo === '#4821').length === 1 && both.orders.find(x => x.orderNo === '#4821').tracking.length === 1, 'the same order from Shop and from the store shows once, keeping what each knows');
  eq(SI.extract([{ url: 'https://shop.app/account/orders', kind: 'orders', scripts: ['{not json', 'window.__X__ = {"a": 1};'], text: 'Sign in to Shop', links: [], rows: [] }], C), { orders: [], stores: [], saved: [] }, 'a signed-out page or broken JSON finds nothing, without throwing');
  ok(!/password|passwd/i.test(SI.COLLECT), 'the collector never reads password fields');
});
async function searchFanOut() {
  const SR = require('../src/search');
  const order = []; let live = 0, peak = 0;
  const run = SR.fanOut({ q: 'x', domains: ['a', 'b', 'c', 'd', 'e', 'f'], conc: 2, ask: async (d) => { live++; peak = Math.max(peak, live); await new Promise(r => setTimeout(r, d === 'a' ? 30 : 5)); live--; if (d === 'c') throw new Error('down'); return [{ key: d }]; }, onStore: (items, info) => order.push([info.domain, info.answered, info.total]) });
  const all = await run.done;
  ok(peak === 2, `fan out: at most conc stores at once (${peak})`);
  ok(order[0][0] !== 'a' && order.length === 6 && order[5][1] === 6, 'fan out: answers stream in as each store answers, not in order');
  ok(all.length === 5, 'fan out: a store that fails is skipped');
  // 1.9.2: waves, the live "asking" count, an early stop once enough has come back, and cancel
  const D = Array.from({ length: 40 }, (_, i) => 's' + i), seen = []; live = 0; peak = 0;
  const run2 = SR.fanOut({ q: 'x', domains: D, conc: 8, ask: async (d) => { live++; peak = Math.max(peak, live); await new Promise(r => setTimeout(r, 3)); live--; return [{ key: d }]; }, enough: (got, n) => n >= 12, onStore: (items, info) => seen.push(info) });
  const all2 = await run2.done;
  ok(peak === 8 && seen[0].asking > 0, `fan out: asks in waves of conc, and says how many it is asking (${seen[0].asking})`);
  ok(seen.length === 12 && seen[11].done && all2.length < 40, `fan out: stops early once enough is in, the last answer says done (${seen.length} answers)`);
  const seen3 = []; const run3 = SR.fanOut({ q: 'x', domains: D, conc: 4, ask: async () => { await new Promise(r => setTimeout(r, 5)); return [{}]; }, onStore: (i, info) => seen3.push(info) });
  run3.cancel(); await run3.done;
  ok(seen3.length === 0, 'fan out: a new search cancels the old one, nothing more is reported');
}

// 1.10.7: the Developer ID build (CI with the CSC_LINK secret): package.json stays unsigned for local builds and the
// ad-hoc fallback, build/mac-signed.js turns on the hardened runtime, the entitlements and notarization
T('Developer ID build 1.10.7', () => {
  const pkg = require('../package.json').build, signed = require('../build/mac-signed.js');
  ok(pkg.mac.identity === null, 'package.json keeps identity null (local builds and the ad-hoc path stay unsigned)');
  ok(!('identity' in signed.mac) && signed.mac.hardenedRuntime === true && signed.mac.notarize === true, 'the signed config finds the Developer ID identity, hardens the runtime and notarizes');
  ok(signed.mac.target.join() === pkg.mac.target.join() && signed.appId === pkg.appId && signed.files.join() === pkg.files.join(), 'the signed config is package.json\'s build otherwise');
  const ent = fs.readFileSync(path.join(__dirname, '..', signed.mac.entitlements), 'utf8');
  ok(signed.mac.entitlementsInherit === signed.mac.entitlements, 'Electron helpers get the same entitlements');
  ok(/com\.apple\.security\.cs\.allow-jit<\/key>\s*<true\/>/.test(ent) && !/disable-library-validation|get-task-allow|allow-dyld/.test(ent), 'entitlements: only what Electron needs (no library validation off, no debugging, no DYLD)');
  for (const f of ['keychain.sh', 'macsig.sh', 'notarize-dmg.sh']) ok(fs.existsSync(path.join(__dirname, '..', '.github', 'ci', f)), `CI helper ${f} is there`);
  const wf = fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', 'build.yml'), 'utf8');
  ok(/secrets\.CSC_LINK/.test(wf) && /--config build\/mac-signed\.js/.test(wf) && /codesign --force --deep --sign - /.test(wf), 'the workflow signs with Developer ID when CSC_LINK is set and keeps the ad-hoc path without it');
  ok(wf.indexOf('notarize-dmg.sh') > wf.indexOf('Publish the zip') && wf.indexOf('notarize-dmg.sh') < wf.indexOf('Add the DMG to the release'), 'zip first, then the DMG is notarized before it is added');
});

asyncTests().then(() => currencyTests()).then(() => bestAndPages()).then(() => searchFanOut()).catch(e => { fail++; console.log('FAIL [shopify client] threw ' + e.stack); }).then(() => ratesTests()).catch(e => { fail++; console.log('FAIL [rates] threw ' + e.stack); }).then(() => {
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
});
