'use strict';
// Drop 1.6.1: Discover learns what you like, on this computer only. Pure (UMD): used by main, the web shim and the
// unit tests; the renderer only reports what was opened, saved or bought, and shows the shelf.
//
// Every product the person opens is a signal (a view counts 1, a save 3, a Buy click 5), kept with its kind (from the
// title's words, the Shopify product_type and tags, else the store's category), its category and its store. Weights
// halve every 14 days and the history is capped, so old interests fade. The feed then leans toward the top kinds and
// the stores that sell them, but about 30% of it stays exploration (other kinds), one kind never takes more than 40%
// of the personal picks, and products already seen are not repeated. "Because you looked at X" shows more of the top
// kind from other stores, and kinds like it (the same family: sneakers lead to boots and running shoes).
// Nothing here ever leaves the device: the history lives in userData/taste.json (the app) or localStorage (the web).
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.DropTaste = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const DAY = 864e5, HALF = 14 * DAY, MAX = 300;
  const W = { view: 1, save: 3, buy: 5 };
  const EXPLORE = 0.3, CAP = 0.4;

  // kind: the words that name it (singular, lower case); families of kinds that are alike
  const KINDS = {
    sneakers: 'sneaker,trainer,kicks', 'running shoes': 'running shoe,runner,racer', boots: 'boot,chelsea,bootie', sandals: 'sandal,slide,flip flop',
    heels: 'heel,pump,stiletto', loafers: 'loafer,moccasin,oxford,derby,brogue', slippers: 'slipper', shoes: 'shoe,footwear',
    hoodies: 'hoodie,sweatshirt,crewneck', 't-shirts': 't-shirt,tee,tshirt', shirts: 'shirt,button-down,blouse,polo', sweaters: 'sweater,jumper,knit,cardigan,pullover',
    jackets: 'jacket,parka,anorak,windbreaker,puffer,bomber', coats: 'coat,trench,overcoat,peacoat', jeans: 'jean,denim', trousers: 'trouser,pant,chino,jogger,sweatpant,legging',
    shorts: 'short', dresses: 'dress,gown', skirts: 'skirt', swimwear: 'swim,bikini,swimsuit,trunk', socks: 'sock', underwear: 'underwear,brief,boxer,bra,lingerie',
    hats: 'hat,cap,beanie', bags: 'bag,tote,handbag,purse,crossbody,duffel', backpacks: 'backpack,rucksack', wallets: 'wallet,card holder,cardholder',
    watches: 'watch', jewellery: 'jewelry,jewellery,bracelet', rings: 'ring', necklaces: 'necklace,pendant,chain', earrings: 'earring,stud,hoop', sunglasses: 'sunglass,eyewear',
    serums: 'serum,ampoule,essence', moisturisers: 'moisturizer,moisturiser,cream,lotion', cleansers: 'cleanser,face wash,cleansing', sunscreen: 'sunscreen,spf,sunblock',
    'face masks': 'face mask,sheet mask', fragrance: 'fragrance,perfume,parfum,cologne,eau de', makeup: 'makeup,foundation,concealer,mascara,blush,eyeshadow', lipstick: 'lipstick,lip gloss,lip balm',
    haircare: 'shampoo,conditioner,hair oil,hair mask', candles: 'candle', lamps: 'lamp,pendant light,sconce,lantern', sofas: 'sofa,couch,sectional,loveseat',
    chairs: 'chair,stool,armchair', tables: 'table,desk', beds: 'bed frame,headboard,mattress', bedding: 'sheet,duvet,comforter,pillowcase,quilt,bedding', towels: 'towel,bath mat',
    rugs: 'rug,carpet', mugs: 'mug,cup,tumbler', cookware: 'pan,skillet,dutch oven,cookware,wok', knives: 'knife,knives', tableware: 'plate,bowl,dinnerware',
    plants: 'plant,planter', headphones: 'headphone,earbud,earphone', speakers: 'speaker,soundbar', 'phone cases': 'phone case,iphone case', chargers: 'charger,cable,power bank',
    keyboards: 'keyboard,keycap', cameras: 'camera,lens', toys: 'toy,plush,lego,puzzle', books: 'book,notebook,journal', coffee: 'coffee,espresso', tea: 'tea,matcha',
    snacks: 'snack,chocolate,candy', supplements: 'supplement,vitamin,protein,collagen', 'yoga mats': 'yoga mat', 'water bottles': 'water bottle,flask', 'pet gear': 'dog,cat,pet,leash,collar',
  };
  const FAMILIES = [
    ['sneakers', 'running shoes', 'boots', 'sandals', 'loafers', 'heels', 'slippers', 'shoes'],
    ['hoodies', 't-shirts', 'shirts', 'sweaters'], ['jackets', 'coats', 'hoodies', 'sweaters'], ['jeans', 'trousers', 'shorts', 'skirts'], ['dresses', 'skirts', 'shirts'],
    ['socks', 'underwear', 'swimwear'], ['hats', 'sunglasses', 'bags', 'backpacks', 'wallets'], ['watches', 'jewellery', 'rings', 'necklaces', 'earrings'],
    ['serums', 'moisturisers', 'cleansers', 'sunscreen', 'face masks'], ['fragrance', 'makeup', 'lipstick', 'haircare'],
    ['lamps', 'candles', 'rugs', 'plants'], ['sofas', 'chairs', 'tables', 'beds', 'lamps'], ['bedding', 'towels', 'beds', 'rugs'], ['mugs', 'cookware', 'knives', 'tableware'],
    ['headphones', 'speakers', 'phone cases', 'chargers', 'keyboards', 'cameras'], ['coffee', 'tea', 'snacks', 'mugs'], ['supplements', 'yoga mats', 'water bottles'],
  ];
  // the longest names first ("face wash" before "wash", "running shoe" before "shoe")
  const PHRASES = Object.entries(KINDS).flatMap(([k, s]) => s.split(',').map(w => [k, w])).sort((a, b) => b[1].length - a[1].length);
  const RE = new Map(PHRASES.map(([k, w]) => [w, new RegExp('(^|[^a-z])' + w.replace(/[- ]/g, '[- ]?') + '(e?s)?($|[^a-z])')]));
  // the head noun wins: in English the thing comes last ("Vitamin C Serum" is a serum, "Table Lamp" a lamp)
  function find(text) {
    const t = ' ' + String(text || '').toLowerCase().split(/ [-|(] /)[0] + ' ';
    let best = '', end = -1;
    for (const [k, w] of PHRASES) { const m = RE.get(w).exec(t); if (m) { const e = m.index + m[0].length; if (e > end) { end = e; best = k; } } }
    return best;
  }
  const cleanTags = (tags) => (Array.isArray(tags) ? tags : String(tags || '').split(','))
    .map(t => String(t).trim().toLowerCase()).filter(t => t && t.length <= 30 && !/[:=>]/.test(t)).slice(0, 8);
  // what a product is: { kind, cat, store, tags }
  function kindOf(p, storeCat = '') {
    if (!p) return { kind: '', cat: storeCat || '', store: '', tags: [] };
    const tags = cleanTags(p.tags);
    const type = String(p.type || '').toLowerCase().trim();
    // the title says it best ("Wool Runner"), then the store's own type, then the tags; else the type itself
    const kind = find(p.title) || find(type) || find(tags.join(' , ')) || (type && type.length <= 30 ? type.replace(/s?$/, 's') : '') || (p.cat || storeCat || '');
    return { kind, cat: p.cat || storeCat || '', store: p.domain || p.host || '', tags };
  }
  function related(kind) {
    const out = new Set();
    for (const f of FAMILIES) if (f.includes(kind)) for (const k of f) if (k !== kind) out.add(k);
    return [...out];
  }
  const label = (kind) => kind;

  // ---------------------------------------------------------------- the history and the profile
  function note(events, p, how = 'view', { now = Date.now(), storeCat = '' } = {}) {
    if (!p || !p.key || !W[how]) return events || [];
    const k = kindOf(p, storeCat);
    const e = { t: now, w: W[how], key: String(p.key).slice(0, 200), k: k.kind.slice(0, 40), c: k.cat, s: k.store, g: k.tags.slice(0, 6) };
    // a second view of the same product within an hour adds nothing
    const list = (events || []).filter(x => !(how === 'view' && x.key === e.key && x.w === 1 && now - x.t < 36e5));
    if (list.length !== (events || []).length) return events;
    return [...list, e].slice(-MAX);
  }
  const decay = (t, now) => Math.pow(0.5, Math.max(0, now - t) / HALF);
  function profile(events, now = Date.now()) {
    const P = { kinds: {}, cats: {}, stores: {}, tags: {}, seen: new Set(), total: 0, last: {} };
    for (const e of events || []) {
      const w = e.w * decay(e.t, now);
      if (w < 0.01) continue;
      P.total += w; P.seen.add(e.key);
      if (e.k) { P.kinds[e.k] = (P.kinds[e.k] || 0) + w; P.last[e.k] = e.t; }
      if (e.c) P.cats[e.c] = (P.cats[e.c] || 0) + w;
      if (e.s) P.stores[e.s] = (P.stores[e.s] || 0) + w;
      for (const g of e.g || []) P.tags[g] = (P.tags[g] || 0) + w;
    }
    return P;
  }
  const top = (o, n = 3) => Object.entries(o || {}).sort((a, b) => b[1] - a[1]).slice(0, n).map(x => x[0]);
  // the kind the "Because you looked at" shelf is about: the strongest, once it has at least two views' worth
  function topKind(P, min = 2) { const [k] = top(P.kinds, 1); return k && P.kinds[k] >= min ? k : ''; }
  // how much a product fits the profile (0 when nothing is known)
  function score(p, P, storeCat = '') {
    if (!P || !P.total) return 0;
    const k = kindOf(p, storeCat), n = P.total;
    let s = (P.kinds[k.kind] || 0) / n;
    for (const r of related(k.kind)) s += 0.35 * (P.kinds[r] || 0) / n;
    s += 0.15 * (P.cats[k.cat] || 0) / n;
    for (const g of k.tags) s += 0.05 * (P.tags[g] || 0) / n;
    return s;
  }

  // ---------------------------------------------------------------- the feed
  // reorder a feed page: personal picks with exploration slots (about 30%) taken from other kinds, one kind capped at
  // 40% of the personal picks, products already seen left out (unless that would empty the page)
  function personalise(items, P, { explore = EXPLORE, cap = CAP, catOf = () => '' } = {}) {
    if (!P || P.total < 1 || !items || items.length < 3) return items || [];
    let pool = items.filter(p => !P.seen.has(p.key));
    if (pool.length < items.length / 2) pool = items;
    const sc = new Map(pool.map(p => [p.key, score(p, P, catOf(p))]));
    const kinds = new Map(pool.map(p => [p.key, kindOf(p, catOf(p)).kind]));
    const ranked = [...pool].sort((a, b) => sc.get(b.key) - sc.get(a.key));
    const fav = new Set(top(P.kinds, 3));
    const wild = pool.filter(p => !fav.has(kinds.get(p.key)) && sc.get(p.key) < 0.05);
    const used = new Set(), per = {}, out = [], n = pool.length, perCap = Math.max(1, Math.ceil(cap * n * (1 - explore)));
    const take = (p) => { used.add(p.key); out.push(p); const k = kinds.get(p.key); per[k] = (per[k] || 0) + 1; };
    for (let i = 0; i < n; i++) {
      const exploring = Math.floor((i + 1) * explore) > Math.floor(i * explore);
      let p = null;
      if (exploring) p = wild.find(x => !used.has(x.key)) || pool.find(x => !used.has(x.key) && !fav.has(kinds.get(x.key)));
      if (!p) p = ranked.find(x => !used.has(x.key) && (per[kinds.get(x.key)] || 0) < perCap);
      if (!p) p = pool.find(x => !used.has(x.key));
      if (!p) break;
      take(p);
    }
    return out;
  }
  // which stores the feed asks first: favourites stay first (they come in that way), then stores that sell what the
  // person likes woven in with the rest, seven of ten (the rest keeps the feed wide)
  function orderStores(domains, P, { catOf = () => '', keep = 0, explore = EXPLORE } = {}) {
    if (!P || P.total < 1) return domains;
    const head = domains.slice(0, keep), body = domains.slice(keep);
    const cats = top(P.cats, 2), stores = P.stores;
    const fit = (d) => (stores[d] || 0) * 0.5 + (cats.includes(catOf(d)) ? (P.cats[catOf(d)] || 0) : 0);
    const liked = body.filter(d => fit(d) > 0).sort((a, b) => fit(b) - fit(a)), rest = body.filter(d => !(fit(d) > 0));
    const out = [];
    for (let i = 0; liked.length || rest.length; i++) {
      const exploring = Math.floor((i + 1) * explore) > Math.floor(i * explore);
      out.push((exploring ? rest.shift() : liked.shift()) || liked.shift() || rest.shift());
    }
    return [...head, ...out];
  }
  // the share of items that fit one kind (or its family), for the tests and the self test
  function share(items, kind, catOf = () => '') {
    if (!items || !items.length) return 0;
    const fam = new Set([kind, ...related(kind)]);
    return items.filter(p => fam.has(kindOf(p, catOf(p)).kind)).length / items.length;
  }

  // ---------------------------------------------------------------- "Because you looked at X"
  // stores to look in: the ones in the kind's categories, the ones the person did not open it in first
  function shelfStores(stores, P, kind, { n = 10, seed = '' } = {}) {
    const cats = new Set(top(P.cats, 3));
    const sh = stores.filter(s => s.shopify && cats.has(s.cat));
    const mix = seeded(sh, seed + kind);
    return [...mix.filter(s => !(P.stores[s.domain] > 0)), ...mix.filter(s => P.stores[s.domain] > 0)].slice(0, n).map(s => s.domain);
  }
  // more of that kind from other stores, plus kinds like it; never seen products; at least two stores when there are
  function shelf(items, P, kind, { n = 12, catOf = () => '' } = {}) {
    const fam = new Set(related(kind));
    const same = [], like = [];
    for (const p of items || []) {
      if (!p || !p.image || P.seen.has(p.key)) continue;
      const k = kindOf(p, catOf(p)).kind;
      if (k === kind) same.push(p); else if (fam.has(k)) like.push(p);
    }
    // round robin over stores so no one store fills the shelf; other stores than the ones it was seen in first
    const byStore = (list) => { const m = new Map(); for (const p of list) { const d = p.domain || p.host; if (!m.has(d)) m.set(d, []); m.get(d).push(p); } return [...m.entries()].sort((a, b) => (P.stores[a[0]] || 0) - (P.stores[b[0]] || 0)).map(x => x[1]); };
    const rr = (lists) => { const out = [], L = lists.map(l => [...l]); while (L.some(l => l.length)) for (const l of L) if (l.length) out.push(l.shift()); return out; };
    const a = rr(byStore(same)), b = rr(byStore(like));
    const out = [];
    // about three of the kind for every two like it
    while (out.length < n && (a.length || b.length)) { for (let i = 0; i < 3 && a.length && out.length < n; i++) out.push(a.shift()); for (let i = 0; i < 2 && b.length && out.length < n; i++) out.push(b.shift()); }
    return out;
  }
  function seeded(list, seed) {
    let h = 2166136261; for (const c of String(seed)) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
    const rnd = () => ((h = Math.imul(h ^ (h >>> 15), 2246822507) ^ Math.imul(h ^ (h >>> 13), 3266489909)) >>> 0) / 4294967296;
    const a = [...list]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a;
  }

  // ---------------------------------------------------------------- a store of the history (a file or localStorage)
  function createTaste({ load, save, now = () => Date.now() }) {
    let ev = null;
    const list = () => { if (!ev) { try { const v = load && load(); ev = Array.isArray(v) ? v.filter(e => e && e.key && e.t > 0 && e.w > 0).slice(-MAX) : []; } catch { ev = []; } } return ev; };
    return {
      note(p, how, storeCat) { const next = note(list(), p, how, { now: now(), storeCat }); if (next !== ev) { ev = next; try { save && save(ev); } catch {} } return ev.length; },
      profile() { return profile(list(), now()); },
      clear() { ev = []; try { save && save(ev); } catch {} return true; },
      // sync (src/sync.js): the merged events from the person's other computers
      replace(next) { ev = (Array.isArray(next) ? next : []).filter(e => e && e.key && e.t > 0 && e.w > 0).slice(-MAX); try { save && save(ev); } catch {} return ev.length; },
      events: () => list(),
    };
  }
  return { W, HALF, MAX, EXPLORE, CAP, KINDS, FAMILIES, kindOf, related, label, note, profile, decay, top, topKind, score, personalise, orderStores, share, shelfStores, shelf, createTaste };
});
