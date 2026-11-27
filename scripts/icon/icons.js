// Drop icon concepts: the family frame (824px squircle on 1024, gloss, rim, soft shadow) with four glyph ideas.
const frame = (id, [c0, c1, c2], glyph, shadow) => `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
<defs><linearGradient id="bg${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c0}"/><stop offset=".52" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient>
<radialGradient id="hl${id}" cx=".28" cy=".16" r=".75"><stop offset="0" stop-color="#fff" stop-opacity=".34"/><stop offset=".6" stop-color="#fff" stop-opacity="0"/></radialGradient>
<radialGradient id="lo${id}" cx=".8" cy="1" r=".7"><stop offset="0" stop-color="${c2}" stop-opacity=".9"/><stop offset="1" stop-color="${c2}" stop-opacity="0"/></radialGradient>
<filter id="bs${id}" x="-40%" y="-40%" width="180%" height="190%"><feDropShadow dx="0" dy="16" stdDeviation="18" flood-color="${shadow}" flood-opacity=".42"/></filter>
<filter id="sh${id}" x="-20%" y="-20%" width="140%" height="150%"><feDropShadow dx="0" dy="18" stdDeviation="22" flood-color="#000" flood-opacity=".32"/></filter>
<linearGradient id="gl${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".32"/><stop offset="1" stop-color="#fff" stop-opacity=".05"/></linearGradient>
<linearGradient id="rim${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".5"/><stop offset=".5" stop-color="#fff" stop-opacity=".06"/><stop offset="1" stop-color="#fff" stop-opacity=".2"/></linearGradient>
<linearGradient id="wf${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="#eefcf6"/></linearGradient>
<clipPath id="sq${id}"><rect x="100" y="100" width="824" height="824" rx="236"/></clipPath>
${glyph.defs || ''}
</defs>
<rect x="100" y="100" width="824" height="824" rx="236" fill="url(#bg${id})" filter="url(#sh${id})"/>
<g clip-path="url(#sq${id})"><rect x="100" y="100" width="824" height="824" fill="url(#lo${id})" opacity=".55"/><rect x="100" y="100" width="824" height="824" fill="url(#hl${id})"/><path d="M100 100h824v300c-260-110-560-110-824 0z" fill="url(#gl${id})"/>
<g filter="url(#bs${id})">${glyph.body(id)}</g></g>
<rect x="102" y="102" width="820" height="820" rx="234" fill="none" stroke="url(#rim${id})" stroke-width="4"/>
</svg>`;

// a tote: soft trapezoid body with rounded corners, two strap handles
const bagBody = 'M318 440 H706 Q738 440 742 472 L770 728 Q776 786 718 786 H306 Q248 786 254 728 L282 472 Q286 440 318 440 Z';
const handles = 'M404 452 V392 Q404 300 512 300 Q620 300 620 392 V452';
const G = {
  // A: a tote with a drop-shaped cut-out falling into it
  a: { defs: '', body: (id) => `<mask id="m${id}"><rect width="1024" height="1024" fill="#fff"/><path d="M512 520 C512 520 448 600 448 646 A64 64 0 0 0 576 646 C576 600 512 520 512 520 Z" fill="#000"/></mask>
    <path d="${handles}" fill="none" stroke="#fff" stroke-width="46" stroke-linecap="round"/><path d="${bagBody}" fill="url(#wf${id})" mask="url(#m${id})"/>` },
  // B: a tote with a down arrow cut-out (a drop-off)
  b: { defs: '', body: (id) => `<mask id="m${id}"><rect width="1024" height="1024" fill="#fff"/><path d="M512 526 V690 M450 632 L512 694 L574 632" fill="none" stroke="#000" stroke-width="44" stroke-linecap="round" stroke-linejoin="round"/></mask>
    <path d="${handles}" fill="none" stroke="#fff" stroke-width="46" stroke-linecap="round"/><path d="${bagBody}" fill="url(#wf${id})" mask="url(#m${id})"/>` },
  // C: a big droplet with a tote handle and seam cut out of it
  c: { defs: '', body: (id) => `<mask id="m${id}"><rect width="1024" height="1024" fill="#fff"/><path d="M436 610 V572 Q436 520 512 520 Q588 520 588 572 V610" fill="none" stroke="#000" stroke-width="34" stroke-linecap="round"/><rect x="398" y="606" width="228" height="140" rx="30" fill="#000"/></mask>
    <path d="M512 238 C512 238 300 486 300 616 A212 212 0 0 0 724 616 C724 486 512 238 512 238 Z" fill="url(#wf${id})" mask="url(#m${id})"/>` },
  // D: a tote with a drop falling in from above (solid, two-part)
  d: { defs: '', body: (id) => `<mask id="m${id}"><rect width="1024" height="1024" fill="#fff"/><path d="M366 452 H658" stroke="#000" stroke-width="0"/></mask>
    <path d="M404 470 V420 Q404 340 470 322" fill="none" stroke="#fff" stroke-width="44" stroke-linecap="round"/><path d="M620 470 V420 Q620 340 554 322" fill="none" stroke="#fff" stroke-width="44" stroke-linecap="round"/>
    <path d="M512 196 C512 196 462 262 462 296 A50 50 0 0 0 562 296 C562 262 512 196 512 196 Z" fill="#fff"/>
    <path d="M318 470 H706 Q738 470 742 502 L768 732 Q774 790 716 790 H308 Q250 790 256 732 L282 502 Q286 470 318 470 Z" fill="url(#wf${id})"/>
    <path d="M352 560 H672" stroke="${'#0fa978'}" stroke-opacity=".22" stroke-width="10" stroke-linecap="round"/>` },
};
const PAL = {
  emerald: [['#5ef2b8', '#14c486', '#0a8f8f'], '#04382c'],
  citrus: [['#ffd166', '#ff9f1c', '#ff6b2c'], '#5a2500'],
  lagoon: [['#7cf5e0', '#18c6c0', '#1477c9'], '#06304a'],
  lime: [['#d4ff6a', '#5ee36a', '#13a86b'], '#0f3b12'],
};
module.exports = { frame, G, PAL };
// round 2: a wide tote (wider at the top), two straps that sit apart, so it never reads as a padlock
const tote = (y = 0) => `M276 ${452 + y} H748 Q772 ${452 + y} 769 ${476 + y} L742 ${758 + y} Q738 ${796 + y} 700 ${796 + y} H324 Q286 ${796 + y} 282 ${758 + y} L255 ${476 + y} Q252 ${452 + y} 276 ${452 + y} Z`;
const straps = (y = 0, w = 40) => `<path d="M372 ${470 + y} Q372 ${300 + y} 452 ${300 + y}" fill="none" stroke="#fff" stroke-width="${w}" stroke-linecap="round"/><path d="M652 ${470 + y} Q652 ${300 + y} 572 ${300 + y}" fill="none" stroke="#fff" stroke-width="${w}" stroke-linecap="round"/><path d="M452 ${300 + y} H572" stroke="#fff" stroke-width="${w}" stroke-linecap="round"/>`;
const strapsOpen = (y = 0, w = 40) => `<path d="M360 ${470 + y} C360 ${330 + y} 420 ${290 + y} 470 ${300 + y}" fill="none" stroke="#fff" stroke-width="${w}" stroke-linecap="round"/><path d="M664 ${470 + y} C664 ${330 + y} 604 ${290 + y} 554 ${300 + y}" fill="none" stroke="#fff" stroke-width="${w}" stroke-linecap="round"/>`;
const dropPath = (cx, top, r) => `M${cx} ${top} C${cx} ${top} ${cx - r} ${top + r * 1.25} ${cx - r} ${top + r * 1.95} A${r} ${r} 0 0 0 ${cx + r} ${top + r * 1.95} C${cx + r} ${top + r * 1.25} ${cx} ${top} ${cx} ${top} Z`;
Object.assign(G, {
  e: { body: (id) => `<mask id="m${id}"><rect width="1024" height="1024" fill="#fff"/><path d="${dropPath(512, 520, 66)}" fill="#000"/></mask>${straps(0)}<path d="${tote()}" fill="url(#wf${id})" mask="url(#m${id})"/>` },
  f: { body: (id) => `${strapsOpen(40)}<path d="${dropPath(512, 196, 58)}" fill="#fff"/><path d="${tote(40)}" fill="url(#wf${id})"/><path d="M300 ${540} H724" stroke="#000" stroke-opacity=".08" stroke-width="12" stroke-linecap="round"/>` },
  g: { body: (id) => `<mask id="m${id}"><rect width="1024" height="1024" fill="#fff"/><path d="M466 600 Q466 548 512 548 Q558 548 558 600" fill="none" stroke="#000" stroke-width="26" stroke-linecap="round"/><path d="M410 612 H614 L598 734 Q596 752 578 752 H446 Q428 752 426 734 Z" fill="#000"/></mask><path d="${dropPath(512, 220, 230)}" transform="translate(0 -30)" fill="url(#wf${id})" mask="url(#m${id})"/>` },
  h: { body: (id) => `<mask id="m${id}"><rect width="1024" height="1024" fill="#fff"/><path d="M512 540 V676 M458 626 L512 680 L566 626" fill="none" stroke="#000" stroke-width="40" stroke-linecap="round" stroke-linejoin="round"/></mask>${strapsOpen(0)}<path d="${tote()}" fill="url(#wf${id})" mask="url(#m${id})"/>` },
});
PAL.ocean = [['#6ff7d6', '#17c3b2', '#2370e6'], '#06304a'];
// final: the emerald tote with the drop cut out of it, plus a folded rim and a soft inner lip
G.final = { body: (id) => `<mask id="m${id}"><rect width="1024" height="1024" fill="#fff"/><path d="${dropPath(512, 540, 68)}" fill="#000"/></mask>
  ${straps(0, 42)}
  <path d="${tote()}" fill="url(#wf${id})" mask="url(#m${id})"/>
  <path d="M262 452 H762 L758 498 H266 Z" fill="#0b8f72" fill-opacity=".10"/>
  <path d="M270 500 H754" stroke="#0b8f72" stroke-opacity=".16" stroke-width="6" stroke-linecap="round"/>` };
PAL.final = [['#7af7c8', '#18c98d', '#0b8d8a'], '#03382b'];
