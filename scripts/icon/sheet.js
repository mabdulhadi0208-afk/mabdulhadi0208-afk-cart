const { chromium } = require('playwright'); const fs = require('fs'); const { frame, G, PAL } = require('./icons');
const combos = [['e','lagoon'],['f','lagoon'],['g','lagoon'],['h','lagoon'],['a','emerald'],['b','citrus'],['f','emerald'],['final','final']];
(async () => {
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1680, height: 980 } });
  const cells = combos.map(([g, c], i) => { const svg = frame(g + c, PAL[c][0], G[g], PAL[c][1]); fs.writeFileSync(`${g}-${c}.svg`, svg); const uri = 'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64');
    return `<div class=c><img src="${uri}" width=300 height=300><div class=s><img src="${uri}" width=64><img src="${uri}" width=32><img src="${uri}" width=16></div><b>${String.fromCharCode(65+i)}. ${g === "final" ? "Picked: emerald tote with a drop" : "glyph " + g + ", " + c}</b></div>`; }).join('');
  await p.setContent(`<style>body{margin:0;padding:30px;font:600 15px system-ui;background:linear-gradient(135deg,#f3f5fb,#e3e8f3);display:grid;grid-template-columns:repeat(4,1fr);gap:24px}.c{background:#fff;border-radius:24px;padding:16px;text-align:center;box-shadow:0 10px 30px rgba(0,0,0,.08)}.s{display:flex;gap:16px;justify-content:center;align-items:center;margin:6px 0;padding:8px;border-radius:12px;background:#1b1e2b}</style>${cells}`);
  await p.waitForTimeout(300);
  await p.screenshot({ path: process.argv[2] || 'icon-concepts.png' });
  await b.close(); })();
