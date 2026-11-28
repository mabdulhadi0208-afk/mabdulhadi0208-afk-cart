// Renders the app icon: build/icon.svg and build/icon.png (1024), src/icon.png (the window icon on Windows and Linux).
// node scripts/icon/final.js [out folder]
const { chromium } = require('playwright'); const fs = require('fs'); const path = require('path'); const { frame, G } = require('./icons');
(async () => { const svg = frame('final', G.final); const out = process.argv[2] || path.join(__dirname, '..', '..', 'build');
  fs.writeFileSync(out + '/icon.svg', svg);
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1024, height: 1024 } });
  await p.setContent(`<style>html,body{margin:0;background:transparent}</style>${svg}`); await p.screenshot({ path: out + '/icon.png', omitBackground: true }); await b.close(); })();
