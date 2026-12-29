# Nashville Unlisted

Website for nashvilleunlisted.com — static site hosted on Render.

## Building

Content lives in `src/`. Run `node build.js` to rebuild the private preview (all pages noindex).
See `LAUNCH.md` for going live, domains and county-page waves.

## Seller guides (`/guides/`)

Articles live in `src/guides.js`. Edit there, then run `LAUNCH=1 WAVE=3 node build.js`. The build makes each page,
the `/guides/` index, the home page links and the sitemap entries. Update `updated` when facts change.

## Nashville page, photo estimate page, tracking

- `/sell-my-house-fast/nashville-tn/` and `/repair-estimate/` content is in `src/nashville.js`. The estimator form and
  script (`src/estimator.*`) are shared with the home page.
- `GA_ID` in `build.js` is the seller site's Google Analytics ID. Blank means no Google tag. Setting it also updates the
  privacy policy. Every lead form sends `generate_lead`; taps on
  phone and text links send `contact_click`. The 615 funnels use the same ID (`GA_ID` in `build-funnels.js`).
- `src/lastmod.json` holds the sitemap dates. The build updates it only when a page's visible content changes. Commit it.

## Sales funnels (615offer.com, 615buys.com)

One-page sites in `funnels/`, built by `node build-funnels.js` (edit that file, not `funnels/`). Leads reach
Boaz with the domain as their source. Add `?c=name` to a link or QR code to record a campaign in the notes.

## Boaz (admin CRM) — `api/`

- **Transactions** (`/admin/tc`): transaction coordinator for assignments, double closes and novations.
  Checklists and deadlines (`tc-flows.js`), Tennessee SB 909 notice timing, AI contract reader,
  PDF templates (`tc-docs.js`, attorney review required), milestone updates, daily task email,
  and private portals for the title company and end buyer (`/tc/p/<token>`).
- **Moses** (`/admin/moses`): AI assistant that searches Boaz and finds any record or file (`moses.js`).
- **Facebook lead stages** (`meta.js`): when a lead from a Facebook or Instagram click moves to contacted, walkthrough set,
  offer made, under contract or closed, Boaz tells Meta. It sends only Facebook's click and browser IDs, as the privacy
  policy says. On when `META_CAPI_TOKEN` is set.
- Optional env: `BUYER_ENTITY` (legal name printed on documents, default "Four Neighbors Home Buyers").
- **Live auctions** (`/admin/auctions`, `auction.js`): online-only live auctions of assignment deals.
  Investors watch live video from the house and register and bid at `nashvilleunlisted.com/auction/<id>`
  (`deals/auction/index.html`). See `AUCTIONS.md`.
