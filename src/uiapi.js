// The interface API: what a live interface bundle (src/liveui.js) may rely on in Drop's preload and main process.
// Bump UI_API whenever the preload's calls or events change (src/preload.js), or what the main process answers on them
// changes in a way the screens rely on; a live bundle built after the bump then only goes to apps that have it (its
// minShell). PRELOAD_SHA256 is the preload this UI_API was set for: scripts/liveui-test.js fails when src/preload.js
// changes without updating both (bump UI_API, then: sha256sum src/preload.js).
module.exports = {
  UI_API: 1,   // 1 (1.11.0): the first live interface; liveUI / liveUIBuiltIn for Settings, About
  PRELOAD_SHA256: '111cd389a43d09b6f7590c552a1fc4a6051dbb6134862c85560b32d5fa8538ac',
  // what a live bundle carries: the window's pages, styles, scripts, fonts and pictures (src/ui), plus the pure modules
  // the page loads as ../shopify.js and so on. The store logos (75 MB) never travel: a live page reads them from the
  // app (the `logos` query). The pure modules are FROZEN: the main process runs its own copy, so a change to one of them
  // always waits for a full release (scripts/liveui-pack.js --base-check), and a bundle carries them unchanged.
  LIVE_PATHS: ['src/ui', 'src/shopify.js', 'src/currency.js', 'src/taste.js', 'src/search.js', 'src/data.js'],
  EXCLUDE: ['src/ui/logos'],
  FROZEN: ['src/shopify.js', 'src/currency.js', 'src/taste.js', 'src/search.js', 'src/data.js'],
  // changes that never ship to users (tools, tests, the website, the release gate's own fixtures), so they do not hold
  // a live interface back
  HARMLESS: [/^scripts\//, /^docs\//, /^\.github\//, /^src\/selftest\.js$/, /^src\/selftest\//, /^\.gitignore$/],
  REQUIRED: ['src/ui/index.html', 'src/ui/app.js', 'src/ui/app.css', 'src/ui/account.js', 'src/ui/jelly.js', 'src/ui/uisounds.js', 'src/shopify.js', 'src/currency.js', 'src/taste.js', 'src/search.js', 'src/data.js'],
  REPO: 'mabdulhadi0208-afk/mabdulhadi0208-afk-cart',
};
