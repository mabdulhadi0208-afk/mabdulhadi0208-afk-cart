const { chromium } = require('playwright'); const fs = require('fs'); const { frame, G, PAL } = require('./icons');
(async () => { const svg = frame('final', PAL.final[0], G.final, PAL.final[1]); const out = process.argv[2] || require('path').join(__dirname, '..', '..', 'build');
  fs.writeFileSync(out + '/icon.svg', svg);
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1024, height: 1024 } });
  await p.setContent(`<style>html,body{margin:0;background:transparent}</style>${svg}`); await p.screenshot({ path: out + '/icon.png', omitBackground: true }); await b.close(); })();
