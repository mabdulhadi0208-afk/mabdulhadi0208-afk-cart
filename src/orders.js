'use strict';
// Orders and parcels: one entry per parcel (or per order until it has a tracking number).
// Pure functions over a list, so the merging and the timeline are tested without Electron.
// An entry: { id, name, shop, host, orderNo, url, items, number, carrier, link, status, statusText, eta,
//             events: [{ t, status, text }], added, checked, delivered, archived, source }
const C = require('./carriers');

const uid = () => 'o' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const MAX = 300;

function view(o) {
  return { ...o, carrierName: o.number ? C.carrierName(o.carrier) : '', step: C.stepIndex(o.status), open: openURL(o), track: o.number ? C.trackURL(o) : '' };
}
// the page that best answers "where is it": a tracking link you gave, the carrier's page, then the shop's order page
const openURL = (o) => o.link || (o.number ? C.trackURL(o) : '') || o.url || '';

// add (or merge into an existing entry) a parcel or order. Returns { list, entry, added }
function add(list, input, t = Date.now()) {
  const number = C.clean(input.number || '');
  const link = /^https?:\/\//i.test(String(input.link || '')) ? String(input.link) : '';
  const orderNo = String(input.orderNo || '').slice(0, 40), host = String(input.host || '').replace(/^www\./, '');
  if (!number && !link && !(orderNo && host) && !input.url) return { list, entry: null, added: false };
  const same = list.find(o => (number && o.number === number)
    || (!number && orderNo && o.orderNo === orderNo && o.host === host)
    || (number && !o.number && orderNo && o.orderNo === orderNo && o.host === host)
    || (!number && !orderNo && input.url && o.url === input.url));
  if (same) {
    const e = { ...same };
    if (number && !e.number) { e.number = number; e.carrier = C.CARRIERS[input.carrier] ? input.carrier : C.detect(number); }
    if (link && !e.link) e.link = link;
    if (input.url && !e.url) e.url = input.url;
    if (orderNo && !e.orderNo) e.orderNo = orderNo;
    if (input.items && input.items.length && !(e.items || []).length) e.items = input.items;
    if (input.name && (e.autoName || e.source === 'auto' || !e.name) && input.source !== 'auto') { e.name = String(input.name).slice(0, 80); delete e.autoName; }
    if (input.carrier && C.CARRIERS[input.carrier] && input.source !== 'auto') e.carrier = input.carrier;
    if (e.archived && input.source === 'manual') e.archived = false;
    return { list: list.map(o => (o.id === e.id ? e : o)), entry: e, added: false };
  }
  const shop = input.shop || (host ? C.shopName(host) : '');
  const st = input.status && input.status.status ? input.status : { status: 'placed', text: number ? 'Waiting for news' : 'Order placed' };
  const e = {
    id: uid(), name: String(input.name || (input.items && input.items[0] && input.items[0].name) || (shop ? 'Order from ' + shop : number ? 'Parcel ' + number : 'Order')).slice(0, 80),
    ...(input.name ? {} : { autoName: true }), shop, host, orderNo, url: input.url || '', items: (input.items || []).slice(0, 12),
    number, carrier: number ? (C.CARRIERS[input.carrier] ? input.carrier : C.detect(number)) : '', link,
    status: st.status, statusText: st.text, eta: input.eta || '', events: [{ t, status: st.status, text: st.text }],
    added: t, checked: 0, delivered: st.status === 'delivered' ? t : 0, archived: false, source: input.source || 'manual',
  };
  return { list: [e, ...list].slice(0, MAX), entry: e, added: true };
}

// a fresh status read for an entry; returns { entry, changed }. Steps never go backwards on a vague page
// (a carrier page that only says "label created" after "out for delivery" is old news), except to say it was delivered.
function setStatus(e, st, text = '', t = Date.now()) {
  const n = { ...e, checked: t, events: [...(e.events || [])] };
  if (text) { const eta = C.etaOf(text); if (eta) n.eta = eta; }
  if (!st) return { entry: n, changed: false };
  const was = C.stepIndex(e.status), now = C.stepIndex(st.status);
  if (now < was) return { entry: n, changed: false };
  const changed = st.status !== e.status || (st.text && st.text !== e.statusText && now > was);
  n.status = st.status; n.statusText = st.text || n.statusText;
  if (changed) n.events.push({ t, status: st.status, text: st.text });
  if (st.status === 'delivered' && !n.delivered) n.delivered = t;
  return { entry: n, changed };
}

// arriving soonest first: out for delivery, then on the way, then ordered; delivered and archived last
function sorted(list) {
  const rank = (o) => (o.archived ? 9 : o.status === 'delivered' ? 5 : 3 - C.stepIndex(o.status));
  return [...list].sort((a, b) => rank(a) - rank(b) || (b.added - a.added));
}
const active = (list) => list.filter(o => !o.archived && o.status !== 'delivered');
// delivered parcels move to the archive by themselves a few days later
function autoArchive(list, t = Date.now(), days = 3) {
  let n = 0;
  const out = list.map(o => (!o.archived && o.status === 'delivered' && o.delivered && t - o.delivered > days * 864e5 ? (n++, { ...o, archived: true }) : o));
  return { list: out, moved: n };
}
const due = (list, t = Date.now(), everyMs = 2 * 3600e3) => list.filter(o => !o.archived && o.status !== 'delivered' && openURL(o) && t - (o.checked || 0) >= everyMs * 0.95);

module.exports = { add, setStatus, sorted, active, autoArchive, due, view, openURL };
