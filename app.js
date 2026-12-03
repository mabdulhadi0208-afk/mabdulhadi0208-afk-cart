'use strict';
/* Drop renderer. Talks to the main process only through window.drop (src/preload.js; in the web version, web/shim.js
   implements the same calls on top of fetch and local storage).
   1.3: a quiet, fast shopping app. Discover is a feed of real products from Shopify stores, each store and product
   opens natively (src/shopify.js does the reading), and only stores without a native page open in the built-in
   browser. Speed rules: screens are built once and then patched (hearts, the feed and the store grid only append),
   pictures load lazily from the stores' image CDN at the size they are shown, logos are bundled files, nothing loops
   (spinners aside). 1.6: flow hovers, lifts, glides and staggered first batches, transform and opacity only, next to the
   jelly.js press springs (calm by default). */
(() => {
  const G = window.drop;
  const SH = window.DropShopify;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const errText = (e) => String((e && e.message) || e || '').replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
  const RS = document.documentElement.style;
  const kick = (el, s = 0.5, hop = 0.3) => { if (el && window.Jelly) requestAnimationFrame(() => Jelly.kick(el, s, hop)); };
  const store = { get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} } };
  const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
  const view = $('#view');
  // 1.11, live interface updates: a live page (one that arrived between releases) is told where the app keeps the store
  // logos (they never travel in a bundle), whether it was just reloaded onto a new interface (live=1), and which screen
  // to come back to (route). The web build has none of these.
  const QS = new URLSearchParams(location.search);
  const LOGO_BASE = /^file:\/\/\/.+\/$/.test(QS.get('logos') || '') ? QS.get('logos') : 'logos/';

  const S = {
    info: { platform: 'darwin' }, view: 'home', stores: [], cats: [], countries: {}, engines: {}, favs: [], saved: [], orders: [], recent: [], settings: {}, logos: new Set(),
    tabs: { tabs: [], active: null, split: false }, storeQ: '', storeCat: '', storeShown: 120, storeCountry: store.get('drop-country', ''), savedCol: '', savedSort: 'recent', ordersTab: 'active',
    searchQ: '', searchStores: null, busy: false, carriers: null,
    pmap: new Map(), savedKeys: new Set(), hist: [], navOf: 'home',
    feed: { cat: '', items: [], cursor: 0, done: false, loading: false, err: false },
    st: null, pp: null, sr: new Map(),
  };
  const isMac = () => S.info.platform === 'darwin';
  const WEB = () => !!S.info.web;

  // ---------- icons (drawn on a 24px grid, stroked) ----------
  const sv = (d) => `<svg viewBox="0 0 24 24">${d}</svg>`;
  const I = {
    home: sv('<rect x="4" y="4" width="7" height="7" rx="2"/><rect x="13" y="4" width="7" height="7" rx="2"/><rect x="4" y="13" width="7" height="7" rx="2"/><rect x="13" y="13" width="7" height="7" rx="2"/>'),
    stores: sv('<path d="M4 9.5L5.6 4.5h12.8L20 9.5"/><path d="M4 9.5a2.7 2.7 0 0 0 5.3 0 2.7 2.7 0 0 0 5.4 0 2.7 2.7 0 0 0 5.3 0"/><path d="M5.5 12v7.5h13V12"/><path d="M10 19.5v-4.5h4v4.5"/>'),
    bag: sv('<path d="M5.6 8.5h12.8l-1 11a1.6 1.6 0 0 1-1.6 1.5H8.2a1.6 1.6 0 0 1-1.6-1.5z"/><path d="M9 8.5V7a3 3 0 0 1 6 0v1.5"/>'),
    heart: sv('<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/>'),
    box: sv('<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z"/><path d="M4 7.5l8 4.5 8-4.5M12 12v9"/><path d="M8 5.3l8 4.5"/>'),
    truck: sv('<path d="M3 6.5h11v9.5H3z"/><path d="M14 9.5h3.6L21 13v3h-7z"/><circle cx="7" cy="17.5" r="1.8"/><circle cx="17" cy="17.5" r="1.8"/>'),
    search: sv('<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.6-3.6"/>'),
    download: sv('<path d="M12 4v11M7 10.5l5 5 5-5M5 19.5h14"/>'),
    upload: sv('<path d="M12 15.5V4.5M7 9l5-5 5 5M5 19.5h14"/>'),
    keyboard: sv('<rect x="3" y="6" width="18" height="12" rx="2.5"/><path d="M7 10h.01M10.5 10h.01M14 10h.01M17 10h.01M8 14h8"/>'),
    sliders: sv('<path d="M5 7h9M18 7h1M5 12h2M11 12h8M5 17h7M16 17h3"/><circle cx="16" cy="7" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="14" cy="17" r="2"/>'),
    back: sv('<path d="M14.5 6l-6 6 6 6"/>'), fwd: sv('<path d="M9.5 6l6 6-6 6"/>'),
    reload: sv('<path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3"/><path d="M19.5 4.5v4.8h-4.8"/>'),
    x: sv('<path d="M7 7l10 10M17 7L7 17"/>'), plus: sv('<path d="M12 5v14M5 12h14"/>'), minus: sv('<path d="M5 12h14"/>'),
    split: sv('<rect x="3.5" y="5" width="17" height="14" rx="2.5"/><path d="M12 5v14"/>'),
    ext: sv('<path d="M14 4h6v6"/><path d="M20 4l-9 9"/><path d="M18 14v4.5a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 4 18.5v-11A1.5 1.5 0 0 1 5.5 6H10"/>'),
    check: sv('<path d="M5 12.5l4.5 4.5L19 7.5"/>'), bell: sv('<path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15z"/><path d="M10 20.5a2 2 0 0 0 4 0"/>'),
    down: sv('<path d="M4 7l6 6 4-4 6 6"/><path d="M20 10v5h-5"/>'),
    globe: sv('<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3z"/>'),
    copy: sv('<rect x="8.5" y="8.5" width="11" height="11" rx="2.5"/><path d="M15.5 8.5V6a1.5 1.5 0 0 0-1.5-1.5H6A1.5 1.5 0 0 0 4.5 6v8A1.5 1.5 0 0 0 6 15.5h2.5"/>'),
    archive: sv('<rect x="3.5" y="4.5" width="17" height="4" rx="1.2"/><path d="M5 8.5v10a1.5 1.5 0 0 0 1.5 1.5h11a1.5 1.5 0 0 0 1.5-1.5v-10"/><path d="M10 12.5h4"/>'),
    trash: sv('<path d="M4 7h16M9 7V4.8h6V7M6.5 7l1 13h9l1-13"/>'),
    spark: sv('<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6.3 6.3l2.5 2.5M15.2 15.2l2.5 2.5M6.3 17.7l2.5-2.5M15.2 8.8l2.5-2.5"/>'),
    pin: sv('<path d="M12 21s-6.5-6-6.5-11a6.5 6.5 0 0 1 13 0c0 5-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.3"/>'),
    paste: sv('<rect x="5" y="4.5" width="14" height="16" rx="2.5"/><path d="M9 4.5V3.5h6v1"/><path d="M9 11h6M9 15h4"/>'),
    folder: sv('<path d="M3.5 7a1.5 1.5 0 0 1 1.5-1.5h4.3l2 2H19A1.5 1.5 0 0 1 20.5 9v9a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 18z"/>'),
    shield: sv('<path d="M12 3l7 3v5.5c0 4.4-3 8.2-7 9.5-4-1.3-7-5.1-7-9.5V6z"/><path d="M8.8 12.2l2.2 2.2 4.3-4.6"/>'),
    bolt: sv('<path d="M13 3L5 13.5h6L10 21l8-10.5h-6z"/>'),
    gift: sv('<rect x="4" y="9" width="16" height="11" rx="1.5"/><path d="M3.5 9h17v-3h-17z"/><path d="M12 6v14"/><path d="M12 6c-1.5-3-5-3-5-1s3 1 5 1c2 0 5 1 5-1s-3.5-2-5 1z"/>'),
    star: sv('<path d="M12 3.8l2.5 5.2 5.7.8-4.1 4 1 5.6L12 16.8 6.9 19.4l1-5.6-4.1-4 5.7-.8z"/>'),
    offline: sv('<path d="M3 9.5a14 14 0 0 1 18 0M6.5 13a9 9 0 0 1 11 0M10 16.5a4 4 0 0 1 4 0"/><path d="M4 4l16 16"/>'),
    play: sv('<path d="M8 5.5v13l10.5-6.5z"/>'), pause: sv('<path d="M9 5.5v13M15 5.5v13"/>'),
    expand: sv('<path d="M14 4h6v6M10 20H4v-6M20 4l-6.5 6.5M4 20l6.5-6.5"/>'),
    laptop: sv('<rect x="4.5" y="5" width="15" height="10" rx="1.5"/><path d="M2.5 18.5h19"/>'),
  };
  const heart = (on) => `<svg viewBox="0 0 24 24" class="hrt${on ? ' on' : ''}"><path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/></svg>`;

  // ---------- appearance ----------
  // 1.7: one restrained accent for the whole family (deep emerald), set by the stylesheet so light and dark each get
  // theirs; an accent picked in an older Drop is dropped
  function applyAccent() { S.accent = ''; RS.removeProperty('--accent'); store.set('drop-accent', ''); }
  applyAccent();
  const darkMQ = matchMedia('(prefers-color-scheme: dark)');
  const paintScheme = () => document.documentElement.classList.toggle('dark', S.appearance === 'dark' || (S.appearance !== 'light' && darkMQ.matches));
  S.appearance = store.get('drop-appearance', 'system');
  darkMQ.addEventListener('change', paintScheme); paintScheme();
  function applyAppearance(m) { S.appearance = ['system', 'light', 'dark'].includes(m) ? m : 'system'; store.set('drop-appearance', S.appearance); G.appearance(S.appearance).catch(() => {}); paintScheme(); }

  // ---------- motion: Lumen's Jelly, only the press springs, calm by default ----------
  function setMotion(m) { S.motion = ['jelly', 'calm', 'off'].includes(m) ? m : 'calm'; store.set('drop-motion2', S.motion); document.body.dataset.motion = S.motion; if (window.Jelly) Jelly.setMode(S.motion); }
  setMotion(store.get('drop-motion2', 'calm'));
  // 1.7.1 (the owner: "also add hover and click sounds to every site and app"): soft interface sounds, made with Web
  // Audio (uisounds.js, the same in Drop, Surge and Grab). On by default; Settings, Interface sounds. Kept in this
  // computer's (or browser's) storage, like Motion.
  S.sounds = store.get('drop-sounds', true); S.soundVol = store.get('drop-sound-vol', 0.7);
  if (window.Jelly) Jelly.init({ press: '.btn, .chip, .ibtn, .nav-btn, .pc-save, .seg-b, .ov, .fr, .qs, .pchip, .tg, .sw, .q-trig, .cat, .stc, .cmd-o' });

  // ---------- 1.6 motion: the flow hover follows the pointer in and out; first batches rise in a stagger ----------
  const reduceMQ = matchMedia('(prefers-reduced-motion: reduce)');
  const still = () => S.motion === 'off' || reduceMQ.matches;
  const outMs = (ms) => (still() ? 0 : ms);
  const FLOW = '.fl, .btn, .chip, .seg-b, .nav-btn, .ibtn, .pchip, .q-trig, .backb, .tab, .cmd-o, .cur-o, .set-nav button, .sr-st, .ov, .pc-save, .pp-nav, .num, .qty button';
  const flowAt = (e) => {
    const t = e.target && e.target.closest ? e.target.closest(FLOW) : null;
    if (!t || (e.relatedTarget && t.contains(e.relatedTarget))) return;
    const r = t.getBoundingClientRect();
    const x = e.clientX - r.left, y = e.clientY - r.top;
    // 1.7.1: the circle is sized from the button's own box: twice the way to its farthest corner, so it just covers it
    const d = 2 * Math.hypot(Math.max(x, r.width - x), Math.max(y, r.height - y)) + 2;
    t.style.setProperty('--fx', Math.round(x) + 'px'); t.style.setProperty('--fy', Math.round(y) + 'px'); t.style.setProperty('--fd', Math.ceil(d) + 'px');
  };
  document.addEventListener('pointerover', flowAt, { passive: true });
  if (window.UISounds) UISounds.init({ hover: FLOW, press: FLOW + ', .tg, .pc-open, .pc-store, .stc, .stile, .arr, .lnk, .cat, .sw, .theme, .t-x, .in-card', enabled: () => S.sounds !== false, volume: () => S.soundVol });
  document.addEventListener('pointerout', flowAt, { passive: true });
  // 1.10.5 (the owner: "on hover it bugs out, it gets bigger then smaller and the fluid turns on and off"): a card lifts
  // 4px on hover, so with the pointer near its bottom edge the lift moved it away from the pointer, the hover ended, it
  // dropped back under the pointer and lifted again, over and over. Cards now hold a .hov class instead of :hover, kept
  // until the pointer is clearly outside the card (8px of slack, more than any lift), or is on another card.
  { const LIFT = '.pc, .stile, .stc, .feat, .qs, .pcard, .srb, .arr, .mini, .ocard';
    let hov = null;
    const near = (el, x, y) => { const r = el.getBoundingClientRect(); return x >= r.left - 8 && x <= r.right + 8 && y >= r.top - 8 && y <= r.bottom + 8; };
    const set = (el) => { if (hov === el) return; if (hov) hov.classList.remove('hov'); hov = el; if (el) el.classList.add('hov'); };
    document.addEventListener('pointerover', (e) => { if (e.pointerType === 'touch') return; const t = e.target && e.target.closest ? e.target.closest(LIFT) : null; if (t) set(t); else if (hov && (!hov.isConnected || !near(hov, e.clientX, e.clientY))) set(null); }, { passive: true });
    document.addEventListener('pointermove', (e) => { if (hov && !hov.contains(e.target) && (!hov.isConnected || !near(hov, e.clientX, e.clientY))) set(null); }, { passive: true });
    document.documentElement.addEventListener('pointerleave', () => set(null), { passive: true });
    window.addEventListener('blur', () => set(null));
  }
  // 1.8: the rail's labels show beside it as a tooltip (one element, moved with transform)
  { const rail = $('#rail'), tip = $('#rail-tip');
    if (rail && tip) {
      rail.addEventListener('pointerover', (e) => { const b = e.target.closest('.nav-btn'); if (!b) return; tip.textContent = b.getAttribute('aria-label') || ''; const rr = rail.getBoundingClientRect(), br = b.getBoundingClientRect(); tip.style.transform = `translate(0, ${Math.round(br.top - rr.top + br.height / 2)}px) translateY(-50%)`; tip.classList.add('on'); }, { passive: true });
      rail.addEventListener('pointerleave', () => tip.classList.remove('on'), { passive: true });
    } }
  document.addEventListener('visibilitychange', () => heroArm());
  let scrollT = null;
  view.addEventListener('scroll', () => { if (!scrollT) view.classList.add('scrolling'); clearTimeout(scrollT); scrollT = setTimeout(() => { scrollT = null; view.classList.remove('scrolling'); }, 160); }, { passive: true });
  const REVEAL = '.pc, .stile, .stc, .feat, .pcard, .ocard, .arr, .mini, .scard, .set-card, .sr-box, .qs';
  // only the first batch, and only what is on screen: one observer per call, gone after its first answer
  function reveal(root, sel = REVEAL) {
    if (still() || !root || !('IntersectionObserver' in window)) return;
    const els = $$(sel, root).filter(e => !e.classList.contains('rv')).slice(0, 18);
    if (!els.length) return;
    for (const e of els) e.classList.add('rv');
    const io = new IntersectionObserver((es) => {
      let i = 0;
      for (const e of es) { const t = e.target; if (e.isIntersecting) { t.style.setProperty('--i', i++); t.classList.add('in'); } else t.classList.remove('rv'); }
      io.disconnect();
    }, { root: view });
    for (const e of els) io.observe(e);
  }

  // ---------- 1.9 the immersive round: continuity, depth and calm confirmations ----------
  // Shared-element morphs ride on the View Transitions API (Chromium): a card's photo becomes the product page's
  // picture, a store tile becomes its banner, and back again. The update runs inside the transition, so nothing
  // teleports; with Motion off, reduced motion, the self test or no API, the update just runs.
  const cue = (k) => { if (window.UISounds && UISounds.cue) UISounds.cue(k); };
  const canMorph = () => !!document.startViewTransition && !still() && !document.hidden && !S.info.selftest;
  let morphing = null;
  function morph(pairs, update) {
    if (!pairs.length || !canMorph()) { update(); return; }
    if (morphing) { try { morphing.skipTransition(); } catch {} }
    const named = [];
    const name = (el, n) => { if (el) { el.style.viewTransitionName = n; named.push(el); } };
    for (const [from, n] of pairs) name(from, n);
    const vt = document.startViewTransition(() => {
      for (const el of named.splice(0)) el.style.viewTransitionName = '';
      update();
      for (const [, n, to] of pairs) { const el = typeof to === 'function' ? to() : null; name(el, n); }
    });
    morphing = vt;
    vt.finished.catch(() => {}).then(() => { for (const el of named.splice(0)) el.style.viewTransitionName = ''; if (morphing === vt) morphing = null; });
  }
  // the photo of whatever was pressed: a feed card, a hero slide, a banner collage, a shelf card
  const photoOf = (t) => { const c = t.closest('.pc, .hs, .st-col button, .pcard, .mini'); return c ? $('.pc-img img, .hs-img img, .p-img img, img', c) : null; };
  const ppPhoto = () => $('#pp-track .slide img');
  // headlines rise in word by word, once per screen per session
  const WORDS = new Set();
  function words(root, key) {
    if (still() || WORDS.has(key)) return; WORDS.add(key);
    for (const h of $$('.page-h h1, .st-tx h1, .srx-q, .e-title', root)) {
      if (h.children.length || !h.textContent.trim()) continue;
      h.innerHTML = h.textContent.trim().split(/\s+/).map((w, i) => `<span class="w" style="--w:${i}">${esc(w)}</span>`).join(' ');
    }
  }
  // the rail's active pill is one layer that glides to the screen you are on
  let pillReady = false;
  function railPill() {
    const pill = $('#rail-pill'), b = $('.rail .nav-btn.active'); if (!pill) return;
    const rail = $('#rail'), vis = pill.offsetParent !== null; if (rail) rail.classList.toggle('pilled', vis && !!b);
    if (!b) { pill.classList.remove('on'); return; }
    pill.style.transform = `translateY(${b.offsetTop}px)`; pill.classList.add('on');
    if (!pillReady) requestAnimationFrame(() => requestAnimationFrame(() => { pillReady = true; pill.classList.add('glide'); }));
  }
  // saving: the heart fills on a spring and the photo flies to Saved in the rail
  function popHeart(key) { for (const b of $$(`[data-psave="${CSS.escape(key)}"]`)) { b.classList.remove('pop'); void b.offsetWidth; b.classList.add('pop'); setTimeout(() => b.classList.remove('pop'), 700); } }
  function flyToSaved(btn) {
    const dest = $('.rail .nav-btn[data-view="saved"]'); if (still() || !dest || !btn.animate) return;
    const img = photoOf(btn) || (S.view === 'product' ? ppPhoto() : null);
    const a = (img || btn).getBoundingClientRect(), b = dest.getBoundingClientRect(); if (!a.width) return;
    const f = document.createElement('div'); f.className = 'fly';
    if (img && img.currentSrc) f.innerHTML = `<img alt="" src="${esc(img.currentSrc)}">`; else f.innerHTML = I.heart;
    const sx = a.left + a.width / 2 - 32, sy = a.top + a.height / 2 - 32, dx = b.left + b.width / 2 - 32 - sx, dy = b.top + b.height / 2 - 32 - sy;
    f.style.transform = `translate(${sx}px, ${sy}px)`; document.body.appendChild(f);
    const at = (x, y, s) => `translate(${sx + x}px, ${sy + y}px) scale(${s})`;
    f.animate([{ transform: at(0, 0, 1), opacity: 0 }, { transform: at(0, -14, 1.06), opacity: 1, offset: 0.16 }, { transform: at(dx * 0.45, dy * 0.45 - 70, 0.7), opacity: 1, offset: 0.55 }, { transform: at(dx, dy, 0.22), opacity: 0.15 }],
      { duration: 820, easing: 'cubic-bezier(.45,0,.25,1)' }).onfinish = () => { f.remove(); kick(dest, 0.8, 0.5); };
  }
  // a calm confirmation: a check that draws itself, and the soft success sound
  const CHECK = '<svg class="ok-draw" viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
  // sheets and dialogs: the page behind recedes a little
  const recede = (on) => document.body.classList.toggle('receded', !!on && !still());

  // ---------- 1.9 the immersive gallery: the product's pictures fill the window; arrows, swipe, Esc ----------
  const IM = { el: null, i: 0, n: 0, t: 0, drag: null, moved: false, wl: false };
  function immOpen(start = 0) {
    const T = S.pp; if (!T || !T.p) return;
    const v = curVariant(), imgs = [...new Set([...(v && v.image ? [v.image] : []), ...(T.p.images || [])])].slice(0, 12);
    if (!imgs.length) return;
    let el = IM.el;
    if (!el) { el = IM.el = document.createElement('div'); el.id = 'imm'; el.className = 'imm'; el.hidden = true; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Pictures'); document.body.appendChild(el); immWire(el); }
    IM.i = Math.max(0, Math.min(imgs.length - 1, start)); IM.n = imgs.length;
    el.innerHTML = `<div class="imm-track" style="--i:${IM.i}">${imgs.map((u, i) => `<figure class="imm-slide"><img src="${esc(SH.img(u, 2000))}" alt="" ${Math.abs(i - IM.i) > 1 ? 'loading="lazy" ' : ''}decoding="async" draggable="false"></figure>`).join('')}</div>
      <div class="imm-chrome"><div class="imm-top"><div class="imm-id"><span class="eye">${esc((storeOf(T.p.domain) || {}).name || T.p.store || '')}</span><b>${esc(T.p.title || '')}</b></div><span class="imm-n" id="imm-n"></span><button class="ibtn imm-x" data-imm-x aria-label="Close" title="Close (Esc)">${I.x}</button></div>
        ${imgs.length > 1 ? `<button class="ibtn imm-nav l" data-imm="-1" aria-label="Previous picture">${I.back}</button><button class="ibtn imm-nav r" data-imm="1" aria-label="Next picture">${I.fwd}</button>
        <div class="imm-thumbs">${imgs.map((u, i) => `<button class="imm-th" data-imm-to="${i}" aria-label="Picture ${i + 1}"><img src="${esc(SH.img(u, 160))}" alt="" decoding="async" draggable="false"></button>`).join('')}</div>` : ''}</div>`;
    immPaint(false);
    const from = ppPhoto();
    morph([[from, 'drop-photo', () => $$('.imm-slide img', el)[IM.i]]], () => { el.hidden = false; el.classList.add('on'); document.body.classList.add('immersed'); });
    cue('sheet'); immWake();
  }
  function immClose() {
    const el = IM.el; if (!el || el.hidden) return;
    clearTimeout(IM.t); IM.t = 0;
    if (S.pp && IM.i !== S.pp.img) galTo(IM.i);
    const from = $$('.imm-slide img', el)[IM.i];
    morph([[from, 'drop-photo', () => $$('#pp-track .slide img')[IM.i] || ppPhoto()]], () => { el.classList.remove('on', 'idle'); el.hidden = true; document.body.classList.remove('immersed'); el.innerHTML = ''; });
    cue('sheet');
  }
  function immPaint(anim = true) {
    const el = IM.el; if (!el) return; const tr = $('.imm-track', el); if (!tr) return;
    tr.classList.toggle('anim', anim && !still()); tr.style.transform = ''; tr.style.setProperty('--i', IM.i);
    const n = $('#imm-n'); if (n) n.textContent = IM.n > 1 ? `${IM.i + 1} / ${IM.n}` : '';
    $$('.imm-th', el).forEach((b, k) => b.classList.toggle('on', k === IM.i));
  }
  const immTo = (i) => { if (!IM.n) return; IM.i = (i + IM.n) % IM.n; immPaint(); immWake(); };
  // the chrome fades away while you look, and comes back when the pointer moves
  function immWake() { const el = IM.el; if (!el) return; el.classList.remove('idle'); clearTimeout(IM.t); IM.t = setTimeout(() => { IM.t = 0; if (!el.hidden) el.classList.add('idle'); }, 2400); }
  function immWire(el) {
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      const b = e.target.closest('button');
      if (b && 'immX' in b.dataset) return immClose();
      if (b && b.dataset.imm) return immTo(IM.i + +b.dataset.imm);
      if (b && b.dataset.immTo) return immTo(+b.dataset.immTo);
      if (!b && !e.target.closest('img') && !IM.moved) immClose();
    });
    el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || e.target.closest('button') || IM.n < 2) return;
      const tr = $('.imm-track', el); IM.moved = false; IM.drag = { x: e.clientX, w: el.clientWidth, tr, dx: 0 };
      tr.classList.remove('anim'); try { el.setPointerCapture(e.pointerId); } catch {}
    });
    el.addEventListener('pointermove', (e) => {
      if (!IM.t || el.classList.contains('idle')) immWake();
      const d = IM.drag; if (!d) return; const dx = e.clientX - d.x; if (Math.abs(dx) > 6) IM.moved = true;
      d.dx = dx; d.tr.style.transform = `translateX(calc(${-IM.i * 100}% + ${Math.round(dx)}px))`;
    }, { passive: true });
    const end = () => { const d = IM.drag; if (!d) return; IM.drag = null; const dx = d.dx || 0; if (Math.abs(dx) > d.w * 0.12) immTo(IM.i + (dx < 0 ? 1 : -1)); else immPaint(); setTimeout(() => { IM.moved = false; }, 0); };
    el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
    el.addEventListener('wheel', (e) => { if (Math.abs(e.deltaX) > 30 && Math.abs(e.deltaX) > Math.abs(e.deltaY) && !IM.wl) { IM.wl = true; setTimeout(() => { IM.wl = false; }, 450); immTo(IM.i + (e.deltaX > 0 ? 1 : -1)); } }, { passive: true });
  }
  const immOn = () => !!(IM.el && !IM.el.hidden);

  // ---------- money, dates ----------
  // 1.5: every price in the currency the person picked (src/currency.js). Converted prices carry a quiet marker and the
  // store's own price in their tooltip; with no rates yet (or "Store's own currency") the store's price shows as it is.
  const CU = window.DropCurrency;
  const wantCur = () => CU.resolve((S.settings && S.settings.currency) || 'auto', S.info.locale || navigator.language);
  const pd = (n, cur) => CU.display(n, cur, wantCur(), S.rates);
  function money(n, cur) {
    if (n == null || !Number.isFinite(Number(n))) return '';
    const d = pd(n, cur);
    return d.converted ? `<span class="cv" title="About ${esc(d.text)} at today's rate. The store charges ${esc(d.original)}.">${esc(d.text)}</span>` : esc(d.text);
  }
  const moneyText = (n, cur) => pd(n, cur).text;
  const ago = (t) => { const s = (Date.now() - t) / 1000; if (s < 60) return 'just now'; if (s < 3600) return Math.round(s / 60) + ' min ago'; if (s < 86400) return Math.round(s / 3600) + ' h ago'; const d = Math.round(s / 86400); return d === 1 ? 'yesterday' : d + ' days ago'; };
  const day = (t) => new Date(t).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
  const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };

  // ---------- store logos: bundled files for every store in the directory, the store's favicon (through main) otherwise ----------
  function hue(s) { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h % 360; }
  function bundled(host) { for (let h = String(host || '').toLowerCase().replace(/^www\./, ''); h.split('.').length >= 2; h = h.split('.').slice(1).join('.')) if (S.logos.has(h)) return LOGO_BASE + h + '.webp'; return ''; }
  // 1.10: stores from the big directory (stores-more.txt, `mono`) get the monogram tile drawn right here, no file, no fetch
  const monoOf = () => S.mono || (S.mono = new Set(S.stores.filter(s => s.mono).map(s => String(s.domain).split('/')[0].toLowerCase().replace(/^www\./, ''))));
  function logoHTML(host, name, cls = '') {
    host = String(host || '').split('/')[0];
    const n = String(name || host || '?').trim(), ch = (n.match(/[A-Za-z0-9]/) || ['?'])[0].toUpperCase(), h = hue(host || n);
    const src = bundled(host), mono = !src && monoOf().has(host.toLowerCase().replace(/^www\./, ''));
    return `<span class="logo-t ${cls}${src ? ' on' : ''}"${src || mono ? '' : ` data-host="${esc(host)}"`}><b>${esc(ch)}</b>${src ? `<img alt="" src="${src}" loading="lazy" decoding="async" data-drop-img>` : '<img alt="">'}</span>`;
  }
  const favMem = new Map();
  const favIO = 'IntersectionObserver' in window ? new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { favIO.unobserve(e.target); loadFav(e.target); } }), { rootMargin: '200px' }) : null;
  function loadFav(el) {
    const host = el.dataset.host; if (!host) return;
    let p = favMem.get(host); if (!p) { p = G.fav(host).catch(() => null); favMem.set(host, p); }
    p.then(u => { if (!u) return; const img = $('img', el); img.onload = () => el.classList.add('on'); img.src = u; });
  }
  // saved product pictures come through main, which keeps them on disk; one that cannot be had shows the store's logo
  const pimgMem = new Map();
  function loadPimg(img) {
    const u = img.dataset.pimg; if (!u) return;
    if (/^data:image\//.test(u)) { img.onload = () => img.classList.add('on'); img.src = u; return; }
    let p = pimgMem.get(u); if (!p) { p = G.pimg(u).catch(() => null); pimgMem.set(u, p); }
    p.then(d => { if (!d) { img.remove(); return; } img.onload = () => img.classList.add('on'); img.src = d; });
  }
  const pimgIO = 'IntersectionObserver' in window ? new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { pimgIO.unobserve(e.target); loadPimg(e.target); } }), { rootMargin: '300px' }) : null;
  function hydrate(root) {
    for (const el of $$('.logo-t[data-host]:not([data-h])', root)) { el.dataset.h = '1'; if (favIO) favIO.observe(el); else loadFav(el); }
    for (const el of $$('img[data-pimg]:not([data-h])', root)) { el.dataset.h = '1'; if (pimgIO) pimgIO.observe(el); else loadPimg(el); }
  }

  // ---------- screens ----------
  // 1.9: empty states are a small composition: three paper cards fanned out, the glyph on the middle one, an emerald
  // seal and hairline rings behind; it settles once and then stays still
  function emptyHTML({ glyph, title, text, acts = '' }) {
    return `<div class="empty"><div class="e-comp" aria-hidden="true"><i class="e-ring"></i><i class="e-ring r2"></i><i class="e-card c1"></i><i class="e-card c3"></i><span class="e-card c2"><span class="e-orb">${glyph}</span><i class="e-line"></i><i class="e-line s"></i></span><i class="e-seal"></i></div><div class="e-title">${title}</div><div class="e-tx">${text}</div>${acts ? `<div class="e-acts">${acts}</div>` : ''}</div>`;
  }
  const pageHead = (title, sub = '', acts = '', eye = '') => `<div class="page-h"><div>${eye ? `<div class="eye">${eye}</div>` : ''}<h1>${title}</h1>${sub ? `<p>${sub}</p>` : ''}</div>${acts ? `<div class="acts">${acts}</div>` : ''}</div>`;
  let lastKey = '';
  function setView(html, key) {
    const fresh = key !== lastKey; lastKey = key;
    const keep = fresh ? 0 : view.scrollTop;
    const ae = document.activeElement, focusId = ae && ae.id && view.contains(ae) ? ae.id : '', caret = focusId && 'selectionStart' in ae ? ae.selectionStart : -1;
    view.innerHTML = `<div class="view-in${fresh ? ' fresh' : ''}">${html}</div>`;
    view.scrollTop = keep;
    hydrate(view); drawTimelines(view); if (fresh) { reveal(view); words(view, key); }
    if (focusId) { const f = document.getElementById(focusId); if (f) { f.focus(); if (caret >= 0) try { f.setSelectionRange(caret, caret); } catch {} } }
  }
  const VIEWS = ['home', 'stores', 'store', 'product', 'shop', 'search', 'saved', 'orders', 'settings'];
  const TOP = ['home', 'stores', 'shop', 'saved', 'orders', 'settings'];
  function render() {
    document.body.dataset.view = S.view;
    const navv = TOP.includes(S.view) ? S.view : S.navOf;
    for (const b of $$('.nav-btn')) b.classList.toggle('active', b.dataset.view === navv);
    railPill();
    ({ home: renderHome, stores: renderStores, store: renderStore, product: renderProduct, shop: renderShop, search: renderSearch, saved: renderSaved, orders: renderOrders, settings: renderSettings }[S.view] || renderHome)();
    syncBrowser();
  }
  // top-level screens reset the back stack; store and product pages push onto it
  function go(v) { if (!VIEWS.includes(v)) return; if (S.view === v && v !== 'search') return; if (TOP.includes(v)) { S.hist = []; S.navOf = v; } S.view = v; render(); }
  function push(v) { S.hist.push({ view: S.view, st: S.st, pp: S.pp, y: view.scrollTop, q: S.searchQ }); if (S.hist.length > 30) S.hist.shift(); if (TOP.includes(S.view)) S.navOf = S.view; S.view = v; }
  function back(instant = false) {
    const h = S.hist.pop(); if (!h) { go(S.navOf || 'home'); return; }
    // 1.9: the product's picture glides back into its card, a store's banner back into its tile
    const pk = S.view === 'product' && S.pp && S.pp.p ? S.pp.p.key : '', sd = S.view === 'store' && S.st ? S.st.domain : '';
    const toCard = () => { const b = pk && $(`[data-pp="${CSS.escape(pk)}"]`, view); return b ? photoOf(b) || $('img', b) : null; };
    const toTile = () => sd ? $(`.stile[data-store="${CSS.escape(sd)}"], .stc[data-store="${CSS.escape(sd)}"]`, view) : null;
    morph(instant ? [] : pk ? [[ppPhoto(), 'drop-photo', toCard]] : sd ? [[$('.st-head'), 'drop-store', toTile]] : [], () => {
      S.view = h.view; S.st = h.st; S.pp = h.pp; S.searchQ = h.q; lastKey = ''; render(); view.scrollTop = h.y;
    });
  }
  function badges() {
    const set = (id, n) => { const b = $(id); if (!b) return; b.textContent = n > 99 ? '99+' : n; b.classList.toggle('show', n > 0); };
    set('#badge-shop', S.tabs.tabs.length); set('#badge-saved', S.saved.length);
    set('#badge-orders', S.orders.filter(o => !o.archived && o.status !== 'delivered').length);
    const foot = $('#side-foot');
    if (foot) { foot.textContent = S.busy ? 'Checking prices and parcels' : `${S.stores.length ? S.stores.length.toLocaleString() + ' stores' : 'Ready'} · ${plural(S.saved.length, 'item')} saved`; foot.classList.toggle('wait', S.busy); }
  }

  // ---------- native products (Shopify stores) ----------
  const skey = (s) => (s && s.shopify ? hostOf(s.shopify.base) + '/' + s.shopify.handle : '');
  function setSaved(list) {
    S.saved = list; S.savedKeys = new Set(list.map(skey).filter(Boolean));
    for (const b of $$('[data-psave]')) { const on = S.savedKeys.has(b.dataset.psave); b.classList.toggle('on', on); b.title = on ? 'Saved' : 'Save'; const l = $('span', b); if (l) l.textContent = on ? 'Saved' : 'Save'; }
  }
  // 1.10: the directory is long now, so stores are looked up in maps built once (again when the web adds a chunk)
  let stIx = null;
  const stIndex = () => { if (stIx && stIx.n === S.stores.length) return stIx; stIx = { n: S.stores.length, d: new Map(), b: new Map() }; for (const s of S.stores) { if (!stIx.d.has(s.domain)) stIx.d.set(s.domain, s); if (s.shopify) { const b = SH.baseOf(s.domain); if (!stIx.b.has(b)) stIx.b.set(b, s); } } return stIx; };
  const storeOf = (domain) => stIndex().d.get(domain);
  const domainOfBase = (base) => { const s = stIndex().b.get(base); return s ? s.domain : hostOf(base); };
  const offPct = (p) => (p.compare && p.price ? Math.round((1 - p.price / p.compare) * 100) : 0);
  function pcHTML(p) {
    S.pmap.set(p.key, p);
    const on = S.savedKeys.has(p.key), off = offPct(p);
    return `<div class="pc"><button class="pc-open" data-pp="${esc(p.key)}" title="${esc(p.title)}"><div class="pc-img">${p.image ? `<img src="${esc(SH.img(p.image, 480))}" alt="" loading="lazy" decoding="async" data-drop-img>` : ''}<span class="ph">${p.image ? '' : I.bag}</span>${off >= 5 ? `<span class="pc-off">${off}% off</span>` : ''}${p.available ? '' : '<span class="pc-out">Sold out</span>'}<span class="pc-pill${p.compare ? ' sale' : ''}">${money(p.price, p.currency)}${p.compare ? `<s>${money(p.compare, p.currency)}</s>` : ''}</span></div></button>
      <button class="pc-save${on ? ' on' : ''}" data-psave="${esc(p.key)}" title="${on ? 'Saved' : 'Save'}">${I.heart}</button>
      <button class="pc-store" data-sopen="${esc(p.domain)}">${logoHTML(p.host, p.store, 'xs')}<span>${esc(p.store)}</span></button>
      <div class="pc-t">${esc(p.title)}</div><div class="pc-pr"><b${p.compare ? ' class="sale"' : ''}>${money(p.price, p.currency)}</b>${p.compare ? `<s>${money(p.compare, p.currency)}</s>` : ''}</div>${p.also ? `<div class="pc-also">Also at ${plural(p.also, 'more store')}</div>` : ''}</div>`;
  }
  const skelHTML = (n) => Array.from({ length: n }, () => '<div class="pc skel"><div class="pc-img"></div><div class="sk"></div><div class="sk"></div></div>').join('');
  const firstVariant = (p) => (p.variants || []).find(v => v.available) || (p.variants || [])[0] || null;
  async function toggleSave(key) {
    const p = S.pmap.get(key); if (!p) return;
    const was = S.saved.find(s => skey(s) === key);
    try {
      if (was) { await removeSavedUndo(was); }
      else { const v = S.pp && S.pp.p && S.pp.p.key === key ? curVariant() : firstVariant(p); const it = await G.shopSave(p, v ? v.id : null); learn(p, 'save'); S.savedKeys.add(key); setSaved([it, ...S.saved.filter(s => s.id !== it.id)]); popHeart(key); cue('success'); toast(`Saved. Drop watches the price${WEB() ? ' each time you open it' : ''}.`, 'ok', 'saved'); }
    } catch (e) { toast(errText(e), 'bad'); }
  }

  // ---------- Discover: the feed ----------
  const FEED_CATS = [['', 'For you'], ['fashion', 'Fashion'], ['beauty', 'Beauty'], ['home', 'Home'], ['shoes', 'Shoes'], ['sport', 'Sport'], ['tech', 'Tech'], ['indie', 'Independent'], ['dept', 'Department stores'], ['jewelry', 'Jewelry'], ['grocery', 'Food and drink'], ['kids', 'Kids']];
  // 1.6: Discover is laid out like a magazine. An editorial hero (the feed's lead product), "the desk" (parcels arriving
  // and saved prices that fell, side by side), a shelf of stores, the section index, then the feed as a mosaic of large
  // and small tiles (CSS only: some tiles span two columns and two rows, so the feed still only appends).
  function homeTopHTML() {
    const arriving = S.orders.filter(o => !o.archived && o.status !== 'delivered');
    const drops = S.saved.filter(s => { const t = trend(s); return t && t.down; });
    const follows = S.favs.map(storeOf).filter(Boolean);
    let h = '';
    if (arriving.length || drops.length) {
      h += `<section class="desk${arriving.length && drops.length ? ' two' : ''}">`;
      if (arriving.length) h += `<div class="desk-col"><div class="desk-h"><span class="eye">Arriving</span><h2>${plural(arriving.length, 'parcel')} on the way</h2><span class="sp"></span><button class="lnk" data-go="orders">All orders</button></div><div class="desk-list">${arriving.slice(0, 3).map(o => { const [k, v] = etaLine(o); const host = o.host || hostOf(o.url); return `<button class="arr" data-odetail="${esc(o.id)}">${host ? logoHTML(host, o.shop, 'lg') : `<span class="logo-t glyph lg">${I.box}</span>`}<span class="a-tx"><b>${esc(o.name)}</b><span>${esc(o.shop || 'Parcel')}${o.carrierName && o.carrierName !== o.shop ? ' · ' + esc(o.carrierName) : ''}</span><i class="a-bar"><i style="transform:scaleX(${((o.step || 0) + 1) / 4})"></i></i></span><span class="a-eta"><small>${esc(k)}</small><b${v.length > 14 ? ' class="long"' : ''}>${esc(v)}</b></span></button>`; }).join('')}</div></div>`;
      if (drops.length) h += `<div class="desk-col"><div class="desk-h"><span class="eye">Price drops</span><h2>${drops.length === 1 ? 'One piece is' : drops.length + ' pieces are'} cheaper</h2><span class="sp"></span><button class="lnk" data-go="saved">All saved</button></div><div class="desk-list">${drops.slice(0, 3).map(miniSaved).join('')}</div></div>`;
      h += '</section>';
    }
    const list = (follows.length ? follows : S.stores.filter(s => s.shopify).slice(0, 14)).slice(0, 14);
    h += `<section class="shelf-sec"><div class="sec-h"><span class="eye">${follows.length ? 'Following' : 'The houses'}</span><h2>${follows.length ? 'Your stores' : 'Stores to follow'}</h2><span class="sp"></span><button class="lnk" data-go="stores">The directory</button></div><div class="stc-row">${list.map(s => `<button class="stc" data-store="${esc(s.domain)}" title="${esc(s.name)}">${logoHTML(s.domain, s.name, 'xl')}<b>${esc(s.name)}</b><span title="${esc(catName(s.cat))}">${esc(catName(s.cat))}</span></button>`).join('')}<button class="stc add" data-go="stores"><span class="logo-t xl glyph">${I.plus}</span><b>Find more</b><span>${S.stores.length.toLocaleString()} stores</span></button></div></section>`;
    return h;
  }
  function miniSaved(it) { const tr = trend(it); return `<div class="mini" data-sopen-saved="${esc(it.id)}">${productImg(it.image, it.name, it.host || hostOf(it.url), it.store)}<div class="m-tx"><div class="m-store">${esc(it.store || hostOf(it.url))}</div><div class="m-name">${esc(it.name)}</div><div class="m-price">${money(it.price, it.currency)}${tr && tr.down ? ` <s>${money(tr.ref, it.currency)}</s>` : ''}</div></div>${tr && tr.down ? `<span class="m-pct">${tr.pct}%<small>less</small></span>` : ''}</div>`; }
  // 1.8: the hero is a carousel of up to five of the feed's lead products, each from a different store, shown full
  // width with a serif title and a pill to open it; the feed below leaves them out. It turns on its own every 7 s, and
  // stops while the pointer is on it, while Drop is hidden or not on Discover, under reduced motion, or when paused.
  const heroPicks = (items) => { const out = [], seen = new Set(); for (const p of items.slice(0, 40)) { if (!p.image || !p.available || seen.has(p.domain)) continue; seen.add(p.domain); out.push(p); if (out.length === 5) break; } if (!out.length) { const p = items.find(x => x.image); if (p) out.push(p); } return out; };
  const heroPick = (items) => heroPicks(items)[0] || null;
  const HC = { i: 0, paused: false, hover: false, t: 0 };
  function heroHTML() {
    const F = S.feed, ps = (F.heroKeys || []).map(k => S.pmap.get(k)).filter(Boolean);
    const nSh = S.stores.filter(s => s.shopify).length;
    const cat = (FEED_CATS.find(c => c[0] === F.cat) || FEED_CATS[0])[1];
    if (!ps.length) return `<div class="hs on sk"><div class="hs-tx"><div class="eye">The Edit</div><h1>${F.cat ? esc(cat) + ', hand-picked.' : 'Fresh from ' + nSh.toLocaleString() + ' stores.'}</h1><p class="hs-sub">Real products you can buy right here. Save anything and Drop watches its price.</p></div></div>`;
    if (HC.i >= ps.length) HC.i = 0;
    const slides = ps.map((p, i) => {
      const off = offPct(p), on = S.savedKeys.has(p.key), sc = storeOf(p.domain);
      const sub = `${esc(p.store)}${sc && sc.cat ? ' · ' + esc(catName(sc.cat)) : ''}. ${off >= 5 ? `${off}% off right now, ` : ''}${money(p.price, p.currency)}${p.compare ? ` <s>${money(p.compare, p.currency)}</s>` : ''}.`;
      return `<div class="hs${i === HC.i ? ' on' : ''}" aria-hidden="${i === HC.i ? 'false' : 'true'}"><button class="hs-img" data-pp="${esc(p.key)}" tabindex="-1" title="${esc(p.title)}"><img src="${esc(SH.img(p.image, 1600))}" alt="" ${i ? 'loading="lazy" ' : 'fetchpriority="high" '}decoding="async" data-drop-img></button>
        <div class="hs-tx"><button class="hero-store fl" data-sopen="${esc(p.domain)}">${logoHTML(p.host, p.store, 'sm')}<span>${esc(p.store)}</span></button><h1>${esc(p.title)}</h1><p class="hs-sub">${sub}</p>
          <div class="hero-acts"><button class="btn btn-solid big" data-pp="${esc(p.key)}">View the piece${I.fwd}</button><button class="btn big saveb${on ? ' on' : ''}" data-psave="${esc(p.key)}">${I.heart}<span>${on ? 'Saved' : 'Save'}</span></button>
          ${ps.length > 1 ? `<span class="hs-ctl"><span class="hs-dots">${ps.map((_, k) => `<button class="hdot fl${k === HC.i ? ' on' : ''}" data-hdot="${k}" aria-label="Slide ${k + 1}"><i></i></button>`).join('')}</span><button class="ibtn fl hs-pause" data-hpause aria-label="${HC.paused ? 'Play' : 'Pause'}" title="${HC.paused ? 'Play' : 'Pause'}">${HC.paused ? I.play : I.pause}</button></span>` : ''}</div></div></div>`;
    }).join('');
    return slides;
  }
  function heroArm() {
    clearTimeout(HC.t); HC.t = 0;
    if (HC.paused || HC.hover || document.hidden || still() || S.view !== 'home' || $$('#hero .hs').length < 2) return;
    HC.t = setTimeout(() => { HC.t = 0; heroTo(HC.i + 1); }, 7000);
  }
  function heroTo(i) {
    const sl = $$('#hero .hs'); if (!sl.length) return;
    const was = HC.i; HC.i = (i + sl.length) % sl.length;
    sl.forEach((x, k) => { x.classList.toggle('was', k === was && k !== HC.i); x.classList.toggle('on', k === HC.i); x.setAttribute('aria-hidden', k === HC.i ? 'false' : 'true'); });
    $$('#hero .hdot').forEach(d => d.classList.toggle('on', +d.dataset.hdot === HC.i));
    heroArm();
  }
  function heroPause() { HC.paused = !HC.paused; for (const b of $$('#hero [data-hpause]')) { b.innerHTML = HC.paused ? I.play : I.pause; b.title = HC.paused ? 'Play' : 'Pause'; b.setAttribute('aria-label', b.title); } heroArm(); }
  function paintHero() { const el = $('#hero'); if (el) { el.innerHTML = heroHTML(); hydrate(el); heroArm(); } paintCcats(); }
  function setHero(F) { const hs = heroPicks(F.items); F.heroKeys = hs.map(h => h.key); F.heroKey = F.heroKeys[0] || ''; for (const h of hs) S.pmap.set(h.key, h); }
  // 1.8: the round category chips at the top of Discover, each with a real picture from that kind of store (the last one
  // seen is kept), or the category's letter until there is one
  const CAT_PIC = store.get('drop-catpics', {});
  function notePics(items) {
    let ch = false;
    for (const p of items) { if (!p.image) continue; const c = (storeOf(p.domain) || {}).cat || p.cat; if (c && !CAT_PIC[c]) { CAT_PIC[c] = p.image; ch = true; } if (!CAT_PIC['']) { CAT_PIC[''] = p.image; ch = true; } }
    if (ch) store.set('drop-catpics', CAT_PIC);
  }
  function ccatsHTML() {
    return FEED_CATS.map(([id, n]) => { const u = CAT_PIC[id]; return `<button class="cchip fl${S.feed.cat === id ? ' on' : ''}" data-fcat="${id}" data-ctop><span class="cc-pic">${u ? `<img src="${esc(SH.img(u, 160))}" alt="" decoding="async" data-drop-img>` : ''}<b>${esc(n.slice(0, 1))}</b></span><span class="cc-n">${esc(n)}</span></button>`; }).join('');
  }
  function paintCcats() { notePics(S.feed.items); const el = $('#ccats'); if (el && el.dataset.n !== String(Object.keys(CAT_PIC).length)) { el.dataset.n = Object.keys(CAT_PIC).length; el.innerHTML = ccatsHTML(); } }
  // 1.8: "Continue": products you opened lately (kept here, at most 16), then saved Shopify pieces
  const SEEN_K = 'drop-seen';
  function noteSeen(p) {
    if (!p || !p.key || !p.title) return;
    const slim = { key: p.key, title: p.title, image: p.image || (p.images || [])[0] || '', price: p.price, compare: p.compare, currency: p.currency, domain: p.domain, host: p.host, base: p.base, handle: p.handle, store: p.store, available: p.available !== false, images: [], variants: [], options: [] };
    store.set(SEEN_K, [slim, ...store.get(SEEN_K, []).filter(x => x.key !== p.key)].slice(0, 16));
  }
  function continueItems() {
    const out = [], seen = new Set();
    for (const p of S.info.selftest ? [] : store.get(SEEN_K, [])) if (p && p.key && !seen.has(p.key)) { seen.add(p.key); out.push(p); }
    for (const it of S.saved) {
      if (!it.shopify || !it.shopify.handle) continue; const k = skey(it); if (seen.has(k)) continue; seen.add(k);
      const domain = domainOfBase(it.shopify.base);
      out.push({ key: k, title: it.name, image: it.image, price: it.price, currency: it.currency, domain, host: hostOf(it.shopify.base), base: it.shopify.base, handle: it.shopify.handle, store: it.store || (storeOf(domain) || {}).name || domain, available: it.availability !== 'out', images: [], variants: [], options: [] });
    }
    return out.slice(0, 14);
  }
  function continueHTML() {
    const L = continueItems(); if (L.length < 2) return '';
    return `<section class="shelf-sec cont"><div class="sec-h"><span class="eye">Pick up where you left off</span><h2>Continue</h2><span class="sp"></span><button class="ibtn fl sh-arr" data-shelf="-1" aria-label="Back" title="Back">${I.back}</button><button class="ibtn fl sh-arr" data-shelf="1" aria-label="More" title="More">${I.fwd}</button></div><div class="shelf big">${L.map(pcHTML).join('')}</div></section>`;
  }
  const feedHTML = (items) => { const hk = S.feed.heroKeys || []; return items.filter(p => !hk.includes(p.key)).map(pcHTML).join(''); };
  function renderHome() {
    const F = S.feed;
    if (F.items.length && !F.heroKey) setHero(F);
    notePics(F.items);
    setView(`<nav class="ccats" id="ccats" data-n="${Object.keys(CAT_PIC).length}">${ccatsHTML()}</nav>`
      + `<section class="hero hero2" id="hero">${heroHTML()}</section>`
      + `<div id="cont">${continueHTML()}</div>`
      + `<div class="because" id="because">${becauseHTML()}</div>`
      + `<div class="home-top" id="home-top">${homeTopHTML()}</div>`
      + `<div class="sec-h feed-h"><span class="eye">The feed</span><h2>Picked for you</h2><span class="sp"></span><span class="sub">${S.favs.length ? 'Stores you follow come first' : 'Follow stores to see more of them'}</span></div>`
      + `<nav class="cats" id="feed-cats">${FEED_CATS.map(([id, n]) => `<button class="cat fl${F.cat === id ? ' on' : ''}" data-fcat="${id}">${esc(n)}</button>`).join('')}</nav>`
      + `<div class="mosaic" id="feed">${feedHTML(F.items)}${!F.items.length && !F.done ? skelHTML(12) : ''}</div><div class="feed-more" id="feed-more"></div>`, 'home');
    paintMore();
    const hero = $('#hero');
    if (hero) { hero.addEventListener('pointerenter', () => { HC.hover = true; heroArm(); }); hero.addEventListener('pointerleave', () => { HC.hover = false; heroArm(); }); hero.addEventListener('focusin', () => { HC.hover = true; heroArm(); }); hero.addEventListener('focusout', () => { HC.hover = false; heroArm(); }); }
    heroArm();
    if (!F.items.length && !F.done) { if (!fromCache()) fromSnapshot(F); }
    watchMore();
    loadBecause();
  }
  // 1.6.1: Discover learns what you like, on this computer only (src/taste.js holds the logic, main or the web shim the
  // history). Opening a product counts 1, saving 3, Buy 5; the feed leans toward the top kinds, and "Because you looked
  // at" shows more of the top kind from other stores, and things like it. Settings, Discover turns it off or clears it.
  function learn(p, how) { if (!p || !p.key || (S.settings && S.settings.personalise === false)) return; S.because = null; G.tasteNote({ key: p.key, title: p.title, type: p.type, tags: p.tags, domain: p.domain, cat: p.cat }, how).catch(() => {}); }
  function becauseHTML() {
    const B = S.because && S.because.r;
    if (!B || !B.items || !B.items.length || (S.settings && S.settings.personalise === false)) return '';
    return `<section class="shelf-sec"><div class="sec-h"><span class="eye">For you</span><h2>Because you looked at <em>${esc(B.label)}</em></h2><span class="sp"></span><span class="sub">More from other stores, and things like it</span></div><div class="shelf">${B.items.map(pcHTML).join('')}</div></section>`;
  }
  async function loadBecause() {
    if (S.because && Date.now() - S.because.t < 10 * 6e4) return;
    const mark = S.because = { t: Date.now(), r: null };
    const r = await G.shopBecause().catch(() => null);
    if (S.because !== mark) return;
    mark.r = r;
    const el = S.view === 'home' && $('#because');
    if (el) { el.innerHTML = becauseHTML(); hydrate(el); if (r) reveal(el, '.pc'); }
  }
  // 1.4: the last feed is kept (localStorage, per category) and painted at once on the next launch, so Discover is never
  // an empty skeleton when anything was seen before; a fresh first page is fetched behind it and swapped in while the
  // person is still at the top. Off in the self test, and namespaced by the fake-store base, so tests never see it.
  // 1.10.2: drop-feed3, so a feed kept before the currency fix (prices in the wrong currency) is never painted
  const feedKey = (cat, ns) => 'drop-feed3:' + (ns || '') + ':' + (cat || '');
  function fromCache() {
    const F = S.feed; if (S.info.selftest) return false;
    const c = store.get(feedKey(F.cat, S.info.ns), null);
    if (!c || !Array.isArray(c.items) || !c.items.length || Date.now() - c.t > 3 * 864e5) return false;
    F.items = c.items; F.cursor = 0; F.stale = true; setHero(F); paintHero();
    const g = $('#feed'); if (g) { g.innerHTML = feedHTML(F.items); hydrate(g); }
    revalidate(F);
    return true;
  }
  // 1.10.6: no feed of this computer's own yet (a first visit or launch): paint the Discover snapshot from Drop's own
  // site at once (real products from the lead stores, made each day), then fetch the live feed behind it and swap it in
  async function fromSnapshot(F) {
    const sn = !S.info.selftest && !S.info.ns && G.snapshot ? await Promise.race([G.snapshot().catch(() => null), new Promise(r => setTimeout(() => r(null), 1200))]) : null;
    if (S.feed !== F || F.items.length) return;
    const items = sn && Array.isArray(sn.items) && Date.now() - (sn.t || 0) < 4 * 864e5 && !F.cat ? sn.items.filter(p => p && p.key && p.title) : [];
    if (items.length < 6) { loadFeed(); return; }
    F.items = items; F.cursor = 0; F.stale = true; setHero(F); paintHero();
    const g = $('#feed'); if (g) { g.innerHTML = feedHTML(F.items); hydrate(g); }
    revalidate(F);
  }
  async function revalidate(F) {
    try {
      const r = await G.shopFeed({ cat: F.cat, cursor: 0 });
      if (S.feed !== F || !r.items.length) { if (S.feed === F) { F.stale = false; F.cursor = r.cursor; F.done = r.done; } return; }
      keepFeed(F.cat, r);
      const g = S.view === 'home' && $('#feed');
      const atTop = !g || view.scrollTop < 200;
      if (atTop) { F.items = r.items; setHero(F); if (g) { paintHero(); g.innerHTML = feedHTML(F.items); hydrate(g); } }
      else { const seen = new Set(F.items.map(p => p.key)); F.items.push(...r.items.filter(p => !seen.has(p.key))); }
      F.stale = false; F.cursor = r.cursor; F.done = r.done;
    } catch { F.stale = false; }
  }
  const keepFeed = (cat, r) => { if (r && r.items && r.items.length) store.set(feedKey(cat, r.ns), { t: Date.now(), items: r.items.slice(0, 32).map(p => ({ ...p, images: [], variants: [], options: [], desc: '' })) }); };
  function paintMore() {
    const m = $('#feed-more'); if (!m) return;
    const F = S.feed;
    m.innerHTML = F.loading && F.items.length ? '<i class="spin"></i>' : F.done && !F.items.length ? emptyHTML({ glyph: I.offline, title: 'The stores did not answer', text: 'Drop could not reach the stores just now. Check your connection, then try again.', acts: '<button class="btn btn-solid" data-feed-retry>Try again</button>' })
      : F.err ? '<button class="btn" data-feed-retry>Load more</button>' : F.done ? 'That is everything for now. Check back tomorrow for a fresh mix.' : '';
  }
  let moreIO = null;
  function watchMore() {
    const m = $('#feed-more'); if (!m || !('IntersectionObserver' in window)) return;
    if (moreIO) moreIO.disconnect();
    moreIO = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) loadFeed(); }, { root: view, rootMargin: '900px 0px' });
    moreIO.observe(m);
  }
  const nearEnd = () => { const m = $('#feed-more'); return m && m.getBoundingClientRect().top < view.getBoundingClientRect().bottom + 900; };
  async function loadFeed() {
    const F = S.feed; if (F.loading || F.done || F.stale) return;
    F.loading = true; F.err = false; paintMore();
    const cat = F.cat;
    try {
      const r = await G.shopFeed({ cat, cursor: F.cursor });
      if (cat !== S.feed.cat) return;
      const seen = new Set(F.items.map(p => p.key)), add = r.items.filter(p => !seen.has(p.key));
      if (!F.cursor) keepFeed(cat, r);
      F.items.push(...add); F.cursor = r.cursor; F.done = r.done;
      const first = !F.heroKey && F.items.length; if (first) setHero(F);
      const g = S.view === 'home' && $('#feed');
      if (g) { if (first) paintHero(); $$('.pc.skel', g).forEach(x => x.remove()); g.insertAdjacentHTML('beforeend', feedHTML(add)); hydrate(g); if (first) reveal(g, '.pc'); }
    } catch (e) { F.err = true; }
    finally {
      if (cat === S.feed.cat) { F.loading = false; if (S.view === 'home') { if (F.done && !F.items.length) { const g = $('#feed'); if (g) g.innerHTML = ''; } paintMore(); if (!F.done && !F.err && nearEnd()) setTimeout(loadFeed, 0); } }
    }
  }
  function setFeedCat(cat) {
    if (S.feed.cat === cat) return;
    S.feed = { cat, items: [], cursor: 0, done: false, loading: false, err: false };
    for (const b of $$('[data-fcat]')) b.classList.toggle('on', b.dataset.fcat === cat);
    paintHero(); const g = $('#feed'); if (g) g.innerHTML = skelHTML(12);
    if (!fromCache()) loadFeed();
  }

  // ---------- a native store page ----------
  function openNativeStore(domain) {
    const s = storeOf(domain);
    if (!s) { openStore(domain); return; }
    // browsing never opens a store's website: every store gets Drop's own page; only stores that share their products fill it
    push('store'); S.st = { domain, items: [], page: 0, more: !!s.shopify, loading: false, q: '', results: null, failed: false, native: !!s.shopify };
    render(); if (s.shopify) loadStore(); else loadSimilar(S.st);
  }
  // 1.8: a store that does not share its products still gets a full page: its banner and Open button, then stores in
  // the same category that Drop can show, with a few real products from each
  function simStores(s) {
    const sh = S.stores.filter(x => x.shopify && x.domain !== s.domain);
    const same = sh.filter(x => x.cat === s.cat), fav = (x) => (S.favs.includes(x.domain) ? 0 : 1);
    const pick = [...same.sort((a, b) => fav(a) - fav(b)), ...sh.filter(x => x.cat === 'dept' || x.cat === 'indie')].filter((x, i, a) => a.indexOf(x) === i);
    return pick.slice(0, 5);
  }
  async function loadSimilar(T) {
    const s = storeOf(T.domain); if (!s) return;
    const list = simStores(s); T.sim = { stores: list, items: null };
    const rs = await Promise.all(list.slice(0, 4).map(x => G.shopStore(x.domain, 1).catch(() => null)));
    if (S.st !== T) return;
    const cols = rs.map(r => (r && r.items ? r.items.filter(p => p.image).slice(0, 4) : []));
    const items = []; for (let i = 0; i < 4; i++) for (const c of cols) if (c[i]) items.push(c[i]);
    T.sim.items = items;
    const el = S.view === 'store' && $('#st-sim'); if (el) { el.innerHTML = simHTML(T); hydrate(el); reveal(el, '.pc'); }
  }
  function simHTML(T) {
    const M = T.sim; if (!M || !M.stores.length) return '';
    const s = storeOf(T.domain) || { name: T.domain };
    return `<section class="shelf-sec sim"><div class="sec-h"><span class="eye">Shop right here instead</span><h2>Similar stores that Drop can show</h2><span class="sp"></span><button class="ibtn fl sh-arr" data-shelf="-1" aria-label="Back" title="Back">${I.back}</button><button class="ibtn fl sh-arr" data-shelf="1" aria-label="More" title="More">${I.fwd}</button></div>
      <div class="sim-stores">${M.stores.map(x => `<button class="sim-st fl" data-store="${esc(x.domain)}">${logoHTML(x.domain, x.name, 'sm')}<b>${esc(x.name)}</b><span>${esc(catName(x.cat))}</span></button>`).join('')}</div>
      <div class="shelf big">${M.items ? M.items.map(pcHTML).join('') : skelHTML(6)}</div>${M.items && !M.items.length ? `<p class="sim-none">These stores did not answer just now. Open ${esc(s.name)} to shop there.</p>` : ''}</section>`;
  }
  function renderStore() {
    const T = S.st; if (!T) { go('stores'); return; }
    const s = storeOf(T.domain) || { name: T.domain, domain: T.domain, cat: '', countries: [] };
    const fav = S.favs.includes(s.domain);
    const where = s.countries.includes('WW') ? 'Ships worldwide' : s.countries.slice(0, 3).map(c => S.countries[c] || c).join(', ');
    // 1.10.3: everything the store has: pages of products.json load by themselves as you scroll (stStream), and the kinds
    // of product it sells (product_type) filter the grid
    const all = T.results || T.items, kinds = stKinds(T);
    const list = T.kind && !T.results ? all.filter(p => (p.type || '') === T.kind) : all;
    const pics = T.items.filter(p => p.image).slice(0, 3);
    // 1.6: a banner like a fashion house's landing page: the logo large, the name in the display face, and three of its
    // products as a collage; then a toolbar (search the store, how many pieces) above the grid
    setView(`<nav class="crumbs"><button class="backb" data-back>${I.back}Back</button><span>/</span><button class="lnk" data-go="stores">Stores</button><span>/</span><em>${esc(s.name)}</em></nav>
      <section class="st-head${pics.length || !T.native ? ' has-col' : ''}" style="--h:${hue(s.domain)}">
        <div class="st-id">${logoHTML(s.domain, s.name, 'xxl')}
          <div class="st-tx"><div class="eye">${esc(catName(s.cat))}${where ? '<span class="dot"></span>' + esc(where) : ''}</div><h1>${esc(s.name)}</h1><p>${esc(s.domain)}${T.native ? ' · Shop right here in Drop' : ''}</p>
            <div class="acts"><button class="btn${fav ? '' : ' btn-solid'}" data-fav="${esc(s.domain)}" data-follow>${fav ? I.check + 'Following' : I.plus + 'Follow'}</button>${T.native ? `<button class="btn" data-visit="${esc(s.domain)}">${I.ext}${WEB() ? 'Visit site' : 'Visit site in Drop'}</button>` : ''}</div></div></div>
        ${pics.length ? `<div class="st-col n${pics.length}">${pics.map(p => `<button data-pp="${esc(p.key)}" title="${esc(p.title)}"><img src="${esc(SH.img(p.image, 600))}" alt="" decoding="async" data-drop-img></button>`).join('')}</div>` : ''}
        ${!T.native ? `<div class="st-note"><div class="eye">Shop on their site</div><h2>${esc(s.name)} does not share its products</h2><p>Drop can show products right here only for stores that publish them. Open ${esc(s.name)} to shop there${WEB() ? '' : '; Drop still reads prices and orders on its pages'}.</p><button class="btn btn-solid big" data-visit="${esc(s.domain)}">${I.ext}Open ${esc(s.name)}</button></div>` : ''}
      </section>
      <div class="st-bar"><form class="st-search" id="st-search"><label class="filt-w">${I.search}<input id="st-q" class="filt" placeholder="Search ${esc(s.name)}" value="${esc(T.q)}" autocomplete="off" spellcheck="false"></label>${T.results ? '<button type="button" class="btn btn-ghost" data-st-clear>Clear</button>' : ''}</form><span class="sp"></span><span class="st-count">${T.results ? plural(T.results.length, 'result') + (T.searching ? ' so far' : '') : T.items.length ? plural(T.items.length, 'piece') + (T.more ? ' so far' : '') : T.loading ? 'Loading the collection' : T.native ? '' : 'Search opens the store'}</span></div>
      ${kinds.length > 1 && !T.results ? `<div class="chips st-kinds" id="st-kinds">${stKindsHTML(T, kinds)}</div>` : ''}
      ${!T.native ? `<div id="st-sim">${simHTML(T)}</div>` : ''}
      ${T.results && !T.results.length && !T.searching ? emptyHTML({ glyph: I.search, title: 'Nothing by that name', text: `${esc(s.name)} has nothing matching "${esc(T.q)}". Try another word.` }) : ''}
      ${T.failed && !list.length ? emptyHTML({ glyph: I.offline, title: 'This store did not answer', text: 'It may be closed for now or busy. You can still visit its site.', acts: `<button class="btn btn-solid" data-visit="${esc(s.domain)}">${I.ext}Visit site</button>` }) : ''}
      <div class="pgrid2" id="sgrid">${list.map(pcHTML).join('')}${!list.length && (T.loading || T.searching) ? skelHTML(12) : ''}</div>
      <div class="more-w" id="st-more">${!T.results && T.more && T.items.length ? '<button class="btn" data-st-more>Show more</button>' : ''}</div>`, 'store|' + T.domain);
  }
  function stKinds(T) { const c = new Map(); for (const p of T.items) if (p.type) c.set(p.type, (c.get(p.type) || 0) + 1); return [...c.entries()].sort((a, b) => b[1] - a[1]).slice(0, 14); }
  const stKindsHTML = (T, kinds) => `<button class="chip${T.kind ? '' : ' on'}" data-st-kind="">Everything<em>${T.items.length}${T.more ? '+' : ''}</em></button>` + kinds.map(([k, n]) => `<button class="chip${T.kind === k ? ' on' : ''}" data-st-kind="${esc(k)}">${esc(k)}<em>${n}</em></button>`).join('');
  let stIO = null;
  function stStream() {
    if (stIO) { stIO.disconnect(); stIO = null; }
    const m = $('#st-more'), T = S.st; if (!m || !T || !T.more || T.results || !('IntersectionObserver' in window)) return;
    stIO = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting) && S.st === T && !T.loading && T.more) loadStore(); }, { root: view, rootMargin: '1200px 0px' });
    stIO.observe(m);
  }
  async function loadStore() {
    const T = S.st; if (!T || T.loading || !T.more) return;
    T.loading = true; if (!T.items.length) renderStore(); else { const m = $('#st-more'); if (m) m.innerHTML = '<i class="spin"></i>'; }
    try {
      const r = await G.shopStore(T.domain, T.page + 1);
      if (S.st !== T) return;
      T.page++; T.more = r.more; T.failed = r.failed;
      const seen = new Set(T.items.map(p => p.key)), add = r.items.filter(p => !seen.has(p.key));
      T.items.push(...add);
      T.loading = false;
      const g = $('#sgrid');
      if (T.page === 1 || !g || T.kind) renderStore(); else { g.insertAdjacentHTML('beforeend', add.map(pcHTML).join('')); hydrate(g); const m = $('#st-more'); if (m) m.innerHTML = T.more ? '<button class="btn" data-st-more>Show more</button>' : ''; const c = $('.st-count'); if (c) c.textContent = plural(T.items.length, 'piece') + (T.more ? ' so far' : ''); const k = $('#st-kinds'); if (k) k.innerHTML = stKindsHTML(T, stKinds(T)); }
      stStream();
    } catch (e) { T.loading = false; T.failed = true; if (S.view === 'store') renderStore(); }
  }

  // ---------- a native product page ----------
  async function openProduct(key, domain, handle) {
    let p = key && S.pmap.get(key);
    if (!p && domain && handle) p = { key: hostOf(SH.baseOf(domain)) + '/' + handle, domain, handle, host: hostOf(SH.baseOf(domain)), base: SH.baseOf(domain), title: '', store: (storeOf(domain) || {}).name || domain, images: [], variants: [], options: [], partial: true };
    if (!p) return;
    push('product'); S.pp = { p, sel: [], qty: 1, img: 0, loading: true, more: null };
    pickDefault(); render();
    const T = S.pp;
    const [full, more] = await Promise.all([G.shopProduct(p.domain, p.handle).catch(() => null), G.shopStore(p.domain, 1).catch(() => null)]);
    if (S.pp !== T) return;
    T.loading = false;
    if (full) { T.p = full; S.pmap.set(full.key, full); pickDefault(); learn(full, 'view'); noteSeen(full); }
    else if (!p.title) { T.missing = true; }
    T.more = more && more.items ? more.items.filter(x => x.key !== p.key).slice(0, 10) : [];
    if (S.view === 'product') { const y = view.scrollTop; renderProduct(); view.scrollTop = y; }
  }
  function pickDefault() { const T = S.pp, v = firstVariant(T.p); T.sel = v ? [...v.options] : (T.p.options || []).map(o => o.values[0]); }
  function curVariant() {
    const T = S.pp; if (!T) return null; const vs = T.p.variants || [];
    if (!(T.p.options || []).length) return vs[0] || null;
    return vs.find(v => v.options.every((o, i) => o === T.sel[i])) || null;
  }
  function valueOk(i, val) { const T = S.pp; return (T.p.variants || []).some(v => v.available && v.options[i] === val && v.options.every((o, j) => j === i || j > i || o === T.sel[j])); }
  function ppInfoHTML() {
    const T = S.pp, p = T.p, v = curVariant(), s = storeOf(p.domain) || { name: p.store };
    const price = v && v.price != null ? v.price : p.price, cmp = v ? v.compare : p.compare, avail = v ? v.available : p.available;
    const off = cmp && price ? Math.round((1 - price / cmp) * 100) : 0, on = S.savedKeys.has(p.key);
    const canBuy = !!(v && avail);
    return `<div class="pp-top"><button class="pp-store" data-sopen="${esc(p.domain)}">${logoHTML(p.host, s.name, 'round')}${esc(s.name || p.store)}<em>View store</em></button><button class="ibtn saveb sm${on ? ' on' : ''}" data-psave="${esc(p.key)}" title="${on ? 'Saved' : 'Save'}">${I.heart}</button></div>
      <h1>${esc(p.title || 'Loading')}</h1><div class="pp-sub">${[p.vendor && p.vendor !== s.name ? esc(p.vendor) : '', esc(p.type)].filter(Boolean).join(' · ')}</div>
      <div class="pp-price">${price != null ? `<b${cmp ? ' class="sale"' : ''}>${money(price, p.currency)}</b>` : ''}${cmp ? `<s>${money(cmp, p.currency)}</s><span class="pill off">${off}% off</span>` : ''}</div>
      ${ppCurHTML(price, p.currency, s.name || p.store)}
      ${T.loading ? '<span class="pill">Checking stock</span>' : `<span class="pill ${avail ? 'ok' : 'bad'}">${avail ? 'In stock' : v || !(p.options || []).length ? 'Sold out' : 'Not available in this combination'}</span>`}
      ${(p.options || []).map((o, i) => `<div class="opt"><div class="opt-n">${esc(o.name)}: <b>${esc(T.sel[i] || '')}</b></div><div class="opt-v">${o.values.map(val => `<button class="ov${T.sel[i] === val ? ' on' : ''}${valueOk(i, val) ? '' : ' na'}" data-ov="${i}" data-val="${esc(val)}">${esc(val)}</button>`).join('')}</div></div>`).join('')}
      <div class="pp-acts"><span class="qty"><button data-qty="-1" title="One less">${I.minus}</button><b>${T.qty}</b><button data-qty="1" title="One more">${I.plus}</button></span>
        <button class="btn btn-solid big buy" data-buy ${canBuy || T.loading ? '' : 'disabled'}>${I.bag}${canBuy || T.loading ? 'Buy at ' + esc(s.name || p.store) : 'Sold out'}</button>
        <button class="btn big saveb${on ? ' on' : ''}" data-psave="${esc(p.key)}">${I.heart}<span>${on ? 'Saved' : 'Save'}</span></button></div>
      ${pd(price, p.currency).converted ? `<div class="pp-fine strong">${esc(s.name || p.store)} charges in ${esc(CU.nameOf(p.currency || 'USD'))}: you pay ${esc(CU.format(price * T.qty, p.currency || 'USD'))} at checkout. The ${esc(CU.nameOf(wantCur()))} price is an estimate at today's rate.</div>` : ''}
      <div class="pp-fine">${WEB() ? `Buy opens ${esc(s.name || p.store)} in a new tab with this in your cart. You check out and pay on their site.` : `Buy opens ${esc(s.name || p.store)}'s checkout here in Drop with this in your cart. You pay the store directly, and the order lands in Orders.`}</div>
      <div class="pp-promise"><span>${I.shield}You pay the store directly</span><span>${I.bell}Save it and Drop watches the price</span><span>${I.truck}The order lands in Orders</span></div>`;
  }
  function ppCurHTML(price, cur, store) {
    if (price == null) return '';
    const d = pd(price, cur);
    return `<div class="pp-cur">${d.converted ? `<span>Converted from <b>${esc(d.original)}</b>, the price ${esc(store)} charges</span>` : cur === 'XXX' ? `<span>The price ${esc(store)} shows, in its own currency. Drop could not confirm which one, so it does not convert it</span>` : `<span>Shown in ${esc(CU.nameOf(cur || 'USD'))}, the store's currency</span>`}<button class="lnk" data-curpick>${esc(wantCur() || 'Store currency')}<svg viewBox="0 0 24 24"><path d="M7 10l5 5 5-5"/></svg></button></div>`;
  }
  // the currency picker: searchable, from Settings and from the product page price
  async function currencyPicker() {
    const cur = (S.settings && S.settings.currency) || 'auto', auto = CU.defaultCurrency(S.info.locale || navigator.language);
    // 1.6.1: every ISO currency, named in this computer's language; search matches the code, the name or the symbol
    const loc = S.info.locale || navigator.language;
    const opts = [{ code: 'auto', name: `Match this ${WEB() ? 'device' : 'computer'}`, symbol: '', tag: auto }, { code: 'store', name: "Store's own currency", symbol: '', tag: 'As listed' },
      ...CU.pickerList(loc, auto).map(o => ({ ...o, tag: o.symbol && o.symbol !== o.code ? o.symbol + '  ' + o.code : o.code }))];
    const list = (q) => opts.filter(o => !q || (o.tag && o.tag.toLowerCase().includes(q.toLowerCase())) || CU.matches(o, q)).map(o => `<button class="cur-o${o.code === cur ? ' on' : ''}" data-dlg-cur="${o.code}"><span>${esc(o.name)}</span><em>${esc(o.tag)}</em></button>`).join('') || '<div class="cur-none">No currency by that name, code or symbol</div>';
    const d = $('#dlg');
    const pick = dialog({ icon: I.globe, title: 'Currency', lead: 'Every price in Drop is shown in this currency, converted at today\'s rate. Stores still charge in their own currency.', body: `<label class="field dlg-in"><input id="cur-q" placeholder="Search ${CU.CODES.length} currencies by name, code or symbol" autocomplete="off" spellcheck="false"></label><div class="cur-list" id="cur-list">${list('')}</div>`, buttons: [{ label: 'Done', cls: 'btn-ghost', value: null }], wide: false });
    const q = $('#cur-q'); setTimeout(() => q && q.focus(), 50);
    q.addEventListener('input', () => { $('#cur-list').innerHTML = list(q.value.trim()); });
    const onClick = (e) => { const b = e.target.closest('[data-dlg-cur]'); if (!b) return; e.stopPropagation(); d.removeEventListener('click', onClick, true); if (dlgDone) dlgDone(b.dataset.dlgCur); };
    d.addEventListener('click', onClick, true);
    const v = await pick; d.removeEventListener('click', onClick, true);
    if (!v) return;
    S.settings = await G.setting('currency', v);
    render(); toast(v === 'store' ? "Prices show in each store's own currency" : `Prices show in ${CU.nameOf(wantCur())}`);
  }
  function renderProduct() {
    const T = S.pp; if (!T) { go('home'); return; }
    const p = T.p;
    if (T.missing) { setView(`<button class="backb" data-back>${I.back}Back</button>` + emptyHTML({ glyph: I.offline, title: 'This product is not available', text: 'The store may have taken it down, or did not answer just now.', acts: `<button class="btn" data-visit="${esc(p.domain)}">Visit the store</button>` }), 'product-missing'); return; }
    const v = curVariant(), imgs = [...new Set([...(v && v.image ? [v.image] : []), ...(p.images || [])])].slice(0, 12);
    // 1.6: thumbnails in a column beside a large picture, the buy panel as a sticky card on the right, the story and
    // more from the store below
    const sName = (storeOf(p.domain) || {}).name || p.store;
    setView(`<nav class="crumbs"><button class="backb" data-back>${I.back}Back</button><span>/</span><button class="lnk" data-sopen="${esc(p.domain)}">${esc(sName)}</button><span>/</span><em>${esc(p.title || 'Product')}</em></nav>
      <div class="pp"><div class="pp-gal${imgs.length > 1 ? ' multi' : ''}">${imgs.length > 1 ? `<div class="pp-thumbs" id="pp-thumbs">${imgs.map((u, i) => `<button data-thumb="${i}"${i ? '' : ' class="on"'}><img src="${esc(SH.img(u, 160))}" alt="" loading="lazy" decoding="async" data-drop-img></button>`).join('')}</div>` : ''}
        <div class="pp-gwrap"><div class="pp-track" id="pp-track">${imgs.length ? imgs.map((u, i) => `<div class="slide"><img src="${esc(SH.img(u, 1000))}" alt="" ${i ? 'loading="lazy"' : ''} decoding="async" data-drop-img></div>`).join('') : `<div class="slide">${I.bag}</div>`}</div>
        ${imgs.length > 1 ? `<button class="pp-nav l" data-gal="-1" title="Previous picture">${I.back}</button><button class="pp-nav r" data-gal="1" title="Next picture">${I.fwd}</button><div class="pp-dots" id="pp-dots">${imgs.map((_, i) => `<i${i ? '' : ' class="on"'}></i>`).join('')}</div>` : ''}<button class="ibtn pp-full" data-imm-open title="Full window (pictures fill the screen)" aria-label="Full window">${I.expand}</button><span class="pp-count">${imgs.length > 1 ? `${imgs.length} pictures` : ''}</span></div></div>
        <div class="pp-info" id="pp-info">${ppInfoHTML()}</div></div>
      ${p.desc ? `<section class="pp-story"><div class="eye">The piece</div><h2>About this item</h2><div class="pp-desc">${esc(p.desc)}</div></section>` : ''}
      ${T.more && T.more.length ? `<section class="shelf-sec"><div class="sec-h"><span class="eye">From the same store</span><h2>More from ${esc(p.store)}</h2><span class="sp"></span><button class="lnk" data-sopen="${esc(p.domain)}">View store</button></div><div class="shelf">${T.more.map(pcHTML).join('')}</div></section>` : ''}`, 'product|' + p.key);
    const tr = $('#pp-track');
    if (tr) tr.addEventListener('click', (e) => { if (e.target.closest('.slide img')) immOpen(T.img || 0); }); // 1.9: the picture opens full window
    if (tr) { let q = false; tr.addEventListener('scroll', () => { if (q) return; q = true; requestAnimationFrame(() => { q = false; const i = Math.round(tr.scrollLeft / Math.max(1, tr.clientWidth)); if (i !== T.img) { T.img = i; $$('#pp-dots i').forEach((d, k) => d.classList.toggle('on', k === i)); $$('#pp-thumbs button').forEach((d, k) => d.classList.toggle('on', k === i)); } }); }, { passive: true }); }
  }
  const paintInfo = () => { const el = $('#pp-info'); if (el) { el.innerHTML = ppInfoHTML(); hydrate(el); } };
  function galTo(i) { const tr = $('#pp-track'); if (!tr) return; const n = tr.children.length; i = (i + n) % n; tr.scrollTo({ left: i * tr.clientWidth, behavior: 'auto' }); }
  async function buy() {
    const T = S.pp; if (!T) return; const p = T.p, v = curVariant();
    try {
      if (v && v.id) {
        learn(p, 'buy'); const b = $('[data-buy]'); if (b) { b.disabled = true; b.classList.add('buying'); }
        try { await G.shopBuy(p.base, v.id, T.qty); } finally { if (b && b.isConnected) { b.disabled = false; b.classList.remove('buying'); } }
        // 1.9: a calm confirmation before checkout: the button settles into a check that draws itself, and a soft chime
        if (b && b.isConnected) { b.classList.add('bought'); b.innerHTML = `${CHECK}<span>In your cart at ${esc(p.store)}</span>`; }
        cue('success'); toast(`Checkout at ${p.store}`, 'ok');
        if (!WEB()) { if (still() || S.info.selftest) go('shop'); else setTimeout(() => { if (S.view === 'product' && S.pp === T) go('shop'); }, 720); }
      }
      else await openURL(p.url);
    } catch (e) { toast(errText(e), 'bad'); }
  }

  // ---------- product cards for Saved ----------
  function spark(hist, w = 132, h = 34) {
    const pts = (hist || []).filter(x => typeof x.p === 'number');
    if (pts.length < 2) return `<svg class="spark flat" viewBox="0 0 ${w} ${h}"><path d="M3 ${h / 2}H${w - 3}"/></svg>`;
    const t0 = pts[0].t, t1 = pts[pts.length - 1].t, lo = Math.min(...pts.map(x => x.p)), hi = Math.max(...pts.map(x => x.p));
    const xy = pts.map(x => [3 + (w - 6) * ((x.t - t0) / Math.max(1, t1 - t0)), hi === lo ? h / 2 : 4 + (h - 8) * (1 - (x.p - lo) / (hi - lo))]);
    const d = xy.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join('');
    const last = xy[xy.length - 1];
    return `<svg class="spark ${pts[pts.length - 1].p < pts[0].p ? 'down' : pts[pts.length - 1].p > pts[0].p ? 'up' : 'flat'}" viewBox="0 0 ${w} ${h}"><path class="area" d="${d}L${last[0].toFixed(1)} ${h}L3 ${h}Z"/><path d="${d}"/><circle cx="${last[0].toFixed(1)}" cy="${last[1].toFixed(1)}" r="3"/></svg>`;
  }
  function trend(it) {
    const ref = it.first != null ? it.first : (it.history && it.history[0] && it.history[0].p);
    if (it.price == null || ref == null || it.price === ref) return null;
    const pct = Math.round(Math.abs(it.price - ref) / ref * 100);
    return pct ? { down: it.price < ref, pct, ref } : null;
  }
  const AVAIL = { in: ['In stock', 'ok'], out: ['Sold out', 'bad'], pre: ['Pre-order', 'warn'] };
  function productImg(src, name, host, storeName) {
    host = String(host || '').replace(/^www\./, '');
    return `<div class="p-img">${src ? `<img alt="" data-pimg="${esc(src)}" data-drop-img>` : ''}<span class="p-ph">${host ? logoHTML(host, storeName || host, 'pl') : I.bag}</span></div>`;
  }
  function pictureFor(name) {
    const n = String(name || '').toLowerCase().trim(); if (!n) return '';
    const hit = [...S.saved, ...S.recent].find(x => x.image && x.name && (x.name.toLowerCase() === n || x.name.toLowerCase().startsWith(n) || n.startsWith(x.name.toLowerCase())));
    return hit ? hit.image : '';
  }
  function pcardHTML(it) {
    const tr = trend(it), av = AVAIL[it.availability];
    const cols = [...new Set([...(S.settings.collections || []), ...S.saved.map(s => s.collection).filter(Boolean)])];
    return `<div class="pcard${tr && tr.down ? ' dropped' : ''}" data-sid="${esc(it.id)}">
      <div class="p-img go" data-sopen-saved="${esc(it.id)}">${it.image ? `<img alt="" data-pimg="${esc(it.image)}" data-drop-img>` : ''}<span class="p-ph">${logoHTML(it.host || hostOf(it.url), it.store, 'pl')}</span>${it.price != null ? `<span class="pc-pill${tr && tr.down ? ' sale' : ''}">${money(it.price, it.currency)}</span>` : ''}</div>
      ${tr && tr.down ? `<span class="p-badge">${I.down}${tr.pct}% off</span>` : ''}${it.availability === 'out' ? '<span class="p-badge out">Sold out</span>' : ''}
      <button class="ibtn p-bell bell${it.notify === false ? '' : ' on'}" data-notify="${esc(it.id)}" title="${it.notify === false ? 'Price alerts off' : 'Price alerts on'}">${I.bell}</button>
      <div class="p-body">
        <div class="p-store">${logoHTML(it.host || hostOf(it.url), it.store, 'sm')}<span>${esc(it.store || hostOf(it.url))}</span>${it.collection ? `<em>${esc(it.collection)}</em>` : ''}</div>
        <div class="p-name" title="${esc(it.name)}">${esc(it.name)}</div>
        <div class="p-ledger"><div class="p-price"><b>${it.price != null ? money(it.price, it.currency) : 'No price yet'}</b>${tr && tr.down ? `<s>${money(tr.ref, it.currency)}</s>` : ''}</div>${spark(it.history, 120, 30)}</div>
        <div class="p-lh"><span>Low <b>${money(it.low, it.currency) || '-'}</b></span><span>High <b>${money(it.high, it.currency) || '-'}</b></span>${av ? `<span class="pill ${av[1]}">${av[0]}</span>` : ''}</div>
        <div class="p-acts"><button class="btn btn-solid small" data-sopen-saved="${esc(it.id)}">${I.bag}${it.shopify ? 'View' : 'Shop'}</button><button class="ibtn" data-check="${esc(it.id)}" title="Check the price now">${I.reload}</button>
          <label class="ibtn sel" title="Collection">${I.folder}<select data-col="${esc(it.id)}"><option value="">No collection</option>${cols.map(c => `<option${c === it.collection ? ' selected' : ''}>${esc(c)}</option>`).join('')}<option value="__new">New collection...</option></select></label>
          <span class="sp"></span><button class="ibtn" data-unsave="${esc(it.id)}" title="Remove">${I.trash}</button></div>
        <div class="p-meta">${it.checked ? 'Checked ' + ago(it.checked) : ''}${it.lastError ? ' · could not read the store last time' : ''}</div>
      </div></div>`;
  }
  function openSaved(id) {
    const it = S.saved.find(s => s.id === id); if (!it) return;
    if (it.shopify && it.shopify.handle) { openProduct('', domainOfBase(it.shopify.base), it.shopify.handle); return; }
    openURL(it.url);
  }
  function miniHTML(r) {
    const saved = S.saved.some(s => s.url === r.url);
    return `<div class="mini" data-open-url="${esc(r.url)}">${productImg(r.image, r.name, r.host || hostOf(r.url), r.store)}<div class="m-tx"><div class="m-store">${esc(r.store || hostOf(r.url))}</div><div class="m-name">${esc(r.name)}</div><div class="m-price">${money(r.price, r.currency)}</div></div>${saved ? `<span class="m-saved">${I.check}</span>` : `<button class="ibtn m-save" data-save-recent="${esc(r.url)}" title="Save and watch the price">${heart(false)}</button>`}</div>`;
  }

  // ---------- orders: cards and the timeline ----------
  const STEPS = ['Ordered', 'Shipped', 'Out for delivery', 'Delivered'];
  const STEP_IC = [I.bag, I.box, I.truck, I.check];
  function etaLine(o) {
    if (o.status === 'delivered') return ['Delivered', o.delivered ? day(o.delivered) : 'Delivered'];
    if (o.status === 'out') return ['Arriving', 'Today'];
    if (o.eta) return ['Arriving', o.eta];
    if (o.status === 'transit') return ['On the way', 'No date yet'];
    return ['Ordered', o.number ? 'Waiting for the first scan' : 'Waiting for a tracking number'];
  }
  function timelineHTML(o) {
    const step = o.step != null ? o.step : 0;
    return `<div class="tl" data-step="${step}" data-tk="${esc(o.id + ':' + step)}"><div class="tl-rail"><i class="tl-fill"></i></div><span class="tl-run"><i class="tl-van">${step >= 3 ? I.check : I.truck}</i></span>${STEPS.map((s, i) => `<div class="tl-st${i < step ? ' done' : i === step ? ' now' : ''}" style="--k:${i}"><span class="tl-dot">${STEP_IC[i]}</span><span class="tl-l">${s}</span></div>`).join('')}</div>`;
  }
  // 1.9: the first time an order (at this step) is seen, its journey plays: the line draws, each stop lights in turn and
  // the parcel rides to where it is now. Seen again (a re-render, a refresh), it is simply there.
  const TL_SEEN = new Set();
  function drawTimelines(root) {
    for (const tl of $$('.tl:not([data-drawn])', root)) {
      tl.dataset.drawn = '1';
      const fill = $('.tl-fill', tl), run = $('.tl-run', tl), target = +tl.dataset.step / 3, tk = tl.dataset.tk || '';
      const set = () => { fill.style.transform = `scaleX(${target})`; if (run) run.style.transform = `translateX(${(target * 100).toFixed(2)}%)`; };
      if (still() || TL_SEEN.has(tk)) { tl.classList.add('now-on'); set(); continue; }
      TL_SEEN.add(tk); tl.classList.add('pre');
      requestAnimationFrame(() => requestAnimationFrame(() => { tl.classList.remove('pre'); tl.classList.add('play'); set(); }));
    }
  }
  function ocardHTML(o, compact = false) {
    const [k, v] = etaLine(o);
    const pill = o.status === 'delivered' ? 'ok' : o.status === 'out' ? 'hot' : o.status === 'transit' ? 'go' : '';
    const host = o.host || hostOf(o.url);
    const pic = o.items && o.items[0] ? (o.items[0].image || pictureFor(o.items[0].name)) : '';
    // 1.6: a ticket. The stub on the left holds the date in the display face; the body holds the order and its timeline
    return `<div class="ocard st-${o.status}${compact ? ' compact' : ''}${o.archived ? ' arch' : ''}" data-oid="${esc(o.id)}">
      <div class="o-stub"><small>${esc(k)}</small><b${v.length > 14 ? ' class="long"' : ''}>${esc(v)}</b><span class="pill st ${pill}">${esc(o.statusText || STEPS[o.step || 0])}</span></div>
      <div class="o-main"><div class="o-head">${pic ? productImg(pic, o.name, host, o.shop) : host ? logoHTML(host, o.shop, 'lg') : `<span class="logo-t glyph lg">${I.box}</span>`}
        <div class="o-tt"><div class="o-shop">${host ? logoHTML(host, o.shop, 'xs') : ''}<span>${esc(o.shop || 'Parcel')}</span></div><div class="o-name">${esc(o.name)}</div><div class="o-sub">${o.carrierName ? esc(o.carrierName) : 'Carrier not known yet'}${o.orderNo ? ` · Order ${esc(o.orderNo)}` : ''}</div></div>
        ${o.number ? `<button class="num" data-copy="${esc(o.number)}" title="Copy the tracking number">${esc(o.number)}${I.copy}</button>` : ''}</div>
      ${timelineHTML(o)}
      ${compact ? '' : `<div class="o-acts">${o.open ? `<button class="btn btn-solid small" data-oopen="${esc(o.id)}">${I.ext}${o.number ? 'Open on carrier site' : 'Open order page'}</button>` : ''}
        ${WEB() ? '' : `<button class="btn small" data-orefresh="${esc(o.id)}">${I.reload}Refresh</button>`}<button class="btn small btn-ghost" data-odetail="${esc(o.id)}">Details</button><span class="sp"></span><span class="o-meta">${o.checked ? 'Checked ' + ago(o.checked) : 'Added ' + ago(o.added)}</span>
        <button class="ibtn" data-oarch="${esc(o.id)}" title="${o.archived ? 'Move back to active' : 'Archive'}">${I.archive}</button></div>`}</div>
    </div>`;
  }

  // ---------- Stores (the directory) ----------
  const catName = (id) => (S.cats.find(c => c[0] === id) || [, id || 'Store'])[1];
  function stileHTML(s) {
    const fav = S.favs.includes(s.domain);
    return `<div class="stile" data-store="${esc(s.domain)}">${logoHTML(s.domain, s.name, 'lg')}
      <div class="s-tx"><b>${esc(s.name)}</b><span>${esc(catName(s.cat))}</span>${s.shopify ? '<em class="tagn">Shop in Drop</em>' : ''}</div>
      <button class="ibtn fav${fav ? ' on' : ''}" data-fav="${esc(s.domain)}" title="${fav ? 'Unfollow' : 'Follow this store'}">${heart(fav)}</button></div>`;
  }
  function storeList() {
    const t = S.storeQ.toLowerCase().replace(/[^a-z0-9 .]/g, '').trim();
    let list = S.stores;
    if (S.storeCat === 'fav') list = list.filter(s => S.favs.includes(s.domain)); else if (S.storeCat === 'native') list = list.filter(s => s.shopify); else if (S.storeCat) list = list.filter(s => s.cat === S.storeCat);
    if (S.storeCountry) list = list.filter(s => s.countries.includes(S.storeCountry) || s.countries.includes('WW'));
    if (!t) return list;
    const hits = [[], [], [], []];
    for (const s of list) {
      const n = s._n || (s._n = s.name.toLowerCase().replace(/[^a-z0-9 .]/g, '')), d = s.domain;
      if (n === t || d.split('.')[0] === t) hits[0].push(s);
      else if (n.startsWith(t) || d.startsWith(t)) hits[1].push(s);
      else if (n.includes(' ' + t)) hits[2].push(s);
      else if (n.includes(t) || d.includes(t)) hits[3].push(s);
    }
    return hits.flat();
  }
  const STORE_PAGE = 120;
  function renderStores() {
    const list = storeList();
    const cc = Object.entries(S.countries).filter(([k]) => k !== 'WW').sort((a, b) => a[1].localeCompare(b[1]));
    const nSh = S.stores.filter(s => s.shopify).length;
    if (!S.catCount || S.catCount.n !== S.stores.length) { const c = { n: S.stores.length }; for (const s of S.stores) c[s.cat] = (c[s.cat] || 0) + 1; S.catCount = c; }
    // 1.6: an index with a sticky filter column on the left, like a magazine's store guide
    const catB = (id, n, count) => `<button class="chip${S.storeCat === id ? ' on' : ''}" data-cat="${id}"><span>${esc(n)}</span><em>${count != null ? count.toLocaleString() : ''}</em></button>`;
    const side = `<aside class="dir-side"><div class="eye">The directory</div><h1>Stores</h1><p>${S.stores.length.toLocaleString()} stores from every continent. ${nSh.toLocaleString()} open right here in Drop; the rest open ${WEB() ? 'on their own site' : 'in the built-in browser'}.</p>
      <label class="filt-w">${I.search}<input id="store-q" class="filt" placeholder="Find a store" value="${esc(S.storeQ)}" autocomplete="off" spellcheck="false"></label>
      <label class="selw">${I.pin}<select id="store-cc"><option value="">Every country</option>${cc.map(([k, v]) => `<option value="${k}"${k === S.storeCountry ? ' selected' : ''}>${esc(v)}</option>`).join('')}</select></label>
      <div class="dir-cats chips">${catB('', 'All stores', S.stores.length)}${catB('native', 'Shop in Drop', nSh)}${catB('fav', 'Following', S.favs.length)}<i class="dir-rule"></i>${S.cats.map(([id, n]) => catB(id, n, S.catCount[id] || 0)).join('')}</div>
      ${WEB() ? '' : `<form class="anystore" id="anystore"><div class="as-tx"><b>Any other store</b><span>Type its address to open it in the browser.</span></div><div class="as-row"><input id="anystore-in" placeholder="store.com" autocomplete="off" spellcheck="false"><button class="btn btn-solid small">Open</button></div></form>`}</aside>`;
    const title = S.storeCat === 'fav' ? 'Following' : S.storeCat === 'native' ? 'Shop in Drop' : S.storeCat ? esc(catName(S.storeCat)) : 'All stores';
    const feat = !S.storeQ && !S.storeCat && !S.storeCountry ? S.stores.filter(s => s.shopify).slice(0, 4) : [];
    const featHTML = feat.length ? `<section class="dir-feat"><div class="sec-h"><span class="eye">Shop in Drop</span><h2>The house favourites</h2></div><div class="feat-row">${feat.map((s, i) => `<button class="feat" data-store="${esc(s.domain)}" style="--h:${hue(s.domain)}"><span class="feat-no">0${i + 1}</span>${logoHTML(s.domain, s.name, 'xl')}<b>${esc(s.name)}</b><span>${esc(catName(s.cat))}</span></button>`).join('')}</div></section>` : '';
    const body = list.length ? `<div class="sec-h"><span class="eye">${S.storeCountry ? 'Shipping to ' + esc(S.countries[S.storeCountry]) : 'The full directory'}</span><h2>${title}</h2><span class="sp"></span><span class="sub">${list.length.toLocaleString()} stores</span></div><div class="sgrid">${list.slice(0, S.storeShown).map(stileHTML).join('')}</div>${list.length > S.storeShown ? `<div class="more-w"><button class="btn" data-more-stores="1">Show more stores<span class="sub">${(list.length - S.storeShown).toLocaleString()} more</span></button></div>` : ''}`
      : emptyHTML({ glyph: I.stores, title: S.storeCat === 'fav' && !S.storeQ ? 'No stores followed yet' : 'No store by that name', text: S.storeCat === 'fav' && !S.storeQ ? 'Tap the heart on any store to follow it. Its products come first in Discover.' : WEB() ? 'Try another name.' : 'Type its address in Any other store and shop there all the same.' });
    setView(`<div class="dir">${side}<div class="dir-main">${featHTML}${body}</div></div>`, 'stores');
  }

  // ---------- the built-in browser (stores without a native page) ----------
  const activeTab = () => S.tabs.tabs.find(t => t.id === S.tabs.active);
  function renderShop() {
    setView(switchBar() + `<div class="browser"><div class="tabstrip" id="tabstrip"></div><div class="bbar" id="bbar"></div><div class="bview" id="bview"></div></div>`, 'shop');
    paintBrowser(true);
  }
  function tabHTML(t) {
    const host = hostOf(t.url);
    return `<div class="tab${t.id === S.tabs.active ? ' on' : ''}${S.tabs.split && t.id === S.tabs.pair ? ' pair' : ''}" data-tab="${t.id}" title="${esc(t.title)}"><span class="t-ic">${t.loading ? '<i class="spin"></i>' : t.fav ? `<img src="${esc(t.fav)}" alt="" data-drop-img>` : logoHTML(host, t.store || host, 'xs')}</span><span class="t-t">${esc(t.title)}</span>${t.product ? `<i class="t-dot" title="Product found"></i>` : ''}<button class="t-x" data-tclose="${t.id}" title="Close tab">${I.x}</button></div>`;
  }
  function paintBrowser(full = false) {
    if (S.view !== 'shop') return;
    const strip = $('#tabstrip'), bar = $('#bbar'), bv = $('#bview');
    if (!strip) return;
    strip.innerHTML = S.tabs.tabs.map(tabHTML).join('') + `<button class="ibtn newtab" data-newtab title="New tab">${I.plus}</button>`;
    hydrate(strip);
    const t = activeTab();
    const addr = $('#addr');
    const keepAddr = addr && document.activeElement === addr ? addr.value : null;
    const chips = [];
    if (t && t.product) chips.push(t.saved ? `<button class="pchip saved" data-go="saved">${I.check}Saved${t.product.price != null ? ' · ' + money(t.product.price, t.product.currency) : ''}</button>` : `<button class="pchip save" data-save-tab="${t.id}">${heart(false)}<span>Save${t.product.price != null ? ' · <b>' + money(t.product.price, t.product.currency) + '</b>' : ''}</span></button>`);
    if (t && t.tracking && t.tracking.length) chips.push(`<button class="pchip track" data-track-tab="${t.id}">${I.truck}Track ${t.tracking.length > 1 ? plural(t.tracking.length, 'parcel') : 'parcel'}</button>`);
    if (t && t.order) chips.push(`<button class="pchip order" data-go="orders">${I.box}Order${t.order.orderNo ? ' ' + esc(t.order.orderNo) : ''} saved</button>`);
    if (full || !bar.children.length) {
      bar.innerHTML = `<button class="ibtn" data-nav="back" title="Back">${I.back}</button><button class="ibtn" data-nav="fwd" title="Forward">${I.fwd}</button><button class="ibtn" data-nav="reload" title="Reload">${I.reload}</button>
        <span class="bsite" id="bsite" title="This is the store's own website, open inside Drop">${I.globe}Store website</span>
        <form class="addr" id="addr-f"><span class="lock">${I.shield}</span><input id="addr" placeholder="Search products or type a store address" autocomplete="off" spellcheck="false"></form>
        <div class="pchips" id="pchips"></div><button class="ibtn" data-split title="Side by side">${I.split}</button><button class="ibtn" data-nav="external" title="Open in your browser">${I.ext}</button>`;
    }
    $('#pchips').innerHTML = chips.join('');
    const bs = $('#bsite'); if (bs) bs.lastChild.textContent = t && t.store ? (/\/(cart|checkouts?)(\/|$)/.test(t.url) ? 'Checkout at ' + t.store : t.store + ' website') : 'Store website';
    const a = $('#addr');
    if (keepAddr == null) a.value = t ? t.url : '';
    for (const [k, on] of [['back', t && t.back], ['fwd', t && t.fwd], ['reload', !!t], ['external', !!t]]) { const b = $(`[data-nav="${k}"]`, bar); if (b) b.disabled = !on; }
    const sb = $('[data-split]', bar); if (sb) { sb.classList.toggle('on', S.tabs.split); sb.disabled = S.tabs.tabs.length < 2; }
    if (!t) {
      if (!bv.querySelector('.bempty')) {
        const quick = ['amazon.com', 'etsy.com', 'ebay.com', 'target.com', 'zara.com', 'ikea.com', 'nike.com', 'sephora.com'];
        const list = [...S.favs.filter(d => !(storeOf(d) || {}).shopify), ...quick.filter(d => !S.favs.includes(d))].slice(0, 8).map(storeOf).filter(Boolean);
        bv.innerHTML = `<div class="bempty"><div class="e-orb">${I.globe}</div><div class="e-title">The browser</div><div class="e-tx">For stores that do not open natively in Drop: their own site, with your sign-ins and carts kept. Drop still reads prices and orders here.</div><div class="qstores">${list.map(s => `<button class="qs" data-store="${esc(s.domain)}">${logoHTML(s.domain, s.name)}<span>${esc(s.name)}</span></button>`).join('')}</div></div>`;
      }
    } else if (bv.querySelector('.bempty')) bv.innerHTML = '<div class="bload"><i class="spin"></i></div>';
    syncBrowser();
  }
  let lastRect = '';
  function syncBrowser() {
    const bv = $('#bview');
    const covered = !$('#dlg').hidden || !$('#intro').hidden || !$('#sheet').hidden || !$('#cmd').hidden;
    let r = null;
    if (S.view === 'shop' && bv && !covered && activeTab()) { const b = bv.getBoundingClientRect(); r = { x: b.left, y: b.top, width: b.width, height: b.height }; }
    const k = JSON.stringify(r);
    if (k !== lastRect) { lastRect = k; G.browserRect(r).catch(() => {}); }
  }
  new ResizeObserver(() => syncBrowser()).observe(document.body);
  async function openURL(u, { background = false } = {}) {
    try { await G.openTab(u, { active: !background }); if (WEB()) return; if (!background) go('shop'); else toast('Opened in a new tab', 'info'); } catch (e) { toast(errText(e), 'bad'); }
  }
  function openStore(domain) {
    const s = storeOf(domain); const host = String(domain).split('/')[0], p = host.split('.');
    openURL('https://' + (p.length === 2 ? 'www.' : '') + domain + (s && s.domain.includes('/') ? '' : '/'));
  }

  // ---------- Search everywhere: native products first, then the web and the stores' own search pages ----------
  function defaultSearchStores() {
    const st = S.settings.searchStores && S.settings.searchStores.length ? S.settings.searchStores : ['amazon.com', 'ebay.com', 'walmart.com', 'target.com', 'etsy.com', 'bestbuy.com'];
    return st.filter(d => S.stores.some(s => s.domain === d));
  }
  // 1.7.1 (the owner: "make drops searches actually look"): the results stream in as each store answers, ranked by how
  // well they match. An editorial header with a live count, filter chips (category, store, price, on sale, in stock),
  // sorting, and parcels that match. 1.9.2 (the owner: "just a normal search bar, every product with the name of that
  // will show up"): products only, no store cards and no store search pages; main (or the web shim) picks up to 150
  // relevant stores and asks them in waves (src/search.js), the live line says how many are being asked, products with
  // every word come first and close matches after, and suggestions come only from real product titles that came back.
  const SR = window.DropSearch;
  // 1.10.3 (the owner: "when you search stores like this, add the store and more stuff like prodirect"): every store in
  // the directory is found by its name (src/search.js storeIndex/matchStores); the index is made on first use and topped
  // up as the rest of the directory arrives, the person's country first among one brand's regional stores
  let storeIx = null;
  const myCountry = () => (String((S.info && S.info.locale) || navigator.language || '').split(/[-_]/)[1] || '').toUpperCase();
  const storeHits = (q) => { if (!SR.storeIndex) return []; if (!storeIx) storeIx = SR.storeIndex(); return SR.matchStores(storeIx.add(S.stores), q, { country: myCountry(), n: 4 }).filter(m => m.score >= 40); };
  let srSeq = 0, srPaintT = 0;
  const srValue = (p) => { if (!(p.price > 0)) return null; const w = wantCur(), c = p.currency || 'USD'; if (!w || w === c || !S.rates) return p.price; const v = CU.convert(p.price, c, w, S.rates); return v == null ? p.price : v; };
  function startSearch(q) {
    const R = S.srch = { q, id: 's' + (++srSeq), raw: [], ranked: [], rankedN: -1, answered: 0, asking: 0, total: 0, done: false, f: {}, sort: 'rel', shown: 48, stores: new Set(), hits: storeHits(q), best: null };
    G.shopSearchAll(q, R.id).then(r => { if (S.srch !== R) return; R.total = r && r.total || 0; if (!R.total) R.done = true; paintSearch(); }).catch(() => { R.done = true; paintSearch(); });
    return R;
  }
  if (G.onSearch) G.onSearch((d) => {
    const R = S.srch; if (!R || !d || d.id !== R.id) return;
    if (d.items && d.items.length) { R.raw.push(...d.items); R.stores.add(d.domain); }
    R.answered = d.answered; R.total = d.total; R.asking = d.asking || 0; if (d.done) R.done = true;
    if (d.items && d.items.length) srTitles(d.items);
    // the screen repaints at most every 220 ms while stores answer (and at once when the last one does)
    if (S.view !== 'search') return;
    if (R.done) { clearTimeout(srPaintT); srPaintT = 0; paintSearch(); } else if (!srPaintT) srPaintT = setTimeout(() => { srPaintT = 0; paintSearch(); }, 220);
  });
  // product titles seen in searches this session: the search panel suggests them as you type (never guesses)
  function srTitles(items) { const l = S.seenTitles || (S.seenTitles = []); for (const p of items) if (p && p.title && l.length < 600) l.push({ title: p.title, vendor: p.vendor || '' }); }
  const srRanked = (R) => { if (R.rankedN !== R.raw.length) { R.ranked = SR.rank(R.raw, R.q); R.rankedN = R.raw.length; } return R.ranked; };
  const srBands = (R) => SR.priceBands(srRanked(R).map(srValue).filter(v => v != null));
  const bandLabel = ([lo, hi]) => (lo == null ? 'Under ' + moneyBare(hi) : hi == null ? moneyBare(lo) + ' and up' : moneyBare(lo) + ' to ' + moneyBare(hi));
  function moneyBare(v) { const w = wantCur() || 'USD'; try { return CU.format(v, w).replace(/\.00$/, ''); } catch { return String(Math.round(v)); } }
  function srChips(R) {
    const all = srRanked(R), F = SR.facets(all), f = R.f, bands = srBands(R);
    const chip = (key, label, on, n) => `<button class="chip${on ? ' on' : ''}" data-sf="${esc(key)}">${esc(label)}${n != null ? `<em>${n}</em>` : ''}</button>`;
    const cats = F.cats.slice(0, 6).map(([c, n]) => chip('cat:' + c, catName(c), f.cat === c, n)).join('');
    const stores = F.stores.slice(0, 6).map(s => chip('store:' + s.domain, s.name, f.store === s.domain, s.n)).join('');
    const price = bands.map((b, i) => chip('price:' + i, bandLabel(b), f.band === i)).join('');
    const sort = `<div class="seg">${[['rel', 'Relevance'], ['low', 'Price, low'], ['high', 'Price, high'], ['drop', 'Biggest drop']].map(([k, n]) => `<button class="seg-b${R.sort === k ? ' on' : ''}" data-srsort="${k}">${n}</button>`).join('')}</div>`;
    const any = f.cat || f.store || f.band != null || f.sale || f.stock;
    return `<div class="srx-filters">${cats ? `<div class="srx-fg"><span class="eye">Category</span>${cats}</div>` : ''}${stores ? `<div class="srx-fg"><span class="eye">Store</span>${stores}</div>` : ''}${price ? `<div class="srx-fg"><span class="eye">Price</span>${price}</div>` : ''}<div class="srx-fg"><span class="eye">Only</span>${chip('sale', 'On sale', f.sale, F.sale)}${chip('stock', 'In stock', f.stock, F.stock)}${any ? `<button class="lnk" data-sf="clear">Clear filters</button>` : ''}</div></div>
      <div class="srx-sort"><span class="eye">Sort</span>${sort}</div>`;
  }
  function srList(R) {
    const bands = srBands(R), b = R.f.band != null ? bands[R.f.band] : null;
    return SR.apply(srRanked(R), { ...R.f, min: b ? b[0] : null, max: b ? b[1] : null }, R.sort, srValue);
  }
  function srCount(R) {
    const all = srRanked(R), list = srList(R), st = new Set(all.map(p => p.domain)).size;
    const asking = R.asking ? `asking ${plural(R.asking, 'store')}` : 'asking stores';
    if (R.done && !all.length && R.hits.length) return `${R.hits[0].store.name}${R.hits.length > 1 ? ` and ${plural(R.hits.length - 1, 'other store')}` : ''} · no products by that name in the ${plural(R.answered, 'store')} asked`;
    if (!R.done && !all.length) return `Searching: ${asking}${R.answered ? `, ${R.answered} of up to ${R.total} answered` : ''}`;
    const shown = list.length !== all.length ? `${list.length} of ` : '';
    return `${shown}${plural(all.length, 'piece')} from ${plural(st, 'store')}${R.done ? ` · ${plural(R.answered, 'store')} asked` : ` · ${asking}, ${R.answered} of up to ${R.total} answered`}`;
  }
  function srGrid(R) {
    const list = srList(R), all = srRanked(R);
    if (!list.length && R.done) {
      if (all.length) return emptyHTML({ glyph: I.search, title: 'Nothing matches these filters', text: `${plural(all.length, 'piece')} came back for "${esc(R.q)}", but none with these filters.`, acts: '<button class="btn btn-solid" data-sf="clear">Clear filters</button>' });
      // 1.9.2: suggestions only from real product titles the stores sent back, never old searches or guesses
      const sug = SR.suggest(R.q, R.raw, { n: 5 });
      // 1.10.3: a store's name never ends in an empty page: the store is above; with no store either, the closest names
      if (R.hits.length) { const h = R.hits[0].store; return emptyHTML({ glyph: I.stores, title: `No product called "${esc(R.q)}"`, text: `${esc(h.name)} is the store above. Open it to see everything it has.`, acts: `<button class="btn btn-solid" data-store="${esc(h.domain)}">${I.stores}Open ${esc(h.name)}</button>` }); }
      const near = SR.closestStores && storeIx ? SR.closestStores(storeIx.add(S.stores), R.q, 5) : [];
      if (near.length && !sug.length) return emptyHTML({ glyph: I.search, title: `No pieces or stores for "${esc(R.q)}"`, text: 'Did you mean one of these stores?', acts: near.map(x => `<button class="chip" data-store="${esc(x.domain)}">${I.stores}${esc(x.name)}</button>`).join('') });
      return emptyHTML({ glyph: I.search, title: `No pieces for "${esc(R.q)}" yet`, text: `None of the ${R.answered || ''} stores Drop asked has it. Try fewer or other words${sug.length ? ', or one of these products' : ''}.`, acts: sug.map(x => `<button class="chip" data-sq="${esc(x)}">${I.search}${esc(x)}</button>`).join('') });
    }
    // products with every word first; in relevance order the close matches (most of the words) follow under a line
    const fullN = R.sort === 'rel' ? list.filter(p => SR.full(p, R.q)).length : -1;
    const close = (n) => `<div class="srx-close"><span class="eye">${n ? 'Close matches' : 'No exact match yet. Close matches'}</span></div>`;
    const cards = list.slice(0, R.shown).map((p, i) => (i === fullN && fullN >= 0 ? close(fullN) : '') + pcHTML(p)).join('');
    const sk = R.done ? '' : skelHTML(Math.max(4, Math.min(8, 12 - list.length)));
    return `<div class="pgrid2 srx-grid">${cards}${sk}</div>${list.length > R.shown ? `<div class="srx-more"><button class="btn" data-srmore>Show more<em>${list.length - R.shown}</em></button></div>` : ''}`;
  }
  // repaints the live parts only (count, progress, filters, grid), never the whole screen
  function paintSearch() {
    const R = S.srch; if (!R || S.view !== 'search') return;
    const c = $('#sr-count'), pr = $('#sr-prog'), fl = $('#sr-filters'), g = $('#sr-results'); if (!g) return;
    c.textContent = srCount(R);
    pr.style.transform = `scaleX(${R.done ? 1 : R.total ? Math.max(0.04, R.answered / R.total) : 0.04})`; pr.parentElement.classList.toggle('done', R.done);
    fl.innerHTML = srRanked(R).length ? srChips(R) : '';
    g.innerHTML = srGrid(R); hydrate(g);
    // 1.9: pieces that just arrived rise in, in a short stagger; those already shown stay put
    if (!R.seen) R.seen = new Set();
    let k = 0; const quiet = still();
    for (const b of $$('.srx-grid .pc-open[data-pp]', g)) { const key = b.dataset.pp; if (R.seen.has(key)) continue; R.seen.add(key); if (!quiet && k < 16) { const c = b.closest('.pc'); c.classList.add('arrive'); c.style.setProperty('--i', k++); } }
  }
  // 1.10.3: a query that names a store (the owner: "add the prodirect image banner when you search prodirect, and when
  // you click the banner it will take you to its store, not its site, its store in Drop"): a wide banner for the store
  // (its logo, name, kind, country, how many pieces, and a collage of its best sellers' pictures), the whole of it
  // opening Drop's own store page; then its best sellers, then stores like it ("more stuff like Pro:Direct"), then the
  // products. Pictures come from the store's own product data, which answers any site, so the web has them too.
  function srBannerHTML(R) {
    const top = R.hits[0].store, pics = (R.best || []).filter(p => p.image).slice(0, 3);
    const where = (top.countries || []).includes('WW') ? 'Ships worldwide' : (top.countries || []).slice(0, 2).map(c => S.countries[c] || c).join(', ');
    const n = R.bestCount ? `${R.bestCount.toLocaleString()} pieces` : top.shopify ? 'Shop it right here in Drop' : 'Open its page in Drop';
    return `<button class="srb" data-store="${esc(top.domain)}" aria-label="Open ${esc(top.name)} in Drop">
      <span class="srb-tx">${logoHTML(top.domain, top.name, 'xl')}<span class="eye">${esc(catName(top.cat))}${where ? '<span class="dot"></span>' + esc(where) : ''}</span><b class="srb-name">${esc(top.name)}</b><span class="srb-n">${esc(n)}</span><span class="btn btn-solid fl srb-go">${top.shopify ? 'Shop the store' : 'Open the store'}${I.fwd}</span></span>
      <span class="srb-col n${pics.length || 0}">${pics.length ? pics.map(p => `<i><img src="${esc(SH.img(p.image, 700))}" alt="" decoding="async" data-drop-img></i>`).join('') : `<i class="srb-mono">${logoHTML(top.domain, top.name, 'xxl')}</i>`}</span></button>`;
  }
  function srStoresHTML(R) {
    if (!R.hits.length) return '';
    const top = R.hits[0].store, seen = new Set([top.domain]), list = [];
    for (const x of [...R.hits.slice(1).map(h => h.store), ...SR.similarStores(S.stores, top, { n: 8 })]) if (!seen.has(x.domain)) { seen.add(x.domain); list.push(x); }
    const tile = (x, i) => `<button class="stc" data-store="${esc(x.domain)}" title="${esc(x.name)}">${logoHTML(x.domain, x.name, 'xl')}<b>${esc(x.name)}</b><span>${i < R.hits.length - 1 ? (x.shopify ? 'Shop in Drop' : 'In Drop') : esc(catName(x.cat))}</span></button>`;
    const best = top.shopify ? `<section class="shelf-sec sr-best"><div class="sec-h"><span class="eye">${esc(top.name)}</span><h2>Best sellers</h2><span class="sp"></span><button class="lnk" data-store="${esc(top.domain)}">Everything it has</button></div><div class="shelf" id="sr-best">${R.best ? R.best.map(pcHTML).join('') : skelHTML(6)}</div></section>` : '';
    const like = list.length ? `<section class="shelf-sec sr-stores"><div class="sec-h"><span class="eye">Stores</span><h2>More like ${esc(top.name)}</h2></div><div class="stc-row">${list.map(tile).join('')}</div></section>` : '';
    return `<div id="sr-banner">${srBannerHTML(R)}</div>${best}${like}`;
  }
  async function loadBest(R) {
    const top = R.hits[0] && R.hits[0].store; if (!top || !top.shopify || R.best || R.bestAsked) return;
    R.bestAsked = true;
    const r = await (G.shopBest ? G.shopBest(top.domain) : G.shopStore(top.domain, 1)).catch(() => null);
    R.best = ((r && r.items) || []).filter(p => p.title).slice(0, 12); R.bestCount = (r && r.count) || 0;
    for (const p of R.best) S.pmap.set(p.key, p);
    if (S.srch !== R || S.view !== 'search') return;
    const el = $('#sr-best');
    if (el) { el.innerHTML = R.best.length ? R.best.map(pcHTML).join('') : `<p class="sim-none">${esc(top.name)} did not answer just now. Open it to see everything it has.</p>`; hydrate(el); reveal(el, '.pc'); }
    const b = $('#sr-banner'); if (b) { b.innerHTML = srBannerHTML(R); hydrate(b); }
  }
  async function renderSearch() {
    const q = S.searchQ.trim();
    if (!S.searchStores) S.searchStores = defaultSearchStores();
    if (!q) { setView(emptyHTML({ glyph: I.search, title: 'Search every store at once', text: 'Type what you want in the search at the top.', acts: '<button class="btn btn-solid" data-cmd>Search</button>' }), 'search-empty'); return; }
    const R = S.srch && S.srch.q === q ? S.srch : startSearch(q);
    const key = 'search|' + q;
    const qt = SR.terms(q);
    const orders = qt.length ? S.orders.filter(o => { const n = SR.norm([o.name, o.shop, o.number].join(' ')); return qt.every(w => n.includes(w)); }).slice(0, 4) : [];
    const head = `<header class="srx-head"><div class="eye">Search</div><h1 class="srx-q">${esc(q.length > 48 ? q.slice(0, 47) + '...' : q)}</h1>
      <p class="srx-count" id="sr-count">${esc(srCount(R))}</p><div class="srx-prog${R.done ? ' done' : ''}"><i id="sr-prog" style="transform:scaleX(${R.done ? 1 : 0.04})"></i></div>
</header>`;
    const side = (orders.length ? `<section class="srx-row"><div class="eye">Your parcels</div><div class="srx-stores">${orders.map(o => `<button class="sr-st" data-odetail="${esc(o.id)}"><span class="logo-t glyph sm">${I.box}</span><span>${esc(o.name || o.number)}</span>${I.fwd}</button>`).join('')}</div></section>` : '');
    setView(head + side + srStoresHTML(R) + `<div class="srx-bar" id="sr-filters"></div><div id="sr-results"></div>`, key);
    S.lastSearch = null;
    paintSearch();
    loadBest(R);
  }

  // ---------- Saved ----------
  function renderSaved() {
    const cols = [...new Set([...(S.settings.collections || []), ...S.saved.map(s => s.collection).filter(Boolean)])];
    let list = S.savedCol ? S.saved.filter(s => s.collection === S.savedCol) : S.saved;
    // 1.7: a filter for long wishlists (name, store or collection)
    const fq = String(S.savedQ || '').trim().toLowerCase();
    if (fq) list = list.filter(s => [s.name, s.store, s.collection, hostOf(s.url)].join(' ').toLowerCase().includes(fq));
    if (S.savedSort === 'drop') list = [...list].sort((a, b) => ((trend(b) && trend(b).down ? trend(b).pct : -1) - (trend(a) && trend(a).down ? trend(a).pct : -1)));
    else if (S.savedSort === 'price') list = [...list].sort((a, b) => (a.price ?? 1e12) - (b.price ?? 1e12));
    const every = S.settings.priceEveryH === 1 ? 'every hour' : 'every ' + (S.settings.priceEveryH || 6) + ' hours';
    const drops = S.saved.filter(s => { const t = trend(s); return t && t.down; });
    const alerts = S.saved.filter(s => s.notify !== false).length;
    const top = pageHead('Saved', WEB() ? 'Prices are checked each time you open Drop. The Mac and Windows app checks them in the background and tells you when one drops.' : `Drop checks every saved price ${every} while it runs, and tells you when one drops or comes back in stock.`, S.saved.length ? `<button class="btn" data-check-all>${I.reload}Check all</button>` : '', 'Your wishlist');
    if (!S.saved.length) { setView(top + emptyHTML({ glyph: I.heart, title: 'Nothing saved yet', text: 'Tap the heart on any product. Drop keeps its price history and tells you when it drops.', acts: `<button class="btn btn-solid big" data-go="home">${I.home}Discover</button>` }), 'saved-empty'); return; }
    const stats = `<div class="stats"><div><b>${S.saved.length}</b><span>${S.saved.length === 1 ? 'piece' : 'pieces'} saved</span></div><div class="${drops.length ? 'hot' : ''}"><b>${drops.length}</b><span>cheaper now</span></div><div><b>${alerts}</b><span>price ${alerts === 1 ? 'alert' : 'alerts'} on</span></div><div><b>${cols.length}</b><span>${cols.length === 1 ? 'collection' : 'collections'}</span></div></div>`;
    const bar = `<div class="tbar"><div class="utabs">${['', ...cols].map(c => `<button class="chip${S.savedCol === c ? ' on' : ''}" data-scol="${esc(c)}">${c ? esc(c) : 'Everything'}<em>${c ? S.saved.filter(s => s.collection === c).length : S.saved.length}</em></button>`).join('')}<button class="chip add" data-newcol>${I.plus}New collection</button></div><span class="sp"></span>
      <label class="sfind">${I.search}<input id="saved-q" placeholder="Filter saved" value="${esc(S.savedQ || '')}" autocomplete="off" spellcheck="false"></label>
      <div class="seg">${[['recent', 'Recent'], ['drop', 'Biggest drop'], ['price', 'Price']].map(([k, n]) => `<button class="seg-b${S.savedSort === k ? ' on' : ''}" data-ssort="${k}">${n}</button>`).join('')}</div></div>`;
    const rec = S.recent.length && !WEB() ? `<section class="shelf-sec"><div class="sec-h"><span class="eye">From the browser</span><h2>Recently viewed</h2><span class="sp"></span><button class="lnk" data-clear-recent>Clear</button></div><div class="minis">${S.recent.slice(0, 8).map(miniHTML).join('')}</div></section>` : '';
    setView(top + stats + bar + (list.length ? `<div class="pgrid">${list.map(pcardHTML).join('')}</div>` : fq ? emptyHTML({ glyph: I.search, title: 'Nothing saved matches', text: `No saved piece has "${esc(S.savedQ.trim())}" in its name, store or collection.`, acts: '<button class="btn" data-savedq-clear>Clear the filter</button>' }) : emptyHTML({ glyph: I.folder, title: 'This collection is empty', text: 'Use the folder button on a saved item to move it here.' })) + rec, 'saved');
    const sq = $('#saved-q');
    if (sq) { if (S.savedQfocus) { sq.focus(); sq.setSelectionRange(sq.value.length, sq.value.length); } sq.addEventListener('input', () => { S.savedQ = sq.value; S.savedQfocus = true; clearTimeout(S.savedQt); S.savedQt = setTimeout(() => { const y = view.scrollTop; render(); view.scrollTop = y; }, 120); }); sq.addEventListener('blur', () => { S.savedQfocus = false; }); }
  }

  // ---------- Orders ----------
  function renderOrders() {
    const act = S.orders.filter(o => !o.archived && o.status !== 'delivered');
    const done = S.orders.filter(o => o.archived || o.status === 'delivered');
    const list = S.ordersTab === 'active' ? act : done;
    // 1.6: the list of parcels as tickets on the left, the tracking desk in a sticky column on the right
    const top = pageHead('Orders', WEB() ? 'Paste any tracking number or link: Drop finds the carrier and links you to its tracking page.' : 'Orders land here by themselves when you check out, and Drop keeps an eye on every parcel.', '', 'Parcels and deliveries');
    const side = `<aside class="ord-side"><form class="track-box" id="track-f"><div class="eye">Track a parcel</div><h3>Any carrier, any number</h3><div class="tk-in"><span id="track-ic">${I.box}</span><input id="track-in" placeholder="Paste a tracking number or link" autocomplete="off" spellcheck="false" value="${esc(S.trackVal || '')}"></div><span class="tk-det" id="track-det"></span><div class="tk-acts"><button type="button" class="btn btn-ghost small" data-paste>${I.paste}Paste</button><span class="sp"></span><button class="btn btn-solid small">Track${I.fwd}</button></div><p class="tk-fine">${WEB() ? 'UPS, FedEx, USPS, DHL, Royal Mail and 400 more carriers.' : 'UPS, FedEx, USPS, DHL, Royal Mail and 400 more. Orders from checkouts in Drop add themselves.'}</p></form>
      <div class="ord-sum"><div><b>${act.length}</b><span>on the way</span></div><div><b>${act.filter(o => o.status === 'out').length}</b><span>arriving today</span></div><div><b>${done.length}</b><span>delivered</span></div></div></aside>`;
    const tabs = `<div class="tbar"><div class="seg"><button class="seg-b${S.ordersTab === 'active' ? ' on' : ''}" data-otab="active">On the way<em>${act.length}</em></button><button class="seg-b${S.ordersTab === 'done' ? ' on' : ''}" data-otab="done">Delivered and archived<em>${done.length}</em></button></div><span class="sp"></span>${act.length && !WEB() ? `<button class="btn small" data-orefresh="">${I.reload}Refresh all</button>` : ''}</div>`;
    const body = list.length ? `<div class="olist">${list.map(o => ocardHTML(o)).join('')}</div>`
      : S.ordersTab === 'active' ? emptyHTML({ glyph: I.truck, title: 'Nothing on the way', text: 'Paste a tracking number on the right. UPS, FedEx, USPS, DHL, Royal Mail, Canada Post, Australia Post and 400 more carriers.' + (WEB() ? '' : ' Coming from Shop? Bring your orders over.'), acts: WEB() ? '' : switchBtns() })
      : emptyHTML({ glyph: I.archive, title: 'No delivered parcels yet', text: 'Delivered parcels move here by themselves a few days after they arrive.' });
    setView(top + `<div class="ord"><div class="ord-main">${tabs + body}</div>${side}</div>`, 'orders|' + S.ordersTab);
    if (S.trackVal) detectInto($('#track-in'), $('#track-det'));
  }

  // ---------- Settings ----------
  function tg(k, on) { return `<button class="tg${on ? ' on' : ''}" data-set="${k}" role="switch" aria-checked="${!!on}"><i></i></button>`; }
  function renderSettings() {
    const st = S.settings, web = WEB();
    const html = `${window.DropAccount ? DropAccount.card() : ''}
      ${web ? '' : `<div class="set-card"><h3>Notifications</h3>
        <div class="set"><div><b>Price drops</b><span>When a saved item gets cheaper.</span></div>${tg('notifyDrops', st.notifyDrops)}</div>
        <div class="set"><div><b>Back in stock</b><span>When a sold-out item you saved is available again.</span></div>${tg('notifyStock', st.notifyStock)}</div>
        <div class="set"><div><b>Delivery updates</b><span>When a parcel ships, goes out for delivery or arrives.</span></div>${tg('notifyDelivery', st.notifyDelivery)}</div></div>
      <div class="set-card"><h3>Checking</h3>
        <div class="set"><div><b>Check saved prices</b><span>Only while Drop is open. Parcels are checked every two hours.</span></div><div class="seg">${[1, 3, 6, 12, 24].map(h => `<button class="seg-b${st.priceEveryH === h ? ' on' : ''}" data-every="${h}">${h === 24 ? 'Daily' : h + 'h'}</button>`).join('')}</div></div>
        <div class="set"><div><b>Find orders by themselves</b><span>After checkout, Drop reads the confirmation page and adds the order and its tracking.</span></div>${tg('autoOrders', st.autoOrders)}</div>
        <div class="set"><div><b>Check everything now</b><span id="busy-line">${S.busy ? 'Checking now' : 'Prices and parcels, right away.'}</span></div><button class="btn" data-check-now>${I.reload}Check now</button></div></div>
      <div class="set-card"><h3>Search</h3>
        <div class="set"><div><b>Web search</b><span>Used by Search everywhere and the address bar.</span></div><div class="seg">${Object.entries(S.engines).map(([k, n]) => `<button class="seg-b${st.engine === k ? ' on' : ''}" data-engine="${k}">${esc(n)}</button>`).join('')}</div></div></div>`}
      <div class="set-card"><h3>Discover</h3>
        <div class="set"><div><b>Personalise Discover</b><span>Look at more of one kind of thing and Discover shows you more of it, and things like it, with plenty of other things mixed in. Learned on this ${web ? 'browser' : 'computer'} only.</span></div>${tg('personalise', st.personalise !== false)}</div></div>
      <div class="set-card"><h3>Prices</h3>
        <div class="set"><div><b>Currency</b><span>${S.rates ? `Every price is converted at the rate of ${esc(S.rates.date)}, from ${S.rates.source === 'ecb' ? "the European Central Bank" : 'ExchangeRate-API'}. Any of ${CU.CODES.length} currencies. Stores still charge in their own currency.` : "Exchange rates have not arrived yet, so prices show in each store's own currency."}</span></div><button class="btn" data-curpick>${esc((S.settings.currency || 'auto') === 'store' ? "Store's own" : CU.nameOf(wantCur()) + ' (' + wantCur() + ')')}</button></div></div>
      <div class="set-card"><h3>Appearance</h3>
        <div class="set col"><div><b>Theme</b><span>Light, dark, or follow your ${web ? 'device' : 'computer'}.</span></div><div class="themes">${[['system', 'Auto'], ['light', 'Light'], ['dark', 'Dark']].map(([k, n]) => `<button class="theme t-${k}${S.appearance === k ? ' on' : ''}" data-appear="${k}"><span class="tp"><i></i><i></i><i></i></span><b>${n}</b></button>`).join('')}</div></div>
        <div class="set"><div><b>Interface sounds</b><span>A soft tick when you point at a button and a soft click when you press one.</span></div><div class="snd"><input type="range" id="snd-vol" min="5" max="100" step="5" value="${Math.round(S.soundVol * 100)}" aria-label="Sound volume"${S.sounds ? '' : ' disabled'}><button class="tg${S.sounds ? ' on' : ''}" data-sounds role="switch" aria-checked="${!!S.sounds}"><i></i></button></div></div>
        <div class="set"><div><b>Motion</b><span>Colour that flows into buttons, cards that lift and screens that glide, with a small spring when you press. Jelly is livelier; Off keeps everything still.</span></div><div class="seg">${[['calm', 'Calm'], ['jelly', 'Jelly'], ['off', 'Off']].map(([k, n]) => `<button class="seg-b${S.motion === k ? ' on' : ''}" data-motion="${k}">${n}</button>`).join('')}</div></div></div>
      ${web ? '' : `<div class="set-card"><h3>General</h3>
        <div class="set"><div><b>Open at login</b><span>Drop starts quietly so prices and parcels stay fresh.</span></div>${tg('loginItem', st.loginItem)}</div></div>`}
      <div class="set-card"><h3>Your data</h3>
        <div class="set"><div><b>What Drop learned</b><span>The kinds of things you look at, so Discover can show you more of them. It stays on this ${web ? 'browser' : 'computer'}, and in your own Google Drive only if you sync it.</span></div><button class="btn btn-ghost" data-clear="taste">${I.trash}Clear what Drop learned</button></div>
        ${web ? '' : `<div class="set"><div><b>Switch from Shop</b><span>Bring your orders, the stores you follow and your saved items over from Shop, or your orders from any Shopify store's account. You sign in on their page yourself: Drop never sees your password, and what it finds stays on this computer.</span></div><div class="acts2">${switchBtns()}</div></div>`}
        <div class="set"><div><b>Export and import</b><span>Your saved items, orders, followed stores and settings in one file, to keep or to bring to another ${web ? 'browser' : 'computer'}. Importing adds what is missing and never removes anything.</span></div><div class="acts2"><button class="btn" data-export>${I.download}Export</button><button class="btn" data-import>${I.upload}Import</button></div></div>
        <div class="set"><div><b>Saved items</b><span>${plural(S.saved.length, 'item')} and their price history.</span></div><button class="btn btn-ghost" data-clear="saved">${I.trash}Clear</button></div>
        <div class="set"><div><b>Orders</b><span>${plural(S.orders.length, 'order')} and parcels.</span></div><button class="btn btn-ghost" data-clear="orders">${I.trash}Clear</button></div>
        ${web ? '' : `<div class="set"><div><b>Recently viewed</b><span>Products you looked at.</span></div><button class="btn btn-ghost" data-clear="recent">${I.trash}Clear</button></div>
        <div class="set"><div><b>Store sign-ins and carts</b><span>Signs you out of every store and empties their carts.</span></div><button class="btn btn-ghost" data-clear="site">${I.trash}Clear</button></div>`}
        <div class="set"><div><b>Everything</b><span>Back to a fresh Drop.</span></div><button class="btn btn-warn" data-clear="all">${I.trash}Clear everything</button></div></div>
      <div class="set-card"><h3>About</h3>
        ${web ? `<div class="set"><div><b>Drop on the web</b><span>The Mac and Windows app also checks prices in the background, finds your orders by itself and opens every other store.</span></div><button class="btn btn-solid" data-web-dl>Get the app</button></div>` : `<div class="set"><div><b>Drop ${esc(S.info.version || '')}</b><span id="upd-line">Updates download in the background and install when you restart.</span></div><button class="btn" data-upd-check>${I.reload}Check for updates</button></div>`}
        ${web ? '' : liveRow()}
        <div class="set"><div><b>What's new</b><span>See what changed in Drop ${esc(WHATS_NEW.release || WHATS_NEW.version)}.</span></div><button class="btn" data-whatsnew>${I.spark}What's new</button></div>
        <div class="set"><div><b>Keyboard shortcuts</b><span>Everything you can do without the mouse. Press ? anywhere to see them.</span></div><button class="btn" data-keys>${I.keyboard}Shortcuts</button></div>
        <div class="set"><div><b>Welcome tour</b><span>The quick tour from your first visit.</span></div><button class="btn" data-welcome>${I.gift}Play again</button></div>
        <div class="set"><div><b>Privacy</b><span>No account needed, no tracking, no servers of ours. Drop only talks to the stores and carriers you open${web ? '' : ', plus GitHub to check for updates and new screens'}, and fetches the day's exchange rates once. If you sign in with Google to sync, your data also goes to your own Google Drive, and nowhere else.</span></div></div></div>`;
    // 1.6: a sticky index of the sections on the left, the cards on the right
    const secs = [];
    const cards = html.replace(/<div class="set-card"><h3>([^<]+)<\/h3>/g, (m, t) => { const id = 'sc-' + t.toLowerCase().replace(/[^a-z]+/g, '-'); secs.push([id, t]); return `<div class="set-card" id="${id}"><h3>${t}</h3>`; });
    setView(pageHead('Settings', web ? 'How Drop looks, and your data. Everything stays in this browser unless you turn on sync.' : 'Notifications, how often Drop checks, how it looks, and your data. Everything stays on this computer unless you turn on sync.', '', 'Preferences')
      + `<div class="setw"><nav class="set-nav">${secs.map(([id, t], i) => `<button data-setjump="${id}"><em>${String(i + 1).padStart(2, '0')}</em>${esc(t)}</button>`).join('')}</nav><div class="set-main">${cards}</div></div>`, 'settings');
  }

  // 1.11: live interface updates. Which interface runs, and the way back to the one that came with the app.
  function liveRow() {
    const L = S.live; if (!L) return '';
    const label = L.live ? `Interface ${L.n} (live)` : L.builtIn && L.available ? 'Built-in interface (chosen)' : 'Built-in interface';
    const hint = `New screens and fixes arrive the moment they are made, without a download or a restart. Drop asks GitHub every few minutes for new screens; it sends nothing about you. If a new interface ever misbehaves, the built-in one comes back on its own.`;
    const ctl = L.live ? `<button class="btn" data-live-builtin>${I.reload}Use the built-in interface</button>` : L.builtIn ? `<button class="btn" data-live-on>${I.bolt}Use live interface updates</button>` : '';
    return `<div class="set" id="liverow"><div><b>${esc(label)}</b><span>${hint}</span></div>${ctl}</div>`;
  }
  async function liveChoose(builtIn) {
    const r = await G.liveUIBuiltIn(builtIn).catch(() => null);
    if (!r) return;
    S.live = r;
    if (!r.changed) { const y = view.scrollTop; render(); view.scrollTop = y; if (!builtIn) toast('Live interface updates are on'); }
    // changed: the main process reloads the window on the other interface, back on this screen
  }
  // What the main process asks before it reloads the window onto a new interface: how long since the last input, whether
  // anything is in progress (a checkout or store tab on screen, a search running, a sheet, dialog, panel or intro open,
  // an update downloading, something typed), and the screen to come back to.
  let lastInput = performance.now();
  for (const ev of ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart']) addEventListener(ev, () => { lastInput = performance.now(); }, { capture: true, passive: true });
  function liveRoute() {
    const r = { view: S.view, y: Math.round(view.scrollTop) };
    if (S.view === 'store' && S.st) r.domain = S.st.domain;
    if (S.view === 'product' && S.pp && S.pp.p) { r.domain = S.pp.p.domain; r.handle = S.pp.p.handle; }
    if (S.view === 'search') r.q = S.searchQ;
    return r;
  }
  window.__liveState = () => {
    const open = (id) => { const el = document.getElementById(id); return !!(el && !el.hidden); };
    const a = document.activeElement, typing = !!(a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && a.value);
    const busy = S.view === 'shop' || !!(S.srch && !S.srch.done) || !!(S.st && S.st.searching) || open('cmd') || open('sheet') || open('dlg') || open('intro') || open('imm') || open('restart')
      || ['downloading', 'unpacking', 'installing'].includes(UPD.status) || typing || document.body.classList.contains('receded');
    return { idle: Math.round(performance.now() - lastInput), busy, route: liveRoute() };
  };
  function liveRestore() {
    let r = null; try { r = JSON.parse(QS.get('route') || 'null'); } catch {}
    if (!r || !VIEWS.includes(r.view)) return;
    if (r.view === 'store' && r.domain) openNativeStore(String(r.domain));
    else if (r.view === 'product' && r.domain && r.handle) openProduct('', String(r.domain), String(r.handle));
    else if (r.view === 'search' && r.q) runQuery(String(r.q));
    else if (TOP.includes(r.view) && r.view !== 'shop') go(r.view);
    if (r.y > 0) requestAnimationFrame(() => requestAnimationFrame(() => { view.scrollTop = r.y; }));
  }

  // ---------- sheets (order details) ----------
  let sheetTok = 0;
  async function openOrderSheet(id) {
    const o = S.orders.find(x => x.id === id); if (!o) return;
    if (!S.carriers) S.carriers = await G.carriers().catch(() => []);
    const sh = $('#sheet'), back = $('#sheet-back'); sheetTok++;
    const groups = {}; for (const c of S.carriers) (groups[c.region] = groups[c.region] || []).push(c);
    const [k, v] = etaLine(o);
    sh.innerHTML = `<div class="sh-hero"><button class="ibtn sh-close" data-sclose>${I.x}</button><div class="sh-id">${o.host ? logoHTML(o.host, o.shop, 'xl') : `<span class="logo-t glyph xl">${I.box}</span>`}<div><div class="eye">${esc(o.shop || 'Parcel')}${o.carrierName ? ' · ' + esc(o.carrierName) : ''}</div><h3>${esc(o.name)}</h3></div></div><div class="sh-eta"><small>${esc(k)}</small><b>${esc(v)}</b><span class="pill ${o.status === 'delivered' ? 'ok' : o.status === 'out' ? 'hot' : 'go'}">${esc(o.statusText || STEPS[o.step || 0])}</span></div></div>
      <div class="sh-body">${timelineHTML(o)}
        <div class="facts">${o.number ? `<div class="fact wide"><span>Tracking number</span><span class="mono">${esc(o.number)}</span></div>` : ''}${o.orderNo ? `<div class="fact"><span>Order</span><span>${esc(o.orderNo)}</span></div>` : ''}<div class="fact"><span>Added</span><span>${day(o.added)}</span></div>${o.checked ? `<div class="fact"><span>Last checked</span><span>${ago(o.checked)}</span></div>` : ''}</div>
        ${o.items && o.items.length ? `<h4>In this order</h4><div class="oitems">${o.items.map(it => `<div class="oitem">${productImg(it.image || pictureFor(it.name), it.name, o.host || hostOf(o.url || ''), o.shop)}<span>${esc(it.name)}${it.qty > 1 ? ` <em>x${it.qty}</em>` : ''}</span></div>`).join('')}</div>` : ''}
        <h4>History</h4><ol class="hist">${[...(o.events || [])].reverse().map(e => `<li><i class="st-${esc(e.status)}"></i><b>${esc(e.text)}</b><span>${new Date(e.t).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</span></li>`).join('')}</ol>
        <h4>Edit</h4><label class="field"><span>Name</span><input id="o-name" value="${esc(o.name)}" maxlength="80"></label>
        ${o.number ? `<label class="field"><span>Carrier</span><select id="o-carrier">${Object.entries(groups).map(([r, cs]) => `<optgroup label="${esc(r)}">${cs.map(c => `<option value="${c.id}"${c.id === o.carrier ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}</optgroup>`).join('')}</select></label>` : ''}
        <div class="actions">${o.open ? `<button class="btn btn-solid big" data-oopen="${esc(o.id)}">${I.ext}Open</button>` : ''}${o.status !== 'delivered' ? `<button class="btn big" data-odelivered="${esc(o.id)}">${I.check}Mark delivered</button>` : ''}<button class="btn big btn-ghost" data-oarch="${esc(o.id)}">${I.archive}${o.archived ? 'Unarchive' : 'Archive'}</button><button class="btn big btn-ghost" data-oremove="${esc(o.id)}">${I.trash}Remove</button></div></div>`;
    back.hidden = false; sh.hidden = false; hydrate(sh); drawTimelines(sh);
    requestAnimationFrame(() => { back.classList.add('on'); sh.classList.add('on'); recede(true); }); cue('sheet');
    syncBrowser();
    const name = $('#o-name'); name.addEventListener('change', () => G.updateOrder(id, { name: name.value }).catch(() => {}));
    const car = $('#o-carrier'); if (car) car.addEventListener('change', () => G.updateOrder(id, { carrier: car.value }).then(() => toast('Carrier changed')).catch(() => {}));
  }
  function closeSheet() {
    const sh = $('#sheet'), back = $('#sheet-back'); if (sh.hidden) return;
    sh.classList.remove('on'); back.classList.remove('on'); recede(false); cue('sheet'); const tok = ++sheetTok;
    setTimeout(() => { if (tok !== sheetTok) return; sh.hidden = true; back.hidden = true; sh.innerHTML = ''; syncBrowser(); }, outMs(420));
  }

  // ---------- dialogs ----------
  let dlgDone = null, dlgTok = 0;
  function dialog({ ic = 'var(--accent)', icon = I.bag, title, lead = '', body = '', buttons = [{ label: 'OK', cls: 'btn-solid', value: true }], wide = false, input = null }) {
    if (dlgDone) dlgDone(null);
    const d = $('#dlg'); dlgTok++; d.classList.remove('out');
    d.innerHTML = `<div class="dlg${wide ? ' wide' : ''}" role="dialog" aria-modal="true" style="--ic:${ic}"><div class="dlg-ic">${icon}</div><h2>${title}</h2>${lead ? `<p class="lead">${lead}</p>` : ''}${body}${input ? `<label class="field dlg-in"><input id="dlg-in" placeholder="${esc(input.placeholder || '')}" value="${esc(input.value || '')}" maxlength="40"></label>` : ''}<div class="dlg-acts">${buttons.map((b, i) => `<button class="btn big ${b.cls || ''}" data-dlg="${i}">${b.label}</button>`).join('')}</div></div>`;
    d.hidden = false; syncBrowser(); recede(true); cue('sheet');
    setTimeout(() => { const f = $('#dlg-in') || $('.dlg-acts .btn:last-child', d); if (f) f.focus(); }, 40);
    return new Promise((resolve) => {
      dlgDone = (v) => { dlgDone = null; const tk = ++dlgTok; d.classList.add('out'); resolve(v); if ($('#sheet').hidden) recede(false); setTimeout(() => { if (tk !== dlgTok) return; d.hidden = true; d.innerHTML = ''; d.classList.remove('out'); syncBrowser(); }, outMs(200)); };
      d.onclick = (e) => { if (!dlgDone) return; const b = e.target.closest('[data-dlg]'); if (b) { const v = buttons[+b.dataset.dlg].value; dlgDone(v === 'input' ? ($('#dlg-in').value || '').trim() : v); } else if (e.target === d) dlgDone(null); };
      d.onkeydown = (e) => { if (!dlgDone) return; if (e.key === 'Enter' && input) { e.preventDefault(); dlgDone(($('#dlg-in').value || '').trim()); } if (e.key === 'Escape') dlgDone(null); };
    });
  }
  async function newCollection() {
    const name = await dialog({ ic: 'var(--accent)', icon: I.folder, title: 'New collection', lead: 'Group saved items: gifts, the kitchen, someday.', input: { placeholder: 'Birthday ideas' }, buttons: [{ label: 'Cancel', cls: 'btn-ghost', value: null }, { label: 'Create', cls: 'btn-solid', value: 'input' }] });
    if (!name) return '';
    S.settings = await G.setting('collections', [...(S.settings.collections || []), name]);
    return name;
  }

  // ---------- 1.7.3 Switch from Shop: orders, followed stores and saved items from Shop (shop.app) or a store's account ----------
  // The official Shop wordmark (from shop.app) and Shopify bag (from Shopify's brand assets), unmodified, in src/ui/brand.
  const shopMark = () => '<span class="brand-plate" aria-label="Shop"><i class="shop-mark"></i></span>';
  const switchBtns = () => `<button class="btn sw-btn" data-switch="shop">${shopMark()}Switch from Shop</button><button class="btn sw-btn" data-switch="store"><span class="brand-plate"><img class="sfy-bag" src="brand/shopify-bag.svg" alt="Shopify"></span>From a Shopify store</button>`;
  async function startSwitch(kind) {
    if (WEB()) return;
    let where = '';
    if (kind === 'store') {
      const v = await dialog({ icon: I.bag, title: 'Import from a Shopify store account', lead: "Type the store's address. Drop opens its account page in Drop's browser; sign in there yourself, then press Bring them over.", input: { placeholder: 'allbirds.com', value: '' }, buttons: [{ label: 'Cancel', cls: 'btn-ghost', value: null }, { label: 'Open the store', cls: 'btn-solid', value: 'input' }] });
      if (!v) return; where = v;
    } else {
      const ok = await dialog({ icon: I.download, title: 'Switch from Shop', lead: "Drop opens shop.app in its own browser. Sign in there yourself, the way you always do: Drop never sees your password. When you can see your orders, press Bring them over. Drop reads your orders, the stores you follow and your saved items, and everything stays on this computer.", buttons: [{ label: 'Cancel', cls: 'btn-ghost', value: false }, { label: 'Open Shop', cls: 'btn-solid', value: true }] });
      if (!ok) return;
    }
    try { await G.switchOpen(kind, where); S.switching = { kind }; go('shop'); render(); }
    catch (e) { toast(errText(e), 'bad'); }
  }
  const switchBar = () => (S.switching ? `<div class="sw-bar">${S.switching.kind === 'store' ? `<span class="brand-plate"><img class="sfy-bag" src="brand/shopify-bag.svg" alt="Shopify"></span>` : shopMark()}<div class="sw-tx"><b>${S.switching.busy ? 'Reading your pages' : S.switching.kind === 'store' ? 'Sign in to the store, then bring your orders over' : 'Sign in to Shop, then bring everything over'}</b><span>${S.switching.busy ? 'Drop is looking through your orders, stores and saved items. This takes a few seconds.' : 'You sign in on their page. Drop never sees your password, and what it finds stays on this computer.'}</span></div><span class="sp"></span><button class="btn btn-ghost" data-switch-cancel>Cancel</button><button class="btn btn-solid" data-switch-read${S.switching.busy ? ' disabled' : ''}>${I.download}Bring them over</button></div>` : '');
  async function readSwitch() {
    if (!S.switching || S.switching.busy) return;
    S.switching.busy = true; render();
    let r = null; try { r = await G.switchRead(); } catch (e) { toast(errText(e), 'bad'); }
    if (S.switching) S.switching.busy = false; render();
    if (!r) return;
    if (!r.orders.length && !r.stores.length && !r.saved.length) { toast(r.signedIn ? 'Nothing to bring over on these pages yet' : 'Sign in first, then press Bring them over', 'info'); return; }
    const plural2 = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
    S.swPick = { orders: r.orders.length > 0, stores: r.known > 0, saved: r.saved.length > 0 };
    const row = (k, n, label, sub) => `<label class="sw-pick"><input type="checkbox" data-swpick="${k}"${S.swPick[k] ? ' checked' : ''}${n ? '' : ' disabled'}><span><b>${label}</b><small>${sub}</small></span></label>`;
    const body = `<div class="sw-picks">${row('orders', r.orders.length, plural2(r.orders.length, 'order'), r.parcels ? `${plural2(r.parcels, 'parcel')} with tracking, which Drop starts following` : r.orders.slice(0, 3).map(o => esc(o.shop)).join(', '))}
      ${row('stores', r.known, plural2(r.stores.length, 'store'), r.known === r.stores.length ? 'Followed in Drop too' : `${r.known} of them are in Drop's directory and get followed`)}
      ${row('saved', r.saved.length, plural2(r.saved.length, 'saved item'), 'Drop watches their prices')}</div>`;
    const go2 = await dialog({ icon: I.download, title: `Found ${plural2(r.orders.length, 'order')}, ${plural2(r.stores.length, 'store')}, ${plural2(r.saved.length, 'saved item')}`, lead: 'Tick what to bring over. Nothing you already have is changed or removed.', body, buttons: [{ label: 'Not now', cls: 'btn-ghost', value: false }, { label: 'Bring over', cls: 'btn-solid', value: true }] });
    if (!go2) return;
    try {
      const a = await G.switchApply({ ...S.swPick });
      S.switching = null; render();
      toast(`Brought over ${plural2(a.orders, 'order')}, ${plural2(a.stores, 'store')} and ${plural2(a.saved, 'saved item')}`, 'ok', a.orders ? 'orders' : a.saved ? 'saved' : '');
      if (G.favorites) S.favs = await G.favorites().catch(() => S.favs);
    } catch (e) { toast(errText(e), 'bad'); }
  }

  // ---------- the intro: a simple first-run welcome and What's new, one overlay ----------
  // WHATS_NEW holds ONLY this version's changes. Rewrite it with every release.
  // version is the major.minor the screen belongs to; release is the exact version. It shows once per release, so a
  // patch shows its own changes to people who already saw the minor's.
  const WHATS_NEW = { version: '1.11', release: '1.11.0', lead: 'Fresh the moment it ships.', sub: 'New screens and fixes now reach Drop the moment they are made, with no download and no restart.', fine: 'Version 1.11.0. Every feature you had is still here.', items: [
    ['var(--accent)', I.bolt, 'Live interface updates', 'When Drop\'s screens get a fix or a new look, it arrives within minutes while you shop. Drop switches over quietly once you pause, on the same screen you were on.'],
    ['var(--accent)', I.shield, 'Checked before it runs', 'Every new interface is verified piece by piece before Drop uses it. If one ever misbehaves, Drop goes back to the interface it came with on its own.'],
    ['var(--accent)', I.sliders, 'Your choice in Settings', 'Settings, About shows which interface you are on, and one button takes you back to the built-in one. Drop only asks GitHub for new screens and sends nothing about you.'],
  ] };
  function intro(kind = 'welcome') {
    const el = $('#intro');
    const wn = kind === 'whatsnew';
    const items = wn ? WHATS_NEW.items.filter(x => x[4] !== 'sync' || ((window.DropAccount && DropAccount.state()) || {}).available) : [
      ['var(--accent)', I.home, 'Discover', 'Real products from hundreds of stores, ready to buy right here.'],
      ['var(--accent)', I.heart, 'Prices that fall', 'Save anything with a price. Drop watches it and tells you when it drops.'],
      ['var(--accent)', I.truck, 'Parcels that arrive', `${WEB() ? 'Paste any tracking number and Drop finds the carrier.' : 'Orders find their way in by themselves. Paste any tracking number too.'}`],
    ];
    el.innerHTML = `<i class="in-bar t" aria-hidden="true"></i><i class="in-bar b" aria-hidden="true"></i><div class="in-stage">
        <div class="in-side"><div class="in-bag"><svg viewBox="0 0 64 64"><use href="#drop-mark"/></svg></div>
          <div class="in-eye">${wn ? `What's new in Drop ${esc(WHATS_NEW.release || WHATS_NEW.version)}` : 'Welcome to Drop'}</div>
          <h1 class="in-title">${wn ? esc(WHATS_NEW.lead) : 'Every store. Every parcel.'}</h1>
          <p class="in-lead">${wn ? esc(WHATS_NEW.sub) : 'Shop hundreds of stores in one place, save anything and watch its price, and track every parcel.'}</p>
          <div class="in-fine">${wn ? esc(WHATS_NEW.fine || `Version ${WHATS_NEW.version}.`) : `No account needed. Nothing leaves this ${WEB() ? 'browser' : 'computer'} except what you open.`}</div></div>
        <div class="in-main"><div class="in-cards">${items.map(([c, ic, t, d], i) => `<div class="in-card" style="--c:${c};--i:${i}"><em>${String(i + 1).padStart(2, '0')}</em><div><b>${t}</b><p>${d}</p></div><span>${ic}</span></div>`).join('')}</div>
          <div class="in-acts"><button class="btn btn-solid big in-go" data-intro-done>${wn ? "Let's go" : 'Start shopping'}${I.fwd}</button>${!WEB() ? `<button class="btn big in-go" data-intro-switch>${shopMark()}Switch from Shop</button>` : ''}</div></div>
      </div>`;
    { const h = $('.in-title', el); if (h && !still()) h.innerHTML = h.textContent.trim().split(/\s+/).map((w, i) => `<span class="w" style="--w:${i}">${esc(w)}</span>`).join(' '); }
    el.hidden = false; el.className = 'intro ' + kind; syncBrowser(); cue('sheet');
    requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('play')));
    setTimeout(() => kick($('.in-bag', el), 0.6, 0.4), S.motion === 'off' ? 0 : 260);
    return new Promise(res => { el.onclick = (e) => { const sw = e.target.closest('[data-intro-switch]'); if (sw || e.target.closest('[data-intro-done]')) { if (sw) setTimeout(() => startSwitch('shop'), outMs(340)); el.onclick = null; el.classList.add('out'); setTimeout(() => { el.hidden = true; el.innerHTML = ''; el.className = 'intro'; syncBrowser(); res(); }, outMs(320)); } }; });
  }

  // ---------- toasts ----------
  // act: { label, run } adds a button (1.7: Undo); a toast with one stays a little longer and goes once it is used
  function toast(msg, kind = 'ok', goTo = '', act = null) {
    const t = document.createElement('div');
    t.className = 'toast ' + kind;
    t.innerHTML = `<span class="t-orb">${kind === 'bad' ? I.x : kind === 'info' ? I.spark : I.check}</span><span>${esc(msg)}</span>${goTo ? `<button class="lnk" data-go="${esc(goTo)}">View</button>` : ''}${act ? `<button class="btn small t-act">${esc(act.label)}</button>` : ''}`;
    const box = $('#toasts');
    box.appendChild(t); while (box.children.length > 3) box.firstElementChild.remove();
    const bye = () => { if (t.classList.contains('out')) return; t.classList.add('out'); setTimeout(() => t.remove(), outMs(320)); };
    if (act) t.querySelector('.t-act').addEventListener('click', async (e) => { e.stopPropagation(); bye(); try { await act.run(); } catch (er) { toast(errText(er), 'bad'); } });
    setTimeout(bye, kind === 'bad' ? 6000 : act ? 7000 : 3800);
  }
  // 1.7: removing is instant and can be undone (no "are you sure" first)
  async function removeSavedUndo(it) {
    const at = S.saved.findIndex(s => s.id === it.id);
    setSaved(await G.removeSaved(it.id)); if (S.view === 'saved') render();
    toast('Removed from Saved', 'ok', '', { label: 'Undo', run: async () => { setSaved(await G.restoreSaved(it, at)); if (S.view === 'saved') render(); toast('Back in Saved'); } });
  }
  async function removeOrderUndo(id) {
    const o = S.orders.find(x => x.id === id), raw = S.ordersRaw ? S.ordersRaw.find(x => x.id === id) : null;
    const at = S.orders.findIndex(x => x.id === id);
    await G.removeOrder(id); closeSheet();
    toast('Order removed', 'ok', '', { label: 'Undo', run: async () => { await G.restoreOrder(raw || o, at); toast('Order is back'); } });
  }

  // ---------- tracking box (Orders) ----------
  async function detectInto(input, det) {
    const v = input.value.trim();
    if (!v) { det.textContent = ''; det.className = 'tk-det'; return; }
    const f = await G.parse(v).catch(() => null);
    det.textContent = f ? f.carrierName : 'Not a tracking number yet';
    det.className = 'tk-det' + (f ? ' ok' : ' no');
  }
  async function trackInput(v) {
    v = String(v || '').trim(); if (!v) return;
    try {
      const o = await G.track(v);
      toast(o.added ? `Tracking ${o.number} with ${o.carrierName}` : 'Already tracking that one', 'ok');
      S.ordersTab = 'active'; S.view === 'orders' ? render() : go('orders');
      setTimeout(() => { const c = document.querySelector(`[data-oid="${CSS.escape(o.id)}"]`); if (c) { c.scrollIntoView({ block: 'center' }); c.classList.add('flash'); } }, 200);
      return true;
    } catch (e) { toast(errText(e), 'bad'); return false; }
  }

  // ---------- clicks ----------
  document.addEventListener('click', async (e) => {
    const t = e.target.closest('button, [data-open-url], [data-store], [data-tab], [data-oid].compact, [data-sopen-saved], .nav-btn');
    if (!t || t.closest('#dlg') || t.closest('#intro') || t.closest('#cmd')) return;
    const d = t.dataset;
    if (window.DropAccount && DropAccount.click(t, d, e)) return; // Settings, Account and sync (account.js)
    if (t.matches('.nav-btn')) { go(d.view); return; }
    if ('cmd' in d) { openCmd(); return; }
    if (d.setjump) { const el = document.getElementById(d.setjump); if (el) el.scrollIntoView({ block: 'start' }); return; }
    if (d.go) { go(d.go); return; }
    if ('back' in d) { back(); return; }
    if ('immOpen' in d) { immOpen(S.pp ? S.pp.img : 0); return; }
    if (d.pp) { const ph = photoOf(t); morph([[ph, 'drop-photo', ppPhoto]], () => { openProduct(d.pp); }); return; }
    if (d.psave) { e.stopPropagation(); kick(t, 0.6, 0.3); if (!S.savedKeys.has(d.psave)) flyToSaved(t); toggleSave(d.psave); return; }
    if (d.sopen) { e.stopPropagation(); if (S.view === 'store' && S.st && S.st.domain === d.sopen) return; openNativeStore(d.sopen); return; }
    if (d.sopenSaved && !e.target.closest('.ibtn')) { openSaved(d.sopenSaved); return; }
    if (d.fcat != null) { setFeedCat(d.fcat); if ('ctop' in d) { const f = $('#feed-cats'); if (f) view.scrollTo({ top: Math.max(0, f.offsetTop - 90), behavior: still() ? 'auto' : 'smooth' }); } return; }
    if (d.hdot != null) { heroTo(+d.hdot); return; }
    if ('hpause' in d) { heroPause(); return; }
    if (d.shelf) { const sh = t.closest('.shelf-sec') && $('.shelf', t.closest('.shelf-sec')); if (sh) sh.scrollBy({ left: +d.shelf * sh.clientWidth * 0.8, behavior: still() ? 'auto' : 'smooth' }); return; }
    if ('feedRetry' in d) { S.feed.done = false; S.feed.err = false; S.feed.cursor = S.feed.items.length ? S.feed.cursor : 0; if (!S.feed.items.length) { const g = $('#feed'); if (g) g.innerHTML = skelHTML(12); } loadFeed(); return; }
    if ('stMore' in d) { loadStore(); return; }
    if ('stKind' in d) { if (S.st) { S.st.kind = d.stKind; renderStore(); stStream(); } return; }
    if ('stClear' in d) { if (S.st) { S.st.results = null; S.st.q = ''; S.st.searching = false; renderStore(); } return; }
    if (d.visit) { openStore(d.visit); return; }
    if (d.ov != null) { const T = S.pp; if (!T) return; T.sel[+d.ov] = d.val; paintInfo(); const v = curVariant(); if (v && v.image) { const i = [...new Set([v.image, ...(T.p.images || [])])].indexOf(v.image); if (i >= 0) galTo(0); } return; }
    if (d.qty) { const T = S.pp; if (!T) return; T.qty = Math.max(1, Math.min(20, T.qty + +d.qty)); paintInfo(); return; }
    if ('buy' in d) { buy(); return; }
    if (d.gal) { galTo((S.pp ? S.pp.img : 0) + +d.gal); return; }
    if (d.thumb) { galTo(+d.thumb); return; }
    if ('webDl' in d) { if (window.dropWeb) window.dropWeb.download(); return; }
    if (d.tclose) { e.stopPropagation(); G.closeTab(+d.tclose); return; }
    if (d.tab) { G.activate(+d.tab); return; }
    if ('newtab' in d) { const a = $('#addr'); if (a) { a.value = ''; a.dataset.newtab = '1'; a.focus(); } return; }
    if (d.nav) { const tb = activeTab(); if (tb) G.nav(tb.id, d.nav); return; }
    if ('split' in d) { const on = await G.split(!S.tabs.split); S.tabs.split = on; paintBrowser(); return; }
    if (d.fav) {
      e.stopPropagation(); const on = !S.favs.includes(d.fav); S.favs = await G.favorite(d.fav, on);
      if ('follow' in d) { renderStore(); toast(on ? 'Following. Its products come first in Discover.' : 'Unfollowed'); } else { t.classList.toggle('on', on); t.innerHTML = heart(on); kick(t, 0.8, 0.5); }
      S.feed = { cat: S.feed.cat, items: [], cursor: 0, done: false, loading: false, err: false }; // the feed starts again with this store in its place
      if (S.storeCat === 'fav' && S.view === 'stores') render();
      return;
    }
    if (d.store && !e.target.closest('.ibtn')) { const tile = t.matches('.stile, .stc') ? t : null; morph([[tile, 'drop-store', () => $('.st-head')]], () => { openNativeStore(d.store); }); return; }
    if (d.saveTab) { try { const it = await G.save(+d.saveTab); toast(`Saved ${it.name}`, 'ok', 'saved'); } catch (err) { toast(errText(err), 'bad'); } return; }
    if (d.saveRecent) { e.stopPropagation(); try { const it = await G.saveRecent(d.saveRecent); toast(`Saved ${it.name}`, 'ok', 'saved'); } catch (err) { toast(errText(err), 'bad'); } return; }
    if (d.trackTab) { try { const o = await G.trackTab(+d.trackTab); toast(`Tracking ${o.number}`, 'ok', 'orders'); } catch (err) { toast(errText(err), 'bad'); } return; }
    if (d.openUrl && !e.target.closest('.ibtn')) { openURL(d.openUrl, { background: e.metaKey || e.ctrlKey }); return; }
    if (d.check) { t.classList.add('spinning'); await G.checkSaved([d.check]).catch(() => {}); t.classList.remove('spinning'); toast('Price checked'); return; }
    if (d.notify) { const it = S.saved.find(s => s.id === d.notify); if (it) await G.updateSaved(it.id, { notify: it.notify === false }); return; }
    if (d.unsave) { const it = S.saved.find(s => s.id === d.unsave); if (it) await removeSavedUndo(it); return; }
    if ('scol' in d) { S.savedCol = d.scol; render(); return; }
    if ('savedqClear' in d) { S.savedQ = ''; render(); return; }
    if ('export' in d) { exportData(); return; }
    if ('import' in d) { importData(); return; }
    if ('keys' in d) { keySheet(); return; }
    if (d.ssort) { S.savedSort = d.ssort; render(); return; }
    if ('newcol' in d) { const n = await newCollection(); if (n) { S.savedCol = n; render(); } return; }
    if ('checkAll' in d) { t.disabled = true; toast('Checking every saved price', 'info'); await G.checkSaved(null).catch(() => {}); t.disabled = false; toast('Prices are up to date'); return; }
    if (d.cat != null && t.matches('.chip')) { S.storeCat = d.cat; S.storeShown = STORE_PAGE; render(); return; }
    if (d.moreStores) { const y = view.scrollTop; S.storeShown += STORE_PAGE * 2; render(); view.scrollTop = y; return; }
    if (d.otab) { S.ordersTab = d.otab; render(); return; }
    if (d.oopen) { closeSheet(); await G.openOrder(d.oopen); if (!WEB()) go('shop'); return; }
    if ('orefresh' in d) { t.disabled = true; t.classList.add('spinning'); await G.refreshOrder(d.orefresh || null).catch(() => {}); t.classList.remove('spinning'); t.disabled = false; toast(d.orefresh ? 'Checked with the carrier' : 'Every parcel checked'); return; }
    if (d.odetail) { openOrderSheet(d.odetail); return; }
    // 1.7.1 search: filters, sort, more, and a related search
    if (d.switch) { startSwitch(d.switch); return; }
    if ('switchRead' in d) { readSwitch(); return; }
    if ('switchCancel' in d) { S.switching = null; render(); return; }
    if (d.sf && S.srch) { const R = S.srch, [k, v] = d.sf.split(/:(.*)/); if (k === 'clear') R.f = {}; else if (k === 'sale' || k === 'stock') R.f[k] = !R.f[k]; else if (k === 'price') R.f.band = R.f.band === +v ? null : +v; else R.f[k] = R.f[k] === v ? '' : v; R.shown = 48; paintSearch(); return; }
    if (d.srsort && S.srch) { S.srch.sort = d.srsort; paintSearch(); return; }
    if ('srmore' in d && S.srch) { S.srch.shown += 48; paintSearch(); return; }
    if (d.sq) { runQuery(d.sq); return; }
    if (d.oarch) { const o = S.orders.find(x => x.id === d.oarch); if (o) { await G.updateOrder(o.id, { archived: !o.archived }); toast(o.archived ? 'Moved back to On the way' : 'Archived'); closeSheet(); } return; }
    if (d.odelivered) { await G.updateOrder(d.odelivered, { delivered: true }); closeSheet(); toast('Marked as delivered'); return; }
    if (d.oremove) { await removeOrderUndo(d.oremove); return; }
    if (d.copy) { e.stopPropagation(); await G.copy(d.copy); toast('Tracking number copied'); return; }
    if (d.oid && t.matches('.compact')) { openOrderSheet(d.oid); return; }
    if ('paste' in d) { const f = await G.clipboard(); const inp = $('#track-in'); if (f && inp) { inp.value = S.trackVal = f.text; detectInto(inp, $('#track-det')); } else toast('No tracking number on the clipboard', 'info'); return; }
    if ('sclose' in d) { closeSheet(); return; }
    if ('openAll' in d && S.lastSearch) { for (const u of [S.lastSearch.web, ...S.lastSearch.stores.map(s => s.url)]) await G.openTab(u, { active: false }).catch(() => {}); await G.openTab(S.lastSearch.web, { active: true }).catch(() => {}); go('shop'); return; }
    if ('compare' in d && S.lastSearch) { const st = S.lastSearch.stores; const a = st[0] ? st[0].url : S.lastSearch.web, b = st[1] ? st[1].url : S.lastSearch.web; await G.openTab(a, { active: true }); await G.openTab(b, { active: true }); S.tabs.split = await G.split(true); go('shop'); return; }
    if (d.unpick) { S.searchStores = S.searchStores.filter(x => x !== d.unpick); G.setting('searchStores', S.searchStores).then(s => { S.settings = s; }); render(); return; }
    if (d.pick) { if (!S.searchStores.includes(d.pick)) S.searchStores = [...S.searchStores, d.pick].slice(0, 12); G.setting('searchStores', S.searchStores).then(s => { S.settings = s; }); render(); return; }
    if (d.set) { const on = !t.classList.contains('on'); t.classList.toggle('on', on); S.settings = await G.setting(d.set, on); if (d.set === 'personalise') { S.because = null; S.feed = { cat: S.feed.cat, items: [], cursor: 0, done: false, loading: false, err: false }; } return; }
    if (d.every) { S.settings = await G.setting('priceEveryH', +d.every); render(); return; }
    if (d.engine) { S.settings = await G.setting('engine', d.engine); render(); return; }
    if (d.appear) { applyAppearance(d.appear); render(); return; }
    if (d.accent) { applyAccent(d.accent); render(); return; }
    if (d.motion) { setMotion(d.motion); render(); return; }
    if ('sounds' in d) { S.sounds = !S.sounds; store.set('drop-sounds', S.sounds); render(); if (S.sounds && window.UISounds) UISounds.toggle(true); return; }
    if ('checkNow' in d) { G.checkNow(); toast('Checking prices and parcels', 'info'); return; }
    if (d.clear) {
      const what = { taste: 'what Drop learned about your taste', saved: 'every saved item', orders: 'every order', recent: 'recently viewed', site: 'every store sign-in and cart', all: 'everything in Drop' }[d.clear];
      if (await dialog({ ic: 'var(--bad)', icon: I.trash, title: 'Clear ' + what + '?', lead: 'This cannot be undone.', buttons: [{ label: 'Cancel', cls: 'btn-ghost', value: false }, { label: 'Clear', cls: 'btn-warn', value: true }] })) { await G.clear(d.clear); if (d.clear === 'taste' || d.clear === 'all') S.because = null; if (d.clear === 'all') { S.favs = []; S.settings = await G.settings(); } toast('Cleared'); render(); }
      return;
    }
    if ('clearRecent' in d) { await G.clear('recent'); return; }
    if ('updCheck' in d) { const u = await G.updCheck().catch(() => null); if (u && u.status === 'uptodate') toast(`Drop ${S.info.version} is the newest version`); return; }
    if ('curpick' in d) { currencyPicker(); return; }
    if ('whatsnew' in d) { intro('whatsnew'); return; }
    if ('liveBuiltin' in d) { liveChoose(true); return; }
    if ('liveOn' in d) { liveChoose(false); return; }
    if ('welcome' in d) { intro('welcome'); return; }
  });
  document.addEventListener('change', async (e) => {
    const t = e.target;
    if (t.id === 'snd-vol') { if (window.UISounds) UISounds.play('click'); return; }
    if (t.dataset.swpick && S.swPick) { S.swPick[t.dataset.swpick] = t.checked; return; }
    if (t.id === 'store-cc') { S.storeShown = STORE_PAGE; S.storeCountry = t.value; store.set('drop-country', t.value); render(); return; }
    if (t.dataset.col) { let v = t.value; if (v === '__new') { v = await newCollection(); if (!v) { render(); return; } } await G.updateSaved(t.dataset.col, { collection: v }); toast(v ? `Moved to ${v}` : 'Removed from the collection'); }
  });
  let storeQT = null;
  document.addEventListener('input', (e) => {
    const t = e.target;
    if (t.id === 'snd-vol') { S.soundVol = Math.max(0.05, Math.min(1, +t.value / 100)); store.set('drop-sound-vol', S.soundVol); return; }
    if (t.id === 'store-q') { clearTimeout(storeQT); storeQT = setTimeout(() => { S.storeQ = t.value; S.storeShown = STORE_PAGE; render(); }, 120); return; }
    if (t.id === 'track-in') { S.trackVal = t.value; detectInto(t, $('#track-det')); return; }
    if (t.id === 'pick-in') {
      const q = t.value.toLowerCase().trim(), box = $('#pick-sug');
      const hits = q ? S.stores.filter(s => !S.searchStores.includes(s.domain) && (s.name.toLowerCase().includes(q) || s.domain.includes(q))).slice(0, 6) : [];
      box.innerHTML = hits.map(s => `<button class="chip" data-pick="${esc(s.domain)}">${logoHTML(s.domain, s.name, 'xs')}${esc(s.name)}</button>`).join(''); hydrate(box);
    }
  });
  document.addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    if (f.id === 'anystore') { const v = $('#anystore-in').value.trim(); if (v) openURL(v); return; }
    if (f.id === 'track-f') { const inp = $('input', f); if (await trackInput(inp.value)) { inp.value = ''; S.trackVal = ''; } return; }
    if (f.id === 'st-search') {
      const T = S.st, q = $('#st-q').value.trim(); if (!T) return;
      if (!T.native) { if (q) { const u = WEB() ? null : (await G.searchUrls(q, [T.domain]).catch(() => null)); openURL(u && u.stores[0] ? u.stores[0].url : 'https://' + T.domain + '/'); } return; }
      if (!q) { T.results = null; T.q = ''; renderStore(); return; }
      // 1.10.5: what is already on the page shows at once (a typo is forgiven), then the store's whole catalogue fills in;
      // the kind being looked at (Gloves) comes first, and nothing needs "Show more" first
      const kindFirst = (l) => (T.kind ? [...l.filter(p => p.type === T.kind), ...l.filter(p => p.type !== T.kind)] : l);
      const here = kindFirst(SR.rank(T.items, q));
      T.q = q; T.results = here; T.searching = true; renderStore();
      if (!here.length) { const g = $('#sgrid'); if (g) g.innerHTML = skelHTML(8); }
      const r = await G.shopSearch(q, T.domain, T.kind || '').catch(() => []);
      if (S.st === T && T.q === q) {
        const seen = new Set(), all = [];
        for (const p of [...here, ...(r || [])]) if (p && !seen.has(p.key)) { seen.add(p.key); all.push(p); }
        T.searching = false; T.results = kindFirst(all); renderStore();
      }
      return;
    }
    if (f.id === 'addr-f') {
      const a = $('#addr'), v = a.value.trim(); if (!v) return;
      const tb = activeTab();
      if (a.dataset.newtab || !tb) { delete a.dataset.newtab; try { await G.go(null, v); } catch (err) { toast(errText(err), 'bad'); } } else G.go(tb.id, v);
      a.blur(); G.focusPage().catch(() => {});
    }
  });
  $('#sheet-back').addEventListener('click', closeSheet);
  // a picture that fails to load just goes away (the placeholder behind it shows)
  document.addEventListener('error', (e) => { const t = e.target; if (t && t.tagName === 'IMG' && t.hasAttribute('data-drop-img')) { const l = t.closest('.logo-t'); if (l) l.classList.remove('on'); t.remove(); } }, true);

  // ---------- the top search: products everywhere, a store address, or a tracking number ----------
  // 1.6: it opens as a command panel over the screen (Cmd K, or the search in the masthead)
  const qEl = $('#q'), cmd = $('#cmd');
  // 1.7.1: as you type, the panel suggests. 1.9.2: search for what you typed, your recent searches that contain it, and
  // product titles that really came back in searches (never guesses or unrelated searches)
  function cmdSuggest(v) {
    const n = SR.norm(v); if (!n) return '';
    const recent = (S.recentQ || []).filter(x => SR.norm(x).includes(n) && SR.norm(x) !== n).slice(0, 3);
    const titles = n.length > 1 ? SR.suggest(v, S.seenTitles || [], { n: 5 }).filter(t => !recent.some(r => SR.norm(r) === t)) : [];
    const o = (q, ic = I.search, sub = '') => `<button class="cmd-o" data-cmdq="${esc(q)}">${ic}<span>${esc(q)}</span>${sub ? `<small>${esc(sub)}</small>` : ''}</button>`;
    return `<div class="cmd-sec"><div class="eye">Search</div>${o(v.trim(), I.search, 'Every store at once')}${recent.map(q => o(q, I.reload, 'Recent')).join('')}${titles.map(t => o(t, I.search, 'Product')).join('')}</div>`;
  }
  function cmdBody() {
    const typed = qEl.value.trim(); if (typed) return cmdSuggest(typed);
    const follows = S.favs.map(storeOf).filter(Boolean).slice(0, 6);
    const recent = (S.recentQ || []).slice(0, 4);
    return `${recent.length ? `<div class="cmd-sec"><div class="eye">Recent searches</div>${recent.map(q => `<button class="cmd-o" data-cmdq="${esc(q)}">${I.search}<span>${esc(q)}</span></button>`).join('')}</div>` : ''}
      <div class="cmd-sec"><div class="eye">Browse</div><div class="cmd-cats">${FEED_CATS.slice(1, 8).map(([id, n]) => `<button class="chip" data-cmdcat="${id}">${esc(n)}</button>`).join('')}</div></div>
      ${follows.length ? `<div class="cmd-sec"><div class="eye">Your stores</div><div class="cmd-cats">${follows.map(s => `<button class="chip" data-store="${esc(s.domain)}">${logoHTML(s.domain, s.name, 'xs')}${esc(s.name)}</button>`).join('')}</div></div>` : ''}
      <div class="cmd-sec tips"><div class="eye">Also works</div><div class="cmd-tip">${I.box}<span>Paste a tracking number to follow the parcel</span></div><div class="cmd-tip">${I.globe}<span>Type a store address, like allbirds.com, to open it</span></div></div>`;
  }
  let cmdTok = 0;
  function openCmd() { cmdTok++; cmd.classList.remove('out'); if (!cmd.hidden) { qEl.focus(); qEl.select(); return; } $('#cmd-body').innerHTML = cmdBody(); hydrate(cmd); cmd.hidden = false; syncBrowser(); qEl.focus(); qEl.select(); }
  function closeCmd() { if (cmd.hidden || cmd.classList.contains('out')) return; const tk = ++cmdTok; qEl.blur(); cmd.classList.add('out'); setTimeout(() => { if (tk !== cmdTok) return; cmd.hidden = true; cmd.classList.remove('out'); syncBrowser(); }, outMs(200)); }
  $('#q-trig').addEventListener('click', openCmd);
  cmd.addEventListener('click', (e) => {
    if (e.target === cmd) { closeCmd(); return; }
    const b = e.target.closest('[data-cmdq], [data-cmdcat], [data-store]'); if (!b) return;
    e.stopPropagation();
    if (b.dataset.cmdq) { qEl.value = b.dataset.cmdq; $('#search-f').requestSubmit(); return; }
    closeCmd();
    if (b.dataset.cmdcat != null) { go('home'); setFeedCat(b.dataset.cmdcat); return; }
    openNativeStore(b.dataset.store);
  });
  $('#search-f').addEventListener('submit', async (e) => {
    e.preventDefault();
    const v = qEl.value.trim(); if (!v) return;
    closeCmd();
    const f = await G.parse(v).catch(() => null);
    if (f) { qEl.value = ''; trackInput(v); return; }
    if (/^(https?:\/\/)?[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}(\/\S*)?$/i.test(v)) { qEl.value = ''; const s = S.stores.find(x => x.domain === v.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, '')); if (s && s.shopify) openNativeStore(s.domain); else openURL(v); return; }
    runQuery(v); qEl.blur();
  });
  function runQuery(v) {
    S.recentQ = [v, ...(S.recentQ || []).filter(x => x.toLowerCase() !== v.toLowerCase())].slice(0, 6); store.set('drop-recent-q', S.recentQ);
    if (S.srch && S.srch.q !== v) S.srch = null;
    S.searchQ = v; S.searchStores = S.searchStores || defaultSearchStores(); if (S.view !== 'search') push('search'); lastKey = ''; render();
  }
  $('#clear').addEventListener('click', (e) => { e.preventDefault(); qEl.value = ''; $('#clear').hidden = true; qEl.focus(); });
  qEl.addEventListener('input', () => { $('#clear').hidden = !qEl.value; if (!cmd.hidden) { const b = $('#cmd-body'); b.innerHTML = cmdBody(); hydrate(b); } });
  // 1.7: Cmd 1 to 5 jump between sections, Cmd , opens Settings, Cmd / (or ? on its own) shows every shortcut
  const SECTIONS = ['home', 'stores', 'saved', 'orders', 'settings'];
  function keys(k) {
    if (k === 'k') { openCmd(); return true; }
    if (/^[1-5]$/.test(k)) { closeCmd(); go(SECTIONS[+k - 1]); return true; }
    if (k === ',') { closeCmd(); go('settings'); return true; }
    if (k === '/') { keySheet(); return true; }
    if (WEB()) return false;
    if (k === 't') { go('shop'); setTimeout(() => { const a = $('#addr'); if (a) { a.value = ''; a.dataset.newtab = '1'; a.focus(); } }, 30); return true; }
    if (k === 'l') { if (S.view !== 'shop') go('shop'); setTimeout(() => { const a = $('#addr'); if (a) { a.focus(); a.select(); } }, 30); return true; }
    const tb = activeTab();
    if (S.view === 'shop' && tb) {
      if (k === 'w') { G.closeTab(tb.id); return true; }
      if (k === 'r') { G.nav(tb.id, 'reload'); return true; }
      if (k === '[') { G.nav(tb.id, 'back'); return true; }
      if (k === ']') { G.nav(tb.id, 'fwd'); return true; }
    }
    if (k === '[' && S.hist.length) { back(); return true; }
    return false;
  }
  const mk = () => (isMac() ? 'Cmd' : 'Ctrl');
  function keySheet() {
    const rows = [['Search products, stores and parcels', [mk(), 'K']], ['Discover, Stores, Saved, Orders, Settings', [mk(), '1 to 5']], ['Settings', [mk(), ',']],
      ...(WEB() ? [] : [['New tab in the browser', [mk(), 'T']], ['Type an address', [mk(), 'L']], ['Close the tab', [mk(), 'W']], ['Reload the page', [mk(), 'R']], ['Forward in the browser', [mk(), ']']]]),
      ['Back', [mk(), '[']], ['Close a panel, or go back', ['Esc']], ['These shortcuts', ['?']]];
    dialog({ icon: I.keyboard, title: 'Keyboard shortcuts', lead: 'Drop without the mouse.', body: `<div class="keys">${rows.map(([t, k]) => `<div class="key-r"><span>${esc(t)}</span><span class="kc">${k.map(x => `<kbd>${esc(x)}</kbd>`).join('')}</span></div>`).join('')}</div>`, buttons: [{ label: 'Done', cls: 'btn-solid', value: true }], wide: true });
  }
  async function exportData() {
    try { const r = await G.exportData(); if (r) toast(`Exported ${plural(r.saved, 'saved item')} and ${plural(r.orders, 'order')}`); } catch (e) { toast(errText(e), 'bad'); }
  }
  async function importData() {
    try {
      const r = await G.importData(); if (!r) return;
      S.favs = await G.favorites(); S.settings = await G.settings(); setSaved(await G.saved()); S.orders = await G.orders();
      toast(r.saved || r.orders || r.favorites ? `Added ${plural(r.saved, 'saved item')}, ${plural(r.orders, 'order')} and ${plural(r.favorites, 'store')}` : 'Everything in that file is already here', 'ok');
      render();
    } catch (e) { toast(errText(e), 'bad'); }
  }
  document.addEventListener('keydown', (e) => {
    if (e.key === '?' && !e.metaKey && !e.ctrlKey && !e.altKey && !/INPUT|SELECT|TEXTAREA/.test((document.activeElement || {}).tagName || '') && $('#dlg').hidden !== false) { e.preventDefault(); keySheet(); return; }
    if (immOn()) { if (e.key === 'Escape') { e.preventDefault(); immClose(); return; } if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); immTo(IM.i + (e.key === 'ArrowRight' ? 1 : -1)); return; } }
    if (e.key === 'Escape') { if (!cmd.hidden) closeCmd(); else if (!$('#sheet').hidden) closeSheet(); else if (S.hist.length && !/INPUT|SELECT|TEXTAREA/.test((document.activeElement || {}).tagName || '')) back(); return; }
    const mod = isMac() ? e.metaKey : e.ctrlKey;
    if (mod && !e.altKey && keys(e.key.toLowerCase(), e.shiftKey)) e.preventDefault();
  });
  G.onKey(({ key, shift }) => keys(key, shift));

  // ---------- live data from main: patch what is on screen, do not rebuild the feed ----------
  let rT = null;
  const rerender = (views) => { if (views.includes(S.view)) { clearTimeout(rT); rT = setTimeout(render, 60); } badges(); };
  const patchHomeTop = () => { if (S.view !== 'home') return; clearTimeout(rT); rT = setTimeout(() => { const el = $('#home-top'); if (el) { el.innerHTML = homeTopHTML(); hydrate(el); } }, 60); };
  G.onTabs((st) => { const had = S.tabs.tabs.length; S.tabs = st; badges(); if (S.view === 'shop') paintBrowser(had === 0 || st.tabs.length === 0); });
  G.onSaved((l) => { setSaved(l); if (S.view === 'home') patchHomeTop(); rerender(['saved']); });
  G.onOrders((l) => { S.orders = l; if (!$('#sheet').hidden) { const id = $('#sheet [data-oremove]'); if (id && !l.some(o => o.id === id.dataset.oremove)) closeSheet(); } if (S.view === 'home') patchHomeTop(); rerender(['orders']); });
  G.onRecent((l) => { S.recent = l; rerender(['saved']); });
  G.onToast((t) => toast(t.msg, t.kind || 'ok', t.go || ''));
  G.onGoto((g) => { if (g && g.view) { go(g.view); if (g.view === 'orders' && g.id) setTimeout(() => openOrderSheet(g.id), 300); } });
  G.onBusy((b) => { S.busy = b; badges(); const l = $('#busy-line'); if (l) l.textContent = b ? 'Checking now' : 'Prices and parcels, right away.'; });

  // ---------- the update card and the restart screen ----------
  let UPD = {};
  const fmtBytes = (n) => { if (!n) return '0 MB'; const u = ['B', 'KB', 'MB', 'GB']; let i = 0; while (n >= 1024 && i < 3) { n /= 1024; i++; } return (i >= 2 ? n.toFixed(1) : Math.round(n)) + ' ' + u[i]; };
  function renderUpd(u) {
    if (!u) return;
    UPD = u;
    const card = $('#self-card'), btn = $('#self-btn'), alt = $('#self-alt');
    const v = String(u.latest || '').replace(/^v/, ''), s = u.status;
    const show = ['available', 'downloading', 'unpacking', 'ready'].includes(s) || (s === 'error' && !card.hidden);
    const was = card.hidden;
    if (show && card.hidden) card.hidden = false;
    if (!show && s !== 'installing') card.hidden = true;
    if (was !== card.hidden) requestAnimationFrame(syncBrowser);
    const pct = s === 'ready' || s === 'unpacking' ? 100 : s === 'downloading' ? (u.progress || 0) : 0;
    card.classList.toggle('calm', s === 'available' || s === 'error' || s === 'ready');
    $('#self-fill').style.transform = `scaleX(${pct / 100})`;
    $('#self-arc').style.strokeDashoffset = String(100 - pct);
    const T = {
      available: ['New version', `Drop ${v}`, 'Ready to download in the background.', 'Download', ''],
      downloading: ['Downloading', `Drop ${v}`, u.size ? `${fmtBytes(u.bytes || 0)} of ${fmtBytes(u.size)}${u.speed ? ' · ' + fmtBytes(u.speed) + '/s' : ''}` : 'Starting the download', '', 'Cancel'],
      unpacking: ['Almost there', `Checking ${v}`, 'Unpacking and verifying the download.', '', ''],
      ready: ['Ready to install', `Drop ${v} is here`, 'Restart to switch. Your tabs, carts and sign-ins stay.', 'Restart now', ''],
      installing: ['Updating', 'Restarting Drop', '', '', ''],
      error: ['Update paused', 'The update hit a snag', u.error ? String(u.error).slice(0, 90) : 'Try again in a moment.', 'Try again', ''],
    }[s];
    if (T) { $('#self-eye').textContent = T[0]; $('#self-title').textContent = T[1]; $('#self-sub').textContent = T[2]; btn.textContent = T[3]; btn.hidden = !T[3]; btn.disabled = false; alt.textContent = T[4]; alt.hidden = !T[4]; }
    if (s === 'ready' && !card.dataset.ready) { card.dataset.ready = '1'; kick(btn, 0.8, 0.5); }
    const rs = $('#restart');
    if (s === 'installing') { $('#rs-num').textContent = v; $('#rs-sub').textContent = v ? `Back in a few seconds with Drop ${v}` : 'Back in a few seconds'; rs.hidden = false; G.browserRect(null).catch(() => {}); } else rs.hidden = true;
    if (u.justUpdated && !S.greeted) {
      S.greeted = true;
      setTimeout(() => toast(`Updated to Drop ${u.justUpdated}`), 900);
      const vv = String(u.justUpdated).split('.').slice(0, 2).join('.');
      // once per release: 1.6.1 shows to people who saw 1.6.0's screen too (the key is the exact version)
      const seenKey = 'drop-seen-' + (WHATS_NEW.release && String(u.justUpdated) === WHATS_NEW.release ? WHATS_NEW.release : vv);
      if (vv === WHATS_NEW.version && !store.get(seenKey, false)) { store.set(seenKey, true); store.set('drop-welcomed', true); setTimeout(() => intro('whatsnew'), 1400); }
    }
  }
  G.onUpdater(renderUpd);
  if (G.onRates) G.onRates((r) => { S.rates = r; render(); });
  $('#self-btn').addEventListener('click', () => { if (UPD.status === 'error') { G.updCheck().catch(() => {}); return; } $('#self-btn').disabled = true; G.updInstall().catch(() => {}); });
  $('#self-alt').addEventListener('click', () => { if (UPD.status === 'downloading') G.updCancel().catch(() => {}); });

  // ---------- boot ----------
  (async () => {
    S.info = await G.info();
    S.recentQ = store.get('drop-recent-q', []);
    document.body.classList.add(S.info.web ? 'web' : isMac() ? 'mac' : 'win');
    $('#kbd').textContent = isMac() ? 'Cmd K' : 'Ctrl K'; const ce = $('#cmd-enter'); if (ce) ce.textContent = isMac() ? 'Return' : 'Enter';
    if (S.info.web) { const n = $('#nav-shop'); if (n) n.hidden = true; }
    if (S.appearance !== 'system') G.appearance(S.appearance).catch(() => {});
    const [d, favs, saved, orders, recent, settings, tabs] = await Promise.all([G.stores(), G.favorites(), G.saved(), G.orders(), G.recent(), G.settings(), G.tabs()]);
    if (typeof d.json === 'string') d.stores = JSON.parse(d.json); // 1.10.6: the app sends the directory as one string (fast over IPC)
    if (typeof d.logos === 'string') d.logos = d.logos ? d.logos.split('\n') : [];
    Object.assign(S, { stores: d.stores, cats: d.categories, countries: d.countries, engines: d.engines, logos: new Set(d.logos || []), favs, orders, recent, settings, tabs });
    setSaved(saved);
    if (window.DropAccount) DropAccount.init({ G, S, esc, errText, toast, dialog, render, go, I, WEB }); // sign in with Google and sync
    S.rates = G.rates ? await G.rates().catch(() => null) : null;
    S.live = G.liveUI ? await G.liveUI().catch(() => null) : null;
    if (QS.get('live') === '1') S.greeted = true;   // reloaded onto a new interface: no second "Updated to" toast
    badges(); render();
    liveRestore();
    // 1.10, the web: the big directory arrives in chunks after the first paint; the Stores screen and logos catch up
    // 1.10.2: every "N stores" catches up when the rest arrives: the search panel's footer (badges), the Stores screen,
    // Discover's store shelf ("Find more") and an empty hero ("Fresh from N stores")
    const storesGrew = () => {
      S.mono = null; badges();
      if (S.view === 'stores') { lastKey = ''; render(); return; }
      if (S.view !== 'home') return;
      const top = $('#home-top'); if (top) { top.innerHTML = homeTopHTML(); hydrate(top); }
      if ($('#hero .hs.sk')) paintHero();
    };
    if (G.onStores) G.onStores(storesGrew);
    // the app: the big directory comes as one string after the first paint, read here into the same list
    if (G.storesMore) setTimeout(() => G.storesMore().then(t => {
      let n = 0;
      for (const line of String(t || '').split('\n')) { const [name, domain, cat, cc] = line.split('|'); if (!name || !domain || !cat || line[0] === '#') continue; S.stores.push({ name, domain, cat, countries: cc ? cc.split(',') : ['WW'], search: '/search?q={q}', shopify: true, mono: true }); n++; }
      if (n) storesGrew();
    }).catch(() => {}), 300);
    G.updState().then(renderUpd).catch(() => {});
    G.ready();
    // first launch: the welcome; the first launch of a new version after an update: What's new (renderUpd)
    if (!store.get('drop-welcomed', false)) { store.set('drop-welcomed', true); store.set('drop-seen-' + WHATS_NEW.version, true); if (WHATS_NEW.release) store.set('drop-seen-' + WHATS_NEW.release, true); setTimeout(() => intro('welcome'), 350); }
    window.__drop = { go, render, S, currencyPicker, money, intro, toast, dialog, openOrderSheet, closeSheet, renderUpd, trackInput, openProduct, openNativeStore, back: () => back(true), loadFeed }; // 1.9: back() from a script is instant (no morph), so the state is there when it returns
  })().catch(e => { console.warn('boot failed', e && e.message); G.ready(); });
})();
