/* Drop search (1.7.1, the owner: "make drops searches actually look"). Pure (UMD): used by the main process, the
   renderer and the web shim. A query goes out to a capped pool of stores at once (followed stores, then the stores
   that sell what the query names, then a spread of the rest), results stream in as each store answers, and the list
   is ranked by how well each product matches: every word in the title, in the same order, the product type and tags,
   then a sane price and a picture. The same product twice is shown once. Words are normalised (accents, case,
   plurals) so "Sneakers", "sneaker" and "snéaker" find the same things.
   1.9.2 (the owner: "fix the search cuz it definitely doesn't work"): a plain product search, smarter underneath. A
   query that names a brand ("nike mind 001") is read as brand words plus the rest; the stores asked are chosen by
   relevance (the brand's own store, stores that stocked that brand before, the query's categories and the brand's,
   followed stores, what the person shops, then how well known a store is), never at random, and asked in waves of
   about 24, up to about 150, stopping early once enough real matches are in. Words with digits ("001") match exactly,
   other words also match with one typo; a product whose title or brand has every word comes first. The same product
   at two stores shows once. Suggestions come only from real product titles that came back. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.DropSearch = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  // ---------------------------------------------------------------- words
  const norm = (s) => String(s == null ? '' : s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();
  // a cheap English stemmer: plurals and the usual endings, enough that "lamps", "boxes", "berries" meet "lamp", "box", "berry"
  function stem(w) {
    if (w.length <= 3 || /\d/.test(w)) return w;
    if (/ies$/.test(w) && w.length > 4) return w.slice(0, -3) + 'y';
    if (/(ss|us|is)$/.test(w)) return w;
    if (/(x|z|ch|sh|ss)es$/.test(w)) return w.slice(0, -2);
    if (/s$/.test(w)) return w.slice(0, -1);
    return w;
  }
  const STOP = new Set(['the', 'and', 'for', 'with', 'of', 'a', 'an', 'in', 'to', 'by', 'on']);
  function terms(q) {
    const out = [];
    for (const w of norm(q).split(' ')) { if (!w || STOP.has(w) || (w.length < 2 && !/\d/.test(w))) continue; const s = stem(w); if (!out.includes(s)) out.push(s); }
    return out;
  }
  const toks = (s) => norm(s).split(' ').filter(Boolean).map(stem);
  // a query word matches a word in the text when they are equal, or the text word starts with it (3 letters or more)
  // 1.9.2: a word with digits ("001", "550", "v2") only matches itself, so "Mind 001" never finds "Mind 0012"
  const hasDigit = (w) => /\d/.test(w);
  const hit = (t, w) => t === w || (!hasDigit(w) && w.length >= 3 && t.startsWith(w));
  // one typo (a letter missing, extra, wrong or two swapped) in words of five letters or more, never with digits
  function near(a, b) {
    if (a === b) return true;
    if (a.length < 5 || b.length < 5 || hasDigit(a) || hasDigit(b) || Math.abs(a.length - b.length) > 1) return false;
    let i = 0, j = 0, d = 0;
    while (i < a.length && j < b.length) {
      if (a[i] === b[j]) { i++; j++; continue; }
      if (++d > 1) return false;
      if (a.length > b.length) i++; else if (b.length > a.length) j++;
      else if (a[i + 1] === b[j] && a[i] === b[j + 1]) { i += 2; j += 2; } else { i++; j++; }
    }
    return d + (a.length - i) + (b.length - j) <= 1;
  }
  const where = (words, w) => { for (let i = 0; i < words.length; i++) if (hit(words[i], w)) return i; return -1; };
  const whereNear = (words, w) => { for (let i = 0; i < words.length; i++) if (near(words[i], w)) return i; return -1; };

  // ---------------------------------------------------------------- ranking
  // the score of one product for a query; below 0 means it does not match. full(p, q) says whether every word is there.
  function match(p, T) {
    const title = toks(p.title), type = toks(p.type), tags = toks((p.tags || []).join(' ')), vendor = toks(p.vendor || ''), store = toks(p.store || '');
    let s = 0, matched = 0, numMiss = 0, strong = 0; const pos = [];
    for (const w of T) {
      const i = where(title, w);
      if (i >= 0) { s += 4; matched++; strong++; pos.push(i); continue; }
      // the brand: "nike" finds a Kith product whose vendor is Nike
      if (where(vendor, w) >= 0) { s += 3.5; matched++; strong++; continue; }
      const f = whereNear(title, w);
      if (f >= 0) { s += 3; matched++; strong++; pos.push(f); continue; }
      if (where(type, w) >= 0) { s += 2.5; matched++; continue; }
      if (where(tags, w) >= 0) { s += 1.5; matched++; continue; }
      // 1.10.1: the store's name written as one word ("prodirect" for Pro:Direct Sport) finds everything it sells
      if (w.length >= 5 && !hasDigit(w) && store.length >= 2 && (store[0] + store[1] === w || store.slice(0, 3).join('') === w)) { s += 3.5; matched++; strong++; continue; }
      if (where(store, w) >= 0) { s += 1; matched++; continue; }
      if (hasDigit(w)) numMiss++;
    }
    return { s, matched, numMiss, strong, pos, title };
  }
  function score(p, q, T = terms(q)) {
    if (!p || !T.length) return -1;
    const m = match(p, T), title = m.title, pos = m.pos;
    let s = m.s;
    if (!m.matched) return -1;
    if (m.matched < T.length) {
      // a close match needs at least one word in the title or the brand (not just the store's name or a tag)
      if ((T.length > 1 && m.matched / T.length < 0.5) || !m.strong) return -1;
      // a model number that is not there is a different product ("Mind 002" is not "Mind 001")
      s -= 3 * (T.length - m.matched) + 4 * m.numMiss;
    }
    // the words in the same order, next to each other, at the head of the title
    if (pos.length > 1) { let inOrder = true, tight = true; for (let i = 1; i < pos.length; i++) { if (pos[i] <= pos[i - 1]) inOrder = false; if (pos[i] !== pos[i - 1] + 1) tight = false; } if (inOrder) s += 1.5; if (tight) s += 1.5; }
    if (pos.length && pos[0] === 0) s += 0.5;
    if (T.length > 1 && norm(p.title).includes(T.join(' '))) s += 1;
    // the last query word is usually the thing ("linen shirt" is a shirt): a title that ends on it is what was asked for
    if (title.length && hit(title[title.length - 1], T[T.length - 1])) s += 1;
    // shorter titles that match are closer matches
    s -= Math.min(1.5, Math.max(0, title.length - T.length) * 0.1);
    // a sane price and a picture
    const price = Number(p.price);
    if (!(price > 0)) s -= 2; else if (price > 100000) s -= 1;
    s += p.image ? 1 : -3;
    if (p.available === false) s -= 0.75;
    return s;
  }
  const full = (p, q, T = terms(q)) => !!p && T.length > 0 && match(p, T).matched === T.length;
  // the same product shown once: the same store and handle, or the same title, store and price; and (1.9.2) the same
  // branded product at two stores (the same title and the same brand, when the brand is not the store itself: a Nike
  // shoe at Kith and at Undefeated) shows once, the better ranked one, with `also` counting the other stores
  function dedupe(items) {
    const seen = new Set(), brand = new Map(), out = [];
    for (const p of items) {
      if (!p) continue;
      const a = p.key || ((p.base || p.domain || '') + '/' + (p.handle || '')), b = norm(p.title) + '|' + norm(p.store || p.domain) + '|' + (p.price ?? '');
      if (seen.has(a) || seen.has(b)) continue;
      seen.add(a); seen.add(b);
      const v = norm(p.vendor), st = norm(p.store);
      if (v && v !== st && !st.includes(v) && toks(p.title).length >= 2) {
        const c = norm(p.title) + '|' + v, i = brand.get(c);
        if (i != null) { if (out[i].domain !== p.domain) out[i] = { ...out[i], also: (out[i].also || 0) + 1 }; continue; }
        brand.set(c, out.length);
      }
      out.push(p);
    }
    return out;
  }
  // rank: score, drop what does not match, products with every word first, best first (ties keep the order the
  // stores answered in), then dedupe. The list's `full` says how many at its head have every word.
  function rank(items, q) {
    const T = terms(q); if (!T.length) { const e = []; e.full = 0; return e; }
    const sc = items.map((p, i) => [score(p, q, T), i, p, full(p, q, T) ? 1 : 0]).filter(x => x[0] >= 0);
    sc.sort((a, b) => b[3] - a[3] || b[0] - a[0] || a[1] - b[1]);
    const head = dedupe(sc.filter(x => x[3]).map(x => x[2])), tail = dedupe(sc.filter(x => !x[3]).map(x => x[2]));
    const out = dedupe([...head, ...tail]); out.full = head.length;
    return out;
  }

  // ---------------------------------------------------------------- which stores
  // what kind of thing a query names, in the directory's categories
  const KIND_CAT = {
    shoes: ['sneakers', 'running shoes', 'boots', 'sandals', 'heels', 'loafers', 'slippers', 'shoes'],
    fashion: ['hoodies', 't-shirts', 'shirts', 'sweaters', 'jackets', 'coats', 'jeans', 'trousers', 'shorts', 'dresses', 'skirts', 'swimwear', 'socks', 'underwear', 'hats', 'bags', 'backpacks', 'wallets', 'sunglasses'],
    jewelry: ['watches', 'jewellery', 'rings', 'necklaces', 'earrings'],
    beauty: ['serums', 'moisturisers', 'cleansers', 'sunscreen', 'face masks', 'fragrance', 'makeup', 'lipstick', 'haircare'],
    home: ['candles', 'lamps', 'sofas', 'chairs', 'tables', 'beds', 'bedding', 'towels', 'rugs', 'mugs', 'cookware', 'knives', 'tableware', 'plants'],
    tech: ['headphones', 'speakers', 'phone cases', 'chargers', 'keyboards', 'cameras'],
    grocery: ['coffee', 'tea', 'snacks'], health: ['supplements'], sport: ['yoga mats', 'water bottles', 'running shoes'], kids: ['toys'], books: ['books'], pets: ['pet gear'],
  };
  const CAT_OF = {}; for (const [c, ks] of Object.entries(KIND_CAT)) for (const k of ks) (CAT_OF[k] = CAT_OF[k] || []).push(c);
  // the directory categories a query points at: from the kind it names (kindOf, from taste.js), its family, and
  // category words themselves ("beauty", "shoes")
  function catsFor(q, { kindOf, related, cats = [] } = {}) {
    const out = [];
    const add = (c) => { if (c && !out.includes(c)) out.push(c); };
    const kind = kindOf ? kindOf(q) : '';
    if (kind) { (CAT_OF[kind] || []).forEach(add); if (related) for (const k of related(kind)) (CAT_OF[k] || []).forEach(add); }
    const T = terms(q);
    for (const [id, name] of cats) { const n = toks(name + ' ' + id); if (T.some(w => n.some(t => hit(t, w)))) add(id); }
    return out;
  }
  // ---------------------------------------------------------------- brands (1.9.2)
  // brands people search by, and the directory categories that sell them. Stores in the directory count too (a query
  // that names a store, "allbirds wool runner", is that store's brand).
  const BRANDS = {
    'nike': 'shoes sport fashion', 'jordan': 'shoes sport fashion', 'air jordan': 'shoes sport fashion', 'adidas': 'shoes sport fashion', 'yeezy': 'shoes fashion',
    'new balance': 'shoes sport fashion', 'asics': 'shoes sport', 'puma': 'shoes sport fashion', 'reebok': 'shoes sport', 'vans': 'shoes fashion', 'converse': 'shoes fashion',
    'salomon': 'shoes sport', 'hoka': 'shoes sport', 'on running': 'shoes sport', 'saucony': 'shoes sport', 'brooks': 'shoes sport', 'mizuno': 'shoes sport',
    'birkenstock': 'shoes fashion', 'dr martens': 'shoes fashion', 'timberland': 'shoes fashion', 'ugg': 'shoes fashion', 'crocs': 'shoes fashion', 'clarks': 'shoes',
    'veja': 'shoes fashion', 'onitsuka tiger': 'shoes fashion', 'under armour': 'sport fashion', 'lululemon': 'sport fashion', 'gymshark': 'sport fashion',
    'the north face': 'sport fashion', 'north face': 'sport fashion', 'patagonia': 'sport fashion', 'arcteryx': 'sport fashion', 'columbia': 'sport fashion',
    'carhartt': 'fashion', 'stussy': 'fashion', 'supreme': 'fashion', 'palace': 'fashion', 'champion': 'fashion sport', 'ralph lauren': 'fashion luxury', 'polo ralph lauren': 'fashion',
    'levis': 'fashion', 'tommy hilfiger': 'fashion', 'calvin klein': 'fashion', 'lacoste': 'fashion', 'fear of god': 'fashion luxury', 'kith': 'fashion shoes',
    'gucci': 'luxury fashion', 'prada': 'luxury fashion', 'balenciaga': 'luxury fashion', 'louis vuitton': 'luxury', 'dior': 'luxury beauty', 'chanel': 'luxury beauty',
    'apple': 'tech', 'iphone': 'tech', 'airpods': 'tech', 'samsung': 'tech', 'sony': 'tech', 'bose': 'tech', 'beats': 'tech', 'anker': 'tech', 'logitech': 'tech', 'jbl': 'tech',
    'nintendo': 'games tech', 'playstation': 'games tech', 'xbox': 'games tech', 'lego': 'kids', 'dyson': 'home tech', 'stanley': 'home sport', 'yeti': 'home sport',
    'hydro flask': 'home sport', 'le creuset': 'home', 'casio': 'jewelry tech', 'g shock': 'jewelry', 'seiko': 'jewelry', 'rolex': 'jewelry luxury', 'pandora': 'jewelry',
    'glossier': 'beauty', 'cerave': 'beauty health', 'the ordinary': 'beauty', 'fenty': 'beauty', 'rare beauty': 'beauty', 'olaplex': 'beauty', 'drunk elephant': 'beauty', 'sol de janeiro': 'beauty',
  };
  // words that are never a brand on their own, however a store is called
  const GENERIC = new Set(['shop', 'store', 'the', 'new', 'sale', 'gift', 'gifts', 'home', 'black', 'white', 'blue', 'red', 'green', 'pink', 'gold', 'silver', 'organic', 'natural', 'kids', 'baby', 'men', 'mens', 'women', 'womens', 'mini', 'pro', 'max', 'one', 'air', 'original', 'classic', 'premium', 'best', 'love', 'life', 'style', 'studio', 'house', 'outlet', 'market', 'mind', 'shoe', 'shoes', 'bag', 'bags', 'lamp', 'tea', 'coffee', 'book', 'books', 'toy', 'toys', 'boots', 'jeans', 'socks', 'hats', 'watches', 'candles', 'running', 'wool', 'runner']);
  // the directory's first block (hand-made, the best known stores) and then the Wikidata block; later ones were found
  // by the scans. How well known a store is counts a little, after everything the query says.
  const POPULAR = 951, KNOWN = 1745; // 1.10.1: 58 famous retailers added before "Kikki.K"
  // the directory by name: normalised names (and the domain's first label) of one to three words -> stores, best known first
  const nameIndex = new WeakMap();
  function namesOf(stores) {
    let ix = nameIndex.get(stores); if (ix && ix.n === stores.length) return ix;
    ix = new Map(); ix.n = stores.length;
    stores.forEach((st, i) => {
      if (st.mono) return; // 1.10: the big directory's small shops are not brands people search by
      const n = norm(String(st.name || '').replace(/\b(official|online|store|shop|inc|ltd|llc|co)\b\.?/gi, ' '));
      const label = String(st.domain || '').replace(/^www\./, '').split('.')[0].replace(/-/g, ' ');
      for (const k of new Set([n, norm(label)])) {
        const w = k.split(' ');
        if (!k || w.length > 3 || (w.length === 1 && (k.length < 3 || GENERIC.has(k) || /^\d+$/.test(k)))) continue;
        if (!ix.has(k)) ix.set(k, []); ix.get(k).push(i);
      }
    });
    nameIndex.set(stores, ix); return ix;
  }
  // what a query names: brands (with the directory store of that name, if there is one, and the categories that sell
  // it), and the rest of the query without the brand words ("nike mind 001" -> nike + "mind 001")
  function brandsIn(q, stores = []) {
    const words = norm(q).split(' ').filter(Boolean), used = new Array(words.length).fill(false), out = [];
    const ix = stores.length ? namesOf(stores) : new Map();
    for (let len = Math.min(3, words.length); len >= 1; len--) {
      for (let i = 0; i + len <= words.length; i++) {
        if (used.slice(i, i + len).some(Boolean)) continue;
        const k = words.slice(i, i + len).join(' ');
        if (len === 1 && (GENERIC.has(k) || k.length < 3 || hasDigit(k))) continue;
        const known = BRANDS[k] || BRANDS[k.replace(/ /g, '')];
        // a store's name counts as a brand when the store is well known (the directory's first part), when the name is
        // more than one word, or when it is a known brand; the best known store of that name wins
        let st = null;
        for (const si of ix.get(k) || ix.get(k.replace(/ /g, '')) || []) { if (len > 1 || known || si < POPULAR) { st = stores[si]; break; } }
        if (!known && !st) continue;
        for (let j = i; j < i + len; j++) used[j] = true;
        out.push({ name: k, words: words.slice(i, i + len), cats: known ? known.split(' ') : [st.cat], domain: st ? st.domain : '', shopify: !!(st && st.shopify) });
      }
    }
    // 1.10.1: a store's name typed as one word ("prodirect" for Pro:Direct Sport, "newbalance"): the first two or more
    // words of its name run together, best known store first
    words.forEach((w, i) => {
      if (used[i] || w.length < 5 || hasDigit(w) || GENERIC.has(w)) return;
      let best = -1;
      for (const [k, l] of ix) {
        const si = l[0]; if (best >= 0 && si >= best) continue;
        const kw = k.split(' '); if (kw.length < 2) continue;
        let acc = ''; for (let j = 0; j < kw.length && acc.length < w.length; j++) { acc += kw[j]; if (j >= 1 && acc === w) { best = si; break; } }
      }
      if (best < 0) return;
      const st = stores[best]; used[i] = true;
      out.push({ name: w, words: [w], cats: [st.cat], domain: st.domain, shopify: !!st.shopify });
    });
    return { brands: out, rest: words.filter((w, i) => !used[i]).join(' ') };
  }
  // the stores that stocked a brand before: learn(mem, items) remembers which stores answered with products of which
  // brand (vendor), on this device only; stockists(mem, brands, known) reads it back as { domain: weight }, with
  // `known` (src/stockists.json, from scripts/stores/vendors.py: brand -> the multi-brand stores that sell it, the
  // biggest sellers first) as the starting point
  function learn(mem, items, { max = 400, per = 40 } = {}) {
    mem = mem || {};
    for (const p of items || []) {
      const v = norm(p && p.vendor); if (!v || v.length > 40 || !p.domain || v === norm(p.store)) continue;
      const m = mem[v] = mem[v] || {}; m[p.domain] = Math.min(50, (m[p.domain] || 0) + 1);
      const ks = Object.keys(m); if (ks.length > per) { ks.sort((a, b) => m[a] - m[b]); delete m[ks[0]]; }
    }
    const vs = Object.keys(mem); if (vs.length > max) for (const v of vs.slice(0, vs.length - max)) delete mem[v];
    return mem;
  }
  function stockists(mem, brands, known = null) {
    const out = {};
    for (const b of brands || []) {
      for (const [v, m] of Object.entries(mem || {})) if (v === b.name || v.startsWith(b.name + ' ')) for (const [d, n] of Object.entries(m)) out[d] = (out[d] || 0) + n;
      const k = known && (known[b.name] || known[b.name.replace(/ /g, '')]);
      if (Array.isArray(k)) k.forEach((d, i) => { out[d] = (out[d] || 0) + Math.max(1, 5 - i / 8); });
    }
    return out;
  }

  // ---------------------------------------------------------------- the plan (1.9.2): which stores, what to ask each
  // ranked by relevance, never at random: the brand's own Shopify store; stores that stocked the brand before; store
  // names that share the query's words; followed stores; the query's (and the brand's) categories; the categories the
  // person shops (taste); then how well known. Shopify stores only, at most n.
  // 1.10: the directory can hold well over 100,000 stores, so the pool is scored over likely candidates only (the
  // query's and brand's categories, the person's, stores by name, known stockists, followed stores, the best known),
  // from indexes built once per directory (and again when the web adds a chunk)
  const poolIndex = new WeakMap();
  function indexOf(stores) {
    let ix = poolIndex.get(stores); if (ix && ix.n === stores.length) return ix;
    ix = { n: stores.length, sh: [], byCat: {}, byTok: new Map(), byDomain: new Map() };
    stores.forEach((st, i) => {
      if (!st.shopify) return;
      ix.sh.push(i); (ix.byCat[st.cat] = ix.byCat[st.cat] || []).push(i); ix.byDomain.set(st.domain, i);
      for (const w of new Set(String(st.name || '').toLowerCase().split(/[^a-z0-9]+/))) { if (w.length < 4) continue; const t = stem(w); const l = ix.byTok.get(t); if (l) l.push(i); else ix.byTok.set(t, [i]); }
    });
    poolIndex.set(stores, ix); return ix;
  }
  function pickStores(stores, q, { favs = [], tasteCats = [], kindOf, related, cats = [], mem = null, known = null, n = 150, plan: pl = null } = {}) {
    const P = pl || brandsIn(q, stores), ix = indexOf(stores);
    const want = catsFor(P.rest || q, { kindOf, related, cats });
    for (const b of P.brands) for (const c of b.cats) if (!want.includes(c)) want.push(c);
    const stock = stockists(mem, P.brands, known), T = terms(P.rest || q).filter(w => w.length >= 4 && !hasDigit(w));
    const fav = new Set(favs), own = new Set(P.brands.filter(b => b.shopify).map(b => b.domain));
    // the candidates
    const cand = new Set();
    const addD = (d) => { const i = ix.byDomain.get(d); if (i != null) cand.add(i); };
    own.forEach(addD); fav.forEach(addD); Object.keys(stock).forEach(addD);
    const named = new Set(); for (const w of T) if (!GENERIC.has(w)) for (const i of ix.byTok.get(w) || []) { named.add(i); cand.add(i); }
    for (const c of [...want, ...tasteCats]) for (const i of ix.byCat[c] || []) cand.add(i);
    for (const i of ix.sh) { if (i >= KNOWN) break; cand.add(i); }
    for (const i of ix.sh) { if (cand.size >= n) break; cand.add(i); }
    const scored = [];
    for (const i of cand) {
      const st = stores[i];
      let s = 0;
      if (own.has(st.domain)) s += 1000;
      if (stock[st.domain]) s += Math.min(80, 25 + 10 * stock[st.domain]);
      if (named.has(i)) s += 20; // a store named for the words, a little (1.10: there are many small shops called anything)
      if (fav.has(st.domain)) s += 60;
      const ci = want.indexOf(st.cat); if (ci >= 0) s += Math.max(20, 45 - 8 * ci);
      if (tasteCats.includes(st.cat)) s += 12;
      s += i < POPULAR ? 18 : i < KNOWN ? 10 : 0;
      scored.push([s, i, st.domain]);
    }
    scored.sort((a, b) => b[0] - a[0] || a[1] - b[1]);
    return scored.slice(0, n).map(x => x[2]);
  }
  // the plan for one query: its brands, the rest, and the stores to ask, in order (asked in waves)
  function plan(stores, q, o = {}) {
    const P = brandsIn(q, stores);
    return { q, brands: P.brands, rest: P.rest, domains: pickStores(stores, q, { ...o, plan: P }) };
  }
  // what to ask one store, in turn until one answers with something: the whole query, then without the brand words
  // ("mind 001": a store's own search may not know the brand). The brand's own store is asked without them first.
  // '*' means the store's newest products (the caller's ask answers it with its product list).
  function queriesFor(P, domain) {
    const own = (P.brands || []).some(b => b.domain === domain), r = P.rest && P.rest !== norm(P.q) ? P.rest : '';
    // the query is only the store's own name: its newest products ('*'), then its own search for the name
    if (own && !r) return ['*', P.q];
    return [...new Set((own ? [r, P.q] : [P.q, r]).filter(Boolean))];
  }
  async function askEach(ask, domain, qs) {
    for (const q of qs) { const got = (await ask(domain, q)) || []; if (got.length) return got; }
    return [];
  }

  // ---------------------------------------------------------------- the fan out
  // ask the stores in waves (at most conc at a time, in the plan's order); onStore(items, { domain, answered, total,
  // asking, done }) as each one answers, so the screen fills in as it goes. enough(all, answered) stops early once
  // enough real matches are in (done is then true on that answer). cancel() stops asking (a new query): nothing more is
  // reported. Resolves with everything that came back.
  function fanOut({ q, domains, ask, conc = 24, onStore = () => {}, enough = null }) {
    let i = 0, answered = 0, asking = 0, stopped = false, finished = false;
    const total = domains.length, all = [];
    const one = async () => {
      while (!stopped && !finished && i < domains.length) {
        const d = domains[i++];
        asking++;
        let got = [];
        try { got = (await ask(d, q)) || []; } catch { got = []; }
        asking--; answered++;
        if (stopped || finished) return;
        all.push(...got);
        let done = answered >= total;
        if (!done && enough) { try { if (enough(all, answered)) { done = true; finished = true; } } catch {} }
        try { onStore(got, { domain: d, answered, total, asking: done ? 0 : asking + Math.min(conc - asking, domains.length - i), done }); } catch {}
      }
    };
    const done = Promise.all(Array.from({ length: Math.min(conc, total) }, one)).then(() => all);
    return { done, cancel: () => { stopped = true; } };
  }
  // stop early: at least a first wave asked, and plenty of products with every word
  const enoughOf = (q, { want = 60, min = 48 } = {}) => (all, answered) => answered >= min && rank(all, q).full >= want;

  // ---------------------------------------------------------------- suggestions (1.9.2)
  // other searches to try, only from real product titles that came back (never recent searches or guesses): the
  // heads of close titles ("Nike Mind 002 Flyknit - Black" -> "nike mind 002 flyknit"), closest first
  function suggest(q, items, { n = 5 } = {}) {
    const T = terms(q), nq = norm(q); if (!T.length) return [];
    const seen = new Map();
    for (const p of items || []) {
      if (!p || !p.title) continue;
      const head = norm(String(p.title).split(/ [-|–—(] |, /)[0]).split(' ').slice(0, 6).join(' ');
      if (!head || head === nq || head.length < 3 || seen.has(head)) continue;
      const words = toks(head), m = T.filter(w => words.some(t => hit(t, w) || near(t, w))).length;
      if (m < Math.max(1, Math.ceil(T.length / 2))) continue;
      const vend = norm(p.vendor), lead = vend && !head.startsWith(vend) && T.some(w => toks(vend).some(t => hit(t, w))) ? vend + ' ' : '';
      seen.set(head, [m / T.length - words.length * 0.01, (lead + head).trim()]);
    }
    return [...new Set([...seen.values()].sort((a, b) => b[0] - a[0]).map(x => x[1]).filter(x => x !== nq))].slice(0, n);
  }

  // ---------------------------------------------------------------- filters, sort and facets (the results screen)
  const onSale = (p) => p.compare > 0 && p.price > 0 && p.compare > p.price;
  const dropPct = (p) => (onSale(p) ? (p.compare - p.price) / p.compare : 0);
  // value(p) is the price in one currency (the renderer converts); filters: { cat, store, min, max, sale, stock }
  function apply(items, f = {}, sort = 'rel', value = (p) => p.price) {
    let l = items.filter(p => (!f.cat || p.cat === f.cat) && (!f.store || p.domain === f.store) && (!f.sale || onSale(p)) && (!f.stock || p.available !== false)
      && (f.min == null || (value(p) ?? -1) >= f.min) && (f.max == null || (value(p) ?? 1e15) < f.max));
    if (sort === 'low') l = [...l].sort((a, b) => (value(a) ?? 1e15) - (value(b) ?? 1e15));
    else if (sort === 'high') l = [...l].sort((a, b) => (value(b) ?? -1) - (value(a) ?? -1));
    else if (sort === 'drop') l = [...l].sort((a, b) => dropPct(b) - dropPct(a));
    return l;
  }
  // round price steps for the price chips, from what came back
  function priceBands(values) {
    const v = values.filter(x => x > 0).sort((a, b) => a - b);
    if (v.length < 4) return [];
    const nice = (x) => { const p = Math.pow(10, Math.floor(Math.log10(x))); return Math.round(x / p * 2) / 2 * p; };
    const a = nice(v[Math.floor(v.length / 3)]), b = nice(v[Math.floor(v.length * 2 / 3)]);
    if (!(a > 0) || !(b > a)) return [];
    return [[null, a], [a, b], [b, null]];
  }
  function facets(items) {
    const cats = {}, stores = {};
    for (const p of items) { if (p.cat) cats[p.cat] = (cats[p.cat] || 0) + 1; const d = p.domain; if (d) { stores[d] = stores[d] || { domain: d, name: p.store || d, n: 0 }; stores[d].n++; } }
    return { cats: Object.entries(cats).sort((a, b) => b[1] - a[1]), stores: Object.values(stores).sort((a, b) => b.n - a.n), sale: items.filter(onSale).length, stock: items.filter(p => p.available !== false).length };
  }
  // ---------------------------------------------------------------- 1.10.3: stores by name
  // (the owner: "when you search stores like this, add the store and more stuff like prodirect for suggestions"). Every
  // store in the directory is found by its own name, typed any way: punctuation, spaces, accents and case do not count
  // ("prodirect", "pro direct", "Pro:Direct" all find Pro:Direct Sport), nor does the domain's ending (prodirectsport
  // finds prodirectsport.com); a name word finds it too ("jd" finds JD Sports), and a long name allows one typo. The
  // same brand in several countries (Zalando DE, Zalando FR) shows once, the person's country first. The index is a
  // flat array of keys made once per store (lazily, and topped up as directory chunks arrive); a lookup is one pass
  // over it with string compares, a few milliseconds for 33,000 stores.
  const compact = (s) => norm(s).replace(/ /g, '');
  const TLDS = new Set(['com', 'net', 'org', 'co', 'shop', 'store', 'online', 'io', 'uk', 'us', 'de', 'fr', 'it', 'es', 'nl', 'be', 'at', 'ch', 'se', 'dk', 'no', 'fi', 'pl', 'cz', 'sk', 'hu', 'ro', 'pt', 'ie', 'gr', 'ca', 'au', 'nz', 'jp', 'kr', 'cn', 'hk', 'tw', 'sg', 'my', 'in', 'ae', 'sa', 'za', 'br', 'mx', 'ar', 'cl', 'ru', 'ua', 'tr', 'il', 'eu', 'global', 'world', 'ltd', 'inc', 'shopping', 'boutique', 'fashion', 'clothing', 'store', 'gr', 'lt', 'lv', 'ee', 'si', 'hr', 'bg', 'rs', 'is', 'lu', 'ph', 'id', 'th', 'vn', 'pe', 'co']);
  function domainKey(d) {
    const host = String(d || '').toLowerCase().replace(/^https?:\/\//, '').split('/')[0].replace(/^(www|shop|store|en|us|uk|eu)\./, '');
    const parts = host.split('.'); while (parts.length > 1 && TLDS.has(parts[parts.length - 1])) parts.pop();
    return parts.join('').replace(/[^a-z0-9]/g, '');
  }
  function storeIndex(prev) {
    const I = prev || { n: 0, keys: [] };
    return { add(stores) { for (let i = I.n; i < stores.length; i++) { const s = stores[i]; const words = norm(s.name).split(' ').filter(Boolean); I.keys.push({ s, name: words.join(''), dom: domainKey(s.domain), words }); } I.n = stores.length; return I; }, I };
  }
  // the score of one store for a query (compact form qc, words qw); 0 = no match
  function storeScore(k, qc, qw, pfx) {
    if (k.name === qc) return 100;
    if (k.dom === qc) return 96;
    if (qc.length >= 2 && k.name.startsWith(qc)) return 84 - Math.min(20, (k.name.length - qc.length) / 2);
    if (qc.length >= 3 && k.dom.startsWith(qc)) return 78 - Math.min(20, (k.dom.length - qc.length) / 2);
    if (qw.length === 1 && k.words.includes(qc)) return 70 - Math.min(10, k.words.length);
    if (qw.length > 1 && k.words.length >= qw.length && qw.every(w => k.words.some(x => x === w || (w.length >= 3 && x.startsWith(w))))) return 66;
    if (qc.length >= 4 && k.name.includes(qc)) return 52;
    if (qc.length >= 4 && k.dom.includes(qc)) return 48;
    if (qc.length >= 5 && (near(k.name, qc) || near(k.dom, qc))) return 44;
    if (k.name.length >= 5 && qc.startsWith(k.name)) return 40;
    // "prodirect boots": the first words name the store (its name or domain starts with them), the rest is a product
    for (let m = pfx.length - 1; m >= 1; m--) { const p = pfx[m]; if (p.length >= 4 && (k.name.startsWith(p) || k.dom.startsWith(p))) return 30 + m; }
    return 0;
  }
  // { stores: [{ store, score, alts }], best } ; o.country: the person's country (ISO), o.n: how many
  function matchStores(index, q, o = {}) {
    const qc = compact(q), qw = norm(q).split(' ').filter(Boolean);
    if (qc.length < 2) return [];
    const country = String(o.country || '').toUpperCase(), groups = new Map();
    const pfx = qw.map((_, m) => qw.slice(0, m).join('')); // pfx[m]: the first m words, run together
    for (const k of index.keys) {
      let sc = storeScore(k, qc, qw, pfx); if (!sc) continue;
      const s = k.s;
      sc += (s.shopify ? 2 : 0) + (!s.mono ? 3 : 0) + (country && (s.countries || []).includes(country) ? 4 : 0);
      const g = k.dom || k.name, was = groups.get(g); // one brand: zalando.de, zalando.fr and zalando.co.uk are one group
      if (!was) groups.set(g, { store: s, score: sc, alts: 0 });
      else { was.alts++; if (sc > was.score) { was.store = s; was.score = sc; } }
    }
    return [...groups.values()].sort((a, b) => b.score - a.score || a.store.name.length - b.store.name.length).slice(0, o.n || 6);
  }
  // stores like this one: the same category, sharing a country, the ones Drop can show first, never the same brand
  function similarStores(stores, s, o = {}) {
    if (!s) return [];
    const cc = new Set((s.countries || []).filter(c => c !== 'WW')), name = compact(s.name), n = o.n || 8, out = [];
    const score = (x) => (x.shopify ? 4 : 0) + (!x.mono ? 3 : 0) + ((x.countries || []).some(c => cc.has(c)) ? 2 : 0) + ((x.countries || []).includes('WW') ? 1 : 0);
    const pool = [];
    for (const x of stores) if (x.cat === s.cat && x.domain !== s.domain && compact(x.name) !== name) pool.push(x);
    pool.sort((a, b) => score(b) - score(a));
    const seen = new Set();
    for (const x of pool) { const k = compact(x.name); if (seen.has(k)) continue; seen.add(k); out.push(x); if (out.length >= n) break; }
    return out;
  }
  // the closest store names when nothing matched (a few letters off): suggestions, never an empty page
  function closestStores(index, q, n = 5) {
    const qc = compact(q); if (qc.length < 3) return [];
    const dist = (a, b) => { if (Math.abs(a.length - b.length) > 3) return 9; const m = a.length, k = b.length; let prev = Array.from({ length: k + 1 }, (_, j) => j); for (let i = 1; i <= m; i++) { const cur = [i]; for (let j = 1; j <= k; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = cur; } return prev[k]; };
    const out = [];
    const L = qc.length + 1;
    for (const k of index.keys) { if (k.name[0] !== qc[0] && k.dom[0] !== qc[0]) continue; const d = Math.min(dist(k.name, qc), dist(k.dom, qc), dist(k.name.slice(0, L), qc), dist(k.dom.slice(0, L), qc)); if (d <= Math.max(2, Math.floor(qc.length / 4))) out.push([d, k.s]); }
    out.sort((a, b) => a[0] - b[0] || (b[1].mono ? 0 : 1) - (a[1].mono ? 0 : 1));
    const seen = new Set(), res = []; for (const [, s] of out) { const c = compact(s.name); if (seen.has(c)) continue; seen.add(c); res.push(s); if (res.length >= n) break; }
    return res;
  }

  return { norm, stem, terms, near, compact, domainKey, storeIndex, matchStores, similarStores, closestStores, score, full, dedupe, rank, catsFor, BRANDS, brandsIn, learn, stockists, pickStores, plan, queriesFor, askEach, fanOut, enoughOf, suggest, apply, priceBands, facets, onSale, dropPct, KIND_CAT };
});
