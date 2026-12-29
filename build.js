#!/usr/bin/env node
// Builds the Four Neighbors Home Buyers site from src/.
//
//   node build.js            -> PRIVATE preview: site/preview-5f640143b6/, every page noindex
//   LAUNCH=1 node build.js   -> LIVE site at the root: indexable pages, sitemap.xml, robots.txt
//   LAUNCH=1 WAVE=2 node build.js  -> also opens wave-2 county pages to Google (see LAUNCH.md)
const fs = require('fs');
const path = require('path');
const COUNTIES = require('./src/counties.js');
const NOTES = COUNTIES.notes || {};

const SITE = 'https://4neighborshomebuyers.com';
const PREVIEW = '/preview-5f640143b6';
const LAUNCH = process.env.LAUNCH === '1';
const WAVE = Number(process.env.WAVE || 1);
const BASE = LAUNCH ? '' : PREVIEW;
const OUT = path.join(__dirname, 'site', LAUNCH ? '' : PREVIEW);
const PHONE = '(615) 314-2897', TEL = '6153142897', EMAIL = 'info@4neighborshomebuyers.com', FACEBOOK = 'https://www.facebook.com/profile.php?id=61597702927307';
const { guides: GUIDES, updated: GUIDES_UPDATED } = require('./src/guides.js');
const HUB = '/sell-my-house-fast/';
const GHUB = '/guides/';
const NASH = HUB + 'nashville-tn/';
const EST = '/repair-estimate/';
const PART = '/renovation-partnership/';
const PARTNER = require('./src/partner.js');
const NASHVILLE = require('./src/nashville.js');
const TOP = ['Davidson', 'Rutherford', 'Williamson', 'Sumner', 'Wilson']; // linked from the guides and /es/
// Google Analytics measurement ID for the seller site (G-...). Blank = no Google tag and no analytics cookies.
// Nashville Unlisted has its own ID in deals/. Keep the two apart.
const GA_ID = 'G-GE4M16FPSY'; // property "Four Neighbors" in the RentalFix Analytics account
const GTAG = GA_ID ? `<script async src="https://www.googletagmanager.com/gtag/js?id=${GA_ID}"></script>
<script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments)}gtag('js',new Date());gtag('config','${GA_ID}');document.addEventListener('click',function(e){var a=e.target.closest&&e.target.closest('a[href^="tel:"],a[href^="sms:"]');if(a)gtag('event','contact_click',{method:a.getAttribute('href').slice(0,3)==='tel'?'call':'text'});});</script>
` : '';
const REGIONS = ['Middle Tennessee']; // seller site covers Middle Tennessee only (Dec 2026)
const DROPPED = ['East Tennessee', 'West Tennessee']; // old county URLs redirect to the hub

const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const slug = name => name.toLowerCase().replace(/[^a-z0-9]+/g, '-') + '-county-tn';
const list = a => a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + (a.length > 2 ? ',' : '') + ' and ' + a[a.length - 1];
const robots = open => (LAUNCH && open) ? 'index, follow' : (LAUNCH ? 'noindex, follow' : 'noindex, nofollow');
const ld = obj => `<script type="application/ld+json">${JSON.stringify(obj).replace(/</g, '\\u003c')}</script>`;

const all = REGIONS.flatMap(region => COUNTIES[region].map(([name, seat, towns, wave]) =>
  ({ name, seat, towns, wave, region, slug: slug(name), url: HUB + slug(name) + '/' })));

const BUSINESS = {
  '@type': 'LocalBusiness', '@id': SITE + '/#business', name: 'Four Neighbors Home Buyers',
  url: SITE + '/', telephone: '+1-615-314-2897', email: EMAIL, sameAs: [FACEBOOK], logo: SITE + '/img/logo-teal.png', image: SITE + '/img/og.jpg',
  description: 'Local cash home buyers. We buy houses as-is in every Middle Tennessee county, with no fees or commissions and the offer math shown in writing.',
  areaServed: [{ '@type': 'City', name: 'Nashville, Tennessee' }, { '@type': 'AdministrativeArea', name: 'Middle Tennessee' }],
  founder: ['Jacob Myatt', 'Ryan Craig'].map(n => ({ '@type': 'Person', name: n })),
};

function write(rel, html) {
  const f = path.join(OUT, rel);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, html);
}

// ---------- shared chrome for county + hub pages ----------
const CSS = `:root{color-scheme:light;--ink:#1c2629;--muted:#4d5b5e;--soft:#fbf3e6;--line:#ecdfca;--teal:#0f6b6b;--gold:#f2b705}
*{box-sizing:border-box;min-width:0}html{scroll-behavior:smooth}body{margin:0;background:#fff;color:var(--ink);font:17px/1.6 "Public Sans",system-ui,sans-serif}
h1,h2,h3{line-height:1.15;margin:0 0 .45em;font-weight:800}h1{font-size:clamp(32px,4.6vw,52px)}h2{font-size:clamp(26px,3.2vw,36px)}h3{font-size:20px}
a{color:var(--teal)}img{max-width:100%;display:block}.wrap{max-width:1120px;margin:0 auto}.band{padding:clamp(40px,6vw,80px) max(5vw,16px)}
.lede{color:var(--muted);max-width:42em;margin:0}
header.top{position:sticky;top:0;z-index:5;background:#fff;border-bottom:3px solid var(--gold)}
header.top .wrap{display:flex;align-items:center;gap:20px;min-height:68px;padding-inline:max(5vw,16px);max-width:none}
.logo{margin-right:auto}.logo img{height:64px;width:auto}.tphone{font-weight:700;text-decoration:none;white-space:nowrap}.tphone small{display:block;font-size:12px;color:#6b5f52}
.crumbs{font-size:14px;color:var(--muted);margin:0 0 14px}.crumbs a{color:var(--muted)}
.hero{background:var(--soft)}.hero .wrap{display:grid;grid-template-columns:minmax(0,1.1fr) minmax(0,.9fr);gap:clamp(24px,5vw,56px);align-items:center}
.eyebrow{font-weight:800;color:#b5651d;margin:0 0 10px;font-size:18px}
.ticks{list-style:none;padding:0;margin:18px 0 0;display:grid;gap:8px;font-weight:600}.ticks li::before{content:"✓";color:var(--teal);font-weight:800;margin-right:10px}
.qcard{background:#fff;border:1px solid var(--line);border-radius:16px;padding:clamp(18px,2.5vw,26px);box-shadow:0 18px 44px #0f2a2a1f}.qcard h2{font-size:22px}
label{display:grid;gap:6px;font-weight:600;font-size:15px;margin-top:10px}input{font:16px "Public Sans",sans-serif;min-height:50px;padding:10px 12px;border:1.5px solid var(--line);border-radius:10px;width:100%}
.cons{display:flex;gap:10px;font-weight:400;font-size:13px;color:var(--muted)}.cons input{width:20px;height:20px;min-height:0;flex:none}
.btn{display:inline-flex;align-items:center;justify-content:center;min-height:50px;padding:0 24px;border-radius:10px;font:700 17px "Public Sans",sans-serif;text-decoration:none;border:2px solid transparent;cursor:pointer;background:var(--gold);color:var(--ink)}
.btn.ghost{background:#fff;border-color:var(--line)}.fine{font-size:13px;color:var(--muted);margin:10px 0 0}.ok{display:none;margin-top:14px;background:var(--soft);border-left:5px solid var(--teal);border-radius:10px;padding:12px 14px}.ok.show{display:block}.bad{border-color:#c43d32!important}
.cols{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:18px;margin-top:22px}.card{border:1px solid var(--line);border-radius:14px;padding:20px;background:#fff}.card p{margin:0;color:var(--muted)}
.soft{background:var(--soft)}.towns{display:flex;flex-wrap:wrap;gap:8px;list-style:none;padding:0;margin:16px 0 0}.towns li{background:#fff;border:1px solid var(--line);border-radius:999px;padding:6px 14px;font-size:15px}
.facts{margin:18px 0 0;padding-left:20px;display:grid;gap:10px}
details{border-bottom:1px solid var(--line)}details:first-of-type{border-top:1px solid var(--line)}summary{cursor:pointer;font-weight:700;font-size:18px;padding:16px 0}details p{margin:0 0 16px;color:var(--muted)}
.clist{columns:3 220px;column-gap:28px;margin:14px 0 0;padding:0;list-style:none}.clist li{break-inside:avoid;padding:3px 0}.clist small{color:var(--muted)}
.region{margin-top:30px}
footer{background:#0b4f4f;color:#cfe5e3;border-top:3px solid var(--gold);padding:40px max(5vw,16px) 90px;font-size:14px}footer a{color:#fff}footer p{margin:0 0 8px}
@media(max-width:820px){.hero .wrap{grid-template-columns:1fr}}`;

function shell({ title, desc, canonical, robotsVal, schema, body }) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="${robotsVal}">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${canonical}">
<link rel="icon" type="image/png" sizes="32x32" href="/img/favicon-32.png">
<link rel="apple-touch-icon" href="/img/apple-touch-icon.png">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Four Neighbors Home Buyers">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${canonical}">
<meta property="og:image" content="${SITE}/img/og.jpg">
<meta name="twitter:card" content="summary_large_image">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Public+Sans:wght@400;600;700;800&display=swap" rel="stylesheet">
<style>${CSS}</style>
${GTAG}${schema.map(ld).join('\n')}
</head>
<body>
<header class="top"><div class="wrap"><a class="logo" href="${BASE}/"><img src="/img/logo-teal-sm.webp" alt="Four Neighbors Home Buyers" width="480" height="284"></a><a class="tphone" href="tel:${TEL}"><small>Call or text</small>${PHONE}</a></div></header>
${body}
<footer><div class="wrap"><p><b style="color:#fff">Four Neighbors Home Buyers</b> · Buying houses as-is in Nashville and every county in Middle Tennessee · Call or text <a href="tel:${TEL}">${PHONE}</a> · Email <a href="mailto:${EMAIL}">${EMAIL}</a> · <a href="${FACEBOOK}" target="_blank" rel="noopener">Facebook</a></p><p><a href="${BASE}/">Home</a> · <a href="${BASE}${NASH}">Nashville</a> · <a href="${BASE}${HUB}">Areas we buy in</a> · <a href="${BASE}${EST}">Photo repair estimate</a> · <a href="${BASE}${PART}">Renovation partnership</a> · <a href="${BASE}${GHUB}">Seller guides</a> · <a href="${BASE}/#faq">FAQ</a> · <a href="${BASE}/privacy/">Privacy policy</a></p><p>We are real estate investors. One of our owners, Ryan Craig, is a licensed Tennessee real estate agent. When Four Neighbors Home Buyers makes you an offer, we are buying for our own account as investors, not acting as your agent, and we do not represent you. We may buy a property ourselves or assign our purchase contract to another buyer, and we disclose this in writing before you sign. A cash offer is usually below full market value; you are always free to list with an agent or get other offers.</p><p>By sharing your number you agree that Four Neighbors Home Buyers may call or text you about your property. Message and data rates may apply. Reply STOP to opt out.</p><p>© ${new Date().getFullYear()} Four Neighbors Home Buyers</p></div></footer>
${FORM_JS}
</body>
</html>
`;
}

const FORM_JS = `<script>
document.querySelectorAll('form.offer').forEach(f=>{const ok=f.querySelector('.ok'),btn=f.querySelector('button');
f.addEventListener('submit',async e=>{e.preventDefault();const bad=[...f.querySelectorAll('[required]')].find(i=>!i.value.trim()||(i.type==='tel'&&i.value.replace(/\\D/g,'').length<10));if(bad){bad.classList.add('bad');bad.focus();return;}
const d=Object.fromEntries(new FormData(f));d.sms_consent=!!d.sms_consent;btn.disabled=true;const u=new URLSearchParams(location.search),ck=n=>(document.cookie.match('(?:^|; )'+n+'=([^;]+)')||[])[1];d.meta={fbclid:u.get('fbclid'),fbc:ck('_fbc'),fbp:ck('_fbp')};if(u.get('utm_source')==='facebook')d.notes=['FACEBOOK AD LEAD'+(u.get('utm_content')?': '+u.get('utm_content').slice(0,100):''),d.notes].filter(Boolean).join('\\n');
try{const r=await fetch('https://nashville-unlisted-api.onrender.com/api/leads/seller',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(d)});if(!r.ok)throw 0;
ok.innerHTML='<b>Got it, thank you.</b> Ryan will reach out shortly.';f.reset();if(window.fbq)fbq('track','Lead');if(window.gtag)gtag('event','generate_lead',{form:f.dataset.lead||'cash_offer'});}
catch(_){ok.innerHTML='<b>Our form hit a snag.</b> <a href="sms:${TEL}?&body='+encodeURIComponent((f.dataset.lead?'Partnership request':'Cash offer request')+'\\nAddress: '+d.address+'\\nPhone: '+d.phone)+'">Text your details to Ryan</a> or call ${PHONE}.';}
ok.classList.add('show');btn.disabled=false;});f.addEventListener('input',e=>e.target.classList.remove('bad'));});
</script>`;

const offerForm = (county, place) => `<form class="qcard offer" novalidate>
<h2>Get your cash offer</h2>
<label>Property address<input name="address" required autocomplete="street-address" placeholder="${place ? `Street address in ${esc(place)}` : 'Street and city' + (county ? ` in ${esc(county)} County` : '')}"></label>
<label>Phone<input name="phone" type="tel" required autocomplete="tel" placeholder="(615) 000-0000"></label>
<label class="cons"><input type="checkbox" name="sms_consent"> Text me about my offer (optional). Msg &amp; data rates may apply. Reply STOP to opt out.</label>
<button class="btn" type="submit" style="width:100%;margin-top:14px">Get my offer</button>
<p class="fine">No obligation. We never sell your information. <a href="${BASE}/privacy/">Privacy policy</a></p>
<div class="ok" role="status"></div>
</form>`;

// ---------- county pages ----------
function countyPage(c) {
  const places = [c.seat, ...c.towns.filter(t => t !== c.seat)];
  const where = list(places);
  const others = all.filter(o => o.region === c.region && o.name !== c.name);
  const faqs = [
    [`Do you really buy houses in ${c.name} County?`, `Yes. We buy houses in ${where} and everywhere else in ${c.name} County, in any condition. Inherited houses, rentals with tenants, houses that need major repairs and houses full of belongings are all fine.`],
    [`How fast can you close on a ${c.name} County house?`, `As fast as the title company can clear title, often one to three weeks. If you need more time to move, you pick a later date.`],
    [`I inherited a house in ${c.name} County. Can I sell it before probate is finished?`, `Often, yes. We can sign a contract now and close when the court allows. ${c.name} County estates are handled by the court in ${c.seat}, so talk with a Tennessee probate attorney about who has the authority to sign.`],
    [`What if the house has back property taxes or liens?`, `That's common and usually solvable. Delinquent ${c.name} County property taxes and most liens are paid out of the sale by the title company at closing, and you see every line before you sign.`],
    [`Are there any fees or commissions?`, `No. You pay no commissions and no closing costs. The written number is what you walk away with, minus any mortgage or lien payoff.`],
  ];
  const crumbs = [['Home', SITE + '/'], ['Areas we buy in', SITE + HUB], [`${c.name} County`, SITE + c.url]];
  const nash = c.name === 'Davidson' ? `<p style="margin-top:16px">Is the house in the city? See <a href="${BASE}${NASH}">selling a house in Nashville</a> for neighborhoods, Metro codes and zoning.</p>` : '';
  const note = NOTES[c.name] ? `<p style="margin-top:16px">${esc(NOTES[c.name])}</p>` : '';
  const body = `<main>
<section class="band hero"><div class="wrap"><div>
<p class="crumbs"><a href="${BASE}/">Home</a> › <a href="${BASE}${HUB}">Areas we buy in</a> › ${esc(c.name)} County</p>
<p class="eyebrow">${esc(c.region)} · ${esc(c.name)} County</p>
<h1>Sell your house fast in ${esc(c.name)} County, TN</h1>
<p class="lede">We buy houses for cash in ${esc(where)}. Sell as-is, with no repairs, no showings and no commissions. Get a fair written offer with the math shown, and close on the date you choose.</p>
<ul class="ticks"><li>Any condition, any situation</li><li>No fees, commissions or closing costs</li><li>Closing at a licensed Tennessee title company</li></ul>
<p style="margin-top:18px">Rather talk? Call or text <a href="tel:${TEL}"><b>${PHONE}</b></a></p>
</div>${offerForm(c.name)}</div></section>

<section class="band"><div class="wrap">
<h2>Where we buy in ${esc(c.name)} County</h2>
<p class="lede">Houses, condos, duplexes, mobile homes on land and vacant lots across the county. Don't see your town? We still buy there.</p>
<ul class="towns">${places.map(p => `<li>${esc(p)}</li>`).join('')}</ul>${nash}${note}
</div></section>

<section class="band soft"><div class="wrap">
<h2>Selling a house in ${esc(c.name)} County: what to know</h2>
<p class="lede">A few local details that come up when you sell, whether you sell to us or not.</p>
<ul class="facts">
<li><b>The deed.</b> When a ${esc(c.name)} County house sells, the new deed is recorded with the county Register of Deeds in ${esc(c.seat)}. The title company takes care of this for you.</li>
<li><b>Property taxes.</b> County property taxes are collected by the ${esc(c.name)} County Trustee. If any are past due, they're normally paid from the sale proceeds at closing.</li>
<li><b>Inherited houses.</b> Estates are handled by the court in ${esc(c.seat)}. You can often sign a contract while probate is open and close once the court allows it.</li>
<li><b>Code violations and liens.</b> Open code cases and most liens don't stop a sale. We buy as-is and work them out at closing.</li>
</ul>
<p class="fine">General information, not legal advice. For your situation, talk with a Tennessee attorney.</p>
</div></section>

<section class="band"><div class="wrap">
<h2>How selling to us works</h2>
<div class="cols">
<div class="card"><h3>1. Tell us about the house</h3><p>Fill out the short form or call or text Ryan at ${PHONE}. It takes a couple of minutes.</p></div>
<div class="card"><h3>2. We see the house</h3><p>A quick walkthrough with you. No open houses, no strangers and no sign in the yard.</p></div>
<div class="card"><h3>3. Get your offer and pick a date</h3><p>A written offer with every number shown. If you accept, a local title company closes on your timeline.</p></div>
</div>
<p style="margin-top:22px"><a href="${BASE}/#situations">Going through something hard? See how we help with inheritance, foreclosure, divorce, tenants and more</a></p>
</div></section>

<section class="band soft"><div class="wrap" style="max-width:860px">
<h2>${esc(c.name)} County questions</h2>
${faqs.map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('\n')}
</div></section>

<section class="band"><div class="wrap">
<h2>More ${esc(c.region)} counties</h2>
<ul class="clist">${others.map(o => `<li><a href="${BASE}${o.url}">${esc(o.name)} County</a></li>`).join('')}</ul>
<p style="margin-top:16px"><a href="${BASE}${HUB}">See all ${all.length} Middle Tennessee counties</a></p>
</div></section>
</main>`;
  const schema = [
    { '@context': 'https://schema.org', ...BUSINESS, '@id': SITE + c.url + '#business', url: SITE + c.url,
      areaServed: { '@type': 'AdministrativeArea', name: `${c.name} County, Tennessee` } },
    { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: faqs.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) },
    { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: crumbs.map(([n, u], i) => ({ '@type': 'ListItem', position: i + 1, name: n, item: u })) },
  ];
  return shell({
    title: `Sell My House Fast ${c.name} County, TN | Cash Home Buyers`,
    desc: `Sell your ${c.name} County house as-is for cash, in ${list(places.slice(0, 3))} and across the county. No fees or commissions, offer math in writing, you pick the closing date.`,
    canonical: SITE + c.url, robotsVal: robots(c.wave <= WAVE), schema, body,
  });
}

// ---------- hub ----------
function hubPage() {
  const body = `<main>
<section class="band hero"><div class="wrap"><div>
<p class="crumbs"><a href="${BASE}/">Home</a> › Areas we buy in</p>
<h1>We buy houses in every Middle Tennessee county</h1>
<p class="lede">From Clarksville to Cookeville to Lawrenceburg, we buy houses as-is for cash in all ${all.length} Middle Tennessee counties. Pick your county to see the towns we buy in and what to know about selling there.</p>
</div>${offerForm('')}</div></section>
<section class="band"><div class="wrap">
<p style="margin:0"><b>Selling in the city?</b> Go to <a href="${BASE}${NASH}">Nashville, TN</a>.</p>
${REGIONS.map(r => { const cs = all.filter(c => c.region === r); return `<div class="region" id="${slug(r).replace('-county-tn', '')}"><h2>${r} <small style="font-size:18px;color:var(--muted);font-weight:600">${cs.length} counties</small></h2>
<ul class="clist">${cs.map(c => `<li><a href="${BASE}${c.url}">${esc(c.name)} County</a> <small>${esc(c.seat)}</small></li>`).join('')}</ul></div>`; }).join('\n')}
</div></section></main>`;
  const schema = [
    { '@context': 'https://schema.org', ...BUSINESS },
    { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [['Home', SITE + '/'], ['Areas we buy in', SITE + HUB]].map(([n, u], i) => ({ '@type': 'ListItem', position: i + 1, name: n, item: u })) },
  ];
  return shell({ title: `Areas We Buy Houses in Middle Tennessee | All ${all.length} Counties | Four Neighbors Home Buyers`,
    desc: 'We buy houses as-is for cash in every Middle Tennessee county. Find your county.',
    canonical: SITE + HUB, robotsVal: robots(true), schema, body });
}

// ---------- seller guides (/guides/), content in src/guides.js ----------
const GUIDE_CSS = `<style>
.ghead{background:var(--soft)}.ghead .wrap,.gwrap{max-width:760px}.ghead h1{font-size:clamp(30px,4.4vw,46px)}.ghead .meta{font-size:14px;color:var(--muted);margin:14px 0 0}
.answer{background:#fff;border:1px solid var(--line);border-left:5px solid var(--gold);border-radius:12px;padding:18px 20px;margin-top:20px}.answer b{display:block;color:#b5651d;margin-bottom:4px}.answer p{margin:0;font-size:18px}
.art h2{margin:1.6em 0 .5em;font-size:clamp(23px,2.8vw,29px)}.art h3{margin:1.4em 0 .4em}.art>:first-child{margin-top:0}.art p{margin:0 0 1em}.art ul,.art ol{margin:0 0 1.2em;padding-left:24px;display:grid;gap:8px}
.tw{overflow-x:auto;margin:0 0 1.3em;border:1px solid var(--line);border-radius:12px}.tw table{border-collapse:collapse;width:100%;font-size:16px}.tw th,.tw td{text-align:left;vertical-align:top;padding:11px 14px;border-bottom:1px solid var(--line)}.tw thead th{background:var(--soft)}.tw tr:last-child td{border-bottom:0}
.tw .num td:not(:first-child),.tw .num th:not(:first-child){text-align:right;font-variant-numeric:tabular-nums}.tw .sum td{font-weight:800;background:#eaf4f3}
.formula{background:var(--soft);border-radius:12px;padding:16px 18px;font-weight:700}
.warn{border:1px solid #e3b9b4;border-left:5px solid #c43d32;border-radius:12px;padding:14px 18px;margin:0 0 1.2em}.help{background:#eaf4f3;border-radius:14px;padding:20px 22px}.help h2{margin-top:0}.help p{margin:0}.help a{font-weight:700;white-space:nowrap}
.src{border-top:1px solid var(--line);margin-top:34px;padding-top:18px;font-size:14px;color:var(--muted)}.src h2{font-size:16px;margin:0 0 6px}.src ul{margin:0 0 10px;padding-left:18px}
.gcard{display:block;text-decoration:none;color:inherit}.gcard h3{color:var(--teal);margin-bottom:6px}.gcard:hover{border-color:var(--teal)}.gcard:hover h3{text-decoration:underline}
.gcta .wrap{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:clamp(24px,5vw,56px);align-items:center}@media(max-width:820px){.gcta .wrap{grid-template-columns:1fr}}
</style>`;
const gurl = g => GHUB + g.slug + '/';
const gdate = new Date(GUIDES_UPDATED + 'T12:00:00Z').toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });
const gcard = g => `<a class="card gcard" href="${BASE}${gurl(g)}"><h3>${esc(g.title)}</h3><p>${esc(g.blurb)}</p></a>`;
const crumbLd = items => ({ '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: items.map(([n, u], i) => ({ '@type': 'ListItem', position: i + 1, name: n, item: SITE + u })) });
const guideCta = `<section class="band soft gcta"><div class="wrap"><div>
<h2>Want a real number for your house?</h2>
<p class="lede">We'll look at the house, show you the math in writing and tell you if listing would leave you better off. No pressure and no cost.</p>
<p>Call or text <a href="tel:${TEL}"><b>${PHONE}</b></a></p></div>${offerForm('')}</div></section>`;

const topCounties = TOP.map(n => all.find(c => c.name === n));
const topAreas = `<section class="band"><div class="wrap"><h2>Where we buy</h2>
<p class="lede">We buy houses as-is in Nashville and all ${all.length} Middle Tennessee counties. These are the areas we get asked about most.</p>
<ul class="towns"><li><a href="${BASE}${NASH}">Nashville</a></li>${topCounties.map(c => `<li><a href="${BASE}${c.url}">${esc(c.name)} County</a></li>`).join('')}<li><a href="${BASE}${HUB}">All counties</a></li></ul></div></section>`;

function guidePage(g) {
  const related = g.related.map(s => { const x = GUIDES.find(y => y.slug === s); if (!x) throw new Error(`unknown related guide ${s}`); return x; });
  const body = `${GUIDE_CSS}<main>
<article>
<header class="band ghead"><div class="wrap">
<p class="crumbs"><a href="${BASE}/">Home</a> › <a href="${BASE}${GHUB}">Seller guides</a></p>
<h1>${esc(g.title)}</h1>
<div class="answer"><b>The short answer</b><p>${esc(g.answer)}</p></div>
<p class="meta">By Four Neighbors Home Buyers · Updated <time datetime="${GUIDES_UPDATED}">${gdate}</time></p>
</div></header>
<div class="band"><div class="wrap gwrap art">
${g.body.trim().replaceAll('{{G}}', BASE + GHUB).replaceAll('{{BASE}}', BASE)}
<div class="src">${g.sources.length ? `<h2>Sources</h2><ul>${g.sources.map(([n, u]) => `<li><a href="${esc(u)}" target="_blank" rel="noopener">${esc(n)}</a></li>`).join('')}</ul>` : ''}
<p>General information, not legal, tax or financial advice. Laws and prices change. For your situation, talk with a Tennessee attorney, a tax professional or a HUD-approved housing counselor.</p></div>
</div></div>
</article>
${guideCta}
<section class="band"><div class="wrap"><h2>Keep reading</h2><div class="cols">${related.map(gcard).join('')}</div>
<p style="margin-top:20px"><a href="${BASE}${GHUB}">See all seller guides</a></p></div></section>
${topAreas}
</main>`;
  const schema = [
    { '@context': 'https://schema.org', '@type': 'Article', headline: g.title, description: g.desc, image: SITE + '/img/og.jpg',
      datePublished: g.published || GUIDES_UPDATED, dateModified: GUIDES_UPDATED, mainEntityOfPage: SITE + gurl(g),
      author: { '@type': 'Organization', name: 'Four Neighbors Home Buyers', url: SITE + '/' },
      publisher: { '@type': 'Organization', name: 'Four Neighbors Home Buyers', logo: { '@type': 'ImageObject', url: SITE + '/img/logo-teal.png' } } },
    crumbLd([['Home', '/'], ['Seller guides', GHUB], [g.title, gurl(g)]]),
  ];
  return shell({ title: g.seo, desc: g.desc, canonical: SITE + gurl(g), robotsVal: robots(true), schema, body });
}

function guideHub() {
  const groups = [...new Set(GUIDES.map(g => g.group))];
  const body = `${GUIDE_CSS}<main>
<section class="band ghead"><div class="wrap" style="max-width:1120px"><p class="crumbs"><a href="${BASE}/">Home</a> › Seller guides</p>
<h1>Seller guides for Tennessee homeowners</h1>
<p class="lede">Straight answers about selling a house, whether you sell to us, list with an agent or decide to stay put.</p></div></section>
<section class="band"><div class="wrap">${groups.map((n, i) => `<div${i ? ' style="margin-top:44px"' : ''}><h2>${esc(n)}</h2><div class="cols">${GUIDES.filter(g => g.group === n).map(gcard).join('')}</div></div>`).join('')}</div></section>
${topAreas}
${guideCta}
</main>`;
  return shell({ title: 'Seller Guides for Tennessee Homeowners | Four Neighbors Home Buyers',
    desc: 'Free guides on selling a house in Tennessee: as-is sales, cash offers, inherited houses, tenants, repairs, foundation problems and foreclosure.',
    canonical: SITE + GHUB, robotsVal: robots(true), schema: [crumbLd([['Home', '/'], ['Seller guides', GHUB]])], body });
}

// ---------- Nashville city page, content in src/nashville.js ----------
const breadcrumb = (...items) => crumbLd([['Home', '/'], ...items]);
const faqLd = faqs => ({ '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: faqs.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) });
const faqHtml = faqs => faqs.map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('\n');
const fill = s => s.replaceAll('{{BASE}}', BASE).replaceAll('{{PHONE}}', PHONE).replaceAll('{{TEL}}', TEL);
function nashvillePage() {
  const n = NASHVILLE;
  return shell({ title: n.title, desc: n.desc, canonical: SITE + NASH, robotsVal: robots(true),
    schema: [{ '@context': 'https://schema.org', ...BUSINESS, '@id': SITE + NASH + '#business', url: SITE + NASH, areaServed: { '@type': 'City', name: 'Nashville, Tennessee' } }, faqLd(n.faqs), breadcrumb(['Areas we buy in', HUB], ['Nashville', NASH])],
    body: fill(n.body).replace('{{FORM}}', () => offerForm('', 'Nashville')).replace('{{FAQS}}', () => faqHtml(n.faqs))
      .replace('{{NEARBY}}', () => topCounties.map(c => `<li><a href="${BASE}${c.url}">${esc(c.name)} County</a></li>`).join('')) });
}

// ---------- photo repair estimate page. Form and script are shared with the home page (src/estimator.*) ----------
const part = f => fs.readFileSync(path.join(__dirname, 'src', f), 'utf8');
const EST_PARTS = { css: part('estimator.css.html'), form: part('estimator.form.html'), js: part('estimator.js.txt') };
function estimatePage() {
  const { ESTIMATE: n } = NASHVILLE;
  return shell({ title: n.title, desc: n.desc, canonical: SITE + EST, robotsVal: robots(true),
    schema: [{ '@context': 'https://schema.org', '@type': 'WebApplication', name: 'Photo repair estimate', url: SITE + EST, applicationCategory: 'UtilitiesApplication', operatingSystem: 'Any', offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' }, provider: { '@id': SITE + '/#business' } }, faqLd(n.faqs), breadcrumb(['Photo repair estimate', EST])],
    body: EST_PARTS.css + fill(n.body).replace('{{FORM}}', () => EST_PARTS.form).replace('{{FAQS}}', () => faqHtml(n.faqs)) + fill(n.script).replace('{{EST_JS}}', () => EST_PARTS.js) });
}

// Meta Pixel, only on the two pages our Facebook ads link to: /cash-offer/ and /renovation-partnership/.
// Both send a Lead event when the form goes through. An ad must link to one of them or Facebook can't see its leads.
const META_PIXEL_ID = '1119771571108932';
const pixel = META_PIXEL_ID ? `<script>!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');fbq('set','autoConfig',false,'${META_PIXEL_ID}');fbq('init','${META_PIXEL_ID}');fbq('track','PageView');</script>` : '';

// ---------- renovation partnership page, content in src/partner.js ----------
const partnerForm = () => `<form class="qcard offer" novalidate data-lead="partnership">
<h2>See if your house is a fit</h2>
<input type="hidden" name="funnel" value="partnership page">
<label>Your name<input name="name" autocomplete="name"></label>
<label>Property address<input name="address" required autocomplete="street-address" placeholder="Street and city"></label>
<label>Phone<input name="phone" type="tel" required autocomplete="tel" placeholder="(615) 000-0000"></label>
<label>What does the house need? (optional)<input name="notes" placeholder="Kitchen, roof, floors…"></label>
<label class="cons"><input type="checkbox" name="sms_consent"> Text me about my house (optional). Msg &amp; data rates may apply. Reply STOP to opt out.</label>
<button class="btn" type="submit" style="width:100%;margin-top:14px">Ask about a partnership</button>
<p class="fine">No obligation. We never sell your information. <a href="${BASE}/privacy/">Privacy policy</a></p>
<div class="ok" role="status"></div>
</form>`;
function partnerPage() {
  const p = PARTNER, x = p.EX, usd = n => '$' + Math.round(n).toLocaleString('en-US');
  const profit = x.sale - x.costs - x.reno - x.start, yours = profit * x.share;
  if (profit <= 0) throw new Error('partnership example has no profit');
  const rows = [['The fixed-up house sells for', usd(x.sale)], ['Agent and closing costs', '− ' + usd(x.costs)], ['Our renovation cost, paid back to us', '− ' + usd(x.reno)],
    ['Your agreed amount <small>What you told us you need out of the house</small>', '− ' + usd(x.start)], ['Left over to split 50/50', usd(profit), 1], ['Your half', usd(yours)],
    ['Your total: agreed amount plus your half', usd(x.start + yours), 1]];
  return shell({ title: p.title, desc: p.desc, canonical: SITE + PART, robotsVal: robots(true),
    schema: [{ '@context': 'https://schema.org', '@type': 'Service', name: 'Renovation partnership', url: SITE + PART, description: p.desc, areaServed: { '@type': 'AdministrativeArea', name: 'Middle Tennessee' }, provider: { '@id': SITE + '/#business' } }, faqLd(p.faqs), breadcrumb(['Renovation partnership', PART])],
    body: pixel + fill(p.body).replace('{{FORM}}', partnerForm).replace('{{FAQS}}', () => faqHtml(p.faqs))
      .replace('{{ROWS}}', () => rows.map(([a, b, s]) => `<tr${s ? ' class="sum"' : ''}><td>${a}</td><td>${b}</td></tr>`).join('')) });
}

// ---------- home ----------
function homePage() {
  let h = fs.readFileSync(path.join(__dirname, 'src/home.html'), 'utf8');
  const faqs = JSON.parse(fs.readFileSync(path.join(__dirname, 'src/faqs.json'), 'utf8'));
  const schema = [
    { '@context': 'https://schema.org', ...BUSINESS },
    { '@context': 'https://schema.org', '@type': 'WebSite', name: 'Four Neighbors Home Buyers', url: SITE + '/' },
    { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: faqs.map(f => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })) },
  ].map(ld).join('\n');
  const areas = `<section class="band areas" aria-label="Areas we buy in" id="areas">
  <div class="wrap"><div><h3>Where we buy: every county in Middle Tennessee</h3><p class="lede" style="font-size:15px;margin:4px 0 0">Selling in the city? See <a href="${BASE}${NASH}">Nashville</a>. Or pick your county, or <a href="${BASE}${HUB}">see all ${all.length} counties</a>.</p></div>
  <div class="counties">${REGIONS.map(r => `<div><b>${r}</b>${all.filter(c => c.region === r).map(c => `<a href="${BASE}${c.url}">${esc(c.name)}</a>`).join(', ')}</div>`).join('')}</div></div>
</section>`;
  h = h.replace('{{EST_CSS}}', () => EST_PARTS.css).replace('{{EST_FORM}}', () => EST_PARTS.form).replace('{{EST_JS}}', () => EST_PARTS.js)
    .replace('{{ROBOTS}}', robots(true)).replaceAll('{{SITE}}', SITE).replaceAll('{{BASE}}', BASE).replace('{{GTAG}}', GTAG)
    .replace('{{SCHEMA}}', schema).replace('{{AREAS}}', areas)
    .replace('{{GUIDES}}', GUIDES.map(g => `<li><a href="${BASE}${gurl(g)}">${esc(g.title)}</a></li>`).join(''));
  if (/\{\{/.test(h)) throw new Error('unfilled placeholder in home');
  return h;
}

// ---------- Spanish page (/es/) ----------
function spanishPage() {
  const schema = ld({ '@context': 'https://schema.org', ...BUSINESS, '@id': SITE + '/es/#business', url: SITE + '/es/', inLanguage: 'es',
    description: 'Compradores locales de casas en efectivo. Compramos casas tal como están en todo el Middle Tennessee, sin comisiones ni cargos, con los números de la oferta por escrito.' });
  let h = fs.readFileSync(path.join(__dirname, 'src/es.html'), 'utf8');
  h = h.replace('{{ROBOTS}}', robots(true)).replaceAll('{{SITE}}', SITE).replaceAll('{{BASE}}', BASE).replace('</head>', GTAG + schema + '\n</head>')
    .replace('{{TOP_ES}}', [['Nashville', NASH], ...topCounties.map(c => [`Condado de ${c.name}`, c.url]), ['Todos los condados', HUB]].map(([n, u]) => `<a class="btn ghost" href="${BASE}${u}" hreflang="en">${n}</a>`).join(''));
  if (/\{\{/.test(h)) throw new Error('unfilled placeholder in es');
  return h;
}

const pageHash = html => require('crypto').createHash('sha1').update(html.replace(/^[\s\S]*?<body>/, '')
  .replace(/<(script|style|header class="top"|footer)[\s\S]*?<\/(script|style|header|footer)>/g, '').replace(/<img[^>]*>/g, '').replace(/\s+/g, ' ')).digest('hex').slice(0, 12);

// ---------- go ----------
if (!LAUNCH) fs.rmSync(OUT, { recursive: true, force: true });
else fs.rmSync(path.join(__dirname, 'site', HUB), { recursive: true, force: true });
write('index.html', homePage());
write('es/index.html', spanishPage());
write(HUB + 'index.html', hubPage());
write(NASH + 'index.html', nashvillePage());
write(EST + 'index.html', estimatePage());
write(PART + 'index.html', partnerPage());
if (LAUNCH) fs.rmSync(path.join(__dirname, 'site', GHUB), { recursive: true, force: true });
write(GHUB + 'index.html', guideHub());
for (const g of GUIDES) write(gurl(g) + 'index.html', guidePage(g));
write('cash-offer/index.html', shell({ title: 'Get a cash offer | Four Neighbors Home Buyers', desc: 'Get a written cash offer on your Middle Tennessee house, with the math shown.',
  canonical: SITE + '/cash-offer/', robotsVal: 'noindex, follow', schema: [],
  body: pixel + fs.readFileSync(path.join(__dirname, 'src/cash-offer.html'), 'utf8').replace(/\{\{BASE\}\}/g, BASE).replace('{{COUNTIES}}', all.map(c => c.name).sort().map(n => `<option>${esc(n)}</option>`).join('')) }));
write('privacy/index.html', shell({ title: 'Privacy Policy | Four Neighbors Home Buyers', desc: 'What Four Neighbors Home Buyers collects from homeowners, how we use it and who sees it.',
  canonical: SITE + '/privacy/', robotsVal: robots(true), schema: [], body: fs.readFileSync(path.join(__dirname, 'src/privacy.html'), 'utf8').replace('Our homeowner website does not currently use advertising or analytics cookies.', m => META_PIXEL_ID ? 'Our cash offer and renovation partnership pages, which our Facebook and Instagram ads link to, use the Meta Pixel. It uses cookies to tell Meta that someone visited one of those pages or sent the form, so we can measure and improve our ads. If you came to us from Facebook or Instagram, we also tell Meta when your request reaches a later step: when we contact you, set a visit, make an offer, sign a contract or close. To match these steps to our ads, we use only the click and browser IDs that Meta assigned. We do not send Meta your name, phone number, email or address. You can limit this in your Facebook ad settings or by blocking cookies. ' + (GA_ID ? 'Our homeowner pages, including 615offer.com and 615buys.com, also use Google Analytics. It uses cookies to show us which pages people visit, how many forms are sent and how often our phone number is tapped, so we can improve the site. We do not send Google your name, phone number or address. You can block it with your browser settings or Google\'s opt-out add-on.' : 'We do not use advertising or analytics cookies on our other homeowner pages.') : m).replace('<h1>', '<style>main h2{font-size:24px;margin-top:1.5em}</style><h1>') }));
for (const c of all) write(c.url + 'index.html', countyPage(c));
// Counties we no longer serve: keep the old URLs working by sending visitors (and Google) to the hub.
for (const r of DROPPED) for (const [name] of COUNTIES[r]) {
  const to = SITE + HUB;
  write(HUB + slug(name) + '/index.html', `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Areas we buy in | Four Neighbors Home Buyers</title><meta name="robots" content="noindex, follow"><link rel="canonical" href="${to}"><meta http-equiv="refresh" content="0; url=${BASE}${HUB}"><script>location.replace(${JSON.stringify(BASE + HUB)})</script></head><body><p>We now buy houses in Middle Tennessee only. <a href="${BASE}${HUB}">See the counties we serve</a>.</p></body></html>\n`);
}

if (LAUNCH) {
  const urls = ['/', NASH, EST, PART, '/es/', '/privacy/', HUB, GHUB, ...GUIDES.map(gurl), ...all.filter(c => c.wave <= WAVE).map(c => c.url)];
  // lastmod: only moves when the visible text or links of a page change (src/lastmod.json remembers each page).
  // Header, footer, styles and scripts are ignored, so a site-wide design tweak doesn't fake 60 updates.
  const LM = path.join(__dirname, 'src/lastmod.json'), seen = fs.existsSync(LM) ? JSON.parse(fs.readFileSync(LM, 'utf8')) : {}, lm = {};
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Chicago' });
  for (const u of urls) { const hash = pageHash(fs.readFileSync(path.join(OUT, u, 'index.html'), 'utf8'));
    lm[u] = seen[u] && seen[u].hash === hash ? seen[u] : { hash, date: today }; }
  fs.writeFileSync(LM, JSON.stringify(lm, null, 1) + '\n');
  write('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map(u => `  <url><loc>${SITE}${u}</loc><lastmod>${lm[u].date}</lastmod></url>`).join('\n')}\n</urlset>\n`);
  write('robots.txt', `User-agent: *\nAllow: /\n\nSitemap: ${SITE}/sitemap.xml\n`);
  fs.rmSync(path.join(__dirname, 'site', PREVIEW), { recursive: true, force: true });
}
console.log(`${LAUNCH ? 'LIVE' : 'PRIVATE'} build -> ${path.relative(__dirname, OUT) || 'site'}: home, hub, ${all.length} counties (${all.filter(c => c.wave <= WAVE).length} indexable at launch, wave ${WAVE})`);
