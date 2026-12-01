'use strict';
// Drop 1.9.2: a search smoke test against the fake Shopify (scripts/sample.js, the same one DROP_SHOPIFY_BASE points
// the app at for shots and perf). Runs the real plan, client and fan out the way main.js (the store's own search) and
// the web shim (no search/suggest.json: products.json plus the brand's collection) do, and checks that results stream
// in as stores answer, model numbers match exactly, and suggestions come from real titles. No network, no Electron.
const http = require('http');
const SR = require('../src/search'), SH = require('../src/shopify'), ST = require('../src/stores'), TA = require('../src/taste');
const { fakeShopify } = require('./sample');

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('PASS ' + m); } else { fail++; console.log('FAIL ' + m); } };

const srv = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x'), s = /^\/fake\/([^/]+)(\/.*)$/.exec(u.pathname);
  const j = s && fakeShopify('http://127.0.0.1', s[1], s[2], u.searchParams);
  // stores answer at different speeds, so the answers arrive out of order
  const ms = s ? [...s[1]].reduce((a, c) => a + c.charCodeAt(0), 0) % 25 : 0;
  setTimeout(() => { if (!j) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(j)); }, ms);
});

async function search(base, q, web) {
  const mem = new Map(), cache = { get: async (k) => mem.get(k) || null, set: async (k, v) => { mem.set(k, { t: Date.now(), v }); } };
  const fetchJSON = async (url) => { const u = new URL(url); const r = await fetch(base + '/fake/' + u.hostname + u.pathname + u.search); let json = null; if (r.ok) { try { json = await r.json(); } catch {} } return { status: r.status, json }; };
  const shop = SH.createClient({ fetchJSON, cache, storeOf: (d) => ST.STORES.find(s => s.domain === d), suggest: !web });
  const plan = SR.plan(ST.STORES, q, { kindOf: (x) => TA.kindOf({ title: x }).kind, related: TA.related, cats: ST.CATEGORIES, known: require('../src/stockists.json'), n: web ? 72 : 150 });
  const brands = plan.brands.map(b => b.name), events = [];
  const run = SR.fanOut({ q, domains: plan.domains, conc: web ? 12 : 24, enough: SR.enoughOf(q, web ? { min: 24 } : {}),
    ask: (d) => SR.askEach((dd, qq) => (qq === '*' ? shop.products(dd, 1, 30).then(l => l || []) : shop.storeSearch(dd, qq, 10, { brands, match: (items, x) => SR.rank(items, x) })), d, SR.queriesFor(plan, d)),
    onStore: (items, info) => events.push({ n: items.length, ...info }) });
  const all = await run.done;
  return { plan, events, all, ranked: SR.rank(all, q) };
}

srv.listen(0, '127.0.0.1', async () => {
  const base = `http://127.0.0.1:${srv.address().port}`;
  try {
    for (const web of [false, true]) {
      const tag = web ? 'web' : 'app';
      const r = await search(base, 'nike mind 001', web);
      ok(r.plan.brands[0] && r.plan.brands[0].name === 'nike' && r.plan.rest === 'mind 001', `${tag}: the query is read as Nike plus "mind 001"`);
      const firstHit = r.events.findIndex(e => e.n > 0);
      ok(firstHit >= 0 && firstHit < r.events.length - 1 && !r.events[firstHit].done, `${tag}: results stream in before the last store answers (first after ${firstHit + 1} of ${r.events.length} answers)`);
      ok(r.events.some(e => e.asking > 0) && r.events[r.events.length - 1].done, `${tag}: the live count says how many stores are being asked, and the last answer says done`);
      ok(r.events.length <= r.plan.domains.length && r.plan.domains.length >= (web ? 72 : 150), `${tag}: asks up to ${r.plan.domains.length} stores in waves (${r.events.length} answered)`);
      ok(r.ranked.full >= 1 && r.ranked.slice(0, r.ranked.full).every(p => /Mind 001/.test(p.title)), `${tag}: products with every word first (${r.ranked.full}: ${r.ranked[0] && r.ranked[0].title})`);
      ok(!r.ranked.slice(0, r.ranked.full).some(p => /002/.test(p.title)), `${tag}: "001" matches exactly (Mind 002 is not a match)`);
      ok(r.all.filter(p => /Mind 001/.test(p.title)).length >= 3 && r.ranked[0].also >= 2, `${tag}: the same Nike piece from ${r.ranked[0].also + 1} stores shows once, the other stores counted`);
      const sg = SR.suggest('nike mind 001', r.all);
      ok(sg.every(x => /nike|mind|air/.test(x)), `${tag}: suggestions only from real titles (${sg.join(', ')})`);
      const l = await search(base, 'lamp', web);
      ok(l.ranked.length >= 3 && l.ranked.every(p => /lamp/i.test(p.title + ' ' + p.type)), `${tag}: "lamp" finds lamps only (${l.ranked.length})`);
      const e = await search(base, 'zzqx nothing', web);
      ok(e.ranked.length === 0 && e.events[e.events.length - 1].done && SR.suggest('zzqx nothing', e.all).length === 0, `${tag}: nothing found, nothing suggested`);
    }
  } catch (err) { fail++; console.log('FAIL search smoke threw ' + err.stack); }
  srv.close();
  console.log(`\nsearch smoke: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
});
