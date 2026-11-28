/* Drop search (1.7.1, the owner: "make drops searches actually look"). Pure (UMD): used by the main process, the
   renderer and the web shim. A query goes out to a capped pool of stores at once (followed stores, then the stores
   that sell what the query names, then a spread of the rest), results stream in as each store answers, and the list
   is ranked by how well each product matches: every word in the title, in the same order, the product type and tags,
   then a sane price and a picture. The same product twice is shown once. Words are normalised (accents, case,
   plurals) so "Sneakers", "sneaker" and "snéaker" find the same things. */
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
  const hit = (t, w) => t === w || (w.length >= 3 && t.startsWith(w));
  const where = (words, w) => { for (let i = 0; i < words.length; i++) if (hit(words[i], w)) return i; return -1; };

  // ---------------------------------------------------------------- ranking
  // the score of one product for a query; below 0 means it does not match
  function score(p, q, T = terms(q)) {
    if (!p || !T.length) return -1;
    const title = toks(p.title), type = toks(p.type), tags = toks((p.tags || []).join(' ')), vendor = toks(p.vendor || p.store);
    let s = 0, matched = 0, pos = [];
    for (const w of T) {
      const i = where(title, w);
      if (i >= 0) { s += 4; matched++; pos.push(i); continue; }
      if (where(type, w) >= 0) { s += 2.5; matched++; continue; }
      if (where(tags, w) >= 0) { s += 1.5; matched++; continue; }
      if (where(vendor, w) >= 0) { s += 1; matched++; continue; }
    }
    if (!matched) return -1;
    if (matched < T.length) { if (T.length > 1 && matched / T.length < 0.5) return -1; s -= 3 * (T.length - matched); }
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
  // the same product shown once: the same store and handle, or the same title, store and price
  function dedupe(items) {
    const seen = new Set(), out = [];
    for (const p of items) {
      if (!p) continue;
      const a = p.key || ((p.base || p.domain || '') + '/' + (p.handle || '')), b = norm(p.title) + '|' + norm(p.store || p.domain) + '|' + (p.price ?? '');
      if (seen.has(a) || seen.has(b)) continue;
      seen.add(a); seen.add(b); out.push(p);
    }
    return out;
  }
  // rank: score, drop what does not match, best first (ties keep the order the stores answered in), then dedupe
  function rank(items, q) {
    const T = terms(q); if (!T.length) return [];
    const sc = items.map((p, i) => [score(p, q, T), i, p]).filter(x => x[0] >= 0);
    sc.sort((a, b) => b[0] - a[0] || a[1] - b[1]);
    return dedupe(sc.map(x => x[2]));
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
  // the pool: followed stores, stores in the categories the person shops (taste), stores in the query's categories,
  // then a spread over every category; Shopify stores only, at most n
  function pickStores(stores, q, { favs = [], tasteCats = [], kindOf, related, cats = [], n = 48 } = {}) {
    const sh = stores.filter(s => s.shopify);
    const byCat = {}; for (const s of sh) (byCat[s.cat] = byCat[s.cat] || []).push(s.domain);
    const want = catsFor(q, { kindOf, related, cats });
    const out = [], put = (d) => { if (d && !out.includes(d) && out.length < n) out.push(d); };
    favs.filter(d => sh.some(s => s.domain === d)).forEach(put);
    // the query's own categories get most of the pool, the person's taste some, the rest a spread
    const take = (list, k) => { let c = 0; for (const d of list) { if (out.length >= n || c >= k) break; if (!out.includes(d)) { put(d); c++; } } };
    const qLists = want.map(c => byCat[c] || []);
    const inter = (lists) => { const a = []; const L = lists.map(l => [...l]); while (L.some(l => l.length)) for (const l of L) if (l.length) a.push(l.shift()); return a; };
    take(inter(qLists), want.length ? Math.round(n * 0.6) : 0);
    take(inter(tasteCats.filter(c => !want.includes(c)).map(c => byCat[c] || [])), Math.round(n * 0.15));
    take(inter(Object.keys(byCat).filter(c => !want.includes(c)).map(c => byCat[c])), n);
    take(inter(qLists), n);
    return out;
  }

  // ---------------------------------------------------------------- the fan out
  // ask every store (at most conc at a time); onStore(items, { domain, answered, total }) as each one answers, so the
  // screen fills in as it goes. cancel() stops asking new stores. Resolves with everything that came back.
  function fanOut({ q, domains, ask, conc = 8, onStore = () => {} }) {
    let i = 0, answered = 0, stopped = false;
    const total = domains.length, all = [];
    const one = async () => {
      while (!stopped && i < domains.length) {
        const d = domains[i++];
        let got = [];
        try { got = (await ask(d, q)) || []; } catch { got = []; }
        answered++;
        if (stopped) return;
        all.push(...got);
        try { onStore(got, { domain: d, answered, total }); } catch {}
      }
    };
    const done = Promise.all(Array.from({ length: Math.min(conc, total) }, one)).then(() => all);
    return { done, cancel: () => { stopped = true; } };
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
  // when nothing is found: other things to try (related kinds, the query without its first word)
  function related(q, { kindOf, relatedKinds } = {}) {
    const out = [], T = norm(q).split(' ').filter(Boolean);
    const kind = kindOf ? kindOf(q) : '';
    if (kind && relatedKinds) for (const k of relatedKinds(kind)) if (out.length < 5) out.push(k);
    if (T.length > 1) out.unshift(T.slice(1).join(' '), T[T.length - 1]);
    return [...new Set(out.filter(x => x && x !== norm(q)))].slice(0, 6);
  }

  return { norm, stem, terms, score, dedupe, rank, catsFor, pickStores, fanOut, apply, priceBands, facets, onSale, dropPct, related, KIND_CAT };
});
