# Drop: standing rules

Drop is an Electron shopping app for Mac (and Windows): shop any store in a built-in browser, save products and watch
their prices, and track every order and parcel. It is part of the owner's family of apps (Lumen, Surge, Koi, Grab) and
shares their look (Lumen's Nova design language) and their motion (Lumen's jelly springs).

- Repo: `mabdulhadi0208-afk/mabdulhadi0208-afk-cart`, branch `main`.
- Mac download: https://github.com/mabdulhadi0208-afk/mabdulhadi0208-afk-cart/releases/latest/download/Drop-mac-arm64.dmg

## Rules (never break these)

1. NO EMOJIS anywhere in the app, its pages, the README or the release notes. Plain words only. (`npm test` checks `src/` and the README.)
2. Talk to the owner in Gen Z slang with emojis (chat only, never in the app).
3. Jelly spring physics on every motion: `src/ui/jelly.js` is Lumen's `ui/jelly.js`, copied unchanged. Toned down, lively, no rubber-banding on scroll. Only transform and opacity animate; nothing loops while Drop is idle except the hero dots, which pause when the window is hidden.
4. Every update rewrites `WHATS_NEW` in `src/ui/app.js` with ONLY that version's changes (remove older items) and sets its `version` to the new major.minor. It shows once after Drop updates to that version; new installs see the welcome instead.
5. Release = bump `version` in `package.json` and push to `main`. `.github/workflows/build.yml` runs the unit tests, builds, runs the release gate (self test plus a self-update swap) and publishes `Drop-mac-arm64.dmg`, `Drop-mac-arm64.zip` and `Drop-win-x64.exe`. The release notes are the bullet lines (`- ...`) of the release commit's message, so write them for users.
6. Before every release: `npm test` (unit tests plus the Electron smoke test) must pass, and take fresh screenshots (`npm run shots -- <dir>`) and look at every screen, light and dark, for misplaced UI.
7. Never commit signing keys, `.p12` files, tokens or other secrets.
8. Privacy: Drop sends nothing anywhere except to the stores and carriers the user opens (plus GitHub for updates). No analytics, no accounts, no servers.
9. Run long commands in the background.

## Code map

- `src/main.js`: the main process: the window, the shopping browser (one `WebContentsView` per tab in the persistent session `persist:drop-shop`), page reading, saved items and price checks, orders and parcel checks, favicons, IPC.
- `src/preload.js`: the only bridge for Drop's own UI (`window.drop`). Store pages get no preload; Drop reads them from an isolated world (`X.COLLECT`).
- `src/extract.js`: product, order and tracking detection (schema.org JSON-LD, microdata, OpenGraph, text). Pure and unit tested.
- `src/carriers.js`: carriers, tracking-number patterns, tracking links, status and dates from carrier pages (ported from Lumen's `src/parcels.js`).
- `src/orders.js`, `src/prices.js`: the order list and timeline, and the price-tracking logic. Pure and unit tested.
- `src/stores.js`: the store directory (one line per store: `Name|domain|cat|countries|search|flags`, flag `sh` = Shopify, exposed as `shopify: true`) and search URLs. About 1,700 stores: the hand-made first block, then (1.2) stores from Wikidata, each checked live.
- `scripts/stores/`: the tools that grew the directory (Python 3, run from a scratch folder). Wikidata: `pull.py <class QIDs>`, `pullind.py`, `pullbrand.py` and `info.py` pull retail items with websites, `labels.py`/`names.py` add labels, `cand.py` classifies and dedupes, `check.py` live-checks (alive, not parked, cart or store platform, Shopify via HTML or `/products.json`), `select.py` keeps the best known. Only the top ~2,400 Wikidata candidates (of ~19,600) were checked for 1.2, so re-running `check.py` on the rest is the next step. `scan.py LIST.csv OUT i n threads` scans a domain-ranking list (Tranco top 1M) for shops by store-platform signals, checkpointing to `OUT/done<i>.txt` and `OUT/hits<i>.jsonl` (rerun the same command to resume); it was stopped after ~27,000 domains.
- `src/updater.js`: the auto-updater (from Grab). `src/selftest.js`: the release gate and smoke test (`DROP_SELFTEST=1`).
- `src/ui/`: the UI (`index.html`, `app.css`, `app.js`, `jelly.js`).
- `src/ui/logos/`: a logo for every store in the directory (`<domain>.webp`, 128 px), bundled so they show at once and offline. `npm test` checks every store has one. To fill in new stores: `python3 scripts/logos/fetch.py --fast` (icon services only, much quicker; then `--fast --small`), `python3 scripts/logos/tidy.py` (drops generic host icons, re-centres tiny marks), and `python3 scripts/logos/monogram.py` last, for stores whose sites block every logo source.
- Product pictures: `pimg` in `src/main.js` fetches each picture once through the shop session and keeps it in `userData/pictures`; a product with no picture, or one that fails, shows its store's logo.
- `scripts/unit-test.js`, `scripts/smoke.js`, `scripts/shots.js` (+ `shots-run.js`), `scripts/icon/` (the icon: `node scripts/icon/final.js` renders `build/icon.png` with Playwright).

## Testing

- `npm test`: unit tests, then the Electron smoke test (under `xvfb-run` on Linux without a display).
- `npm run shots -- /some/dir`: screenshots of every main screen, light and dark, with sample data.
