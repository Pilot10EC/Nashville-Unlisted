# Going live

**Launched Dec 17, 2026** at https://4neighborshomebuyers.com (wave 1).

Until launch, the full site is private: it lives under `/preview-5f640143b6/`, every page is
`noindex, nofollow`, and the root still shows the "Coming soon" page.

Edit content in `src/` (home page: `src/home.html`, counties: `src/counties.js`), never in `site/`,
then run `node build.js` and commit.

## Launch day

1. **Domains (Render + GoDaddy).**
   - Render → `nashville-unlisted` service → Settings → Custom Domains: add `4neighborshomebuyers.com`
     and `www.4neighborshomebuyers.com`, then create the DNS records Render shows at GoDaddy.
   - GoDaddy → `nashvilleunlisted.com` and `forneighborshomebuyers.com` → Forwarding:
     permanent (301) forward to `https://4neighborshomebuyers.com`. Remove `nashvilleunlisted.com`
     from the Render service once forwarding works.
2. **Build the live site:** `LAUNCH=1 node build.js`, commit and push. This puts the site at the root,
   writes `sitemap.xml` and `robots.txt`, turns on indexing for the home page, the county hub and the
   wave-1 counties, and removes the preview folder.
3. **Google:** add `4neighborshomebuyers.com` in Google Search Console, submit
   `https://4neighborshomebuyers.com/sitemap.xml`, and request indexing of the home page.
4. **Google Business Profile:** create it as a service-area business (hide the address), same name and
   phone number as the site: Four Neighbors Home Buyers, (615) 314-2897.
5. **API:** in Render, set `SITE_URL` on `nashville-unlisted-api` to `https://4neighborshomebuyers.com`.
6. **Deals site:** it still uses `deals.nashvilleunlisted.com`. Move it to `deals.4neighborshomebuyers.com`
   when ready, and update the link in the home page footer.

## County waves

`src/counties.js` gives each county a wave. Only waves up to `WAVE` are indexable and in the sitemap.

- All three waves opened at launch (Dec 17, 2026) at the owner's request; build with `LAUNCH=1 WAVE=3`.
- Wave 1: 16 core Middle Tennessee counties.
- Wave 2: the rest of Middle Tennessee plus Shelby, Knox, Hamilton and Madison.
- Wave 3: the rest of East and West Tennessee. (Dec 18, 2026: East and West dropped; the site covers Middle Tennessee only and old East/West county URLs redirect to the hub.)

Before opening a wave, add a hand-written local note for its counties in `notes` at the bottom of
`src/counties.js` (what you buy there, neighborhoods, typical repairs, a recent deal). Unique local
content keeps these pages from being treated as doorway pages. Then run
`LAUNCH=1 WAVE=2 node build.js` (or `WAVE=3`), commit, push and resubmit the sitemap.
Space waves a few weeks apart.
