# Drop

Every store. Every parcel. One app.

Drop is a shopping app for Mac and Windows that works with any online store in the world.

## What it does

- **Your currency.** Every price, everywhere in Drop, shown in the currency you pick (or each store's own), converted
  at the day's European Central Bank rate. Stores still charge in their own currency, and Drop says so before you buy.
  Drop asks each store which currency its prices are really in (the cart's currency), and if a price still looks
  wrong once converted it shows the store's own price instead.
- **Discover.** A feed of real products from more than 2,700 stores, mixed across fashion, beauty, home, shoes, tech
  and more, with the stores you follow first. Scroll, tap, done.
- **A directory of 32,908 real stores.** Every one checked live: it answers, is not parked, really sells things
  online, and is not adult, gambling, drugs, weapons or tobacco. 20,412 of them open natively in Drop.
- **Stores open in Drop.** Every store gets Drop's own page. For stores that share their products (Shopify stores,
  through their public product data), the page shows their products right away: pictures, sizes and colours, stock,
  price and sale price, with a search inside the store. Stores that do not share their products open on their own
  site in Drop's built-in browser, with tabs, and your sign-ins and carts stay put.
- **Buy in one step.** Pick a size and tap Buy: the store's own checkout opens with the item already in your cart.
  You pay the store directly.
- **Search everywhere.** Products you can buy right here come first, then the web and your chosen stores' own search
  pages.
- **Find any store by name.** Type a store the way you say it (prodirect, jd, zalando) and it comes first, as a
  banner that opens the store right inside Drop, with its best sellers and stores like it underneath. A store's page
  keeps loading as you scroll, through everything it sells.
- **Save and watch prices.** Tap the heart on any product. Drop keeps a price history with a small chart, sorts things
  into collections, and tells you when a price drops or a sold-out item is back.
- **Track every parcel.** Orders add themselves when you check out (Drop reads the confirmation page). Paste any
  tracking number or tracking link from more than 400 carriers, including UPS, FedEx, USPS, DHL, Royal Mail, Canada Post,
  Australia Post, PostNL, DPD, GLS, Evri, La Poste, Japan Post, China Post and Amazon. Each parcel gets a timeline from
  ordered to delivered, the delivery date when the carrier gives one, and a notification when it moves. Delivered
  parcels archive themselves.
- **On the web too.** https://getlumen.info/drop/ runs the same Drop in any browser: Discover, store and product
  pages, Saved with price history (kept in your browser) and carrier detection for tracking numbers.

## Install

- Mac: download **Drop-mac-arm64.dmg** from the latest release and drag Drop to Applications. Since 1.10.7 Drop is
  signed with an Apple Developer ID and notarized by Apple, so it opens with a double-click.
- Windows: run **Drop-win-x64.exe** (if SmartScreen shows up: More info, then Run anyway).

Drop updates itself in the background and asks you to restart when an update is ready.

## Privacy

No account needed, no analytics, no servers of ours. Everything Drop knows stays in its own folder on your computer. Drop
only talks to the stores and carriers you open (Discover reads stores' public product data) (and to each store's own site for its logo), plus GitHub to check for updates. Price
and parcel checks run only while Drop is open, by loading the page the way you would.

Drop on the web, and the app on its very first launch, read a small file of today's Discover products from Drop's own
site (drop.getlumen.info), made each morning from the stores' public product data; nothing about you is sent.

Sync is optional. If you sign in with Google (Settings, Account and sync), Drop keeps a copy of your saved items, orders,
followed stores, settings and, if you want, what Discover learned, in a hidden folder of your own Google Drive that only
Drop can open. Drop asks Google for that folder and your name, email and picture, nothing else: it cannot see your other
files. There is no server of ours in between. Sign out to stop, or delete the synced copy from Settings at any time.

## How tracking works

Drop finds the carrier from the shape of the tracking number or from the tracking link, then reads the carrier's public
tracking page in the background. Carrier pages change often, so this is best effort: every parcel has an Open on
carrier site button, and you can always change the carrier or mark a parcel delivered yourself.

## For developers

```
npm ci
npm start          # run Drop
npm test           # unit tests and the Electron smoke test
npm run shots -- /tmp/drop-shots
xvfb-run -a npx electron scripts/perf.js --no-sandbox   # feed, store and product load times, screen switch and scroll frame times
                   # DROP_FAKE_MS=250 adds latency to the fake stores; DROP_PERF_PROFILE=<dir> reuses a profile (a relaunch)
node scripts/icon/final.js          # renders the icon (build/icon.png, build/icon.svg) from scripts/icon/icons.js
node scripts/web/build.js ../site   # Drop on the web, into <site>/drop/
```
