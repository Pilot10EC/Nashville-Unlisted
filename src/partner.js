// Content for the renovation partnership page (/renovation-partnership/). Built by build.js.
// The owner keeps the house; we pay for the work; at closing we get the renovation cost back and split the profit.
// WORDING: do not call this a loan, lending or financing, and don't promise a price or a profit. Have the
// attorney check changes to how the money works. The example numbers must add up (build.js checks them).
const EX = { start: 250000, reno: 50000, sale: 380000, costs: 26600, share: 0.5 };
module.exports = {
  EX,
  title: 'Renovation Partnership Nashville, TN | We Pay to Fix Up Your House',
  desc: 'Sell your Middle Tennessee house for more. We pay for the renovation, it sells on the open market, we get our cost back at closing and we split the profit.',
  faqs: [
    ['Do I pay anything up front for the renovation?', 'No. We pay for the renovation work we both agree on. We get that money back at closing, out of the sale.'],
    ['Do I still own my house during the work?', 'Yes. The house stays yours until it sells to a buyer. You keep paying your normal costs, such as the mortgage, taxes, insurance and utilities, unless we agree on something different in writing.'],
    ['How is the profit split?', 'We agree on the split before any work starts, and it goes in the written agreement. It depends on the house, how much work it needs and what it could sell for.'],
    ['What counts as profit?', 'What is left from the sale after selling costs, our renovation cost, and the starting value we agreed on for your house as it sits today. The starting value is yours before any profit is split.'],
    ['What if the house sells for less than we expected?', 'It can happen. Markets move and old houses hide surprises, so nobody can promise a price. The agreement spells out who gets paid in what order and what happens if there is little or no profit. Read that part closely, and ask us about it before you sign.'],
    ['What if I still have a mortgage?', 'That is usually fine. Your mortgage is paid off at closing from your part of the money, the same as in any sale. We go over the balance with you first to make sure the numbers work.'],
    ['Should I have a lawyer look at the agreement?', 'Yes, we encourage it. Take the agreement to your own attorney and take the time you need before signing.'],
  ],
  body: `<style>.pt{width:100%;border-collapse:collapse;background:#fff;border:1px solid var(--line);border-radius:14px;overflow:hidden;margin-top:22px}.pt td{padding:12px 16px;border-bottom:1px solid var(--line)}.pt td:last-child{text-align:right;font-weight:700;white-space:nowrap;font-variant-numeric:tabular-nums}.pt tr:last-child td{border:0}.pt .sum td{background:#eaf4f3;font-weight:800}.pt small{display:block;color:var(--muted);font-weight:400}.pw{max-width:760px}@media(min-width:1000px){.steps{grid-template-columns:repeat(4,1fr)}}</style>
<main>
<section class="band hero"><div class="wrap"><div>
<p class="crumbs"><a href="{{BASE}}/">Home</a> › Renovation partnership</p>
<p class="eyebrow">Partner with Four Neighbors</p>
<h1>We pay to fix up your house. You sell it for more.</h1>
<p class="lede">Many houses would bring more on the market with the right work done first. If you don't have the cash for it, partner with us. We pay for the renovation, the house sells on the open market, and we share the profit.</p>
<ul class="ticks"><li>No renovation money out of your pocket</li><li>You own the house until it sells</li><li>We get our renovation cost back at closing, then split the profit</li></ul>
<p style="margin-top:18px">Rather talk? Call or text <a href="tel:{{TEL}}"><b>{{PHONE}}</b></a></p>
</div>{{FORM}}</div></section>

<section class="band"><div class="wrap">
<h2>How the partnership works</h2>
<div class="cols steps">
<div class="card"><h3>1. We walk the house together</h3><p>We look at what it could sell for today, what it could sell for fixed up, and which repairs are worth doing.</p></div>
<div class="card"><h3>2. We put the deal in writing</h3><p>The starting value of your house, the work, the budget and the profit split are all agreed on before anyone picks up a hammer.</p></div>
<div class="card"><h3>3. We pay for the work</h3><p>We cover the agreed renovation. You see the budget and what gets spent.</p></div>
<div class="card"><h3>4. It sells on the open market</h3><p>At closing, we get our renovation cost back and the profit is split the way we agreed.</p></div>
</div>
</div></section>

<section class="band soft"><div class="wrap pw">
<h2>What the numbers could look like</h2>
<p class="lede">A made-up example, using an even split to keep the math simple. Your numbers and your split will be different.</p>
<table class="pt"><tbody>{{ROWS}}</tbody></table>
<p class="fine">Example only. It is not an offer, an appraisal or a promise of what your house will sell for. Your mortgage and any liens are paid from your part. A house can also sell for less than expected.</p>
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
<p class="fine" style="margin-top:20px">Not every house is a fit, and nothing is final until both sides sign a written agreement. We are partners with our own money in the project, not your agent or your attorney. This page is general information, not legal, tax or financial advice.</p>
</div></section>
</main>`,
};
