# Nashville Unlisted

Website for nashvilleunlisted.com — static site hosted on Render.

## Building

Content lives in `src/`. Run `node build.js` to rebuild the private preview (all pages noindex).
See `LAUNCH.md` for going live, domains and county-page waves.

## Seller guides (`/guides/`)

Articles live in `src/guides.js`. Edit there, then run `LAUNCH=1 WAVE=3 node build.js`. The build makes each page,
the `/guides/` index, the home page links and the sitemap entries. Update `updated` when facts change.

## Sales funnels (615offer.com, 615buys.com)

One-page sites in `funnels/`, built by `node build-funnels.js` (edit that file, not `funnels/`). Leads reach
Boaz with the domain as their source. Add `?c=name` to a link or QR code to record a campaign in the notes.

## Boaz (admin CRM) — `api/`

- **Transactions** (`/admin/tc`): transaction coordinator for assignments, double closes and novations.
  Checklists and deadlines (`tc-flows.js`), Tennessee SB 909 notice timing, AI contract reader,
  PDF templates (`tc-docs.js`, attorney review required), milestone updates, daily task email,
  and private portals for the title company and end buyer (`/tc/p/<token>`).
- **Moses** (`/admin/moses`): AI assistant that searches Boaz and finds any record or file (`moses.js`).
- Optional env: `BUYER_ENTITY` (legal name printed on documents, default "Four Neighbors Home Buyers").
- **Live auctions** (`/admin/auctions`, `auction.js`): online-only live auctions of assignment deals.
  Investors watch live video from the house and register and bid at `nashvilleunlisted.com/auction/<id>`
  (`deals/auction/index.html`). See `AUCTIONS.md`.
