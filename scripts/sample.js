'use strict';
// Sample data for screenshots and the performance check: saved items, orders, recently viewed and starred stores,
// written into a fresh profile, plus simple product pictures (drawn here; no brand art).
const fs = require('fs');
const path = require('path');

// simple product pictures for the sample data (drawn here; no brand art)
const PICS = {
  lamp: '<rect width="400" height="400" fill="#f3efe8"/><path d="M150 120h100l40 110H110z" fill="#e9b949"/><rect x="194" y="230" width="12" height="100" fill="#333"/><ellipse cx="200" cy="335" rx="70" ry="14" fill="#333"/>',
  shoe: '<rect width="400" height="400" fill="#eef3f8"/><path d="M60 250q10-70 70-80l60 30q60 20 120 20 40 10 40 50v20H60z" fill="#4f7dff"/><path d="M60 290h290v22H60z" fill="#fff"/><path d="M150 200l40 30M170 190l40 30" stroke="#fff" stroke-width="6"/>',
  mug: '<rect width="400" height="400" fill="#f6eef0"/><rect x="120" y="140" width="140" height="160" rx="18" fill="#e5487d"/><path d="M260 175h30a30 30 0 0 1 0 60h-30" fill="none" stroke="#e5487d" stroke-width="18"/><rect x="120" y="140" width="140" height="26" rx="10" fill="#fff" opacity=".4"/>',
  phones: '<rect width="400" height="400" fill="#eef0f3"/><path d="M110 230a90 90 0 0 1 180 0" fill="none" stroke="#2a2f3a" stroke-width="22"/><rect x="88" y="220" width="56" height="90" rx="22" fill="#2a2f3a"/><rect x="256" y="220" width="56" height="90" rx="22" fill="#2a2f3a"/>',
  plant: '<rect width="400" height="400" fill="#eef6ef"/><path d="M200 230c-60-20-80-80-60-120 40 10 60 60 60 120zM200 230c60-20 80-80 60-120-40 10-60 60-60 120z" fill="#2fb67c"/><path d="M140 230h120l-15 90h-90z" fill="#c96f45"/>',
  bag: '<rect width="400" height="400" fill="#f5efe6"/><path d="M110 160h180l20 160H90z" fill="#8a5a3c"/><path d="M160 160v-20a40 40 0 0 1 80 0v20" fill="none" stroke="#5b3a26" stroke-width="12"/>',
};
const svg = (k) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400">${PICS[k]}</svg>`;

function seed(prof, base) {
  const now = Date.now(), H1 = 3600e3, D = 864e5;
  const hist = (pts) => pts.map(([d, p]) => ({ t: now - d * D, p, a: 'in' }));
  const item = (id, name, store, host, pic, price, first, pts, extra = {}) => ({ id, name, url: `https://${host}/p/${id}`, image: `${base}/pic/${pic}.svg`, brand: '', store, host, price, currency: 'USD', availability: 'in', first, low: Math.min(...pts.map(x => x[1])), high: Math.max(...pts.map(x => x[1])), history: hist(pts), added: now - 20 * D, checked: now - 2 * H1, collection: '', notify: true, ...extra });
  const saved = [
    item('s1', 'Halo Wireless Headphones, Noise Cancelling', 'Best Buy', 'bestbuy.com', 'phones', 249, 329, [[20, 329], [14, 329], [9, 299], [4, 279], [1, 249]], { droppedAt: now - H1 * 5, collection: 'Wishlist' }),
    item('s2', 'Strata Running Shoe', 'Nike', 'nike.com', 'shoe', 98, 130, [[18, 130], [12, 130], [6, 112], [2, 98]], { droppedAt: now - D }),
    item('s3', 'Brass Arc Table Lamp', 'West Elm', 'westelm.com', 'lamp', 189, 189, [[15, 189], [8, 199], [3, 189]], { collection: 'Living room' }),
    item('s4', 'Speckled Stoneware Mug, Set of 4', 'Etsy', 'etsy.com', 'mug', 46, 42, [[10, 42], [5, 44], [1, 46]], { collection: 'Gifts' }),
    item('s5', 'Fiddle Leaf Fig in Terracotta Pot', 'IKEA', 'ikea.com', 'plant', 34.99, 34.99, [[7, 34.99], [1, 34.99]], { availability: 'out', collection: 'Living room' }),
    item('s6', 'Weekender Leather Duffel', 'Etsy', 'etsy.com', 'bag', 212, 260, [[25, 260], [16, 240], [7, 225], [2, 212]], { droppedAt: now - 3 * D, collection: 'Wishlist' }),
  ];
  const ev = (list) => list.map(([d, status, text]) => ({ t: now - d * H1, status, text }));
  const orders = [
    { id: 'o1', name: 'Halo Wireless Headphones', shop: 'Best Buy', host: 'bestbuy.com', orderNo: 'BBY01-8061', url: '', items: [{ name: 'Halo Wireless Headphones', image: `${base}/pic/phones.svg`, qty: 1 }], number: '1Z999AA10123456784', carrier: 'ups', link: '', status: 'out', statusText: 'Out for delivery', eta: 'Today', events: ev([[50, 'placed', 'Order placed'], [30, 'transit', 'On the way'], [3, 'out', 'Out for delivery']]), added: now - 50 * H1, checked: now - 0.4 * H1, delivered: 0, archived: false, source: 'auto' },
    { id: 'o2', name: 'Strata Running Shoe', shop: 'Nike', host: 'nike.com', orderNo: 'C01209931', url: '', items: [], number: '9400111899223197428490', carrier: 'usps', link: '', status: 'transit', statusText: 'On the way', eta: 'Thu, Dec 4', events: ev([[40, 'placed', 'Order placed'], [20, 'transit', 'On the way']]), added: now - 40 * H1, checked: now - 1.2 * H1, delivered: 0, archived: false, source: 'auto' },
    { id: 'o3', name: 'Parcel from Royal Mail', shop: 'Royal Mail', host: '', orderNo: '', url: '', items: [], number: 'RR123456789GB', carrier: 'royalmail', link: '', status: 'placed', statusText: 'Waiting for news', eta: '', events: ev([[5, 'placed', 'Waiting for news']]), added: now - 5 * H1, checked: now - 1 * H1, delivered: 0, archived: false, source: 'manual' },
    { id: 'o4', name: 'Speckled Stoneware Mug, Set of 4', shop: 'Etsy', host: 'etsy.com', orderNo: '3120994571', url: '', items: [], number: '771234567890', carrier: 'fedex', link: '', status: 'delivered', statusText: 'Delivered', eta: '', events: ev([[120, 'placed', 'Order placed'], [90, 'transit', 'On the way'], [30, 'out', 'Out for delivery'], [26, 'delivered', 'Delivered']]), added: now - 120 * H1, checked: now - 26 * H1, delivered: now - 26 * H1, archived: false, source: 'auto' },
  ];
  const recent = saved.slice(0, 5).map((s, i) => ({ url: s.url, name: s.name, image: s.image, price: s.price, currency: 'USD', store: s.store, host: s.host, t: now - i * H1 })).concat([{ url: 'https://www.uniqlo.com/p/1', name: 'Ultra Light Down Jacket', image: `${base}/pic/bag.svg`, price: 69.9, currency: 'USD', store: 'Uniqlo', host: 'uniqlo.com', t: now - 8 * H1 }]);
  const dir = path.join(prof, 'data'); fs.mkdirSync(dir, { recursive: true });
  const w = (n, v) => fs.writeFileSync(path.join(dir, n + '.json'), JSON.stringify(v));
  w('saved', saved); w('orders', orders); w('recent', recent);
  w('favorites', ['amazon.com', 'etsy.com', 'nike.com', 'ikea.com', 'sephora.com', 'bestbuy.com', 'zara.com', 'westelm.com']);
  w('settings', { collections: ['Wishlist', 'Living room', 'Gifts'] });
}


module.exports = { PICS, svg, seed };

// a fake Shopify store for screenshots and the performance check: a few products per store, drawn pictures
const NAMES = [['Linen Overshirt', 'Shirts', 'bag', 68, 85], ['Everyday Runner', 'Shoes', 'shoe', 98, 0], ['Glow Serum', 'Skincare', 'mug', 34, 0], ['Arc Table Lamp', 'Lighting', 'lamp', 149, 189], ['Studio Headphones', 'Audio', 'phones', 199, 249], ['Potted Fig Tree', 'Plants', 'plant', 42, 0], ['Leather Weekender', 'Bags', 'bag', 210, 0], ['Stoneware Mug Set', 'Kitchen', 'mug', 38, 46], ['Trail Sneaker', 'Shoes', 'shoe', 120, 150], ['Desk Lamp Mini', 'Lighting', 'lamp', 59, 0],
  // 1.9.2: branded pieces, so a brand search ("nike mind 001") has something to find in a few of the fake stores
  ['Nike Mind 001 Slide', 'Shoes', 'shoe', 95, 0, 'Nike'], ['Nike Mind 002 Slide', 'Shoes', 'shoe', 110, 0, 'Nike'], ['Air Max 90', 'Shoes', 'shoe', 140, 160, 'Nike']];
function fakeShopify(base, host, pathname, query = null) {
  let h = 0; for (const c of host) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  // branded pieces come in a colourway per store, so a brand search shows a range rather than one piece
  const COLS = ['Sail', 'Black', 'Pink Smoke', 'Mineral Slate', 'Light Bone', 'Team Red'];
  const product = (i) => { const [n0, type, pic, price, cmp, vendor = ''] = NAMES[(h + i * 3) % NAMES.length]; const n = vendor ? n0 + ' ' + COLS[(h >>> 3) % COLS.length] : n0; return { id: 1000 + i, title: n, handle: n.toLowerCase().replace(/ /g, '-'), body_html: `<p>${n}, made to last. Free returns within 30 days.</p><ul><li>Designed in house</li><li>Ships in 2 days</li></ul>`, vendor, product_type: type,
    options: [{ name: 'Size', values: ['S', 'M', 'L', 'XL'] }], images: [{ id: 1, src: `${base}/pic/${pic}.svg` }, { id: 2, src: `${base}/pic/${NAMES[(h + i) % NAMES.length][2]}.svg` }],
    variants: ['S', 'M', 'L', 'XL'].map((s, k) => ({ id: 50000 + i * 10 + k, title: s, option1: s, price: String(price), compare_at_price: cmp ? String(cmp) : null, available: k !== 3 })) }; };
  if (pathname === '/products.json') return { products: [0, 1, 2, 3, 4, 5].map(product) };
  if (pathname === '/meta.json') return { currency: ['USD', 'GBP', 'EUR', 'USD'][h % 4] }; // a mix, so screenshots show converted prices
  // 1.9.2: the fake search answers like a real store: products with any of the words (title, type or brand), or the
  // first three when there is no query (the shots and perf ask without one)
  if (pathname === '/search/suggest.json') {
    const ws = String(query && query.get('q') || '').toLowerCase().split(/\s+/).filter(Boolean).map(w => w.replace(/s$/, ''));
    const all = [0, 1, 2, 3, 4, 5].map(product), hit = ws.length ? all.filter(p => ws.some(w => (p.title + ' ' + p.product_type + ' ' + p.vendor).toLowerCase().includes(w))) : all.slice(0, 3);
    return { resources: { results: { products: hit.map(p => ({ ...p, price: p.variants[0].price, image: p.images[0].src, type: p.product_type })) } } };
  }
  // a brand's collection (the web search reads these): the products of that brand
  const c = /^\/collections\/([\w-]+)\/products\.json$/.exec(pathname);
  if (c && c[1] === 'all') return { products: [5, 4, 3, 2, 1, 0].map(product) }; // 1.10.3: the whole catalogue, best sellers first
  if (c) { const l = [0, 1, 2, 3, 4, 5].map(product).filter(p => p.vendor.toLowerCase().replace(/\W+/g, '-') === c[1]); return l.length ? { products: l } : null; }
  const m = /^\/products\/([\w-]+)\.json$/.exec(pathname);
  if (m) { const p = [0, 1, 2, 3, 4, 5].map(product).find(x => x.handle === m[1]); return p ? { product: p } : null; }
  return null;
}
// serve sample pictures and the fake Shopify from the self-test server
function hook(srv, base) {
  const orig = srv.listeners('request')[0];
  srv.removeAllListeners('request');
  srv.on('request', (req, res) => {
    const u = new URL(req.url, 'http://x');
    const m = /^\/pic\/(\w+)\.svg$/.exec(u.pathname); if (m && PICS[m[1]]) { res.writeHead(200, { 'Content-Type': 'image/svg+xml' }); return res.end(svg(m[1])); }
    const s = /^\/fake\/([^/]+)(\/.*)$/.exec(u.pathname);
    if (s) { const j = fakeShopify(base, s[1], s[2], u.searchParams); const ms = Number(process.env.DROP_FAKE_MS || 0); if (j && ms) { setTimeout(() => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(j)); }, ms); return; } if (j) { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify(j)); } res.writeHead(404); return res.end(); }
    orig(req, res);
  });
  process.env.DROP_SHOPIFY_BASE = base + '/fake';
}
module.exports.fakeShopify = fakeShopify;
module.exports.hook = hook;
