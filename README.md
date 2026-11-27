# Drop

Every store. Every parcel. One app.

Drop is a shopping app for Mac and Windows that works with any online store in the world.

## What it does

- **Shop any store.** A directory of more than 1,700 stores from every continent, by category and country, with search
  and favorites. Not in the list? Type any store's address and shop there. Stores open in Drop's own browser, with tabs,
  and your sign-ins and carts stay put. Checkout happens on the store's own site.
- **Search everywhere.** One search runs on the web and on your chosen stores' own search pages. Open them all as tabs,
  or put two side by side.
- **Save and watch prices.** On any product page, hit Save. Drop reads the name, price, picture and stock from the
  page, keeps a price history with a small chart, sorts things into collections, and tells you when a price drops or
  a sold-out item is back.
- **Track every parcel.** Orders add themselves when you check out (Drop reads the confirmation page). Paste any
  tracking number or tracking link from more than 400 carriers, including UPS, FedEx, USPS, DHL, Royal Mail, Canada Post,
  Australia Post, PostNL, DPD, GLS, Evri, La Poste, Japan Post, China Post and Amazon. Each parcel gets a timeline from
  ordered to delivered, the delivery date when the carrier gives one, and a notification when it moves. Delivered
  parcels archive themselves.
- **Home** shows what is arriving soon, price drops, what you looked at recently and your favorite stores.

## Install

- Mac: download **Drop-mac-arm64.dmg** from the latest release, drag Drop to Applications, then right-click it and
  choose Open the first time.
- Windows: run **Drop-win-x64.exe** (if SmartScreen shows up: More info, then Run anyway).

Drop updates itself in the background and asks you to restart when an update is ready.

## Privacy

No account, no analytics, no servers. Everything Drop knows stays in its own folder on your computer. Drop only talks to
the stores and carriers you open (and to each store's own site for its logo), plus GitHub to check for updates. Price
and parcel checks run only while Drop is open, by loading the page the way you would.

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
```
