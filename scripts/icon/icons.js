// Drop icon (1.4): flat, bold, no gloss, bevel or inner shadow. A vivid emerald-to-teal squircle on the macOS grid
// (824 px on 1024) and a white glyph. The concepts the 1.4 icon was picked from; `final` is the one in build/.
const DROP = 'M512 214C566 304 738 440 738 604A226 226 0 1 1 286 604C286 440 458 304 512 214Z';
const BG = ['#1fe0a0', '#0bb39a', '#078a8f'];
const frame = (id, glyph, bg = BG) => `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
<defs><linearGradient id="bg${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${bg[0]}"/><stop offset=".55" stop-color="${bg[1]}"/><stop offset="1" stop-color="${bg[2]}"/></linearGradient>
<mask id="m${id}"><rect width="1024" height="1024" fill="#fff"/>${glyph.cut || ''}</mask></defs>
<rect x="100" y="100" width="824" height="824" rx="186" fill="url(#bg${id})"/>
<g mask="url(#m${id})">${glyph.body}</g></svg>`;
const G = {
  // a drop with a price drop arrow cut out of it: the name and what the app does (prices that fall) in one mark
  arrow: { body: `<path d="${DROP}" fill="#fff"/>`, cut: `<path d="M512 470V690M424 606L512 694L600 606" fill="none" stroke="#000" stroke-width="62" stroke-linecap="round" stroke-linejoin="round"/>` },
  // a drop that is also a price tag (the hole near its tip)
  tag: { body: `<path d="${DROP}" fill="#fff"/>`, cut: `<circle cx="512" cy="430" r="48" fill="#000"/>` },
  // a lowercase d whose bowl is a drop
  mono: { body: `<path d="M470 360A200 200 0 1 0 670 560V250" fill="none" stroke="#fff" stroke-width="108" stroke-linecap="round"/>` },
  // a two-tone drop: one bold shape, a quiet fold of light down its side
  fold: { body: `<path d="${DROP}" fill="#fff"/><path d="M512 214C566 304 738 440 738 604A226 226 0 0 1 512 830Z" fill="#d9fff2"/>` },
};
G.final = G.arrow;
module.exports = { frame, G, DROP, BG };
