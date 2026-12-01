'use strict';
// Drop on the web: builds getlumen.info/drop/ from the app's own UI.
//   node scripts/web/build.js <site folder>        (writes <site folder>/drop/)
// The page is src/ui (index.html, app.css, app.js, jelly.js, logos/) plus src/shopify.js, the pure modules
// (stores, carriers, prices, orders) wrapped for the browser in lib.js, and scripts/web/shim.js, which implements
// window.drop on fetch, localStorage and IndexedDB. web.css adds the download button, the popup and a phone layout.
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..', '..');
const site = process.argv[2];
if (!site) { console.log('usage: node scripts/web/build.js <site folder>'); process.exit(1); }
const out = path.join(site, 'drop');
const version = require(path.join(root, 'package.json')).version;
// og.jpg (the share picture) is made by hand, not built: keep it across rebuilds
const ogFile = path.join(out, 'og.jpg'); const og = fs.existsSync(ogFile) ? fs.readFileSync(ogFile) : null;
const snapKeep = path.join(out, 'feed-snapshot.json'); const keptSnap = fs.existsSync(snapKeep) ? fs.readFileSync(snapKeep, 'utf8') : (process.env.DROP_SNAPSHOT && fs.existsSync(process.env.DROP_SNAPSHOT) ? fs.readFileSync(process.env.DROP_SNAPSHOT, 'utf8') : null);
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(path.join(out, 'logos'), { recursive: true });
if (og) fs.writeFileSync(ogFile, og);
const cp = (from, to) => fs.copyFileSync(path.join(root, from), path.join(out, to));

for (const f of ['app.css', 'app.js', 'jelly.js', 'account.css', 'account.js']) cp('src/ui/' + f, f);
// Sign in with Google (sync through the person's own Google Drive): only with a Web OAuth client ID, from the env
// (DROP_GOOGLE_WEB_CLIENT_ID; see docs/google-setup.md). Without one the Account and sync card stays hidden.
const webClient = /^[\w.-]+\.apps\.googleusercontent\.com$/.test(process.env.DROP_GOOGLE_WEB_CLIENT_ID || '') ? process.env.DROP_GOOGLE_WEB_CLIENT_ID : '';
cp('src/sync.js', 'sync.js');
cp('scripts/web/sync-web.js', 'sync-web.js');
fs.mkdirSync(path.join(out, 'google'), { recursive: true });
for (const f of fs.readdirSync(path.join(root, 'src/ui/google'))) fs.copyFileSync(path.join(root, 'src/ui/google', f), path.join(out, 'google', f));
cp('src/shopify.js', 'shopify.js');
cp('src/currency.js', 'currency.js');
cp('src/taste.js', 'taste.js');
cp('src/search.js', 'search.js');
cp('src/ui/uisounds.js', 'uisounds.js');
cp('src/data.js', 'data.js');
fs.mkdirSync(path.join(out, 'fonts'), { recursive: true });
for (const f of fs.readdirSync(path.join(root, 'src/ui/fonts'))) fs.copyFileSync(path.join(root, 'src/ui/fonts', f), path.join(out, 'fonts', f));
cp('scripts/web/shim.js', 'shim.js');
cp('scripts/web/web.css', 'web.css');
cp('src/icon.png', 'icon.png'); // the app icon (scripts/icon/final.js) as the favicon and apple-touch-icon
const logos = fs.readdirSync(path.join(root, 'src/ui/logos')).filter(f => f.endsWith('.webp'));
for (const f of logos) fs.copyFileSync(path.join(root, 'src/ui/logos', f), path.join(out, 'logos', f));

// 1.10.6: the logo list was 285 KB of lib.js (100 KB gzipped) on the first paint's path. Every store in the hand-made
// directory has its logo (npm test checks it), so the page works the list out from the stores, and lib.js carries only
// the differences: { extra: logos with no store, missing: stores with no logo }
const STD = require(path.join(root, 'src', 'stores.js'));
const logoSet = new Set(logos.map(f => f.slice(0, -5)));
const logoHosts = new Set(STD.STORES.filter(s => !s.mono).map(s => STD.hostOf(s.domain).replace(/^www\./, '')));
const logoDiff = { extra: [...logoSet].filter(h => !logoHosts.has(h)), missing: [...logoHosts].filter(h => !logoSet.has(h)) };
// the pure modules, each wrapped as a CommonJS module for the browser
const mods = ['carriers', 'stores', 'prices', 'orders'];
let lib = `'use strict';\n// Drop ${version}: src/${mods.join('.js, src/')}.js for the browser (built by scripts/web/build.js)\n(function () {\n  const M = {};\n  const req = (n) => M[n.replace(/^\\.\\//, '').replace(/\\.js$/, '')];\n`;
for (const m of mods) lib += `  (function () {\n    const module = { exports: {} }, exports = module.exports, require = req;\n${fs.readFileSync(path.join(root, 'src', m + '.js'), 'utf8')}\n    M['${m}'] = module.exports;\n  })();\n`;
lib += `  window.DROP_SKIP = ${JSON.stringify(JSON.parse(fs.readFileSync(path.join(__dirname, 'redirects.json'), 'utf8')).filter(d => !(d in JSON.parse(fs.readFileSync(path.join(__dirname, 'redirect-hosts.json'), 'utf8')))))};\n  window.DROP_REDIRECT = ${fs.readFileSync(path.join(__dirname, 'redirect-hosts.json'), 'utf8').replace(/\s+/g, ' ').trim()}; // 1.7.1: where those stores redirect to, asked directly (their JSON there allows other sites)\n  window.DropLib = M;\n  window.DROP_VERSION = ${JSON.stringify(version)};\n  window.DROP_GOOGLE_WEB_CLIENT_ID = ${JSON.stringify(webClient)};\n  window.DROP_LOGOS = ${JSON.stringify(logoDiff)};\n})();\n`;
// 1.9.2: which multi-brand stores sell which brands (src/stockists.json, scripts/stores/vendors.py), so search asks them first
const stockFile = path.join(root, 'src', 'stockists.json');
// 1.10.6: in its own file, read once the page has painted (search uses it; the first paint does not)
fs.writeFileSync(path.join(out, 'stockists.json'), fs.existsSync(stockFile) ? JSON.stringify(JSON.parse(fs.readFileSync(stockFile, 'utf8'))) : '{}');
// 1.10: the big directory (src/stores-more.txt) in chunks of 10,000 stores, loaded by shim.js after the first paint
const moreFile = path.join(root, 'src', 'stores-more.txt');
const moreLines = fs.existsSync(moreFile) ? fs.readFileSync(moreFile, 'utf8').split('\n').filter(l => l.trim()) : [];
fs.mkdirSync(path.join(out, 'more'), { recursive: true });
let moreN = 0; for (let i = 0; i < moreLines.length; i += 10000) fs.writeFileSync(path.join(out, 'more', `${moreN++}.txt`), moreLines.slice(i, i + 10000).join('\n') + '\n');
lib += `window.DROP_MORE = ${moreN};\n`;
fs.writeFileSync(path.join(out, 'lib.js'), lib);

// the page: the app's index.html with the web's head, its own scripts and a CSP that lets it reach the stores
let html = fs.readFileSync(path.join(root, 'src/ui/index.html'), 'utf8');
const desc = 'Drop on the web: shop hundreds of stores in one place, save anything and watch its price, and track every parcel. No account, nothing to install.';
const head = `<meta http-equiv="Content-Security-Policy" content="default-src 'self'; img-src 'self' data: https:; style-src 'self' 'unsafe-inline'; script-src 'self'${webClient ? ' https://accounts.google.com' : ''}; connect-src 'self' https:; frame-src ${webClient ? 'https://accounts.google.com' : "'none'"}; object-src 'none'">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <title>Drop: shop every store, track every parcel</title>
  <meta name="description" content="${desc}">
  <link rel="canonical" href="https://drop.getlumen.info/">
  <link rel="icon" type="image/png" href="icon.png">
  <link rel="apple-touch-icon" href="icon.png">
  <meta name="theme-color" content="#14b884">
  <meta property="og:site_name" content="Drop">
  <meta property="og:type" content="website">
  <meta property="og:title" content="Drop: shop every store, track every parcel">
  <meta property="og:description" content="${desc}">
  <meta property="og:url" content="https://drop.getlumen.info/">
  <meta property="og:image" content="https://drop.getlumen.info/og.jpg">
  <script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@graph': [
    { '@type': 'WebSite', name: 'Drop', url: 'https://drop.getlumen.info/', description: 'Shop hundreds of stores in one place, save anything and watch its price, and track every parcel.' },
    { '@type': 'SoftwareApplication', name: 'Drop', applicationCategory: 'ShoppingApplication', operatingSystem: 'macOS, Windows, Web', softwareVersion: version, url: 'https://drop.getlumen.info/', image: 'https://drop.getlumen.info/og.jpg', downloadUrl: 'https://github.com/mabdulhadi0208-afk/mabdulhadi0208-afk-cart/releases/latest', offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' } }] })}</script>
  <meta name="twitter:card" content="summary_large_image">
  <link rel="preconnect" href="https://cdn.shopify.com">
  <link rel="preload" href="feed-snapshot.json" as="fetch" crossorigin>`;
html = html.replace(/<meta http-equiv="Content-Security-Policy"[^>]*>\s*<meta name="viewport"[^>]*>\s*<title>Drop<\/title>/, head);
html = html.replace('<link rel="stylesheet" href="app.css">', '<link rel="stylesheet" href="app.css">\n  <link rel="stylesheet" href="web.css">');
html = html.replace('  <script src="../shopify.js"></script>', '  <script src="lib.js"></script>\n  <script src="shopify.js"></script>\n  <script src="currency.js"></script>\n  <script src="taste.js"></script>\n  <script src="search.js"></script>\n  <script src="data.js"></script>\n  <script src="sync.js"></script>\n  <script src="shim.js"></script>\n  <script src="sync-web.js"></script>');
html = html.replace('  <script src="../currency.js"></script>\n', '');
html = html.replace('  <script src="../taste.js"></script>\n', '');
html = html.replace('  <script src="../search.js"></script>\n', '');
html = html.replace('  <script src="../data.js"></script>\n', '');
html = html.replace('<body>', '<body class="web">');
// 1.10.6: the scripts are deferred: the browser fetches them all at once (they were fetched one after another, one
// round trip each, about half a second on a first visit) and still runs them in order once the page is parsed.
// 1.10.2: every script and stylesheet carries the version (GitHub Pages caches each file for 10 minutes, so a new
// index.html must never run with an older shopify.js or app.js)
html = html.replace(/<script src="([\w-]+\.js)"><\/script>/g, `<script defer src="$1?v=${version}"></script>`).replace(/<link rel="stylesheet" href="([\w-]+\.css)">/g, `<link rel="stylesheet" href="$1?v=${version}">`);
if (!html.includes('shim.js') || !html.includes('canonical')) throw new Error('index.html did not take the web head');
if (!html.includes('drop.getlumen.info') || html.includes('getlumen.info/drop/')) throw new Error('the web head must point at https://drop.getlumen.info/');
fs.writeFileSync(path.join(out, 'index.html'), html);
// 1.10.6: the service worker, with this build's version and its shell (the page, every script and stylesheet with its
// ?v, the fonts and the icon); a repeat visit paints from it at once
const shell = ['./', ...[...html.matchAll(/(?:src|href)="([\w.-]+\.(?:js|css)\?v=[^"]+)"/g)].map(m => m[1]), ...fs.readdirSync(path.join(out, 'fonts')).filter(f => f.endsWith('.woff2')).map(f => 'fonts/' + f), 'icon.png'];
fs.writeFileSync(path.join(out, 'sw.js'), fs.readFileSync(path.join(__dirname, 'sw.js'), 'utf8').replace("'__DROP_VERSION__'", JSON.stringify(version)).replace('__DROP_SHELL__', JSON.stringify(shell)));
// 1.10.6: the Discover snapshot (scripts/web/snapshot.js, made daily by .github/workflows/snapshot.yml): kept across
// rebuilds like og.jpg, or an empty one until the first run
const snapFile = path.join(out, 'feed-snapshot.json');
if (!fs.existsSync(snapFile)) fs.writeFileSync(snapFile, keptSnap || JSON.stringify({ t: 0, items: [] }));
console.log(`built ${out}: ${logos.length} logos, Drop ${version}`);
