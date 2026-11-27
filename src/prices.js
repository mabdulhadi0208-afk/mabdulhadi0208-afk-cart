'use strict';
// Price tracking: what a fresh look at a saved product means. Pure, so it is tested without Electron.
// A saved item: { id, name, url, image, store, price, currency, availability, history: [{ t, p, a }], low, high, first, ... }

const HISTORY_MAX = 180;
const DAY = 864e5;

// how much cheaper is "now" than "was", in percent (0 when it is not cheaper)
function dropPct(was, now) {
  if (!(was > 0) || !(now >= 0) || now >= was) return 0;
  return Math.round((was - now) / was * 1000) / 10;
}

// A fresh reading { price, currency, availability } for a saved item, at time t.
// Returns { item, events } where events are { kind: 'drop', from, to, pct } and { kind: 'back' } (back in stock).
// A drop counts when the price falls at least minPct below the last price we saw (and the currency did not change);
// a new reading goes into the history when the price or stock changed, or once a day so the sparkline keeps time.
function apply(item, fresh, t = Date.now(), { minPct = 1 } = {}) {
  const it = { ...item, history: [...(item.history || [])] };
  const events = [];
  if (!fresh) return { item: { ...it, checked: t, lastError: 'Could not read the page' }, events };
  if (!it.image && fresh.image) it.image = fresh.image; // a saved item without a picture picks one up on its next check
  const price = typeof fresh.price === 'number' && Number.isFinite(fresh.price) ? fresh.price : null;
  const avail = fresh.availability || 'unknown';
  const sameCur = !fresh.currency || !it.currency || fresh.currency === it.currency;
  const before = typeof it.price === 'number' ? it.price : null;
  if (price != null && before != null && sameCur) {
    const pct = dropPct(before, price);
    if (pct >= minPct) events.push({ kind: 'drop', from: before, to: price, pct });
  }
  if (it.availability === 'out' && (avail === 'in' || avail === 'pre')) events.push({ kind: 'back' });
  const last = it.history[it.history.length - 1];
  if (price != null && (!last || last.p !== price || last.a !== avail || t - last.t > DAY * 0.8)) it.history.push({ t, p: price, a: avail });
  if (it.history.length > HISTORY_MAX) it.history = it.history.slice(-HISTORY_MAX);
  if (price != null) {
    it.price = price;
    if (fresh.currency) it.currency = fresh.currency;
    it.low = it.low == null ? price : Math.min(it.low, price);
    it.high = it.high == null ? price : Math.max(it.high, price);
    if (it.first == null) it.first = price;
  }
  if (avail !== 'unknown') it.availability = avail;
  it.checked = t; delete it.lastError;
  if (events.some(e => e.kind === 'drop')) it.droppedAt = t;
  return { item: it, events };
}

// a new item from a product read off a page
function fromProduct(p, { id, store = '', t = Date.now(), collection = '' } = {}) {
  const price = typeof p.price === 'number' ? p.price : null;
  return {
    id: id || 's' + t.toString(36) + Math.random().toString(36).slice(2, 6),
    name: String(p.name || '').slice(0, 160), url: p.url, image: p.image || '', brand: p.brand || '', store,
    price, currency: p.currency || '', availability: p.availability || 'unknown',
    first: price, low: price, high: price, history: price != null ? [{ t, p: price, a: p.availability || 'unknown' }] : [],
    added: t, checked: t, collection, notify: true,
  };
}

// the item's current story: down from the most it cost while saved, or from the price it had when saved
function trend(it) {
  const hist = (it.history || []).map(h => h.p).filter(p => typeof p === 'number');
  if (!hist.length || it.price == null) return { dir: 'flat', pct: 0 };
  const ref = it.first != null ? it.first : hist[0];
  if (it.price < ref) return { dir: 'down', pct: dropPct(ref, it.price), from: ref };
  if (it.price > ref) return { dir: 'up', pct: Math.round((it.price - ref) / ref * 1000) / 10, from: ref };
  return { dir: 'flat', pct: 0, from: ref };
}

// which saved items are due a check
function due(items, t = Date.now(), everyMs = 6 * 3600e3) {
  return items.filter(i => i.url && i.notify !== false && t - (i.checked || 0) >= everyMs * 0.95);
}

// the points for a small sparkline: [[x, y]] in a w x h box
function spark(history, w = 120, h = 32, pad = 3) {
  const pts = (history || []).filter(x => typeof x.p === 'number');
  if (!pts.length) return [];
  if (pts.length === 1) return [[pad, h / 2], [w - pad, h / 2]];
  const t0 = pts[0].t, t1 = pts[pts.length - 1].t || t0 + 1;
  const lo = Math.min(...pts.map(x => x.p)), hi = Math.max(...pts.map(x => x.p));
  return pts.map(x => [
    Math.round((pad + (w - 2 * pad) * ((x.t - t0) / Math.max(1, t1 - t0))) * 10) / 10,
    Math.round((hi === lo ? h / 2 : pad + (h - 2 * pad) * (1 - (x.p - lo) / (hi - lo))) * 10) / 10,
  ]);
}

module.exports = { apply, fromProduct, trend, due, dropPct, spark, HISTORY_MAX };
