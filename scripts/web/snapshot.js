'use strict';
// 1.10.6: the Discover snapshot. Asks the lead Shopify stores of the directory for their public product data (the same
// products.json the app reads, with the same currency checks) and writes the first page of Discover as a small static
// file, feed-snapshot.json, which the web (and the app on its first launch) paints at once while the live feed loads.
//   node scripts/web/snapshot.js <out.json>
// Run daily and on every release by .github/workflows/snapshot.yml, which publishes it on gh-pages. Nothing personal
// is in it or sent anywhere: it is a fetch of public store data from GitHub's runner.
const fs = require('fs');
const path = require('path');
const SH = require('../../src/shopify');
const ST = require('../../src/stores');
const TA = require('../../src/taste');

const out = process.argv[2] || 'feed-snapshot.json';
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';
async function fetchJSON(url, ms = 9000) {
  const r = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(ms), redirect: 'follow' });
  let json = null; if (r.ok && /json/.test(r.headers.get('content-type') || '')) { try { json = await r.json(); } catch {} }
  return { status: r.status, json };
}
const mem = new Map();
const shop = SH.createClient({ fetchJSON, cache: { get: async (k) => mem.get(k) || null, set: async (k, v) => { mem.set(k, { t: Date.now(), v }); } }, storeOf: (d) => ST.byDomain(d), probe: 'cart' });
(async () => {
  const day = new Date().toISOString().slice(0, 10);
  // the hand-made directory's Shopify stores, in the feed's order for today (the same mix a first visit gets)
  const domains = SH.feedOrder(ST.STORES.filter(s => !s.mono), [], { day });
  const r = await shop.feed({ domains, cursor: 0, want: 40, perStore: 4, limit: 16 });
  const items = TA.personalise(r.items, null, {}).slice(0, 40).map(p => ({ ...p, images: [], variants: [], options: [], desc: '' }));
  const snap = { t: Date.now(), day, items };
  fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
  fs.writeFileSync(out, JSON.stringify(snap));
  console.log(`snapshot: ${items.length} products from ${new Set(items.map(p => p.domain)).size} stores, ${fs.statSync(out).size} bytes -> ${out}`);
  if (items.length < 6) process.exit(1);
})().catch(e => { console.error(e); process.exit(1); });
