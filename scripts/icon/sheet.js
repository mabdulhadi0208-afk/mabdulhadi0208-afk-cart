// The concept sheet: each concept big, at 32 px and 16 px, on light and dark, next to the 1.3 icon.
// node scripts/icon/sheet.js <out.png> [old icon.png]
const { chromium } = require('playwright'); const fs = require('fs'); const { frame, G } = require('./icons');
(async () => {
  const out = process.argv[2]; const old = process.argv[3] && fs.existsSync(process.argv[3]) ? 'data:image/png;base64,' + fs.readFileSync(process.argv[3]).toString('base64') : '';
  const url = (svg) => 'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64');
  const items = [['1.3 (now)', old], ...['arrow', 'tag', 'mono', 'fold'].map(k => [k, url(frame(k, G[k]))])];
  const col = ([n, u]) => `<div class="c"><b>${n}</b><img src="${u}" width="240"><div class="row l"><img src="${u}" width="32"><img src="${u}" width="16"></div><div class="row d"><img src="${u}" width="32"><img src="${u}" width="16"></div></div>`;
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1400, height: 520 } });
  await p.setContent(`<style>body{margin:0;font:600 18px system-ui;background:#fff;display:flex;gap:20px;padding:24px}.c{display:flex;flex-direction:column;align-items:center;gap:12px}.row{display:flex;gap:18px;align-items:center;justify-content:center;width:240px;height:64px;border-radius:12px}.l{background:#eef2f1}.d{background:#15191b}</style>${items.map(col).join('')}`);
  await p.waitForTimeout(300); await p.screenshot({ path: out }); await b.close();
})();
