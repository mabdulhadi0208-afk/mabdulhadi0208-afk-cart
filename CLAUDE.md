# Drop: standing rules

Drop is an Electron shopping app for Mac (and Windows): a feed of real products (Discover), native store and product
pages, save products and watch their prices, and track every order and parcel. Since 1.3 browsing never opens a store's
website: every store gets Drop's own page, and only Buy (the Shopify cart permalink) or an explicit Open store goes to
the store. It also runs on the web at https://getlumen.info/drop/. It is part of the owner's family of apps (Lumen, Surge, Koi, Grab) and
shares their look (Lumen's Nova design language) and their motion (Lumen's jelly springs).

- Repo: `mabdulhadi0208-afk/mabdulhadi0208-afk-cart`, branch `main`.
- Mac download: https://github.com/mabdulhadi0208-afk/mabdulhadi0208-afk-cart/releases/latest/download/Drop-mac-arm64.dmg

## Rules (never break these)

1. NO EMOJIS anywhere in the app, its pages, the README or the release notes. Plain words only. (`npm test` checks `src/` and the README.)
2. Talk to the owner in Gen Z slang with emojis (chat only, never in the app).
3. Jelly spring physics on every motion: `src/ui/jelly.js` is Lumen's `ui/jelly.js`, copied unchanged. Since 1.3 (the owner: "THERE IS TO MUCH LAG") only the press springs are used (`Jelly.init({ press })`, mode `calm` by default), no smooth-scroll hijack, no hover tilt. Only transform and opacity animate; nothing loops. No backdrop-filter, blur, star layers or stacked shadows; long lists use `content-visibility`. Check with `scripts/perf.js` before and after UI work.
4. Every update rewrites `WHATS_NEW` in `src/ui/app.js` with ONLY that version's changes (remove older items) and sets its `version` to the new major.minor. It shows once after Drop updates to that version; new installs see the welcome instead.
5. Release = bump `version` in `package.json` and push to `main`. `.github/workflows/build.yml` runs the unit tests, builds, runs the release gate (self test plus a self-update swap) and publishes `Drop-mac-arm64.dmg`, `Drop-mac-arm64.zip` and `Drop-win-x64.exe`. The release notes are the bullet lines (`- ...`) of the release commit's message, so write them for users.
6. Before every release: `npm test` (unit tests plus the Electron smoke test) must pass, and take fresh screenshots (`npm run shots -- <dir>`) and look at every screen, light and dark, for misplaced UI.
7. Never commit signing keys, `.p12` files, tokens or other secrets.
8. Privacy: Drop sends nothing anywhere except to the stores and carriers the user opens (plus GitHub for updates, and one exchange-rate request a day to api.frankfurter.dev, the ECB's rates, which sends no personal data). No analytics, no accounts, no servers.
9. Run long commands in the background.

## Code map

- `src/main.js`: the main process: the window, the shopping browser (one `WebContentsView` per tab in the persistent session `persist:drop-shop`), page reading, saved items and price checks, orders and parcel checks, favicons, IPC.
- `src/preload.js`: the only bridge for Drop's own UI (`window.drop`). Store pages get no preload; Drop reads them from an isolated world (`X.COLLECT`).
- `src/extract.js`: product, order and tracking detection (schema.org JSON-LD, microdata, OpenGraph, text). Pure and unit tested.
- `src/carriers.js`: carriers, tracking-number patterns, tracking links, status and dates from carrier pages (ported from Lumen's `src/parcels.js`).
- `src/orders.js`, `src/prices.js`: the order list and timeline, and the price-tracking logic. Pure and unit tested.
- `src/shopify.js`: Shopify stores natively: parses `products.json`, `products/<handle>.json`, `search/suggest.json`, `meta.json` (currency) into Drop products, the cart permalink, the feed order and mix, and `createClient({ fetchJSON, cache })` with TTLs and dead/busy-store handling. Pure (UMD), used by main, the renderer and the web shim; unit tested with `test/fixtures/shopify-*.json`.
- `src/stores.js`: the store directory (one line per store: `Name|domain|cat|countries|search|flags`, flag `sh` = Shopify, exposed as `shopify: true`) and search URLs. About 1,700 stores: the hand-made first block, then (1.2) stores from Wikidata, each checked live.
- `scripts/stores/`: the tools that grew the directory (Python 3, run from a scratch folder). Wikidata: `pull.py <class QIDs>`, `pullind.py`, `pullbrand.py` and `info.py` pull retail items with websites, `labels.py`/`names.py` add labels, `cand.py` classifies and dedupes, `check.py` live-checks (alive, not parked, cart or store platform, Shopify via HTML or `/products.json`), `select.py` keeps the best known. Only the top ~2,400 Wikidata candidates (of ~19,600) were checked for 1.2, so re-running `check.py` on the rest is the next step. `scan.py LIST.csv OUT i n threads` scans a domain-ranking list (Tranco top 1M) for shops by store-platform signals, checkpointing to `OUT/done<i>.txt` and `OUT/hits<i>.jsonl` (rerun the same command to resume); it was stopped after ~27,000 domains.
- `src/currency.js` (1.5): every price in the chosen currency (Settings, Currency: auto = the system locale's, a store's own, or a code). Pure (UMD): rates parsing, convert, format (Intl, per-currency decimals), display (converted text plus the store's original), and `createRates` (daily fetch from frankfurter.dev, kept in `userData/rates.json` or localStorage on the web, offline keeps the last rates, no rates = store prices). Display only: price drops compare in the store's currency. SELFTEST, shots and perf use fixed test rates (`TEST_RATES` in main.js).
- Look (1.5): warm paper / deep ink tokens, Instrument Serif headings and Geist UI (`src/ui/fonts`, OFL, subset woff2, font-display swap, preloaded), hairlines, pill buttons, ink primary buttons, emerald only as the accent, champagne (`--gold`) second. The 1.5 layer sits at the end of `app.css`.
- `src/updater.js`: the auto-updater (from Grab). `src/selftest.js`: the release gate and smoke test (`DROP_SELFTEST=1`).
- `src/ui/`: the UI (`index.html`, `app.css`, `app.js`, `jelly.js`). Views: Discover (feed), Stores, store page, product page, Saved, Orders, Browser (built-in, for stores without a product feed and checkout), Settings.
- `main.js` Shopify IPC: `shop:feed`, `shop:store`, `shop:product`, `shop:search`, `shop:save`, `shop:buy`; JSON fetched through the shop session, cached in `userData/shopify`. `DROP_SHOPIFY_BASE` points every store at a local fake (tests, shots, perf).
- Web version: `node scripts/web/build.js <site>` writes `<site>/drop/` (gh-pages of `mabdulhadi0208-afk/lumen`): src/ui plus `lib.js` (stores, carriers, prices, orders wrapped for the browser), `scripts/web/shim.js` (`window.drop` on fetch, localStorage and IndexedDB; the download popup and the top-left Download button) and `scripts/web/web.css` (phone layout). `scripts/web/redirects.json`: Shopify stores that redirect, which a browser cannot follow cross-site. Rebuild and recommit the site with every Drop release.
- `src/ui/logos/`: a logo for every store in the directory (`<domain>.webp`, 128 px), bundled so they show at once and offline. `npm test` checks every store has one. To fill in new stores: `python3 scripts/logos/fetch.py --fast` (icon services only, much quicker; then `--fast --small`), `python3 scripts/logos/tidy.py` (drops generic host icons, re-centres tiny marks), and `python3 scripts/logos/monogram.py` last, for stores whose sites block every logo source.
- Product pictures: `pimg` in `src/main.js` fetches each picture once through the shop session and keeps it in `userData/pictures`; a product with no picture, or one that fails, shows its store's logo.
- `scripts/unit-test.js`, `scripts/smoke.js`, `scripts/shots.js` (+ `shots-run.js`), `scripts/icon/` (the icon: `node scripts/icon/final.js` renders `build/icon.png` with Playwright).

## Testing

- `npm test`: unit tests, then the Electron smoke test (under `xvfb-run` on Linux without a display).
- `npm run shots -- /some/dir`: screenshots of every main screen, light and dark, with sample data (`scripts/sample.js`, which also serves a fake Shopify).
- `xvfb-run -a npx electron scripts/perf.js --no-sandbox`: Discover first-products time, store and product page load times, screen switch times and wheel-scroll frame times. `DROP_FAKE_MS=250` adds latency to the fake stores, `DROP_PERF_PROFILE=<dir>` reuses a profile (run twice to measure a relaunch).
- Speed (1.4): the last feed is kept in localStorage (`drop-feed2:<ns>:<cat>`, off in the self test) and painted at once, then revalidated; main asks for the first feed page at start (`warmFeed`, never in SELFTEST or offline); products.json and meta.json are fetched together. No CSS transitions or entrance animations: only the press springs and loading spinners move.
- Icon (1.4): a flat drop with a price-drop arrow cut out, on an emerald-to-teal squircle. `scripts/icon/icons.js` holds it and the concepts, `node scripts/icon/final.js` renders `build/icon.png`; `src/icon.png` is a 512 px copy; the in-app mark is `#drop-mark` in `src/ui/index.html`.
