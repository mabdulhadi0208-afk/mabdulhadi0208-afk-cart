'use strict';
// Drop 1.7: export and import of your data (Settings, Your data). Pure (UMD): used by main, the web shim and the unit
// tests. An import merges: saved items and orders it does not have yet are added (by id), the ones it has are kept as
// they are, followed stores are added; nothing is ever removed.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.DropData = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const isItem = (x) => x && typeof x === 'object' && typeof x.id === 'string' && x.id && /^https?:\/\//.test(String(x.url || ''));
  const isOrder = (x) => x && typeof x === 'object' && typeof x.id === 'string' && x.id;
  function merge(cur, j) {
    if (!j || typeof j !== 'object' || j.drop !== 1) throw new Error('That is not a Drop data file');
    const out = { saved: [...(cur.saved || [])], orders: [...(cur.orders || [])], favorites: [...(cur.favorites || [])] };
    const added = { saved: 0, orders: 0, favorites: 0 };
    const sIds = new Set(out.saved.map(s => s.id)), oIds = new Set(out.orders.map(o => o.id)), fav = new Set(out.favorites);
    for (const it of Array.isArray(j.saved) ? j.saved.slice(0, 5000) : []) if (isItem(it) && !sIds.has(it.id)) { sIds.add(it.id); out.saved.push(it); added.saved++; }
    for (const o of Array.isArray(j.orders) ? j.orders.slice(0, 5000) : []) if (isOrder(o) && !oIds.has(o.id)) { oIds.add(o.id); out.orders.push(o); added.orders++; }
    for (const d of Array.isArray(j.favorites) ? j.favorites.slice(0, 2000) : []) if (typeof d === 'string' && /^[a-z0-9.-]+(\/[\w-]+)?$/i.test(d) && !fav.has(d)) { fav.add(d); out.favorites.push(d); added.favorites++; }
    return { ...out, added };
  }
  function pack({ saved = [], orders = [], favorites = [], settings = {}, version = '' }) {
    return { drop: 1, version, exported: new Date().toISOString(), saved, orders, favorites, settings };
  }
  return { merge, pack };
});
