// Seller guides published at /guides/. Built by build.js.
// Fields: slug, title (H1), seo (title tag), desc, blurb (card), group, answer (short answer box), body (HTML), sources, related.
// {{G}} = guides folder, {{BASE}} = site root. Bump `updated` when you change an article's facts.
const S = {
  disclosure: ['Tennessee Code § 66-5-202, disclosure or disclaimer', 'https://law.justia.com/codes/tennessee/title-66/chapter-5/part-2/section-66-5-202/'],
  wholesale: ['Tennessee Code § 66-4-401 to 403, wholesaling disclosures (2025 bill text)', 'https://app.legiplex.com/tn/legislature/2025/2025-r/bills/hb0781/drafts-latest'],
  notice: ['Tennessee Public Chapter 515 (2025), foreclosure notices', 'https://www.tenaco.com/wp-content/uploads/2025/06/TN-HB-1127-05-22-25.pdf'],
  cfpb: ['Consumer Financial Protection Bureau, foreclosure timeline', 'https://www.consumerfinance.gov/ask-cfpb/what-is-the-120-day-rule-for-foreclosure-en-1849/'],
  cfpbList: ['Consumer Financial Protection Bureau, foreclosure avoidance checklist', 'https://files.consumerfinance.gov/f/documents/cfpb_adult-fin-ed_foreclosure-avoidance-checklist.pdf'],
  thda: ['Tennessee Housing Development Agency, foreclosure prevention', 'https://thda.org/help-for-homeowners/foreclosure-prevention'],
  market: ['October 2026 Greater Nashville Realtors figures', 'https://www.noradarealestate.com/?p=87045'],
  cvv: ['2025 Cost vs. Value report, Nashville', 'https://www.jlconline.com/cost-vs-value/2025/east-south-central/nashville-tn/'],
  cvvNat: ['2025 Cost vs. Value report, national', 'https://www.jlconline.com/cost-vs-value/2025/national/'],
  found: ['This Old House, foundation repair cost', 'https://www.thisoldhouse.com/foundations/23065159/foundation-repair-cost'],
  inspect: ['This Old House, foundation inspection cost', 'https://www.thisoldhouse.com/foundations/foundation-inspection-cost'],
  piers: ['Modernize, foundation repair cost by type', 'https://modernize.com/foundations/repair-cost'],
  monthly: ['Tennessee Code § 66-28-512, ending a month-to-month tenancy', 'https://law.justia.com/codes/tennessee/2018/title-66/chapter-28/part-5/section-66-28-512/'],
  deposit: ['Tennessee Code § 66-28-305, deposits when a rental is sold', 'https://law.justia.com/codes/tennessee/2021/title-66/chapter-28/part-3/section-66-28-305/'],
  heirs: ['Tennessee Court of Appeals, Estate of Bates (land passing to heirs)', 'https://tncourts.gov/sites/default/files/batesbopn.pdf'],
};

module.exports = { updated: '2026-12-25', guides: [
{
  slug: 'sell-house-as-is-tennessee', group: 'Selling basics',
  title: 'How to Sell a House As-Is in Tennessee',
  seo: 'How to Sell a House As-Is in Tennessee (2026 Guide)',
  desc: 'What "as-is" really means in Tennessee, what you still have to tell the buyer, your three ways to sell, and the steps from first call to closing.',
  blurb: 'What "as-is" really means here, and what you still have to tell the buyer.',
  answer: 'You can sell a Tennessee house in any condition without making repairs. You still have to give most buyers either a disclosure of the problems you know about or a disclaimer statement, and you can only use the disclaimer if the buyer agrees to it.',
  body: `
<h2>What "as-is" means, and what it doesn't</h2>
<p>As-is means you won't fix anything before closing. It doesn't mean the buyer can't inspect, and it doesn't give you permission to hide a problem. If you know the basement floods and a buyer asks, tell the truth. Saying so up front costs far less than a dispute after closing.</p>
<h2>Disclosure or disclaimer: the Tennessee rule</h2>
<p>State law gives most home sellers two choices:</p>
<ul>
<li><b>Disclosure statement.</b> You fill out a form about the condition of the house, including the material defects you know about. You don't have to hire anyone to go looking for problems.</li>
<li><b>Disclaimer statement.</b> You make no promises about condition and the buyer takes the house as it stands. This works only when the buyer waives the disclosure.</li>
</ul>
<p>Either one is due before the purchase contract is accepted. Some transfers are exempt, so ask the title company or an attorney if yours is one. If the house was built before 1978, federal lead paint rules apply too, as-is or not.</p>
<h2>Three ways to sell as-is</h2>
<div class="tw"><table><thead><tr><th>Route</th><th>Good fit when</th><th>Watch for</th></tr></thead><tbody>
<tr><td><b>List it with an agent, as-is</b></td><td>The house is livable and you have a few months</td><td>Buyers may still ask for repairs, and some loans won't cover a house in poor shape</td></tr>
<tr><td><b>Sell it yourself</b></td><td>You already have a buyer, such as a neighbor or relative</td><td>You handle pricing, paperwork and buyers who can't get a loan</td></tr>
<tr><td><b>Sell to a cash buyer</b></td><td>It needs major work, or time matters most</td><td>The price is lower, and buyers vary a lot in how they treat people</td></tr>
</tbody></table></div>
<h2>Step by step</h2>
<ol>
<li><b>Write down what you know.</b> Age of the roof, HVAC and water heater, past leaks, anything unpermitted. A one-page list is plenty.</li>
<li><b>Find out what you owe.</b> Get a mortgage payoff figure, and note any tax bills, liens or code letters.</li>
<li><b>Get more than one number.</b> Ask an agent what the house would bring as it sits today, and ask at least one cash buyer for a written offer.</li>
<li><b>Compare what you'd keep, not the price.</b> Take out commissions, closing costs, repairs and the monthly cost of waiting. Our <a href="{{BASE}}/#cash-vs-list">take-home calculator</a> does this for you.</li>
<li><b>Read the contract.</b> Look for inspection periods, who pays which costs, and whether the buyer can assign the contract to someone else.</li>
<li><b>Close at a title company.</b> They check the title, pay off the mortgage and liens from the sale, and send you the rest.</li>
</ol>
<h2>What you don't need to do</h2>
<p>If you're selling to an investor, don't paint, don't replace carpet and don't rent a dumpster. Take what you want and leave the rest, as long as the contract says that's allowed.</p>`,
  sources: ['disclosure'], related: ['repair-house-before-selling', 'how-much-do-cash-home-buyers-pay', 'cash-home-buyers-vs-realtors'],
},
{
  slug: 'how-much-do-cash-home-buyers-pay', group: 'Cash offers',
  title: 'How Much Do Cash Home Buyers Pay?',
  seo: 'How Much Do Cash Home Buyers Pay? The Math, Shown',
  desc: 'How cash home buyers work out an offer, a full worked example on a $300,000 house, and how to tell whether an offer is fair.',
  blurb: 'The formula, a full worked example, and how to check if an offer is fair.',
  answer: 'Less than full market value. Most cash buyers start with what the house would sell for fixed up, then subtract repairs, the cost of buying, holding and reselling, and a profit margin. On a house worth $300,000 fixed up that needs $35,000 of work, our own calculator comes out around $175,000.',
  body: `
<h2>The formula</h2>
<p class="formula">Value after repairs − repairs − selling and holding costs − buyer's margin = cash offer</p>
<p>Every serious buyer uses some version of this. The honest ones will show you each number.</p>
<h2>A worked example</h2>
<p>These are the same starting assumptions as the <a href="{{BASE}}/#offer-math">offer calculator on our home page</a>. They're an illustration, not a quote.</p>
<div class="tw"><table class="num"><tbody>
<tr><td>Value after repairs</td><td>$300,000</td></tr>
<tr><td>Repairs</td><td>−$35,000</td></tr>
<tr><td>Selling and holding costs (10%)</td><td>−$30,000</td></tr>
<tr><td>Investor margin (20%)</td><td>−$60,000</td></tr>
<tr class="sum"><td>Cash offer</td><td>$175,000</td></tr>
</tbody></table></div>
<p>The margin covers profit and also risk: hidden damage, a slow market, a project that runs over. If a buyer plans to assign the contract to another investor, their fee comes out of that same margin.</p>
<h2>What moves the number</h2>
<ul>
<li><b>Nearby sales.</b> The value after repairs should come from recent sales of similar updated houses close by. It has more effect on the offer than anything else.</li>
<li><b>Repair scope.</b> Roof, foundation, HVAC, plumbing and electrical matter much more than paint and carpet.</li>
<li><b>How easily it will resell.</b> A three-bedroom in a busy area carries less risk than an unusual house on a rural road.</li>
<li><b>What you need.</b> Extra time in the house or leaving belongings behind can affect the terms.</li>
</ul>
<h2>What about the "70% rule"?</h2>
<p>You may read that investors pay 70% of the fixed-up value, minus repairs. It's a rule of thumb, not a law. On the example above it gives $175,000, the same answer, but real offers land on either side of it.</p>
<h2>How to check an offer</h2>
<ol>
<li>Ask which sales the buyer used for the value after repairs, then look them up.</li>
<li>Ask for the repair list with a price on each item. Get your own contractor's opinion on the big ones.</li>
<li>Ask if you'll pay any fees or closing costs. Compare offers after those come out.</li>
<li>Ask what would make the price change before closing. "Nothing, unless we find something new, and we'd show you" is a good answer.</li>
<li>Get a second offer, and an agent's opinion of the as-is price.</li>
</ol>
<h2>When a cash offer isn't your best option</h2>
<p>If the house is in good shape and you can wait a few months, listing will usually leave you with more money. We'd rather tell you that than buy a house you should have listed. See the <a href="{{G}}cash-home-buyers-vs-realtors/">side-by-side comparison</a>.</p>`,
  sources: [], related: ['cash-home-buyers-vs-realtors', 'choose-reputable-cash-home-buyer-tennessee', 'how-long-to-sell-house-for-cash'],
},
{
  slug: 'selling-inherited-house-tennessee', group: 'Life situations',
  title: 'Selling an Inherited House in Tennessee',
  seo: 'Selling an Inherited House in Tennessee: Probate, Heirs and Taxes',
  desc: 'Who can sign to sell an inherited house in Tennessee, when probate matters, what to do with several heirs, and how taxes usually work.',
  blurb: 'Who can sign, when probate matters, and what to do with several heirs.',
  answer: 'Yes, you can sell an inherited house in Tennessee, often while the estate is still open. The first question is who has the legal right to sign. That may be the heirs, the people named in the will or the executor, so talk with a probate attorney before you sign anything.',
  body: `
<p>If you're reading this soon after losing someone, we're sorry. Very little of this has to happen in the first week. Secure the house, keep it insured, and take the rest in order.</p>
<h2>First, look after the house</h2>
<ul>
<li>Change the locks and collect the keys.</li>
<li>Call the insurance company. Many policies limit coverage once a house sits empty, so tell them it's vacant.</li>
<li>Keep the heat on in winter so pipes don't freeze.</li>
<li>Keep paying the mortgage, taxes and insurance if you can, or call the lender to explain what happened.</li>
</ul>
<h2>Who has the right to sell?</h2>
<p>In Tennessee, land and houses usually pass straight to the heirs at death when there's no will. When there is a will, they generally pass to the people it names, unless the will puts the property under the executor's control. So being named executor doesn't always mean you can sell the house alone.</p>
<div class="tw"><table><thead><tr><th>Situation</th><th>Who usually signs</th></tr></thead><tbody>
<tr><td>Owned jointly with right of survivorship, or by a married couple</td><td>The surviving owner</td></tr>
<tr><td>Held in a trust</td><td>The trustee</td></tr>
<tr><td>A will that gives the executor power to sell</td><td>The executor, once the court appoints them</td></tr>
<tr><td>A will that leaves the house to named people</td><td>Those people, sometimes along with the executor</td></tr>
<tr><td>No will</td><td>All of the legal heirs</td></tr>
</tbody></table></div>
<p>The title company makes the final call on what it needs to insure the sale. Ask early, because that answer sets your timeline.</p>
<h2>Do you have to finish probate first?</h2>
<p>Not always. You can often sign a contract now and close when the attorney and title company are satisfied. Closing sooner can be harder because the estate's creditors may have a claim on the property. Expect extra questions if the death was recent or no estate has been opened.</p>
<p>Ask the attorney about TennCare too. If your loved one received long-term care through TennCare, the state may have a claim that has to be cleared before closing.</p>
<h2>When there are several heirs</h2>
<ol>
<li>Get everyone the same information in writing, including the value and any offers.</li>
<li>Agree on a goal first: most money, fastest finish, or keeping it in the family.</li>
<li>If one person wants to keep the house, ask about buying out the others.</li>
<li>If you can't agree, an attorney can explain a partition case. It's slow and costs money, so most families do better settling it themselves.</li>
</ol>
<h2>Taxes, briefly</h2>
<p>Tennessee has no inheritance tax for deaths in 2016 or later. For federal tax, the starting value of an inherited house is generally its market value on the date of death. If you sell soon after for about that amount, there may be little or no gain. Get an appraisal dated close to the death and ask a tax professional about your case.</p>
<h2>Clean it out, fix it up, or sell as it is?</h2>
<p>If the house is solid, a clean-out and an agent may bring the most. If it needs real work, or the family lives far away, selling as-is can spare you months of trips. Go through papers, photos and closets first either way.</p>`,
  sources: ['heirs'], related: ['sell-house-as-is-tennessee', 'repair-house-before-selling', 'how-much-do-cash-home-buyers-pay'],
},
{
  slug: 'sell-rental-property-with-tenants', group: 'Life situations',
  title: 'How to Sell a Rental Property With Tenants',
  seo: 'How to Sell a Rental Property With Tenants in Tennessee',
  desc: 'Can you sell a Tennessee rental with tenants in it? What happens to the lease and deposit, how to handle showings, and who buys occupied rentals.',
  blurb: 'What happens to the lease and deposit, and who buys occupied rentals.',
  answer: 'You can sell a rental with tenants living in it. The lease normally carries over to the new owner, who has to honor it until it ends. Your choice is whether to sell to an investor who wants the tenant, wait for the lease to end, or agree on an early move-out.',
  body: `
<h2>Start with the lease</h2>
<p>Pull the signed lease and look for the end date, any clause about a sale, and the rules for entering the property. What's in it decides which options you have.</p>
<ul>
<li><b>Fixed-term lease:</b> selling doesn't end it. The buyer steps into your shoes as landlord.</li>
<li><b>Month-to-month:</b> either side can generally end it with at least 30 days' written notice before the next rental date. You don't have to end it just to sell.</li>
</ul>
<h2>Three ways to sell</h2>
<h3>1. Sell with the tenant in place</h3>
<p>Your likely buyers are investors. A tenant who pays on time is a plus, because the new owner has income from the first day. You also avoid an empty month and make-ready repairs.</p>
<h3>2. Wait until the lease ends</h3>
<p>An empty, cleaned-up house appeals to people who want to live there, and they often pay more. You'll cover the vacancy, repairs and utilities in the meantime.</p>
<h3>3. Agree on an early move-out</h3>
<p>Some landlords offer moving money for an agreed date, often called "cash for keys." The tenant is free to say no. Put the date, amount and condition of the house in writing, and pay when you get the keys.</p>
<h2>The security deposit</h2>
<p>Don't leave this until closing day. Transfer the deposit to the buyer, show it on the settlement statement, and tell the tenant in writing who holds it now. In counties covered by Tennessee's landlord-tenant act, such as Davidson, that written notice is part of what ends your responsibility for the deposit. Prepaid rent should be split by date at closing.</p>
<h2>Showings without a fight</h2>
<ul>
<li>Tell the tenant yourself, early, before they see a sign or a stranger.</li>
<li>Follow the lease on entry, and give at least a day's written notice.</li>
<li>Group the visits. One walkthrough beats ten.</li>
<li>Tell them plainly that their lease still stands.</li>
</ul>
<h2>If the tenant is behind on rent</h2>
<p>You can still sell, and some investors will take the situation on. Be open about it: give the buyer the payment history and any notices you've sent. Never change locks, remove belongings or shut off utilities to push someone out. That's illegal, and it can cost far more than the unpaid rent.</p>
<h2>What to gather for a buyer</h2>
<ol>
<li>Signed lease and any changes to it</li>
<li>Twelve months of rent payments</li>
<li>Deposit amount and where it's held</li>
<li>Repair history and who pays which utilities</li>
<li>Property tax and insurance bills</li>
</ol>
<h2>Don't forget taxes</h2>
<p>Selling a rental can mean tax on the gain and on depreciation you've claimed over the years. If you plan to buy another rental, ask a tax professional about a 1031 exchange <b>before</b> you close. It has to be set up in advance.</p>`,
  sources: ['monthly', 'deposit'], related: ['sell-house-as-is-tennessee', 'cash-home-buyers-vs-realtors', 'how-long-to-sell-house-for-cash'],
},
{
  slug: 'cash-home-buyers-vs-realtors', group: 'Cash offers',
  title: 'Cash Home Buyers vs. Traditional Realtors',
  seo: 'Cash Home Buyers vs. Realtors: What You Actually Keep',
  desc: 'An honest comparison of selling to a cash buyer and listing with a Realtor in Middle Tennessee, with a worked example of what you keep each way.',
  blurb: 'An honest side-by-side, with what you would keep each way.',
  answer: 'Listing with an agent usually brings more money. Selling to a cash buyer is usually faster and more certain, with no repairs or showings. If the house is in good shape and you have time, list it. If it needs major work or you have a deadline, get a cash offer to compare.',
  body: `
<p>We're cash buyers, so weigh this with that in mind. One of our owners, Ryan Craig, is also a licensed real estate agent, so we see both sides of it.</p>
<h2>Side by side</h2>
<div class="tw"><table><thead><tr><th></th><th>Listing with an agent</th><th>Selling to a cash buyer</th></tr></thead><tbody>
<tr><td><b>Price</b></td><td>Usually the highest</td><td>Below market value</td></tr>
<tr><td><b>Commission</b></td><td>Negotiable, commonly 5–6% in total</td><td>Usually none. Ask.</td></tr>
<tr><td><b>Repairs</b></td><td>Often some before listing, more after inspection</td><td>None</td></tr>
<tr><td><b>Showings</b></td><td>Many, sometimes on short notice</td><td>Usually one or two visits</td></tr>
<tr><td><b>Time to get paid</b></td><td>Often three months or more</td><td>Often one to three weeks after signing</td></tr>
<tr><td><b>What can go wrong</b></td><td>Financing, appraisal or inspection trouble</td><td>A buyer who lowers the price late, or can't close</td></tr>
<tr><td><b>Who represents you</b></td><td>Your agent</td><td>Nobody. The buyer is on their own side.</td></tr>
</tbody></table></div>
<h2>What you'd keep: one example</h2>
<p>Take a house worth $300,000 fixed up that needs $35,000 of work. These are the starting assumptions in our <a href="{{BASE}}/#cash-vs-list">take-home calculator</a>, before any mortgage payoff.</p>
<div class="tw"><table class="num"><thead><tr><th></th><th>Fix up and list</th><th>Sell for cash</th></tr></thead><tbody>
<tr><td>Sale price</td><td>$300,000</td><td>$175,000</td></tr>
<tr><td>Repairs you pay first</td><td>−$35,000</td><td>$0</td></tr>
<tr><td>Commissions (5.5%)</td><td>−$16,500</td><td>$0</td></tr>
<tr><td>Your closing costs (1.5%)</td><td>−$4,500</td><td>$0</td></tr>
<tr><td>Buyer repair requests (1%)</td><td>−$3,000</td><td>$0</td></tr>
<tr><td>Holding costs at $1,500 a month</td><td>−$6,000 (4 months)</td><td>−$1,500 (1 month)</td></tr>
<tr class="sum"><td>You keep</td><td>$235,000</td><td>$173,500</td></tr>
</tbody></table></div>
<p>In this example, fixing and listing leaves $61,500 more. That's a lot of money. To get it, you'd need $35,000 for repairs up front, contractors you can rely on, and four months. For some people that's a clear yes. For others the cash, the time or the energy isn't there.</p>
<h2>There's a third option</h2>
<p>You can list the house as-is. You skip the repairs, still reach buyers across the market, and price it for its condition. If the house is livable, ask an agent about this before you take a cash offer.</p>
<h2>List with an agent if…</h2>
<ul><li>The house is in good or fair shape</li><li>You can wait a few months</li><li>You're comfortable with showings and some back-and-forth</li></ul>
<h2>Consider a cash buyer if…</h2>
<ul><li>It needs work you can't pay for, or that would keep a buyer from getting a loan</li><li>You have a firm deadline</li><li>It's full of belongings, has tenants, or you live far away</li></ul>
<h2>Get both numbers</h2>
<p>You don't have to choose first. Ask an agent for an as-is price and a fixed-up price, ask a cash buyer for a written offer, and put what you'd keep next to each other. If listing clearly wins and you have the time, we'll say so.</p>`,
  sources: [], related: ['how-much-do-cash-home-buyers-pay', 'repair-house-before-selling', 'how-long-to-sell-house-for-cash'],
},
{
  slug: 'repair-house-before-selling', group: 'Selling basics',
  title: 'Should I Repair My House Before Selling?',
  seo: 'Should I Repair My House Before Selling? What Pays Off in Nashville',
  desc: 'Which repairs are worth doing before you sell, which rarely pay you back, and Nashville numbers on what projects return.',
  blurb: 'Which fixes pay you back, which rarely do, and when to do none.',
  answer: 'Fix small, visible things and anything that would stop a buyer from getting a loan. Skip big remodels, because most don\'t return what they cost. If the house needs major work and you don\'t have the money or time, price it as-is instead.',
  body: `
<h2>Sort repairs into three piles</h2>
<h3>Usually worth doing</h3>
<ul>
<li>Deep cleaning, decluttering and hauling off junk</li>
<li>Mowing, trimming and a tidy front entry</li>
<li>Neutral paint where walls are marked up</li>
<li>Dripping faucets, loose handrails, dead outlets, broken panes</li>
</ul>
<h3>Worth pricing out first</h3>
<ul>
<li>Roof leaks, a dead HVAC system, plumbing leaks, unsafe wiring</li>
<li>Rotten wood, peeling paint on older houses, missing flooring</li>
</ul>
<p>Problems like these can stop an FHA or VA buyer from closing. Fixing them opens your house to more people. If you can't, you can offer a credit or price for it.</p>
<h3>Usually not worth it</h3>
<ul>
<li>Full kitchen and bath remodels</li>
<li>Additions and finished basements</li>
<li>Anything built around your own taste</li>
</ul>
<h2>What projects return in Nashville</h2>
<p>The yearly Cost vs. Value report compares what projects cost with the resale value they add. From the 2025 edition:</p>
<div class="tw"><table class="num"><thead><tr><th>Project</th><th>Cost</th><th>Value added</th><th>Share returned</th></tr></thead><tbody>
<tr><td>Steel entry door (Nashville)</td><td>$2,345</td><td>$5,276</td><td>225%</td></tr>
<tr><td>Minor kitchen update (Nashville)</td><td>$27,280</td><td>$29,043</td><td>106%</td></tr>
<tr><td>Major midrange kitchen remodel (national)</td><td>$82,793</td><td>$42,130</td><td>51%</td></tr>
</tbody></table></div>
<p>These are averages based on estimates, not promises. The pattern is useful, though: small and visible tends to beat big and expensive.</p>
<h2>Four questions before you spend anything</h2>
<ol>
<li><b>What would it sell for today, untouched?</b> Ask an agent.</li>
<li><b>What would it sell for with only this repair done?</b> Ask the same agent.</li>
<li><b>What's the real cost?</b> Get two or three written bids and add 10–20% for surprises.</li>
<li><b>How long will it take?</b> Count the mortgage, taxes, insurance and utilities for each extra month.</li>
</ol>
<p>If the gain is bigger than the cost plus the wait, do it. If it's close, skip it. You carry all of the risk if a project runs over.</p>
<h2>When to do nothing at all</h2>
<p>Leave it alone if you're selling to an investor. They'll redo it their way, so your new carpet adds little to the offer. Leave it alone, too, if paying for repairs means high-interest debt or falling behind on other bills.</p>
<h2>Not sure what it needs?</h2>
<p>Upload a few photos to our <a href="{{BASE}}/#estimate">free AI repair estimate</a>. It lists what it sees with a rough cost range in about a minute. Use it as a starting point, and get a contractor's bid before you make a big decision.</p>`,
  sources: ['cvv', 'cvvNat'], related: ['sell-house-as-is-tennessee', 'sell-house-with-foundation-problems', 'cash-home-buyers-vs-realtors'],
},
{
  slug: 'how-long-to-sell-house-for-cash', group: 'Cash offers',
  title: 'How Long Does It Take to Sell a House for Cash?',
  seo: 'How Long Does It Take to Sell a House for Cash in Tennessee?',
  desc: 'A realistic timeline for a cash home sale in Tennessee, what slows it down, and how it compares with listing in the Nashville area.',
  blurb: 'A realistic timeline, and what slows a cash closing down.',
  answer: 'Often one to three weeks from signed contract to closing, when the title is clean. There\'s no loan to approve, so the title search sets the pace. Liens, probate or missing paperwork can add weeks or months.',
  body: `
<h2>A typical cash sale</h2>
<div class="tw"><table><thead><tr><th>Step</th><th>Usual time</th></tr></thead><tbody>
<tr><td>First call and basic questions</td><td>Same day</td></tr>
<tr><td>Walkthrough of the house</td><td>A few days</td></tr>
<tr><td>Written offer</td><td>A day or two after the visit</td></tr>
<tr><td>Your decision</td><td>As long as you need</td></tr>
<tr><td>Title search and payoff figures</td><td>One to two weeks</td></tr>
<tr><td>Signing and payment</td><td>One day</td></tr>
</tbody></table></div>
<p>You can often sign from another city, either with a mobile notary or by mail. Money usually goes out by wire or check once everything is signed and funded.</p>
<h2>How that compares with listing</h2>
<p>Single-family homes that sold in the Nashville area in October 2026 had averaged 61 days on the market, according to Greater Nashville Realtors. Add time before listing to get the house ready, then usually 30 to 45 days for the buyer's loan. Three to four months is a fair guess, and longer for a house that needs work.</p>
<h2>What slows a cash sale down</h2>
<ul>
<li><b>An owner who has died.</b> Someone needs legal authority to sign. See <a href="{{G}}selling-inherited-house-tennessee/">selling an inherited house</a>.</li>
<li><b>Liens and judgments.</b> The title company needs a written payoff from each one.</li>
<li><b>An old mortgage that was never released.</b> It may have been paid off years ago and still show up in the records.</li>
<li><b>Divorce or a missing co-owner.</b> Everyone on the title has to sign.</li>
<li><b>A slow mortgage company.</b> Payoff letters can take a week or more.</li>
</ul>
<h2>How to speed it up</h2>
<ol>
<li>Find your deed, your latest mortgage statement and a photo ID.</li>
<li>Tell the buyer about liens, back taxes or other owners in the first call.</li>
<li>Ask the title company to order payoffs the day you sign.</li>
<li>Confirm by phone how you'll be paid. Call a number you looked up yourself, because wire fraud is common in real estate.</li>
</ol>
<h2>Be careful with "we close in 24 hours"</h2>
<p>A proper title search takes time, and it protects you as well. Fast is fine. Skipping the title company isn't. Ask any buyer promising a few days who's closing it, and whether they have proof of funds today.</p>
<h2>You can also go slower</h2>
<p>A cash sale doesn't have to be rushed. If you need 60 days to find a place, ask for 60 days. A good buyer will work to your date.</p>`,
  sources: ['market'], related: ['how-much-do-cash-home-buyers-pay', 'choose-reputable-cash-home-buyer-tennessee', 'facing-foreclosure-options-tennessee'],
},
{
  slug: 'sell-house-with-foundation-problems', group: 'Life situations',
  title: 'How to Sell a House With Foundation Problems',
  seo: 'How to Sell a House With Foundation Problems in Tennessee',
  desc: 'How to find out how bad a foundation problem is, what repairs usually cost, what to tell buyers in Tennessee, and three ways to sell.',
  blurb: 'How to find out how bad it is, what repairs cost, and three ways to sell.',
  answer: 'You can sell a house with foundation problems, repaired or not. Start with a structural engineer\'s report, because the fear of an unknown problem often costs you more than the problem. Then choose: repair it, list it with the report and a fair price, or sell as-is to an investor.',
  body: `
<h2>How worried should you be?</h2>
<p>Thin, straight cracks are common as concrete ages. These deserve a professional look:</p>
<ul>
<li>Cracks wider than 1/8 inch, or getting wider</li>
<li>Stair-step cracks in brick or block</li>
<li>Doors and windows that suddenly stick</li>
<li>Sloping floors, or gaps between walls and ceilings</li>
<li>Basement or crawlspace walls that lean or bow inward</li>
</ul>
<p>Much of Middle Tennessee sits on clay soil over limestone. Clay swells when it's wet and shrinks when it's dry, so drainage is often part of the cause. Clean gutters and longer downspouts are cheap places to start.</p>
<div class="warn"><b>Act now if a wall is bowing quickly, the house has shifted suddenly, or the ground near it is sinking.</b> Stay out of that area and call a structural engineer right away.</div>
<h2>Get an engineer before a repair quote</h2>
<p>An independent structural engineer doesn't sell repairs, so the report is one that buyers trust. National guides put an inspection at about $600, usually between $300 and $1,000. A repair company's free inspection is still useful for pricing once you know what's wrong.</p>
<h2>What repairs usually cost</h2>
<div class="tw"><table class="num"><thead><tr><th>Work</th><th>Typical national range</th></tr></thead><tbody>
<tr><td>Sealing a minor crack</td><td>$250–$800</td></tr>
<tr><td>Average foundation repair</td><td>$2,224–$8,134</td></tr>
<tr><td>Piers under a settling section</td><td>$1,000–$3,000 per pier</td></tr>
</tbody></table></div>
<p>Serious settling can need many piers and cost well past those averages. Get at least two local bids based on the engineer's report.</p>
<h2>What you have to tell buyers</h2>
<p>If you give a Tennessee disclosure statement, known foundation problems belong on it. A disclaimer is possible only if the buyer agrees to waive the disclosure. Either way, don't paint over a crack and stay quiet. Hand over the report, the bids and any past repair warranty. See <a href="{{G}}sell-house-as-is-tennessee/">how as-is sales work in Tennessee</a>.</p>
<h2>Three ways to sell</h2>
<h3>1. Repair it, then list</h3>
<p>Best when the fix is modest and the rest of the house is in good shape. Ask for a warranty that transfers to the next owner, and keep the permit and engineer's sign-off.</p>
<h3>2. List it unrepaired, with the paperwork</h3>
<p>Share the report and bids, and set the price to match. Some lenders won't approve a loan until structural problems are fixed, so expect a smaller group of buyers. A buyer with cash or a renovation loan may still be able to close.</p>
<h3>3. Sell as-is to a cash buyer</h3>
<p>Best when the repair is large or you can't pay for it first. The offer will be lower because the buyer takes on the repair and the risk. Ask to see the foundation figure they used, and compare it with your bids.</p>`,
  sources: ['found', 'inspect', 'piers', 'disclosure'], related: ['repair-house-before-selling', 'sell-house-as-is-tennessee', 'how-much-do-cash-home-buyers-pay'],
},
{
  slug: 'facing-foreclosure-options-tennessee', group: 'Life situations',
  title: 'What Are My Options if I Am Facing Foreclosure?',
  seo: 'Facing Foreclosure in Tennessee? Your Options and Timeline',
  desc: 'How foreclosure works in Tennessee, free help you can call today, ways to keep your home, and what to know if you decide to sell.',
  blurb: 'Free help you can call today, the Tennessee timeline, and every option.',
  answer: 'You likely have more options than it feels like, and the earlier you act, the more you have. Call your mortgage company and a free HUD-approved housing counselor first. You may be able to catch up, change the loan, or sell and keep your equity before the sale date.',
  body: `
<div class="help"><h2>Free help, today</h2>
<ul>
<li><b>Tennessee Housing Development Agency counselors:</b> <a href="tel:8884838432">(888) 483-8432</a></li>
<li><b>Find a HUD-approved counselor near you:</b> <a href="tel:8005694287">(800) 569-4287</a></li>
</ul>
<p>Foreclosure counseling is free. If you already have a sale date, call an attorney today too.</p></div>
<h2>How foreclosure works in Tennessee</h2>
<p>Most Tennessee foreclosures happen without a court case, so they can move quickly once they start.</p>
<ol>
<li><b>Missed payments.</b> Under federal rules, the process generally can't start until you're at least 120 days behind.</li>
<li><b>Notice of sale.</b> The notice has to run at least twice in a local newspaper, with the first at least 20 days before the sale. It also has to be posted online for at least 20 days in a row.</li>
<li><b>A letter to you.</b> A copy must be sent by registered or certified mail no later than the first newspaper notice. Pick up that mail, even if you dread it.</li>
<li><b>The sale.</b> The house is auctioned. After that your options shrink sharply. Don't count on being able to buy it back.</li>
</ol>
<p>From first notice to sale can be as little as about three weeks.</p>
<h2>Ways to keep your home</h2>
<ul>
<li><b>Reinstatement:</b> pay everything that's past due, plus fees, in one payment.</li>
<li><b>Repayment plan:</b> spread the past-due amount over several months.</li>
<li><b>Forbearance:</b> pause or lower payments for a while during a hardship.</li>
<li><b>Loan modification:</b> change the loan so the payment is more affordable.</li>
<li><b>Chapter 13 bankruptcy:</b> can stop a sale and give you time to catch up, with serious long-term effects. Talk with a bankruptcy attorney first.</li>
</ul>
<p>Send a <b>complete</b> application for help as early as you can. Your servicer generally has to review it if it arrives more than 37 days before a scheduled sale. After that, it may not have to.</p>
<h2>Ways to leave on better terms</h2>
<ul>
<li><b>List with an agent.</b> If you have equity and enough time, this usually leaves you with the most money.</li>
<li><b>Sell to a cash buyer.</b> Faster, for a lower price. The sale has to close before the foreclosure date and bring enough to pay off what you owe.</li>
<li><b>Short sale.</b> If you owe more than it's worth, the lender may agree to take less. Ask in writing whether you'd still owe the rest.</li>
<li><b>Deed in lieu.</b> You hand the house to the lender instead of going through a sale. Ask the same question.</li>
</ul>
<h2>Know your equity</h2>
<p>Ask for a full payoff amount, not only the past-due amount. Subtract it, along with any other liens, from what the house would really sell for. If there's equity, protecting it matters. Get more than one opinion of value before you accept any offer, including one from us.</p>
<h2>Stay away from anyone who…</h2>
<ul>
<li>Asks for money up front to stop the foreclosure</li>
<li>Tells you not to talk to your lender, a counselor or an attorney</li>
<li>Wants you to sign over the deed and "rent it back"</li>
<li>Tells you to send your mortgage payment to them</li>
<li>Pushes you to sign today</li>
</ul>
<h2>What to do this week</h2>
<ol>
<li>Open every letter and write down any sale date.</li>
<li>Call your mortgage company and ask for the loss mitigation department.</li>
<li>Call a free housing counselor.</li>
<li>Ask for a payoff amount and find out what your house is worth.</li>
<li>Write down your income and bills, so everyone you call can help faster.</li>
</ol>`,
  sources: ['notice', 'cfpb', 'cfpbList', 'thda'], related: ['how-long-to-sell-house-for-cash', 'cash-home-buyers-vs-realtors', 'choose-reputable-cash-home-buyer-tennessee'],
},
{
  slug: 'choose-reputable-cash-home-buyer-tennessee', group: 'Cash offers',
  title: 'How to Choose a Reputable Cash Home Buyer in Tennessee',
  seo: 'How to Choose a Reputable Cash Home Buyer in Tennessee',
  desc: 'Ten questions to ask any cash home buyer in Tennessee, the warning signs, and what state law says about buyers who assign contracts.',
  blurb: 'Ten questions to ask any buyer, including us, and the warning signs.',
  answer: 'Look for a buyer who shows the math in writing, tells you before you sign if they may assign the contract, closes at a licensed title company, charges you nothing up front, and gives you time to think. Check them out, and get at least two offers.',
  body: `
<h2>Ten questions to ask any buyer, including us</h2>
<ol>
<li>Who are the owners, and can I talk to one of them?</li>
<li>Will you show me in writing how you got this number?</li>
<li>Are you buying it yourself, or might you assign the contract to someone else?</li>
<li>Can I see current proof of funds?</li>
<li>Which title company will close, and can I call them?</li>
<li>How much earnest money will you put down, who holds it, and when do I keep it?</li>
<li>Do I pay any fees or closing costs?</li>
<li>How long is your inspection period, and can you cancel for any reason?</li>
<li>What would make you change the price after I sign?</li>
<li>Can I take the contract home and show it to my family or an attorney?</li>
</ol>
<h2>What Tennessee law says about "wholesalers"</h2>
<p>Some buyers sign a contract with you, then assign it to another investor for a higher price. That's called wholesaling. It's legal in Tennessee, and since March 2025 a state law sets rules for it:</p>
<ul>
<li>The buyer must tell you in writing, <b>before</b> the contract is signed, that they plan to market their interest in it.</li>
<li>That disclosure has to be in the agreement in bold, large print.</li>
<li>If they assign it, they must give you the date the assignment takes effect at least three business days ahead.</li>
</ul>
<p>To be plain about it, <b>we sometimes assign contracts ourselves</b>. When we might, we tell you before you sign and put it in the contract, and your price and closing date don't change.</p>
<h2>Warning signs</h2>
<ul>
<li>"This offer is only good today."</li>
<li>A high offer with no walkthrough, followed by a big cut just before closing</li>
<li>Any fee you have to pay up front</li>
<li>Blank spaces in the contract, or a promise that isn't written down</li>
<li>A request to sign a deed anywhere other than at closing</li>
<li>No last names, no address, and no answer about who the owners are</li>
</ul>
<h2>How to check a company in 15 minutes</h2>
<ol>
<li>Look up the business name with the Tennessee Secretary of State.</li>
<li>Read reviews in more than one place. Look at how they respond to the bad ones, and be wary of a pile of five-star reviews from the same week.</li>
<li>Call the title company they named, using a number you found yourself.</li>
<li>If someone says they're a licensed agent, check the license with the Tennessee Department of Commerce and Insurance.</li>
<li>Search the county's records for houses they've bought.</li>
</ol>
<p>A newer company may not have many reviews yet. That includes us. In that case, lean harder on the other checks: named owners, proof of funds, and a title company you can call.</p>
<h2>Read these parts of the contract twice</h2>
<ul>
<li><b>Price and who pays what</b></li>
<li><b>Inspection or "due diligence" period</b>, when the buyer can back out</li>
<li><b>Assignment</b>, often shown as "and/or assigns" after the buyer's name</li>
<li><b>Closing date</b>, and what happens if they miss it</li>
<li><b>Access</b>, meaning who can come into the house before closing</li>
</ul>
<h2>Take your time</h2>
<p>A fair offer will still be fair tomorrow. Sleep on it, call someone you trust, and get a second number. A buyer who's bothered by that has told you what you need to know.</p>`,
  sources: ['wholesale'], related: ['how-much-do-cash-home-buyers-pay', 'cash-home-buyers-vs-realtors', 'sell-house-as-is-tennessee'],
},
].map(g => ({ ...g, sources: g.sources.map(k => { if (!S[k]) throw new Error('unknown source ' + k); return S[k]; }) })) };
