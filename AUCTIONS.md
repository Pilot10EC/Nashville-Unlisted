# Live auctions

Investors watch live video from inside the house and bid online in real time at
`https://nashvilleunlisted.com/auction/<id>`. They register there (name, email, mobile, accept the terms)
and get a paddle number. Bids, the clock and the high bidder update instantly for everyone.

## Before the first real auction

1. **License.** Tennessee requires a real estate auction to be conducted by a licensed auctioneer who is also a
   licensed real estate broker (Tenn. Code Ann. § 62-19-102). Each auction needs the auctioneer's name and
   license number, and Boaz will not publish one without it.
2. **Terms.** The default terms in each auction are a draft. Have your attorney approve them (assignment,
   earnest money, deadline to sign, what happens if the winner backs out, buyer's premium).
3. **Video (Cloudflare).** Needs a paid Cloudflare Stream subscription.
   - `CF_ACCOUNT_ID`: Cloudflare account ID.
   - `CF_STREAM_TOKEN`: API token with *Stream: Edit*.
   - Recommended for phones on cellular: Cloudflare dashboard → Realtime → TURN → create a key, then set
     `CF_TURN_KEY_ID` and `CF_TURN_TOKEN`.
   Set these on `nashville-unlisted-api` in Render. Bidding works without video.

## Running an auction

1. Boaz → Deals → open the deal → **Run a live auction** (or Boaz → Auctions → New auction).
2. Set the opening and closing times (Central), starting bid, increment, optional reserve (kept private),
   soft close (a bid in the last 2 minutes pushes the end to 2 minutes after that bid), earnest money,
   close-by date and the auctioneer. Check **Published**.
3. **Announce to the investor list** emails every investor, and texts the ones who opted in.
4. At the house: open the auction in Boaz on your phone → **Go live from my phone** → allow camera →
   **Go live**. Hold the phone sideways; Wi-Fi is best. The screen stays awake while live.
5. Bidding opens and closes on its own. When it ends, the winner gets an email (and a text if they opted
   in), and you get an email with their name, phone and bid.
6. During the auction you can void a bid, block a bidder, add 5 minutes, end now or cancel.

Video is recorded in Cloudflare Stream. Bids, times and IP addresses are kept in the database.
