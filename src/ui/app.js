'use strict';
/* Drop renderer. Talks to the main process only through window.drop (src/preload.js).
   The family look: Lumen's design language (docs/NOVA.md in Lumen) and Lumen's motion system (jelly.js, copied from
   Lumen unchanged, so every spring matches Lumen 1:1). Nothing runs while Drop sits idle: no frame loop, no timers;
   the hero dots are the only CSS loop and they pause whenever Drop is hidden or not in front. */
(() => {
  const G = window.drop;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const errText = (e) => String((e && e.message) || e || '').replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
  const RS = document.documentElement.style;
  const kick = (el, s = 0.6, hop = 0.4) => { if (el && window.Jelly) requestAnimationFrame(() => Jelly.kick(el, s, hop)); };
  const store = { get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} } };
  const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
  const view = $('#view');

  const S = {
    info: { platform: 'darwin' }, view: 'home', stores: [], cats: [], countries: {}, engines: {}, favs: [], saved: [], orders: [], recent: [], settings: {},
    tabs: { tabs: [], active: null, split: false }, storeQ: '', storeCat: '', storeShown: 120, storeCountry: store.get('drop-country', ''), savedCol: '', savedSort: 'recent', ordersTab: 'active',
    searchQ: '', searchStores: null, busy: false, carriers: null,
  };
  const isMac = () => S.info.platform === 'darwin';

  // ---------- icons (drawn on a 24px grid, stroked) ----------
  const sv = (d) => `<svg viewBox="0 0 24 24">${d}</svg>`;
  const I = {
    home: sv('<path d="M4 11l8-6.5 8 6.5"/><path d="M6 9.5V19a1 1 0 0 0 1 1h3.5v-5.5h3V20H17a1 1 0 0 0 1-1V9.5"/>'),
    stores: sv('<path d="M4 9.5L5.6 4.5h12.8L20 9.5"/><path d="M4 9.5a2.7 2.7 0 0 0 5.3 0 2.7 2.7 0 0 0 5.4 0 2.7 2.7 0 0 0 5.3 0"/><path d="M5.5 12v7.5h13V12"/><path d="M10 19.5v-4.5h4v4.5"/>'),
    bag: sv('<path d="M5.6 8.5h12.8l-1 11a1.6 1.6 0 0 1-1.6 1.5H8.2a1.6 1.6 0 0 1-1.6-1.5z"/><path d="M9 8.5V7a3 3 0 0 1 6 0v1.5"/>'),
    drop: sv('<path d="M12 3.5s-5.5 6.2-5.5 10.2a5.5 5.5 0 0 0 11 0C17.5 9.7 12 3.5 12 3.5z"/>'),
    heart: sv('<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/>'),
    box: sv('<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z"/><path d="M4 7.5l8 4.5 8-4.5M12 12v9"/><path d="M8 5.3l8 4.5"/>'),
    truck: sv('<path d="M3 6.5h11v9.5H3z"/><path d="M14 9.5h3.6L21 13v3h-7z"/><circle cx="7" cy="17.5" r="1.8"/><circle cx="17" cy="17.5" r="1.8"/>'),
    search: sv('<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.6-3.6"/>'),
    sliders: sv('<path d="M5 7h9M18 7h1M5 12h2M11 12h8M5 17h7M16 17h3"/><circle cx="16" cy="7" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="14" cy="17" r="2"/>'),
    back: sv('<path d="M14.5 6l-6 6 6 6"/>'), fwd: sv('<path d="M9.5 6l6 6-6 6"/>'),
    reload: sv('<path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3"/><path d="M19.5 4.5v4.8h-4.8"/>'),
    x: sv('<path d="M7 7l10 10M17 7L7 17"/>'), plus: sv('<path d="M12 5v14M5 12h14"/>'),
    split: sv('<rect x="3.5" y="5" width="17" height="14" rx="2.5"/><path d="M12 5v14"/>'),
    ext: sv('<path d="M14 4h6v6"/><path d="M20 4l-9 9"/><path d="M18 14v4.5a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 4 18.5v-11A1.5 1.5 0 0 1 5.5 6H10"/>'),
    check: sv('<path d="M5 12.5l4.5 4.5L19 7.5"/>'), bell: sv('<path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15z"/><path d="M10 20.5a2 2 0 0 0 4 0"/>'),
    clock: sv('<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>'),
    tag: sv('<path d="M3.5 12.6V5a1.5 1.5 0 0 1 1.5-1.5h7.6L20.5 11.4a1.5 1.5 0 0 1 0 2.1l-7 7a1.5 1.5 0 0 1-2.1 0z"/><circle cx="8" cy="8" r="1.3"/>'),
    down: sv('<path d="M4 7l6 6 4-4 6 6"/><path d="M20 10v5h-5"/>'), up: sv('<path d="M4 17l6-6 4 4 6-6"/><path d="M20 14V9h-5"/>'),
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
    offline: sv('<path d="M3 9.5a14 14 0 0 1 18 0M6.5 13a9 9 0 0 1 11 0M10 16.5a4 4 0 0 1 4 0"/><path d="M4 4l16 16"/>'),
    star: sv('<path d="M12 3.8l2.5 5.2 5.7.8-4.1 4 1 5.6L12 16.8 6.9 19.4l1-5.6-4.1-4 5.7-.8z"/>'),
  };
  const heart = (on) => `<svg viewBox="0 0 24 24" class="hrt${on ? ' on' : ''}"><path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/></svg>`;
  const MARK = '<svg class="mark" viewBox="0 0 64 64"><use href="#drop-mark"/></svg>';
  const SEC = { home: 'var(--accent)', stores: '#f59e0b', shop: '#06b6d4', search: '#3b82f6', saved: '#ec4899', orders: '#8b5cf6', settings: '#64748b' };

  // ---------- appearance: light, dark or follow the system; Lumen's palette plus Drop's emerald ----------
  const ACCENTS = [['Emerald', '#14b884'], ['Teal', '#0ea5b7'], ['Blue', '#4f7dff'], ['Violet', '#7c5cff'], ['Pink', '#e5487d'], ['Orange', '#f0763b'], ['Gold', '#e2a514'], ['Graphite', '#6b7280']];
  S.accent = store.get('drop-accent', '#14b884');
  function applyAccent(c) { if (!ACCENTS.some(a => a[1] === c)) c = '#14b884'; S.accent = c; RS.setProperty('--accent', c); store.set('drop-accent', c); }
  applyAccent(S.accent);
  const darkMQ = matchMedia('(prefers-color-scheme: dark)');
  const paintScheme = () => document.documentElement.classList.toggle('dark', darkMQ.matches);
  darkMQ.addEventListener('change', paintScheme); paintScheme();
  S.appearance = store.get('drop-appearance', 'system');
  function applyAppearance(m) { S.appearance = ['system', 'light', 'dark'].includes(m) ? m : 'system'; store.set('drop-appearance', S.appearance); G.appearance(S.appearance).catch(() => {}); }

  // ---------- motion: Lumen's Jelly, same springs ----------
  function setMotion(m) { S.motion = ['jelly', 'calm', 'off'].includes(m) ? m : 'jelly'; store.set('drop-motion', S.motion); document.body.dataset.motion = S.motion; if (window.Jelly) Jelly.setMode(S.motion); }
  setMotion(store.get('drop-motion', 'jelly'));
  if (window.Jelly) {
    Jelly.init({ buttons: '.btn, .chip, .sw, .seg-b, .nav-btn, .tg, .lnk, .brand, .ibtn, .tab, .pchip', cards: '.card, .pcard, .stile, .ocard, .stat, .hero-ic, .e-orb, .scard, .anystore, .gs', press: '.rowi, .mini' });
    Jelly.smoothScroll(view);
  }

  // ---------- hero banners (Lumen's section hero, as in Grab) ----------
  function heroDots(seed) {
    let h = 2166136261; for (const c of String(seed)) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
    const rnd = () => ((h = Math.imul(h ^ (h >>> 15), 2246822507) ^ Math.imul(h ^ (h >>> 13), 3266489909)) >>> 0) / 4294967296;
    const layer = sets => { const img = [], size = [], pos = [];
      for (const [n, tile, r, col] of sets) { const th = Math.round(tile * (0.8 + rnd() * 0.4)), px = Math.round(rnd() * tile), py = Math.round(rnd() * th);
        for (let i = 0; i < n; i++) { img.push(`radial-gradient(circle at ${(rnd() * 100).toFixed(1)}% ${(rnd() * 100).toFixed(1)}%, ${col} ${r}px, transparent ${r + 1.2}px)`); size.push(`${tile}px ${th}px`); pos.push(`${px}px ${py}px`); } }
      return `background-image:${img.join(',')};background-size:${size.join(',')};background-position:${pos.join(',')}`; };
    const svg = x => `url('data:image/svg+xml,${encodeURIComponent(x)}')`;
    const star = (x, y, r) => `M${x} ${(y - r).toFixed(1)}Q${x} ${y} ${(x + r).toFixed(1)} ${y}Q${x} ${y} ${x} ${(y + r).toFixed(1)}Q${x} ${y} ${(x - r).toFixed(1)} ${y}Q${x} ${y} ${x} ${(y - r).toFixed(1)}Z`;
    let sp = '', specks = '';
    for (let i = 0; i < 3; i++) sp += star(Math.round(20 + rnd() * 340), Math.round(20 + rnd() * 260), 3.5 + rnd() * 4);
    for (let i = 0; i < 4; i++) { const x = Math.round(10 + rnd() * 360), y = Math.round(10 + rnd() * 280); specks += `<circle cx="${x}" cy="${y}" r="5" fill="white" fill-opacity=".12"/><circle cx="${x}" cy="${y}" r="1.7" fill="white"/>`; }
    const bright = `<svg xmlns="http://www.w3.org/2000/svg" width="380" height="300">${specks}<path d="${sp}" fill="white"/></svg>`;
    const pts = []; for (let i = 0; i < 6; i++) pts.push([Math.round(480 + rnd() * 470), Math.round(40 + rnd() * 240)]); pts.sort((a, b) => a[0] - b[0]);
    const cons = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 320" preserveAspectRatio="xMidYMid slice"><path d="M${pts.map(q => q.join(' ')).join('L')}" fill="none" stroke="white" stroke-opacity=".24" stroke-width=".9" stroke-dasharray="2 4"/>${pts.map(([x, y], i) => `<circle cx="${x}" cy="${y}" r="${i % 3 ? 1.5 : 2.4}" fill="white" fill-opacity="${i % 3 ? 0.5 : 0.85}"/>`).join('')}</svg>`;
    return `<span class="dots"><b class="cons" style="background-image:${svg(cons)}"></b><i class="hd1" style="${layer([[9, 150 + Math.round(rnd() * 40), 1, 'var(--hd1)'], [6, 210 + Math.round(rnd() * 60), 1.4, 'var(--hd2)']])}"></i><i class="hd3" style="background-image:${svg(bright)};background-size:380px 300px;background-position:${Math.round(rnd() * 380)}px ${Math.round(rnd() * 300)}px"></i></span>`;
  }
  const heroBg = (glyph, seed, dots = true) => `<span class="hb" aria-hidden="true"><i class="orb a"></i><i class="orb b"></i><i class="orb c"></i><i class="orb d"></i>${dots ? heroDots(seed) : ''}<i class="grain"></i><span class="art glow">${glyph}</span><span class="art depth">${glyph}</span><span class="art">${glyph}</span><i class="glint"></i></span>`;
  function hero({ ic, glyph, icon, eye, chip, title, lead, extra = '', seed, cls = '' }) {
    return `<div class="hero enter${cls ? ' ' + cls : ''}" style="--ic:${ic}">${heroBg(glyph, seed || title)}${icon ? `<div class="hero-ic">${icon}</div>` : ''}<div class="hero-tx"><div class="hero-eye"><span>${esc(eye)}</span><i></i>${chip != null && chip !== '' ? `<b>${chip}</b>` : ''}</div><h1>${title}</h1>${lead ? `<p class="lead">${lead}</p>` : ''}${extra}</div></div>`;
  }
  const heroIO = 'IntersectionObserver' in window ? new IntersectionObserver(es => es.forEach(e => e.target.classList.toggle('dots-off', !e.isIntersecting))) : null;
  const vis = () => document.documentElement.classList.toggle('lm-hidden', document.hidden || !document.hasFocus());
  document.addEventListener('visibilitychange', vis); addEventListener('blur', vis); addEventListener('focus', vis); vis();
  function watchHeroes(root) { if (heroIO) for (const h of $$('.hero', root)) heroIO.observe(h); }

  // ---------- money, dates ----------
  function money(n, cur) {
    if (n == null || !Number.isFinite(Number(n))) return '';
    try { return new Intl.NumberFormat(undefined, { style: 'currency', currency: /^[A-Z]{3}$/.test(cur || '') ? cur : 'USD', maximumFractionDigits: Number(n) % 1 ? 2 : 0 }).format(n); } catch { return String(n); }
  }
  const ago = (t) => { const s = (Date.now() - t) / 1000; if (s < 60) return 'just now'; if (s < 3600) return Math.round(s / 60) + ' min ago'; if (s < 86400) return Math.round(s / 3600) + ' h ago'; const d = Math.round(s / 86400); return d === 1 ? 'yesterday' : d + ' days ago'; };
  const day = (t) => new Date(t).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
  const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };

  // ---------- store logos: the store's own favicon, fetched by main from the store and cached; letters until then ----------
  function hue(s) { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h % 360; }
  const favMem = new Map();
  function logoHTML(host, name, cls = '') {
    const n = String(name || host || '?').trim(), ch = (n.match(/[A-Za-z0-9]/) || ['?'])[0].toUpperCase(), h = hue(host || n);
    return `<span class="logo-t ${cls}" data-host="${esc(String(host || '').split('/')[0])}"><b style="background:linear-gradient(145deg,hsl(${h} 74% 62%),hsl(${(h + 36) % 360} 70% 44%))">${esc(ch)}</b><img alt=""></span>`;
  }
  const favIO = 'IntersectionObserver' in window ? new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { favIO.unobserve(e.target); loadFav(e.target); } }), { rootMargin: '200px' }) : null;
  function loadFav(el) {
    const host = el.dataset.host; if (!host) return;
    let p = favMem.get(host); if (!p) { p = G.fav(host).catch(() => null); favMem.set(host, p); }
    p.then(u => { if (!u) return; const img = $('img', el); img.onload = () => el.classList.add('on'); img.src = u; });
  }
  // product pictures come through main, which keeps them on disk; one that cannot be had shows the store's logo instead
  const pimgMem = new Map();
  function loadPimg(img) {
    const u = img.dataset.pimg; if (!u) return;
    if (/^data:image\//.test(u)) { img.onload = () => img.classList.add('on'); img.src = u; return; }
    let p = pimgMem.get(u); if (!p) { p = G.pimg(u).catch(() => null); pimgMem.set(u, p); }
    p.then(d => { if (!d) { img.remove(); return; } img.onload = () => img.classList.add('on'); img.src = d; });
  }
  const pimgIO = 'IntersectionObserver' in window ? new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { pimgIO.unobserve(e.target); loadPimg(e.target); } }), { rootMargin: '300px' }) : null;
  function hydrate(root) {
    for (const el of $$('.logo-t:not([data-h])', root)) { el.dataset.h = '1'; if (favIO) favIO.observe(el); else loadFav(el); }
    for (const el of $$('img[data-pimg]:not([data-h])', root)) { el.dataset.h = '1'; if (pimgIO) pimgIO.observe(el); else loadPimg(el); }
  }

  // ---------- views ----------
  function emptyHTML({ glyph, title, text, acts = '', orb }) {
    return `<div class="empty"><span class="e-art" aria-hidden="true">${glyph}</span><div class="e-orb">${orb || glyph}</div><div class="e-title">${title}</div><div class="e-tx">${text}</div>${acts ? `<div class="e-acts">${acts}</div>` : ''}</div>`;
  }
  let lastKey = '';
  function setView(html, key) {
    const fresh = key !== lastKey; lastKey = key;
    const keep = fresh ? 0 : view.scrollTop;
    const ae = document.activeElement, focusId = ae && ae.id && view.contains(ae) ? ae.id : '', caret = focusId && 'selectionStart' in ae ? ae.selectionStart : -1;
    view.innerHTML = `<div class="view-in${fresh ? '' : ' still'}">${html}</div>`;
    const vi = view.firstElementChild;
    [...vi.children].forEach((c, i) => c.style.setProperty('--n', Math.min(i, 8)));
    if (!fresh) { for (const h of $$('.hero.enter', vi)) h.classList.remove('enter'); view.scrollTop = keep; } else view.scrollTop = 0;
    hydrate(view); watchHeroes(view); drawTimelines(view);
    if (focusId) { const f = document.getElementById(focusId); if (f) { f.focus(); if (caret >= 0) try { f.setSelectionRange(caret, caret); } catch {} } }
  }
  const VIEWS = ['home', 'stores', 'shop', 'search', 'saved', 'orders', 'settings'];
  function render() {
    document.body.dataset.view = S.view;
    document.documentElement.style.setProperty('--sec', SEC[S.view] || 'var(--accent)');
    for (const b of $$('.nav-btn')) b.classList.toggle('active', b.dataset.view === S.view);
    ({ home: renderHome, stores: renderStores, shop: renderShop, search: renderSearch, saved: renderSaved, orders: renderOrders, settings: renderSettings }[S.view] || renderHome)();
    syncBrowser();
  }
  function go(v) { if (!VIEWS.includes(v)) return; if (S.view === v && v !== 'search') return; S.view = v; render(); }
  function badges() {
    const set = (id, n) => { const b = $(id); if (!b) return; b.textContent = n > 99 ? '99+' : n; b.classList.toggle('show', n > 0); };
    set('#badge-shop', S.tabs.tabs.length); set('#badge-saved', S.saved.length);
    set('#badge-orders', S.orders.filter(o => !o.archived && o.status !== 'delivered').length);
    const foot = $('#side-foot');
    if (foot) { foot.textContent = S.busy ? 'Checking prices and parcels' : `${S.stores.length ? S.stores.length.toLocaleString() + ' stores' : 'Ready'} · ${plural(S.saved.length, 'item')} tracked`; foot.classList.toggle('wait', S.busy); }
  }

  // ---------- product cards ----------
  function spark(hist, w = 132, h = 34) {
    const pts = (hist || []).filter(x => typeof x.p === 'number');
    if (pts.length < 2) return `<svg class="spark flat" viewBox="0 0 ${w} ${h}"><path d="M3 ${h / 2}H${w - 3}"/></svg>`;
    const t0 = pts[0].t, t1 = pts[pts.length - 1].t, lo = Math.min(...pts.map(x => x.p)), hi = Math.max(...pts.map(x => x.p));
    const xy = pts.map(x => [3 + (w - 6) * ((x.t - t0) / Math.max(1, t1 - t0)), hi === lo ? h / 2 : 4 + (h - 8) * (1 - (x.p - lo) / (hi - lo))]);
    const d = xy.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join('');
    const down = pts[pts.length - 1].p < pts[0].p, last = xy[xy.length - 1];
    return `<svg class="spark ${down ? 'down' : pts[pts.length - 1].p > pts[0].p ? 'up' : 'flat'}" viewBox="0 0 ${w} ${h}"><path class="area" d="${d}L${last[0].toFixed(1)} ${h}L3 ${h}Z"/><path d="${d}"/><circle cx="${last[0].toFixed(1)}" cy="${last[1].toFixed(1)}" r="3.2"/></svg>`;
  }
  function trend(it) {
    const ref = it.first != null ? it.first : (it.history && it.history[0] && it.history[0].p);
    if (it.price == null || ref == null || it.price === ref) return null;
    const pct = Math.round(Math.abs(it.price - ref) / ref * 100);
    return pct ? { down: it.price < ref, pct, ref } : null;
  }
  const AVAIL = { in: ['In stock', 'ok'], out: ['Sold out', 'bad'], pre: ['Pre-order', 'warn'] };
  // every product shows a picture: its own photo, or, until that loads or when there is none, its store's logo
  function productImg(src, name, host, store) {
    const h = hue(name);
    host = String(host || '').replace(/^www\./, '');
    return `<div class="p-img" style="--ph:${h}">${src ? `<img alt="" data-pimg="${esc(src)}" data-drop-img>` : ''}<span class="p-ph">${host ? logoHTML(host, store || host, 'pl') : I.bag}</span></div>`;
  }
  // an order line without a picture borrows one from the same product saved or seen earlier
  function pictureFor(name) {
    const n = String(name || '').toLowerCase().trim(); if (!n) return '';
    const hit = [...S.saved, ...S.recent].find(x => x.image && x.name && (x.name.toLowerCase() === n || x.name.toLowerCase().startsWith(n) || n.startsWith(x.name.toLowerCase())));
    return hit ? hit.image : '';
  }
  function pcardHTML(it, i = 0) {
    const tr = trend(it), av = AVAIL[it.availability];
    const cols = [...new Set([...(S.settings.collections || []), ...S.saved.map(s => s.collection).filter(Boolean)])];
    return `<div class="pcard${tr && tr.down ? ' dropped' : ''}" style="--i:${Math.min(i, 12)}" data-sid="${esc(it.id)}">
      ${productImg(it.image, it.name, it.host || hostOf(it.url), it.store)}
      ${tr && tr.down ? `<span class="p-badge">${I.down}${tr.pct}% off</span>` : ''}${it.availability === 'out' ? '<span class="p-badge out">Sold out</span>' : ''}
      <div class="p-body">
        <div class="p-store">${logoHTML(it.host || hostOf(it.url), it.store, 'sm')}<span>${esc(it.store || hostOf(it.url))}</span>${it.collection ? `<em>${esc(it.collection)}</em>` : ''}</div>
        <div class="p-name" title="${esc(it.name)}">${esc(it.name)}</div>
        <div class="p-price"><b>${it.price != null ? money(it.price, it.currency) : 'No price yet'}</b>${tr && tr.down ? `<s>${money(tr.ref, it.currency)}</s>` : ''}${av ? `<span class="pill ${av[1]}">${av[0]}</span>` : ''}</div>
        <div class="p-trend">${spark(it.history)}<div class="p-lh"><span>Low <b>${money(it.low, it.currency) || '-'}</b></span><span>High <b>${money(it.high, it.currency) || '-'}</b></span></div></div>
        <div class="p-acts"><button class="btn btn-solid small" data-open-url="${esc(it.url)}">${I.bag}Shop</button><button class="ibtn" data-check="${esc(it.id)}" title="Check the price now">${I.reload}</button>
          <label class="ibtn sel" title="Collection">${I.folder}<select data-col="${esc(it.id)}"><option value="">No collection</option>${cols.map(c => `<option${c === it.collection ? ' selected' : ''}>${esc(c)}</option>`).join('')}<option value="__new">New collection...</option></select></label>
          <button class="ibtn bell${it.notify === false ? '' : ' on'}" data-notify="${esc(it.id)}" title="${it.notify === false ? 'Price alerts off' : 'Price alerts on'}">${I.bell}</button><span class="sp"></span><button class="ibtn" data-unsave="${esc(it.id)}" title="Remove">${I.trash}</button></div>
        <div class="p-meta">${it.checked ? 'Checked ' + ago(it.checked) : ''}${it.lastError ? ' · could not read the page last time' : ''}</div>
      </div></div>`;
  }
  function miniHTML(r, i = 0) {
    const saved = S.saved.some(s => s.url === r.url);
    return `<div class="mini" style="--i:${i}" data-open-url="${esc(r.url)}">${productImg(r.image, r.name, r.host || hostOf(r.url), r.store)}<div class="m-tx"><div class="m-store">${esc(r.store || hostOf(r.url))}</div><div class="m-name">${esc(r.name)}</div><div class="m-price">${money(r.price, r.currency)}</div></div>${saved ? `<span class="m-saved">${I.check}</span>` : `<button class="ibtn m-save" data-save-recent="${esc(r.url)}" title="Save and track the price">${heart(false)}</button>`}</div>`;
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
    return `<div class="tl" data-step="${step}" style="--step:${step}"><div class="tl-rail"><i class="tl-fill"></i></div>${STEPS.map((s, i) => `<div class="tl-st${i < step ? ' done' : i === step ? ' now' : ''}"><span class="tl-dot">${STEP_IC[i]}</span><span class="tl-l">${s}</span></div>`).join('')}</div>`;
  }
  function drawTimelines(root) { // the fill grows on a jelly spring from the start each time a card appears
    for (const tl of $$('.tl:not([data-drawn])', root)) {
      tl.dataset.drawn = '1';
      const fill = $('.tl-fill', tl), step = +tl.dataset.step;
      const target = step / 3;
      if (!window.Jelly || S.motion === 'off') { fill.style.transform = `scaleX(${target})`; continue; }
      fill.style.transform = 'scaleX(0)';
      const sp = new Jelly.Spring(0, 'jelly', v => { fill.style.transform = `scaleX(${Math.min(1.03, Math.max(0, v))})`; });
      setTimeout(() => sp.to(target), 180 + (+tl.closest('[style*="--i"]')?.style.getPropertyValue('--i') || 0) * 60);
    }
  }
  function ocardHTML(o, i = 0, compact = false) {
    const [k, v] = etaLine(o);
    const pill = o.status === 'delivered' ? 'ok' : o.status === 'out' ? 'hot' : o.status === 'transit' ? 'go' : '';
    const host = o.host || hostOf(o.url);
    return `<div class="ocard st-${o.status}${compact ? ' compact' : ''}${o.archived ? ' arch' : ''}" style="--i:${Math.min(i, 10)}" data-oid="${esc(o.id)}">
      <div class="o-head">${host ? logoHTML(host, o.shop) : `<span class="logo-t glyph">${I.box}</span>`}
        <div class="o-tt"><div class="o-name">${esc(o.name)}</div><div class="o-sub">${esc(o.shop || 'Parcel')}${o.carrierName ? ` · ${esc(o.carrierName)}` : ''}${o.orderNo ? ` · Order ${esc(o.orderNo)}` : ''}</div></div>
        <span class="pill st ${pill}">${esc(o.statusText || STEPS[o.step || 0])}</span></div>
      <div class="o-eta"><small>${esc(k)}</small><b>${esc(v)}</b>${o.number ? `<button class="num" data-copy="${esc(o.number)}" title="Copy the tracking number">${esc(o.number)}${I.copy}</button>` : ''}</div>
      ${timelineHTML(o)}
      ${compact ? '' : `<div class="o-acts">${o.open ? `<button class="btn btn-solid small" data-oopen="${esc(o.id)}">${I.ext}${o.number ? 'Open on carrier site' : 'Open order page'}</button>` : ''}
        <button class="btn small" data-orefresh="${esc(o.id)}">${I.reload}Refresh</button><button class="btn small btn-ghost" data-odetail="${esc(o.id)}">Details</button><span class="sp"></span>
        <button class="ibtn" data-oarch="${esc(o.id)}" title="${o.archived ? 'Move back to active' : 'Archive'}">${I.archive}</button></div>
        <div class="o-meta">${o.checked ? 'Checked ' + ago(o.checked) : 'Added ' + ago(o.added)}</div>`}
    </div>`;
  }

  // ---------- Home ----------
  function renderHome() {
    const arriving = S.orders.filter(o => !o.archived && o.status !== 'delivered');
    const drops = S.saved.filter(s => { const t = trend(s); return t && t.down; }).sort((a, b) => (b.droppedAt || 0) - (a.droppedAt || 0));
    const favStores = S.favs.map(d => S.stores.find(s => s.domain === d)).filter(Boolean);
    const popular = ['amazon.com', 'etsy.com', 'ebay.com', 'walmart.com', 'target.com', 'zara.com', 'nike.com', 'ikea.com', 'sephora.com', 'bestbuy.com', 'uniqlo.com', 'aliexpress.com'].map(d => S.stores.find(s => s.domain === d)).filter(Boolean);
    const hr = new Date().getHours(), hi = hr < 5 ? 'Up late' : hr < 12 ? 'Good morning' : hr < 18 ? 'Good afternoon' : 'Good evening';
    const top = hero({ ic: 'var(--accent)', glyph: I.bag, icon: MARK, eye: hi, chip: arriving.length ? `${arriving.length} on the way` : '', seed: 'home',
      title: 'Every store.<br>Every parcel.', lead: 'Shop any store in the world, save anything with a price, and follow every delivery from order to doorstep. All of it stays on this computer.',
      extra: `<div class="hero-chips"><span class="hchip">${I.truck}<b>${arriving.length}</b>&nbsp;arriving</span><span class="hchip">${I.down}<b>${drops.length}</b>&nbsp;price drops</span><span class="hchip">${I.heart}<b>${S.saved.length}</b>&nbsp;saved</span></div>
        <form class="hero-track" id="home-track"><span>${I.box}</span><input id="home-track-in" placeholder="Paste a tracking number or link" autocomplete="off" spellcheck="false"><button class="btn btn-solid">Track</button></form>` });
    let html = top;
    if (!S.saved.length && !S.orders.length && !S.recent.length) {
      html += `<div class="sec-h"><h2>Start here</h2><span class="sub">Three things Drop does for you</span></div><div class="gsteps">
        <button class="gs" data-go="stores" style="--i:0;--gc:#f59e0b"><span class="gs-n">1</span><span class="gs-ic">${I.stores}</span><b>Pick a store</b><span>${S.stores.length.toLocaleString()} stores in the directory, or type any address.</span></button>
        <button class="gs" data-go="shop" style="--i:1;--gc:#ec4899"><span class="gs-n">2</span><span class="gs-ic">${I.heart}</span><b>Save what you like</b><span>On any product page, hit Save. Drop watches the price for you.</span></button>
        <button class="gs" data-go="orders" style="--i:2;--gc:#8b5cf6"><span class="gs-n">3</span><span class="gs-ic">${I.truck}</span><b>Track every parcel</b><span>Orders show up by themselves after checkout, or paste any number.</span></button></div>`;
    }
    if (arriving.length) html += `<div class="sec-h"><h2>Arriving soon</h2><span class="sub">${plural(arriving.length, 'parcel')} on the way</span><span class="sp"></span><button class="btn btn-ghost small" data-go="orders">All orders</button></div><div class="ogrid">${arriving.slice(0, 4).map((o, i) => ocardHTML(o, i, true)).join('')}</div>`;
    if (drops.length) html += `<div class="sec-h"><h2>Price drops</h2><span class="sub">Cheaper than when you saved them</span><span class="sp"></span><button class="btn btn-ghost small" data-go="saved">All saved</button></div><div class="pgrid">${drops.slice(0, 4).map(pcardHTML).join('')}</div>`;
    if (S.recent.length) html += `<div class="sec-h"><h2>Recently viewed</h2><span class="sp"></span><button class="btn btn-ghost small" data-clear-recent>Clear</button></div><div class="minis">${S.recent.slice(0, 8).map(miniHTML).join('')}</div>`;
    html += `<div class="sec-h"><h2>${favStores.length ? 'Your stores' : 'Popular stores'}</h2><span class="sub">${favStores.length ? 'The ones you starred' : 'Star a store to pin it here'}</span><span class="sp"></span><button class="btn btn-ghost small" data-go="stores">All stores</button></div><div class="sgrid">${(favStores.length ? favStores : popular).slice(0, 12).map(stileHTML).join('')}</div>`;
    setView(html, 'home');
  }

  // ---------- Stores ----------
  const catName = (id) => (S.cats.find(c => c[0] === id) || [, id])[1];
  const CAT_HUE = { market: '#f59e0b', dept: '#6366f1', fashion: '#ec4899', shoes: '#f97316', sport: '#10b981', beauty: '#e879f9', tech: '#3b82f6', home: '#a16207', diy: '#ea580c', grocery: '#22c55e', kids: '#facc15', books: '#8b5cf6', games: '#06b6d4', pets: '#d97706', health: '#14b8a6', jewelry: '#eab308', luxury: '#a855f7', office: '#0ea5e9', auto: '#ef4444', indie: '#f43f5e' };
  function stileHTML(s, i = 0) {
    const fav = S.favs.includes(s.domain);
    const cc = s.countries.filter(c => c !== 'WW').slice(0, 3);
    return `<div class="stile" style="--i:${Math.min(i, 14)};--cc:${CAT_HUE[s.cat] || 'var(--accent)'}" data-store="${esc(s.domain)}">${logoHTML(s.domain, s.name, 'lg')}
      <div class="s-tx"><b>${esc(s.name)}</b><span>${esc(s.domain)}</span></div>
      <div class="s-tags"><span class="pill cat">${esc(catName(s.cat))}</span>${s.countries.includes('WW') ? '<span class="pill">Worldwide</span>' : ''}${cc.map(c => `<span class="pill cc" title="${esc(S.countries[c] || c)}">${c}</span>`).join('')}</div>
      <button class="ibtn fav${fav ? ' on' : ''}" data-fav="${esc(s.domain)}" title="${fav ? 'Unstar' : 'Star this store'}">${heart(fav)}</button></div>`;
  }
  function storeList() {
    const t = S.storeQ.toLowerCase().replace(/[^a-z0-9 .]/g, '').trim();
    let list = S.stores;
    if (S.storeCat === 'fav') list = list.filter(s => S.favs.includes(s.domain)); else if (S.storeCat) list = list.filter(s => s.cat === S.storeCat);
    if (S.storeCountry) list = list.filter(s => s.countries.includes(S.storeCountry) || s.countries.includes('WW'));
    if (!t) return list;
    // every store is searchable by name or domain; best matches first, the directory order (best known first) after that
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
    const top = hero({ ic: '#f59e0b', glyph: I.stores, icon: I.stores, eye: 'Stores', chip: `${S.stores.length.toLocaleString()} stores`, seed: 'stores', title: 'Every store.<br>One window.',
      lead: 'A directory of stores from every continent, and any other store too: type its address and shop there. Your sign-ins and carts stay put.' });
    const any = `<form class="anystore" id="anystore"><span class="as-ic">${I.globe}</span><div class="as-tx"><b>Any store</b><span>Not in the list? Type its address.</span></div><input id="anystore-in" placeholder="store.com" autocomplete="off" spellcheck="false"><button class="btn btn-solid">Open${I.fwd}</button></form>`;
    const filt = `<div class="sfilter"><label class="filt-w">${I.search}<input id="store-q" class="filt" placeholder="Find a store" value="${esc(S.storeQ)}" autocomplete="off" spellcheck="false"></label>
      <label class="selw">${I.pin}<select id="store-cc"><option value="">Every country</option>${cc.map(([k, v]) => `<option value="${k}"${k === S.storeCountry ? ' selected' : ''}>${esc(v)}</option>`).join('')}</select></label></div>
      <div class="chips cats"><button class="chip tog${!S.storeCat ? ' on' : ''}" data-cat="">${I.spark}All</button><button class="chip tog${S.storeCat === 'fav' ? ' on' : ''}" data-cat="fav">${I.heart}Starred</button>${S.cats.map(([id, n]) => `<button class="chip tog${S.storeCat === id ? ' on' : ''}" data-cat="${id}" style="--cc:${CAT_HUE[id]}"><i class="cdot"></i>${esc(n)}</button>`).join('')}</div>`;
    const body = list.length ? `<div class="sec-h"><h2>${S.storeCat === 'fav' ? 'Starred' : S.storeCat ? esc(catName(S.storeCat)) : 'All stores'}</h2><span class="sub">${list.length.toLocaleString()} ${S.storeCountry ? 'shipping to ' + esc(S.countries[S.storeCountry]) : 'stores'}</span></div><div class="sgrid">${list.slice(0, S.storeShown).map(stileHTML).join('')}</div>${list.length > S.storeShown ? `<div class="more-w"><button class="btn" data-more-stores="1">Show more stores<span class="sub">${(list.length - S.storeShown).toLocaleString()} more</span></button></div>` : ''}`
      : emptyHTML({ glyph: I.stores, orb: I.search, title: S.storeCat === 'fav' && !S.storeQ ? 'No starred stores yet' : 'No store by that name', text: S.storeCat === 'fav' && !S.storeQ ? 'Tap the heart on any store and it lands here and on Home.' : 'Type its address in Any store above and shop there all the same.' });
    setView(top + any + filt + body, 'stores');
  }

  // ---------- Shop: the browser ----------
  const activeTab = () => S.tabs.tabs.find(t => t.id === S.tabs.active);
  function renderShop() {
    setView(`<div class="browser"><div class="tabstrip" id="tabstrip"></div><div class="bbar" id="bbar"></div><div class="bview" id="bview"></div></div>`, 'shop');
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
        <form class="addr" id="addr-f"><span class="lock">${I.shield}</span><input id="addr" placeholder="Search products or type a store address" autocomplete="off" spellcheck="false"></form>
        <div class="pchips" id="pchips"></div><button class="ibtn" data-split title="Side by side">${I.split}</button><button class="ibtn" data-nav="external" title="Open in your browser">${I.ext}</button>`;
    }
    $('#pchips').innerHTML = chips.join('');
    const a = $('#addr');
    if (keepAddr == null) a.value = t ? t.url : '';
    for (const [k, on] of [['back', t && t.back], ['fwd', t && t.fwd], ['reload', !!t], ['external', !!t]]) { const b = $(`[data-nav="${k}"]`, bar); if (b) b.disabled = !on; }
    const sb = $('[data-split]', bar); if (sb) { sb.classList.toggle('on', S.tabs.split); sb.disabled = S.tabs.tabs.length < 2; }
    if (!t) {
      if (!bv.querySelector('.bempty')) {
        const quick = ['amazon.com', 'etsy.com', 'ebay.com', 'target.com', 'zara.com', 'ikea.com', 'nike.com', 'sephora.com'];
        const list = [...S.favs, ...quick.filter(d => !S.favs.includes(d))].slice(0, 8).map(d => S.stores.find(s => s.domain === d)).filter(Boolean);
        bv.innerHTML = `<div class="bempty"><div class="e-orb">${I.bag}</div><div class="e-title">Where to?</div><div class="e-tx">Pick a store, type any address above, or search for a product.</div><div class="qstores">${list.map(s => `<button class="qs" data-store="${esc(s.domain)}">${logoHTML(s.domain, s.name)}<span>${esc(s.name)}</span></button>`).join('')}</div></div>`;
        hydrate(bv);
      }
    } else if (bv.querySelector('.bempty')) bv.innerHTML = '<div class="bload"><i class="spin"></i></div>';
    syncBrowser();
  }
  // tell main where the page goes (or that it is covered by a dialog, the intro or a sheet)
  let lastRect = '';
  function syncBrowser() {
    const bv = $('#bview');
    const covered = !$('#dlg').hidden || !$('#intro').hidden || !$('#sheet').hidden;
    let r = null;
    if (S.view === 'shop' && bv && !covered && activeTab()) { const b = bv.getBoundingClientRect(); r = { x: b.left, y: b.top, width: b.width, height: b.height }; }
    const k = JSON.stringify(r);
    if (k !== lastRect) { lastRect = k; G.browserRect(r).catch(() => {}); }
  }
  new ResizeObserver(() => syncBrowser()).observe(document.body);
  addEventListener('resize', syncBrowser);
  async function openURL(u, { background = false } = {}) {
    try { await G.openTab(u, { active: !background }); if (!background) go('shop'); else toast('Opened in a new tab', 'info'); } catch (e) { toast(errText(e), 'bad'); }
  }
  function openStore(domain) { const s = S.stores.find(x => x.domain === domain); const host = String(domain).split('/')[0], p = host.split('.'); openURL('https://' + (p.length === 2 ? 'www.' : '') + domain + (s && s.domain.includes('/') ? '' : '/')); }

  // ---------- Search everywhere ----------
  function defaultSearchStores() {
    const st = S.settings.searchStores && S.settings.searchStores.length ? S.settings.searchStores : S.favs.length ? S.favs.slice(0, 6) : ['amazon.com', 'ebay.com', 'walmart.com', 'target.com', 'etsy.com', 'bestbuy.com'];
    return st.filter(d => S.stores.some(s => s.domain === d));
  }
  async function renderSearch() {
    const q = S.searchQ.trim();
    if (!S.searchStores) S.searchStores = defaultSearchStores();
    if (!q) { setView(emptyHTML({ glyph: I.search, title: 'Search every store at once', text: 'Type what you want in the box at the top: Drop searches the web for it and opens your chosen stores’ own search pages, as tabs or side by side.' }), 'search-empty'); return; }
    const urls = await G.searchUrls(q, S.searchStores);
    const top = hero({ ic: '#3b82f6', glyph: I.search, icon: I.search, eye: 'Search everywhere', chip: plural(urls.stores.length + 1, 'place'), seed: 'search' + q, title: esc(q.length > 28 ? q.slice(0, 27) + '...' : q),
      lead: `The whole web through ${esc(urls.engine)}, plus each store's own search.`,
      extra: `<div class="hero-acts"><button class="btn btn-solid big onink2" data-open-all>${I.plus}Open all as tabs</button><button class="btn big onink" data-compare>${I.split}Two side by side</button></div>` });
    const cards = [`<div class="scard web" style="--i:0"><span class="sc-ic">${I.globe}</span><div class="sc-tx"><b>Every store on the web</b><span>${esc(urls.engine)}</span></div><button class="btn btn-solid" data-open-url="${esc(urls.web)}">Search${I.fwd}</button></div>`]
      .concat(urls.stores.map((s, i) => `<div class="scard" style="--i:${i + 1}">${logoHTML(s.domain, s.name, 'lg')}<div class="sc-tx"><b>${esc(s.name)}</b><span>${s.own ? 'The store’s own search' : 'Web search limited to ' + esc(s.domain)}</span></div><button class="ibtn" data-unpick="${esc(s.domain)}" title="Remove from this search">${I.x}</button><button class="btn" data-open-url="${esc(s.url)}">Search${I.fwd}</button></div>`));
    const add = `<div class="pick"><label class="filt-w">${I.plus}<input id="pick-in" class="filt" placeholder="Add a store to this search" autocomplete="off" spellcheck="false"></label><div class="pick-sug" id="pick-sug"></div></div>`;
    setView(top + `<div class="sec-h"><h2>Where to look</h2><span class="sub">Your picks are remembered</span></div>` + add + `<div class="scards">${cards.join('')}</div>`, 'search|' + q + '|' + S.searchStores.join(','));
    S.lastSearch = urls;
  }

  // ---------- Saved ----------
  function renderSaved() {
    const cols = [...new Set([...(S.settings.collections || []), ...S.saved.map(s => s.collection).filter(Boolean)])];
    let list = S.savedCol ? S.saved.filter(s => s.collection === S.savedCol) : S.saved;
    if (S.savedSort === 'drop') list = [...list].sort((a, b) => ((trend(b) && trend(b).down ? trend(b).pct : -1) - (trend(a) && trend(a).down ? trend(a).pct : -1)));
    else if (S.savedSort === 'price') list = [...list].sort((a, b) => (a.price ?? 1e12) - (b.price ?? 1e12));
    const drops = S.saved.filter(s => { const t = trend(s); return t && t.down; });
    const top = hero({ ic: '#ec4899', glyph: I.heart, icon: I.heart, eye: 'Saved', chip: S.saved.length ? plural(S.saved.length, 'item') : '', seed: 'saved', title: 'Saved and<br>watched.',
      lead: `Drop checks every saved price ${S.settings.priceEveryH === 1 ? 'every hour' : 'every ' + (S.settings.priceEveryH || 6) + ' hours'} while it runs, and tells you when one drops or comes back in stock.`,
      extra: `<div class="hero-chips"><span class="hchip">${I.down}<b>${drops.length}</b>&nbsp;cheaper now</span><span class="hchip">${I.bell}Alerts ${S.settings.notifyDrops ? 'on' : 'off'}</span></div>` });
    if (!S.saved.length) { setView(top + emptyHTML({ glyph: I.heart, title: 'Nothing saved yet', text: 'Open any product in Shop and hit Save next to the address bar. Drop reads the name, price and picture from the page, and starts watching the price.', acts: `<button class="btn btn-solid big" data-go="stores">${I.stores}Browse stores</button>` }), 'saved-empty'); return; }
    const bar = `<div class="sec-h"><div class="chips">${['', ...cols].map(c => `<button class="chip tog${S.savedCol === c ? ' on' : ''}" data-scol="${esc(c)}">${c ? I.folder : I.spark}${c ? esc(c) : 'All'}<em>${c ? S.saved.filter(s => s.collection === c).length : S.saved.length}</em></button>`).join('')}<button class="chip" data-newcol>${I.plus}New collection</button></div><span class="sp"></span>
      <div class="seg">${[['recent', 'Recent'], ['drop', 'Biggest drop'], ['price', 'Price']].map(([k, n]) => `<button class="seg-b${S.savedSort === k ? ' on' : ''}" data-ssort="${k}">${n}</button>`).join('')}</div><button class="btn small" data-check-all>${I.reload}Check all</button></div>`;
    setView(top + bar + (list.length ? `<div class="pgrid">${list.map(pcardHTML).join('')}</div>` : emptyHTML({ glyph: I.folder, title: 'This collection is empty', text: 'Use the folder button on a saved item to move it here.' })), 'saved');
  }

  // ---------- Orders ----------
  function renderOrders() {
    const act = S.orders.filter(o => !o.archived && o.status !== 'delivered');
    const done = S.orders.filter(o => o.archived || o.status === 'delivered');
    const list = S.ordersTab === 'active' ? act : done;
    const top = hero({ ic: '#8b5cf6', glyph: I.truck, icon: I.truck, eye: 'Orders', chip: act.length ? `${act.length} on the way` : '', seed: 'orders', title: 'Where is<br>my stuff?',
      lead: 'Orders land here by themselves when you check out in Shop. Paste any tracking number or tracking link from any carrier, and Drop keeps an eye on it.',
      extra: `<form class="hero-track" id="track-f"><span id="track-ic">${I.box}</span><input id="track-in" placeholder="Paste a tracking number or link" autocomplete="off" spellcheck="false"><span class="tk-det" id="track-det"></span><button type="button" class="btn onink small" data-paste>${I.paste}Paste</button><button class="btn btn-solid">Track</button></form>` });
    const tabs = `<div class="sec-h"><div class="seg"><button class="seg-b${S.ordersTab === 'active' ? ' on' : ''}" data-otab="active">On the way<em>${act.length}</em></button><button class="seg-b${S.ordersTab === 'done' ? ' on' : ''}" data-otab="done">Delivered and archived<em>${done.length}</em></button></div><span class="sp"></span>${act.length ? `<button class="btn small" data-orefresh="">${I.reload}Refresh all</button>` : ''}</div>`;
    const body = list.length ? `<div class="olist">${list.map((o, i) => ocardHTML(o, i)).join('')}</div>`
      : S.ordersTab === 'active' ? emptyHTML({ glyph: I.truck, title: 'Nothing on the way', text: 'Check out at any store in Shop and the order shows up here, or paste a tracking number above. UPS, FedEx, USPS, DHL, Royal Mail, Canada Post, Australia Post and 400 more carriers.' })
      : emptyHTML({ glyph: I.archive, title: 'No delivered parcels yet', text: 'Delivered parcels move here by themselves a few days after they arrive.' });
    setView(top + tabs + body, 'orders|' + S.ordersTab);
  }

  // ---------- Settings ----------
  function tg(k, on) { return `<button class="tg${on ? ' on' : ''}" data-set="${k}" role="switch" aria-checked="${!!on}"><i></i></button>`; }
  function renderSettings() {
    const st = S.settings;
    const top = hero({ ic: '#64748b', glyph: I.sliders, icon: I.sliders, eye: 'Settings', chip: 'Drop ' + esc(S.info.version || ''), seed: 'settings', title: 'Make it<br>yours.', lead: 'Notifications, how often Drop checks, how it looks, and your data. Everything stays on this computer.' });
    setView(top + `
      <div class="set-card"><h3>Notifications</h3>
        <div class="set"><div><b>Price drops</b><span>When a saved item gets cheaper.</span></div>${tg('notifyDrops', st.notifyDrops)}</div>
        <div class="set"><div><b>Back in stock</b><span>When a sold-out item you saved is available again.</span></div>${tg('notifyStock', st.notifyStock)}</div>
        <div class="set"><div><b>Delivery updates</b><span>When a parcel ships, goes out for delivery or arrives.</span></div>${tg('notifyDelivery', st.notifyDelivery)}</div></div>
      <div class="set-card"><h3>Checking</h3>
        <div class="set"><div><b>Check saved prices</b><span>Only while Drop is open. Parcels are checked every two hours.</span></div><div class="seg">${[1, 3, 6, 12, 24].map(h => `<button class="seg-b${st.priceEveryH === h ? ' on' : ''}" data-every="${h}">${h === 24 ? 'Daily' : h + 'h'}</button>`).join('')}</div></div>
        <div class="set"><div><b>Find orders by themselves</b><span>After checkout, Drop reads the confirmation page and adds the order and its tracking.</span></div>${tg('autoOrders', st.autoOrders)}</div>
        <div class="set"><div><b>Check everything now</b><span id="busy-line">${S.busy ? 'Checking now' : 'Prices and parcels, right away.'}</span></div><button class="btn" data-check-now>${I.reload}Check now</button></div></div>
      <div class="set-card"><h3>Search</h3>
        <div class="set"><div><b>Web search</b><span>Used by Search everywhere and the address bar.</span></div><div class="seg">${Object.entries(S.engines).map(([k, n]) => `<button class="seg-b${st.engine === k ? ' on' : ''}" data-engine="${k}">${esc(n)}</button>`).join('')}</div></div></div>
      <div class="set-card"><h3>Appearance</h3>
        <div class="set"><div><b>Theme</b><span>Light, dark, or follow your computer.</span></div><div class="seg">${[['system', 'Auto'], ['light', 'Light'], ['dark', 'Dark']].map(([k, n]) => `<button class="seg-b${S.appearance === k ? ' on' : ''}" data-appear="${k}">${n}</button>`).join('')}</div></div>
        <div class="set"><div><b>Accent</b><span>Tints the whole app.</span></div><div class="swatches">${ACCENTS.map(([n, c]) => `<button class="sw${S.accent === c ? ' on' : ''}" data-accent="${c}" title="${n}" style="--c:${c}"></button>`).join('')}</div></div>
        <div class="set"><div><b>Motion</b><span>Jelly springs, calmer springs, or none.</span></div><div class="seg">${[['jelly', 'Jelly'], ['calm', 'Calm'], ['off', 'Off']].map(([k, n]) => `<button class="seg-b${S.motion === k ? ' on' : ''}" data-motion="${k}">${n}</button>`).join('')}</div></div></div>
      <div class="set-card"><h3>General</h3>
        <div class="set"><div><b>Open at login</b><span>Drop starts quietly so prices and parcels stay fresh.</span></div>${tg('loginItem', st.loginItem)}</div></div>
      <div class="set-card"><h3>Your data</h3>
        <div class="set"><div><b>Saved items</b><span>${plural(S.saved.length, 'item')} and their price history.</span></div><button class="btn btn-ghost" data-clear="saved">${I.trash}Clear</button></div>
        <div class="set"><div><b>Orders</b><span>${plural(S.orders.length, 'order')} and parcels.</span></div><button class="btn btn-ghost" data-clear="orders">${I.trash}Clear</button></div>
        <div class="set"><div><b>Recently viewed</b><span>Products you looked at.</span></div><button class="btn btn-ghost" data-clear="recent">${I.trash}Clear</button></div>
        <div class="set"><div><b>Store sign-ins and carts</b><span>Signs you out of every store and empties their carts.</span></div><button class="btn btn-ghost" data-clear="site">${I.trash}Clear</button></div>
        <div class="set"><div><b>Everything</b><span>Back to a fresh Drop.</span></div><button class="btn btn-warn" data-clear="all">${I.trash}Clear everything</button></div></div>
      <div class="set-card"><h3>About</h3>
        <div class="set"><div><b>Drop ${esc(S.info.version || '')}</b><span id="upd-line">Updates download in the background and install when you restart.</span></div><button class="btn" data-upd-check>${I.reload}Check for updates</button></div>
        <div class="set"><div><b>What's new</b><span>See what changed in Drop ${esc(WHATS_NEW.version)}.</span></div><button class="btn" data-whatsnew>${I.spark}What's new</button></div>
        <div class="set"><div><b>Welcome tour</b><span>The quick tour from your first launch.</span></div><button class="btn" data-welcome>${I.gift}Play again</button></div>
        <div class="set"><div><b>Privacy</b><span>No account, no tracking, no servers. Drop only talks to the stores and carriers you open, plus GitHub to check for updates.</span></div></div></div>`, 'settings');
  }

  // ---------- sheets (order details) ----------
  let sheetTok = 0;
  async function openOrderSheet(id) {
    const o = S.orders.find(x => x.id === id); if (!o) return;
    if (!S.carriers) S.carriers = await G.carriers().catch(() => []);
    const sh = $('#sheet'), back = $('#sheet-back'); sheetTok++;
    const groups = {}; for (const c of S.carriers) (groups[c.region] = groups[c.region] || []).push(c);
    const [k, v] = etaLine(o);
    sh.innerHTML = `<div class="sh-hero hero" style="--ic:#8b5cf6">${heroBg(I.truck, 'sh' + o.id, false)}<button class="ibtn sh-close" data-sclose>${I.x}</button>${o.host ? logoHTML(o.host, o.shop, 'xl') : `<span class="logo-t glyph xl">${I.box}</span>`}<div class="hero-tx"><div class="hero-eye"><span>${esc(o.shop || 'Parcel')}</span></div><h3>${esc(o.name)}</h3><div class="pub">${esc(k)}: <b>${esc(v)}</b></div></div></div>
      <div class="sh-body">${timelineHTML(o)}
        <div class="facts">${o.number ? `<div class="fact wide"><span>Tracking number</span><span class="mono">${esc(o.number)}</span></div>` : ''}${o.orderNo ? `<div class="fact"><span>Order</span><span>${esc(o.orderNo)}</span></div>` : ''}<div class="fact"><span>Added</span><span>${day(o.added)}</span></div>${o.checked ? `<div class="fact"><span>Last checked</span><span>${ago(o.checked)}</span></div>` : ''}</div>
        ${o.items && o.items.length ? `<h4>In this order</h4><div class="oitems">${o.items.map(it => `<div class="oitem">${productImg(it.image || pictureFor(it.name), it.name, o.host || hostOf(o.url || ''), o.store)}<span>${esc(it.name)}${it.qty > 1 ? ` <em>x${it.qty}</em>` : ''}</span></div>`).join('')}</div>` : ''}
        <h4>History</h4><ol class="hist">${[...(o.events || [])].reverse().map(e => `<li><i class="st-${esc(e.status)}"></i><b>${esc(e.text)}</b><span>${new Date(e.t).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</span></li>`).join('')}</ol>
        <h4>Edit</h4><label class="field"><span>Name</span><input id="o-name" value="${esc(o.name)}" maxlength="80"></label>
        ${o.number ? `<label class="field"><span>Carrier</span><select id="o-carrier">${Object.entries(groups).map(([r, cs]) => `<optgroup label="${esc(r)}">${cs.map(c => `<option value="${c.id}"${c.id === o.carrier ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}</optgroup>`).join('')}</select></label>` : ''}
        <div class="actions">${o.open ? `<button class="btn btn-solid big" data-oopen="${esc(o.id)}">${I.ext}Open</button>` : ''}${o.status !== 'delivered' ? `<button class="btn big" data-odelivered="${esc(o.id)}">${I.check}Mark delivered</button>` : ''}<button class="btn big btn-ghost" data-oarch="${esc(o.id)}">${I.archive}${o.archived ? 'Unarchive' : 'Archive'}</button><button class="btn big btn-ghost" data-oremove="${esc(o.id)}">${I.trash}Remove</button></div></div>`;
    back.hidden = false; sh.hidden = false; hydrate(sh); drawTimelines(sh);
    requestAnimationFrame(() => { back.classList.add('on'); sh.classList.add('on'); });
    syncBrowser();
    const name = $('#o-name'); name.addEventListener('change', () => G.updateOrder(id, { name: name.value }).catch(() => {}));
    const car = $('#o-carrier'); if (car) car.addEventListener('change', () => G.updateOrder(id, { carrier: car.value }).then(() => toast('Carrier changed')).catch(() => {}));
  }
  function closeSheet() {
    const sh = $('#sheet'), back = $('#sheet-back'); if (sh.hidden) return;
    sh.classList.remove('on'); back.classList.remove('on'); const tok = ++sheetTok;
    setTimeout(() => { if (tok !== sheetTok) return; sh.hidden = true; back.hidden = true; sh.innerHTML = ''; syncBrowser(); }, S.motion === 'off' ? 0 : 380);
  }

  // ---------- dialogs ----------
  let dlgDone = null;
  function dialog({ ic = 'var(--accent)', glyph = I.bag, icon = MARK, eye = 'Drop', title, lead = '', body = '', buttons = [{ label: 'OK', cls: 'btn-solid', value: true }], wide = false, input = null }) {
    if (dlgDone) dlgDone(null);
    const d = $('#dlg');
    d.innerHTML = `<div class="dlg${wide ? ' wide' : ''}" role="dialog" aria-modal="true">${hero({ ic, glyph, icon, eye, title, lead, seed: 'dlg' + title })}${body}${input ? `<label class="field dlg-in"><input id="dlg-in" placeholder="${esc(input.placeholder || '')}" value="${esc(input.value || '')}" maxlength="40"></label>` : ''}<div class="dlg-acts">${buttons.map((b, i) => `<button class="btn big ${b.cls || ''}" data-dlg="${i}">${b.label}</button>`).join('')}</div></div>`;
    d.hidden = false; watchHeroes(d); syncBrowser();
    setTimeout(() => { const f = $('#dlg-in') || $('.dlg-acts .btn:last-child', d); if (f) f.focus(); }, 40);
    return new Promise((resolve) => {
      dlgDone = (v) => { dlgDone = null; d.hidden = true; d.innerHTML = ''; syncBrowser(); resolve(v); };
      d.onclick = (e) => { const b = e.target.closest('[data-dlg]'); if (b) { const v = buttons[+b.dataset.dlg].value; dlgDone(v === 'input' ? ($('#dlg-in').value || '').trim() : v); } else if (e.target === d) dlgDone(null); };
      d.onkeydown = (e) => { if (e.key === 'Enter' && input) { e.preventDefault(); dlgDone(($('#dlg-in').value || '').trim()); } if (e.key === 'Escape') dlgDone(null); };
    });
  }
  async function newCollection() {
    const name = await dialog({ ic: '#ec4899', glyph: I.folder, icon: I.folder, eye: 'Saved', title: 'New collection', lead: 'Group saved items: gifts, the kitchen, someday.', input: { placeholder: 'Birthday ideas' }, buttons: [{ label: 'Cancel', cls: 'btn-ghost', value: null }, { label: 'Create', cls: 'btn-solid', value: 'input' }] });
    if (!name) return '';
    S.settings = await G.setting('collections', [...(S.settings.collections || []), name]);
    return name;
  }

  // ---------- the intro: a simple first-run welcome and What's new, one overlay ----------
  // WHATS_NEW holds ONLY this version's changes. Rewrite it with every release.
  const WHATS_NEW = { version: '1.2', lead: 'Twice the stores, and finding one is instant.', items: [
    ['#f59e0b', I.stores, 'Nearly 800 more stores', 'Fashion houses, supermarkets, department stores and shops from 70 countries, each checked to be open for business, all with their logo built in.'],
    ['#3b82f6', I.search, 'Find any store fast', 'Find a store searches the whole directory by name or address, with the closest match first.'],
    ['#8b5cf6', I.spark, 'A lighter Stores page', 'Stores now load a page at a time, so the list opens at once. Show more brings the next ones.'],
  ] };
  function intro(kind = 'welcome') {
    const el = $('#intro');
    const wn = kind === 'whatsnew';
    const items = wn ? WHATS_NEW.items : [
      ['#f59e0b', I.stores, 'Every store', `${(S.stores.length || 850).toLocaleString()} stores from every continent, and any other one by its address.`],
      ['#ec4899', I.heart, 'Prices that fall', 'Save anything with a price. Drop watches it and tells you when it drops.'],
      ['#8b5cf6', I.truck, 'Parcels that arrive', 'Orders find their way in by themselves. Paste any tracking number too.'],
    ];
    el.innerHTML = `<div class="in-bg"><i></i><i></i><i></i><i></i></div><div class="in-grain"></div>
      <div class="in-stage">
        <div class="in-logo"><div class="in-bag"><svg viewBox="0 0 64 64"><use href="#drop-mark"/></svg></div></div>
        <div class="in-eye">${wn ? `What's new in Drop ${esc(WHATS_NEW.version)}` : 'Welcome to'}</div>
        <h1 class="in-title" data-jl-grad>${wn ? esc(WHATS_NEW.lead) : 'Drop'}</h1>
        ${wn ? '' : '<p class="in-lead">Shop any store. Save anything. Track every parcel.</p>'}
        <div class="in-cards">${items.map(([c, ic, t, d], i) => `<div class="in-card" style="--c:${c};--i:${i}"><span>${ic}</span><b>${t}</b><p>${d}</p></div>`).join('')}</div>
        <button class="btn btn-solid big in-go" data-intro-done>${wn ? "Let's go" : 'Start shopping'}${I.fwd}</button>
        <div class="in-fine">${wn ? '' : 'No account. Nothing leaves this computer except what you open.'}</div>
      </div>`;
    el.hidden = false; el.className = 'intro ' + kind; syncBrowser();
    requestAnimationFrame(() => el.classList.add('play'));
    setTimeout(() => kick($('.in-bag', el), 0.8, 0.5), S.motion === 'off' ? 0 : 450);
    return new Promise(res => { el.onclick = (e) => { if (e.target.closest('[data-intro-done]')) { el.classList.add('out'); setTimeout(() => { el.hidden = true; el.innerHTML = ''; el.className = 'intro'; syncBrowser(); res(); }, S.motion === 'off' ? 0 : 520); } }; });
  }

  // ---------- toasts (over the top bar while a store page is showing) ----------
  function toast(msg, kind = 'ok', goTo = '') {
    const t = document.createElement('div');
    t.className = 'toast ' + kind;
    t.innerHTML = `<span class="t-orb">${kind === 'bad' ? I.x : kind === 'info' ? I.spark : I.check}</span><span>${esc(msg)}</span>${goTo ? `<button class="lnk" data-go="${esc(goTo)}">View</button>` : ''}`;
    const box = $('#toasts');
    box.appendChild(t); while (box.children.length > 3) box.firstElementChild.remove();
    kick($('.t-orb', t), 0.8, 0.6);
    setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 320); }, kind === 'bad' ? 6000 : 4200);
  }

  // ---------- tracking box (Home and Orders) ----------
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
      setTimeout(() => { const c = document.querySelector(`[data-oid="${CSS.escape(o.id)}"]`); if (c) { c.scrollIntoView({ block: 'center', behavior: S.motion === 'off' ? 'auto' : 'smooth' }); c.classList.add('flash'); kick(c, 0.6, 0.3); } }, 250);
      return true;
    } catch (e) { toast(errText(e), 'bad'); return false; }
  }

  // ---------- clicks ----------
  document.addEventListener('click', async (e) => {
    const t = e.target.closest('button, [data-open-url], [data-store], [data-tab], [data-oid].compact, .nav-btn');
    if (!t || t.closest('#dlg') || t.closest('#intro')) return;
    const d = t.dataset;
    if (t.matches('.nav-btn')) { go(d.view); return; }
    if (d.go) { go(d.go); return; }
    if (d.tclose) { e.stopPropagation(); G.closeTab(+d.tclose); return; }
    if (d.tab) { G.activate(+d.tab); return; }
    if ('newtab' in d) { const a = $('#addr'); if (a) { a.value = ''; a.dataset.newtab = '1'; a.focus(); } return; }
    if (d.nav) { const tb = activeTab(); if (tb) G.nav(tb.id, d.nav); return; }
    if ('split' in d) { const on = await G.split(!S.tabs.split); S.tabs.split = on; paintBrowser(); return; }
    if (d.fav) { e.stopPropagation(); const on = !S.favs.includes(d.fav); S.favs = await G.favorite(d.fav, on); t.classList.toggle('on', on); t.innerHTML = heart(on); kick(t, 1, 0.8); if (S.view === 'home' || S.storeCat === 'fav') render(); return; }
    if (d.store && !e.target.closest('.ibtn')) { openStore(d.store); return; }
    if (d.saveTab) { try { const it = await G.save(+d.saveTab); toast(`Saved ${it.name}`, 'ok', 'saved'); } catch (err) { toast(errText(err), 'bad'); } return; }
    if (d.saveRecent) { e.stopPropagation(); try { const it = await G.saveRecent(d.saveRecent); toast(`Saved ${it.name}`, 'ok', 'saved'); } catch (err) { toast(errText(err), 'bad'); } return; }
    if (d.trackTab) { try { const o = await G.trackTab(+d.trackTab); toast(`Tracking ${o.number}`, 'ok', 'orders'); } catch (err) { toast(errText(err), 'bad'); } return; }
    if (d.openUrl && !e.target.closest('.ibtn')) { openURL(d.openUrl, { background: e.metaKey || e.ctrlKey }); return; }
    if (d.check) { t.classList.add('spinning'); await G.checkSaved([d.check]).catch(() => {}); t.classList.remove('spinning'); toast('Price checked'); return; }
    if (d.notify) { const it = S.saved.find(s => s.id === d.notify); if (it) { await G.updateSaved(it.id, { notify: it.notify === false }); } return; }
    if (d.unsave) { const it = S.saved.find(s => s.id === d.unsave); if (it && await dialog({ ic: '#ec4899', glyph: I.heart, icon: I.trash, eye: 'Saved', title: 'Remove this item?', lead: esc(it.name), buttons: [{ label: 'Keep', cls: 'btn-ghost', value: false }, { label: 'Remove', cls: 'btn-warn', value: true }] })) { await G.removeSaved(it.id); toast('Removed'); } return; }
    if ('scol' in d) { S.savedCol = d.scol; render(); return; }
    if (d.ssort) { S.savedSort = d.ssort; render(); return; }
    if ('newcol' in d) { const n = await newCollection(); if (n) { S.savedCol = n; render(); } return; }
    if ('checkAll' in d) { t.disabled = true; toast('Checking every saved price', 'info'); await G.checkSaved(null).catch(() => {}); t.disabled = false; toast('Prices are up to date'); return; }
    if (d.cat != null && t.matches('.chip')) { S.storeCat = d.cat; S.storeShown = STORE_PAGE; render(); return; }
    if (d.moreStores) { const y = $('#view') ? $('#view').scrollTop : 0; S.storeShown += STORE_PAGE * 2; render(); if ($('#view')) $('#view').scrollTop = y; return; }
    if (d.otab) { S.ordersTab = d.otab; render(); return; }
    if (d.oopen) { closeSheet(); await G.openOrder(d.oopen); go('shop'); return; }
    if ('orefresh' in d) { t.disabled = true; t.classList.add('spinning'); await G.refreshOrder(d.orefresh || null).catch(() => {}); t.classList.remove('spinning'); t.disabled = false; toast(d.orefresh ? 'Checked with the carrier' : 'Every parcel checked'); return; }
    if (d.odetail) { openOrderSheet(d.odetail); return; }
    if (d.oarch) { const o = S.orders.find(x => x.id === d.oarch); if (o) { await G.updateOrder(o.id, { archived: !o.archived }); toast(o.archived ? 'Moved back to On the way' : 'Archived'); closeSheet(); } return; }
    if (d.odelivered) { await G.updateOrder(d.odelivered, { delivered: true }); closeSheet(); toast('Marked as delivered'); return; }
    if (d.oremove) { if (await dialog({ ic: '#8b5cf6', glyph: I.truck, icon: I.trash, eye: 'Orders', title: 'Remove this order?', lead: 'Drop stops tracking it.', buttons: [{ label: 'Keep', cls: 'btn-ghost', value: false }, { label: 'Remove', cls: 'btn-warn', value: true }] })) { await G.removeOrder(d.oremove); closeSheet(); toast('Removed'); } return; }
    if (d.copy) { e.stopPropagation(); await G.copy(d.copy); toast('Tracking number copied'); kick(t, 0.6, 0.3); return; }
    if (d.oid && t.matches('.compact')) { openOrderSheet(d.oid); return; }
    if ('paste' in d) { const f = await G.clipboard(); const inp = $('#track-in'); if (f && inp) { inp.value = f.text; detectInto(inp, $('#track-det')); kick(inp.parentElement, 0.5, 0.2); } else toast('No tracking number on the clipboard', 'info'); return; }
    if ('sclose' in d) { closeSheet(); return; }
    if ('openAll' in d && S.lastSearch) { for (const u of [S.lastSearch.web, ...S.lastSearch.stores.map(s => s.url)]) await G.openTab(u, { active: false }).catch(() => {}); await G.openTab(S.lastSearch.web, { active: true }).catch(() => {}); go('shop'); return; }
    if ('compare' in d && S.lastSearch) { const st = S.lastSearch.stores; const a = st[0] ? st[0].url : S.lastSearch.web, b = st[1] ? st[1].url : S.lastSearch.web; await G.openTab(a, { active: true }); await G.openTab(b, { active: true }); S.tabs.split = await G.split(true); go('shop'); return; }
    if (d.unpick) { S.searchStores = S.searchStores.filter(x => x !== d.unpick); G.setting('searchStores', S.searchStores).then(s => { S.settings = s; }); render(); return; }
    if (d.pick) { if (!S.searchStores.includes(d.pick)) S.searchStores = [...S.searchStores, d.pick].slice(0, 12); G.setting('searchStores', S.searchStores).then(s => { S.settings = s; }); render(); return; }
    if (d.set) { const on = !t.classList.contains('on'); t.classList.toggle('on', on); S.settings = await G.setting(d.set, on); kick(t, 0.6, 0.3); return; }
    if (d.every) { S.settings = await G.setting('priceEveryH', +d.every); render(); return; }
    if (d.engine) { S.settings = await G.setting('engine', d.engine); render(); return; }
    if (d.appear) { applyAppearance(d.appear); render(); return; }
    if (d.accent) { applyAccent(d.accent); render(); return; }
    if (d.motion) { setMotion(d.motion); render(); return; }
    if ('checkNow' in d) { G.checkNow(); toast('Checking prices and parcels', 'info'); return; }
    if (d.clear) {
      const what = { saved: 'every saved item', orders: 'every order', recent: 'recently viewed', site: 'every store sign-in and cart', all: 'everything in Drop' }[d.clear];
      if (await dialog({ ic: '#f0506e', glyph: I.trash, icon: I.trash, eye: 'Your data', title: 'Clear ' + what + '?', lead: 'This cannot be undone.', buttons: [{ label: 'Cancel', cls: 'btn-ghost', value: false }, { label: 'Clear', cls: 'btn-warn', value: true }] })) { await G.clear(d.clear); if (d.clear === 'all') { S.favs = []; S.settings = await G.settings(); } toast('Cleared'); render(); }
      return;
    }
    if ('clearRecent' in d) { await G.clear('recent'); return; }
    if ('updCheck' in d) { const u = await G.updCheck().catch(() => null); if (u && u.status === 'uptodate') toast(`Drop ${S.info.version} is the newest version`); return; }
    if ('whatsnew' in d) { intro('whatsnew'); return; }
    if ('welcome' in d) { intro('welcome'); return; }
  });
  document.addEventListener('change', async (e) => {
    const t = e.target;
    if (t.id === 'store-cc') { S.storeShown = STORE_PAGE; S.storeCountry = t.value; store.set('drop-country', t.value); render(); return; }
    if (t.dataset.col) { let v = t.value; if (v === '__new') { v = await newCollection(); if (!v) { render(); return; } } await G.updateSaved(t.dataset.col, { collection: v }); toast(v ? `Moved to ${v}` : 'Removed from the collection'); }
  });
  let storeQT = null;
  document.addEventListener('input', (e) => {
    const t = e.target;
    if (t.id === 'store-q') { clearTimeout(storeQT); storeQT = setTimeout(() => { S.storeQ = t.value; S.storeShown = STORE_PAGE; render(); }, 120); return; }
    if (t.id === 'track-in') { detectInto(t, $('#track-det')); return; }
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
    if (f.id === 'track-f' || f.id === 'home-track') { const inp = $('input', f); if (await trackInput(inp.value)) inp.value = ''; return; }
    if (f.id === 'addr-f') {
      const a = $('#addr'), v = a.value.trim(); if (!v) return;
      const tb = activeTab();
      if (a.dataset.newtab || !tb) { delete a.dataset.newtab; try { await G.go(null, v); } catch (err) { toast(errText(err), 'bad'); } } else G.go(tb.id, v);
      a.blur(); G.focusPage().catch(() => {});
    }
  });
  $('#sheet-back').addEventListener('click', closeSheet);
  // a product picture or tab icon that fails to load just goes away (the tinted placeholder behind it shows)
  document.addEventListener('error', (e) => { const t = e.target; if (t && t.tagName === 'IMG' && t.hasAttribute('data-drop-img')) t.remove(); }, true);

  // ---------- the top search: products everywhere, a store address, or a tracking number ----------
  const qEl = $('#q');
  $('#search-f').addEventListener('submit', async (e) => {
    e.preventDefault();
    const v = qEl.value.trim(); if (!v) return;
    const f = await G.parse(v).catch(() => null);
    if (f) { qEl.value = ''; trackInput(v); return; }
    if (/^(https?:\/\/)?[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}(\/\S*)?$/i.test(v)) { qEl.value = ''; openURL(v); return; }
    S.searchQ = v; S.searchStores = S.searchStores || defaultSearchStores(); S.view = 'search'; render(); qEl.blur();
  });
  $('#clear').addEventListener('click', (e) => { e.preventDefault(); qEl.value = ''; $('#clear').hidden = true; qEl.focus(); });
  qEl.addEventListener('input', () => { $('#clear').hidden = !qEl.value; });
  function keys(k, shift) {
    if (k === 'k') { qEl.focus(); qEl.select(); return true; }
    if (k === 't') { go('shop'); setTimeout(() => { const a = $('#addr'); if (a) { a.value = ''; a.dataset.newtab = '1'; a.focus(); } }, 30); return true; }
    if (k === 'l') { if (S.view !== 'shop') go('shop'); setTimeout(() => { const a = $('#addr'); if (a) { a.focus(); a.select(); } }, 30); return true; }
    const tb = activeTab();
    if (S.view === 'shop' && tb) {
      if (k === 'w') { G.closeTab(tb.id); return true; }
      if (k === 'r') { G.nav(tb.id, 'reload'); return true; }
      if (k === '[') { G.nav(tb.id, 'back'); return true; }
      if (k === ']') { G.nav(tb.id, 'fwd'); return true; }
    }
    return false;
  }
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { if (!$('#sheet').hidden) closeSheet(); return; }
    const mod = isMac() ? e.metaKey : e.ctrlKey;
    if (mod && !e.altKey && keys(e.key.toLowerCase(), e.shiftKey)) e.preventDefault();
  });
  G.onKey(({ key, shift }) => keys(key, shift));

  // ---------- live data from main ----------
  let rT = null;
  const rerender = (views) => { if (views.includes(S.view)) { clearTimeout(rT); rT = setTimeout(render, 60); } badges(); };
  G.onTabs((st) => { const had = S.tabs.tabs.length; S.tabs = st; badges(); if (S.view === 'shop') paintBrowser(had === 0 || st.tabs.length === 0); });
  G.onSaved((l) => { S.saved = l; rerender(['saved', 'home']); });
  G.onOrders((l) => { S.orders = l; if (!$('#sheet').hidden) { const id = $('#sheet [data-oremove]'); if (id && !l.some(o => o.id === id.dataset.oremove)) closeSheet(); } rerender(['orders', 'home']); });
  G.onRecent((l) => { S.recent = l; rerender(['home']); });
  G.onToast((t) => toast(t.msg, t.kind || 'ok', t.go || ''));
  G.onGoto((g) => { if (g && g.view) { go(g.view); if (g.view === 'orders' && g.id) setTimeout(() => openOrderSheet(g.id), 300); } });
  G.onBusy((b) => { S.busy = b; badges(); const l = $('#busy-line'); if (l) l.textContent = b ? 'Checking now' : 'Prices and parcels, right away.'; });

  // ---------- the update card and the restart screen (Lumen's update poster, as in Grab) ----------
  let UPD = {};
  const fmtBytes = (n) => { if (!n) return '0 MB'; const u = ['B', 'KB', 'MB', 'GB']; let i = 0; while (n >= 1024 && i < 3) { n /= 1024; i++; } return (i >= 2 ? n.toFixed(1) : Math.round(n)) + ' ' + u[i]; };
  function renderUpd(u) {
    if (!u) return;
    UPD = u;
    const card = $('#self-card'), btn = $('#self-btn'), alt = $('#self-alt');
    const v = String(u.latest || '').replace(/^v/, ''), s = u.status;
    const show = ['available', 'downloading', 'unpacking', 'ready'].includes(s) || (s === 'error' && !card.hidden);
    if (show && card.hidden) { card.hidden = false; card.style.animation = 'none'; void card.offsetWidth; card.style.animation = ''; }
    if (!show && s !== 'installing') card.hidden = true;
    const pct = s === 'ready' || s === 'unpacking' ? 100 : s === 'downloading' ? (u.progress || 0) : 0;
    card.classList.toggle('spin', s === 'unpacking' || (s === 'downloading' && !u.size));
    card.classList.toggle('calm', s === 'available' || s === 'error' || s === 'ready');
    $('#self-fill').style.transform = `scaleX(${pct / 100})`;
    $('#self-arc').style.strokeDashoffset = String(100 - pct);
    const T = {
      available: ['New version', `Drop ${v}`, 'Ready to download in the background.', 'Download', ''],
      downloading: ['Downloading', `Drop ${v}`, u.size ? `${fmtBytes(u.bytes || 0)} of ${fmtBytes(u.size)}${u.speed ? ' · ' + fmtBytes(u.speed) + '/s' : ''}` : 'Starting the download', '', 'Cancel'],
      unpacking: ['Almost there', `Checking ${v}`, 'Unpacking and verifying the download.', '', ''],
      ready: ['Ready to install', `Drop ${v}`, 'Downloaded and checked. Restart to switch; your tabs, carts and sign-ins stay.', 'Restart to update', ''],
      installing: ['Updating', 'Restarting Drop', '', '', ''],
      error: ['Update paused', 'The update hit a snag', u.error ? String(u.error).slice(0, 90) : 'Try again in a moment.', 'Try again', ''],
    }[s];
    if (T) { $('#self-eye').textContent = T[0]; $('#self-title').textContent = T[1]; $('#self-sub').textContent = T[2]; btn.textContent = T[3]; btn.hidden = !T[3]; btn.disabled = false; alt.textContent = T[4]; alt.hidden = !T[4]; }
    if (s === 'ready' && !card.dataset.ready) { card.dataset.ready = '1'; kick(btn, 1, 0.8); }
    const rs = $('#restart');
    if (s === 'installing') { $('#rs-num').textContent = v; $('#rs-sub').textContent = v ? `Back in a few seconds with Drop ${v}` : 'Back in a few seconds'; rs.hidden = false; G.browserRect(null).catch(() => {}); } else rs.hidden = true;
    if (u.justUpdated && !S.greeted) {
      S.greeted = true;
      setTimeout(() => toast(`Updated to Drop ${u.justUpdated}`), 900);
      const vv = String(u.justUpdated).split('.').slice(0, 2).join('.');
      if (vv === WHATS_NEW.version && !store.get('drop-seen-' + vv, false)) { store.set('drop-seen-' + vv, true); store.set('drop-welcomed', true); setTimeout(() => intro('whatsnew'), 1400); }
    }
  }
  G.onUpdater(renderUpd);
  $('#self-btn').addEventListener('click', () => { if (UPD.status === 'error') { G.updCheck().catch(() => {}); return; } $('#self-btn').disabled = true; G.updInstall().catch(() => {}); });
  $('#self-alt').addEventListener('click', () => { if (UPD.status === 'downloading') G.updCancel().catch(() => {}); });

  // ---------- boot ----------
  (async () => {
    S.info = await G.info();
    document.body.classList.add(isMac() ? 'mac' : 'win');
    $('#kbd').textContent = isMac() ? '⌘K' : 'Ctrl K';
    if (S.appearance !== 'system') G.appearance(S.appearance).catch(() => {});
    const [d, favs, saved, orders, recent, settings, tabs] = await Promise.all([G.stores(), G.favorites(), G.saved(), G.orders(), G.recent(), G.settings(), G.tabs()]);
    Object.assign(S, { stores: d.stores, cats: d.categories, countries: d.countries, engines: d.engines, favs, saved, orders, recent, settings, tabs });
    badges(); render();
    G.updState().then(renderUpd).catch(() => {});
    G.ready();
    // first launch: the welcome; the first launch of a new version after an update: What's new (renderUpd)
    if (!store.get('drop-welcomed', false)) { store.set('drop-welcomed', true); store.set('drop-seen-' + WHATS_NEW.version, true); setTimeout(() => intro('welcome'), 350); }
    window.__drop = { go, render, S, intro, toast, dialog, openOrderSheet, closeSheet, renderUpd, trackInput };
  })().catch(e => { console.warn('boot failed', e && e.message); G.ready(); });
})();
