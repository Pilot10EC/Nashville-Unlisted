// Content for the renovation partnership page (/renovation-partnership/). Built by build.js.
// The owner keeps the house; we pay for the work; at closing we get the renovation cost back and split the profit.
// TERMS (Jacob, Dec 26 2026): agree with the owner on the amount they need out of the house. At the sale: selling costs,
// then our renovation cost back, then the owner's agreed amount, then everything above that is split 50/50.
// WORDING: do not call this a loan, lending or financing, and don't promise a price or a profit. Have the
// attorney check changes to how the money works. The example numbers must add up (build.js checks them).
const EX = { start: 250000, reno: 50000, sale: 380000, costs: 26600, share: 0.5 };
module.exports = {
  EX,
  title: 'Renovation Partnership Nashville, TN | We Pay to Fix Up Your House',
  desc: 'Sell your Middle Tennessee house for more. We pay for the renovation, it sells on the open market, and we split the profit 50/50.',
  faqs: [
    ['Do I pay anything up front for the renovation?', 'No. We pay for the renovation work we both agree on. We get that money back at closing, out of the sale.'],
    ['Do I still own my house during the work?', 'Yes. The house stays yours until it sells to a buyer. You keep paying your normal costs, such as the mortgage, taxes, insurance and utilities, unless we agree on something different in writing.'],
    ['How is the money divided when the house sells?', 'After selling costs, we get our renovation cost back. Next, you get the amount we agreed on at the start. Everything above that is split 50/50 between you and us.'],
    ['How do we decide on my amount?', 'You tell us what you need out of the house, including what it takes to pay off your mortgage. We look at the house, the work and what it could sell for, and settle on a number together. It goes in the written agreement before any work starts.'],
    ['Who does the renovation work?', 'Our sister company, RentalFix, a licensed contractor in Middle Tennessee. Because the two companies are related, the scope of work and the budget go in the written agreement, so you see what the work costs before you sign.'],
    ['Who lists the house for sale?', 'Our agent lists it on the open market once the work is done. One of our owners, Ryan Craig, is a licensed Tennessee real estate agent, so the agent on your sale may also have a stake in the profit. The agent commission is part of the selling costs, which come out before anything is split. You sign a separate listing agreement that shows the commission and who the agent represents.'],
    ['What if the house sells for less than we expected?', 'It can happen. Markets move and old houses hide surprises, so nobody can promise a price. Our renovation cost is paid back before your agreed amount, so if the sale comes in too low, you could get less than that amount. We go over that with you before you sign, and the agreement spells it out.'],
    ['What if I still have a mortgage?', 'That is usually fine. Your mortgage is paid off at closing out of your agreed amount, so count the payoff when you tell us what you need. We go over the balance with you first to make sure the numbers work.'],
    ['Should I have a lawyer look at the agreement?', 'Yes, we encourage it. Take the agreement to your own attorney and take the time you need before signing.'],
  ],
  body: `<style>.pt{width:100%;border-collapse:collapse;background:#fff;border:1px solid var(--line);border-radius:14px;overflow:hidden;margin-top:22px}.pt td{padding:12px 16px;border-bottom:1px solid var(--line)}.pt td:last-child{text-align:right;font-weight:700;white-space:nowrap;font-variant-numeric:tabular-nums}.pt tr:last-child td{border:0}.pt .sum td{background:#eaf4f3;font-weight:800}.pt small{display:block;color:var(--muted);font-weight:400}.pw{max-width:760px}@media(min-width:1000px){.steps{grid-template-columns:repeat(4,1fr)}}</style>
<main>
<section class="band hero"><div class="wrap"><div>
<p class="crumbs"><a href="{{BASE}}/">Home</a> › Renovation partnership</p>
<p class="eyebrow">Partner with Four Neighbors</p>
<h1>We pay to fix up your house. You sell it for more.</h1>
<p class="lede">Many houses would bring more on the market with the right work done first. If you don't have the cash for it, partner with us. We agree on the amount you need out of the house, we pay for the renovation, and our agent lists the house on the open market. When it sells, our renovation cost and your agreed amount are paid first, and we split the rest 50/50.</p>
<ul class="ticks"><li>No renovation money out of your pocket</li><li>You own the house until it sells</li><li>Our agent lists it on the open market</li><li>Profit split 50/50 after our renovation cost and your agreed amount</li></ul>
<p style="margin-top:18px">Rather talk? Call or text <a href="tel:{{TEL}}"><b>{{PHONE}}</b></a></p>
</div>{{FORM}}</div></section>

<section class="band"><div class="wrap">
<h2>How the partnership works</h2>
<div class="cols steps">
<div class="card"><h3>1. We agree on your number</h3><p>We walk the house together, look at what it could sell for fixed up, and settle on the amount you need out of it.</p></div>
<div class="card"><h3>2. We put the deal in writing</h3><p>Your amount, the work, the budget and the 50/50 split are all in the agreement before anyone picks up a hammer.</p></div>
<div class="card"><h3>3. We pay for the work</h3><p>We cover the agreed renovation, and our sister company, <a href="https://rentalfix.com/" target="_blank" rel="noopener">RentalFix</a>, does the work. You see the budget and what gets spent.</p></div>
<div class="card"><h3>4. Our agent lists it and it sells</h3><p>The house goes on the open market with our agent. At closing, we get our renovation cost back, you get your agreed amount, and we split the rest 50/50.</p></div>
</div>
</div></section>

<section class="band" style="background:#eaf4f3"><div class="wrap pw">
<h2>Our own construction company does the work</h2>
<p class="lede">Construction is handled by our sister company, <a href="https://rentalfix.com/" target="_blank" rel="noopener">RentalFix</a>, a licensed contractor based here in Middle Tennessee. We've fixed up thousands of properties across Middle Tennessee, so we know which repairs matter and what they should cost.</p>
</div></section>

<section class="band soft"><div class="wrap pw">
<h2>What the numbers could look like</h2>
<p class="lede">A made-up example. Say you need $250,000 out of the house and it needs $50,000 of work.</p>
<table class="pt"><tbody>{{ROWS}}</tbody></table>
<p class="fine">Example only. It is not an offer, an appraisal or a promise of what your house will sell for. Your mortgage and any liens are paid from your agreed amount. If a house sells for less than expected, there may be no profit to split and you could get less than the agreed amount.</p>
</div></section>

<section class="band"><div class="wrap">
<h2>Is this right for your house?</h2>
<div class="cols">
<div class="card"><h3>A partnership fits when</h3><p>The house needs work, you have a few months, and you'd like to get closer to full market value than a cash offer pays.</p></div>
<div class="card"><h3>A cash offer fits when</h3><p>You need to sell soon, or you want to be done with the house and know your number now. <a href="{{BASE}}/#offer-math">See how our offers work</a>.</p></div>
<div class="card"><h3>Listing it yourself fits when</h3><p>The house is already in good shape, or you can pay for the work. You'd keep all of the profit, and we'll tell you if that's the better way to go.</p></div>
</div>
</div></section>

<section class="band soft"><div class="wrap" style="max-width:860px">
<h2>Partnership questions</h2>
{{FAQS}}
<p class="fine" style="margin-top:20px">Not every house is a fit, and nothing is final until both sides sign a written agreement. We are partners with our own money in the project, not your attorney. Our agent represents you only if you sign a listing agreement that says so. This page is general information, not legal, tax or financial advice.</p>
</div></section>
</main>`,
};
