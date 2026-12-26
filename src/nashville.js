// Content for the Nashville city page (/sell-my-house-fast/nashville-tn/) and the photo repair
// estimate page (/repair-estimate/). Built by build.js.
// Keep the Nashville page about the city. County-wide facts live on the Davidson County page.
module.exports = {
  title: 'Sell My House Fast Nashville, TN | We Buy Houses As-Is',
  desc: 'Sell your Nashville house as-is for cash. No repairs, fees or commissions, the offer math in writing, and you pick the closing date. Local owners.',
  faqs: [
    ['How fast can I sell my house in Nashville?', 'With a cash sale, as fast as the title company can clear title, often one to three weeks. If you need longer to move, you pick a later date.'],
    ['Do I have to fix a Metro codes violation before I sell?', 'No. You can sell a house with an open codes case. Tell us about it, and bring the letter if you have it. We price in the work, and the title company checks for any liens that have to be paid at closing.'],
    ['Will you pay more if my lot can hold two houses?', 'It can change the number. Some Nashville lots are worth more for what could be built on them than for the house that is there. We look at the zoning and show you which way we figured the offer.'],
    ['Can I sell a Nashville rental with tenants still in it?', 'Yes. The lease normally carries over to the new owner, so your tenants do not have to leave before closing. Tell us the rent, the lease dates and the deposit you are holding.'],
    ['Would I get more by listing with an agent?', 'Usually, if the house is in good shape and you have time. A cash offer is below full market value because the buyer takes on the repairs and the risk. If listing looks better for you, we will say so.'],
  ],
  body: `<main>
<section class="band hero"><div class="wrap"><div>
<p class="crumbs"><a href="{{BASE}}/">Home</a> › <a href="{{BASE}}/sell-my-house-fast/">Areas we buy in</a> › Nashville</p>
<p class="eyebrow">Local home buyers in Nashville</p>
<h1>Sell your house fast in Nashville, TN</h1>
<p class="lede">We buy Nashville houses as-is, for cash. No repairs, no showings and no commissions. You get a written offer with the math shown, and you choose the closing date.</p>
<ul class="ticks"><li>Any condition, any part of town</li><li>No fees, commissions or closing costs</li><li>Closing at a licensed Tennessee title company</li></ul>
<p style="margin-top:18px">Rather talk? Call or text <a href="tel:{{TEL}}"><b>{{PHONE}}</b></a></p>
</div>{{FORM}}</div></section>

<section class="band"><div class="wrap">
<h2>Nashville neighborhoods where we buy</h2>
<p class="lede">Houses, duplexes, condos and vacant lots. If your neighborhood isn't here, we still buy there.</p>
<div class="cols">
<div class="card"><h3>East and north of the river</h3><p>East Nashville, Inglewood, Madison, Bordeaux, Whites Creek, Joelton and Old Hickory</p></div>
<div class="card"><h3>North and west</h3><p>North Nashville, Germantown, Buena Vista, The Nations, Sylvan Park, Charlotte Park and Bellevue</p></div>
<div class="card"><h3>South and southeast</h3><p>Woodbine, Glencliff, Berry Hill, Crieve Hall, Antioch and Cane Ridge</p></div>
<div class="card"><h3>Airport and lake side</h3><p>Donelson, Hermitage and Priest Lake</p></div>
</div>
</div></section>

<section class="band soft"><div class="wrap">
<h2>What affects a Nashville home sale</h2>
<p class="lede">These come up more in the city than anywhere else we buy. They matter whether you sell to us or not.</p>
<div class="cols">
<div class="card"><h3>What the lot is zoned for</h3><p>Some Nashville lots allow two homes. On those, a builder may pay for the land and not the house. Ask Metro Planning how yours is zoned before you accept any offer, including ours.</p></div>
<div class="card"><h3>Historic overlays</h3><p>In neighborhoods with a historic overlay, such as Edgefield and Lockeland Springs, tearing down or changing the outside of a house takes Metro approval. That affects what a buyer can do and what they'll pay.</p></div>
<div class="card"><h3>Metro codes cases</h3><p>Tall grass, junk cars, unsafe porches and unpermitted work can all lead to a codes case. You can sell with one open. Tell buyers about it early so it doesn't surprise anyone at closing.</p></div>
<div class="card"><h3>Flood and storm history</h3><p>The May 2010 flood and the March 2020 tornado damaged homes across the city. If yours was one of them, gather your repair receipts and insurance papers. Buyers will ask.</p></div>
</div>
<p class="fine">General information, not legal or zoning advice. Rules change, so check with Metro Nashville or a Tennessee attorney. For property taxes, deeds and probate, see <a href="{{BASE}}/sell-my-house-fast/davidson-county-tn/">selling a house in Davidson County</a>.</p>
</div></section>

<section class="band"><div class="wrap">
<h2>How it works</h2>
<div class="cols">
<div class="card"><h3>1. Send us the address</h3><p>Use the form, or call or text Ryan at {{PHONE}}. You can also <a href="{{BASE}}/repair-estimate/">send photos for a repair estimate</a>.</p></div>
<div class="card"><h3>2. We walk the house</h3><p>One visit with you. No open houses and no sign in the yard.</p></div>
<div class="card"><h3>3. You get the math in writing</h3><p>Value after repairs, the repairs and our costs, all on paper. If you say yes, a title company closes on your date.</p></div>
</div>
<p style="margin-top:22px">Not sure a cash sale is right? <a href="{{BASE}}/#cash-vs-list">Compare what you'd keep each way</a>, or read <a href="{{BASE}}/guides/how-much-do-cash-home-buyers-pay/">how much cash buyers pay</a>.</p>
</div></section>

<section class="band soft"><div class="wrap" style="max-width:860px">
<h2>Nashville seller questions</h2>
{{FAQS}}
</div></section>

<section class="band"><div class="wrap">
<h2>Outside Nashville?</h2>
<ul class="clist">{{NEARBY}}</ul>
<p style="margin-top:16px"><a href="{{BASE}}/sell-my-house-fast/">See every county we buy in</a></p>
</div></section>
</main>`,

  ESTIMATE: {
    title: 'Free Home Repair Estimate From Photos | Nashville, TN',
    desc: 'Upload photos of your house and get a free AI repair estimate in about a minute, using Middle Tennessee repair prices. A person reviews it after.',
    faqs: [
      ['Is the repair estimate really free?', 'Yes. There is no charge and no obligation to sell to us.'],
      ['How accurate is an estimate from photos?', 'Treat it as a planning range. Photos cannot show what is behind walls, under floors or inside the plumbing and wiring. A walkthrough is the only way to get a firm number.'],
      ['Why do you ask for my address and phone number?', 'The estimate request goes to our team, and Jacob reviews it and follows up with you. Texts are optional. We never sell your information.'],
      ['What happens to my photos?', 'They are sent to an AI service that drafts the estimate, and our team can see them. Our privacy policy has the details.'],
      ['Can I use the estimate if I plan to list my house?', 'Yes. It can help you decide which repairs are worth doing first and what to ask a contractor about.'],
    ],
    body: `<style>.est .qcard .btn{background:var(--gold)}.row2{display:grid;grid-template-columns:1fr 1fr;gap:12px}.res .top{background:var(--teal)}.acts{display:flex;flex-wrap:wrap;gap:10px;margin-top:12px}.est .drop{margin-top:0}@media(max-width:420px){.row2{grid-template-columns:1fr}}</style>
<main>
<section class="band hero est" id="estimate"><div class="wrap"><div>
<p class="crumbs"><a href="{{BASE}}/">Home</a> › Photo repair estimate</p>
<p class="eyebrow">For Nashville and Middle Tennessee homes</p>
<h1>Get a repair estimate from photos</h1>
<p class="lede">Upload up to 8 photos of your house. Our AI looks at them using Middle Tennessee repair prices from a working remodeling crew, then lists what it sees, the likely fix and a cost range.</p>
<ul class="ticks"><li>Takes about a minute</li><li>Free, with no obligation to sell</li><li>Jacob reviews it and follows up</li></ul>
</div>
{{FORM}}
</div></section>

<section class="band"><div class="wrap">
<h2>Which photos to take</h2>
<p class="lede">Good light and a few steps back work better than close-ups. If you only have time for eight, use these.</p>
<div class="cols">
<div class="card"><h3>Outside</h3><p>The front of the house, the back, and the roof from the yard.</p></div>
<div class="card"><h3>Kitchen and baths</h3><p>One wide photo of the kitchen and one of each bathroom.</p></div>
<div class="card"><h3>Systems</h3><p>The HVAC unit, the water heater and the electrical panel with its door open.</p></div>
<div class="card"><h3>Problem spots</h3><p>Stains, cracks, soft floors, rot or anything you already know needs work.</p></div>
</div></div></section>

<section class="band soft"><div class="wrap">
<h2>What the estimate can and can't tell you</h2>
<div class="cols">
<div class="card"><h3>What it's good for</h3><p>Finding the big-ticket items, getting a rough budget, and checking whether a buyer's repair number sounds reasonable.</p></div>
<div class="card"><h3>What it can't see</h3><p>Foundation movement, sewer lines, wiring, and leaks behind walls. If you suspect one of those, have someone look at it in person.</p></div>
</div>
<p style="margin-top:22px">Deciding whether to fix anything at all? Read <a href="{{BASE}}/guides/repair-house-before-selling/">should I repair my house before selling?</a> Cracks or sloping floors? See <a href="{{BASE}}/guides/sell-house-with-foundation-problems/">selling with foundation problems</a>.</p>
</div></section>

<section class="band"><div class="wrap" style="max-width:860px">
<h2>Questions about the photo estimate</h2>
{{FAQS}}
<p style="margin-top:22px">Want an offer instead? <a href="{{BASE}}/sell-my-house-fast/nashville-tn/">Sell a house in Nashville</a> or <a href="{{BASE}}/sell-my-house-fast/">find your county</a>.</p>
</div></section>
</main>`,
    script: `<script>
{
const PHONE='{{TEL}}',API='https://nashville-unlisted-api.onrender.com';
const $=id=>document.getElementById(id);
const money=n=>'$'+Math.round(n/1000).toLocaleString()+'K';
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fallback=lines=>'<div class="acts"><a class="btn" href="sms:'+PHONE+'?&body='+encodeURIComponent(lines.join('\\n'))+'">Text my info to Ryan</a><a class="btn ghost" href="tel:'+PHONE+'">Call {{PHONE}}</a></div>';
function invalid(f){const bad=[...f.querySelectorAll('[required]')].find(i=>!i.value.trim()||(i.type==='tel'&&i.value.replace(/\\D/g,'').length<10));if(bad){bad.classList.add('bad');bad.focus();}return bad;}
$('estForm').addEventListener('input',e=>e.target.classList.remove('bad'));
const onEstimate=()=>'<b>That\\'s your estimate.</b> <a href="{{BASE}}/#offer-math">See how repairs affect a cash offer</a>';
{{EST_JS}}}
</script>`,
  },
};
