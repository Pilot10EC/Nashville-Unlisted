#!/usr/bin/env node
// Builds the two one-page sales funnels for Four Neighbors Home Buyers:
//   funnels/615offer -> 615offer.com  (direct mail, door hangers, radio)
//   funnels/615buys  -> 615buys.com   (yard signs, trucks, shirts, cards)
// Run: node build-funnels.js   Edit here, never in funnels/.
//
// Leads post to the Boaz API with `funnel`, which sets the lead source to the domain.
// Add ?c=some-name to a link or QR code (615offer.com/?c=jan-postcard) and it lands in the lead notes.
// Pages are noindex so they never compete with 4neighborshomebuyers.com in Google.
const fs = require('fs');
const path = require('path');
const MAIN = 'https://4neighborshomebuyers.com';
// Google Analytics: same "Four Neighbors" property as the main seller site (GA_ID in build.js). Blank = off.
// Tell the sites apart in reports by Hostname or by the form name (615offer.com / 615buys.com).
// A ?c=jan-postcard link shows up as campaign "jan-postcard", source = the domain, medium = offline.
const GA_ID = 'G-GE4M16FPSY';
const ga = f => GA_ID ? `<script async src="https://www.googletagmanager.com/gtag/js?id=${GA_ID}"></script>
<script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments)}gtag('js',new Date());(function(){var c=(new URLSearchParams(location.search).get('c')||'').slice(0,80);gtag('config','${GA_ID}',c?{campaign_source:'${f.domain}',campaign_medium:'offline',campaign_name:c}:{});})();document.addEventListener('click',function(e){var a=e.target.closest&&e.target.closest('a[href^="tel:"],a[href^="sms:"]');if(a)gtag('event','contact_click',{method:a.getAttribute('href').slice(0,3)==='tel'?'call':'text'});});</script>
` : '';
const API = 'https://nashville-unlisted-api.onrender.com/api/leads/seller';

// Give a funnel its own tracking number by changing phone + tel here.
const FUNNELS = {
  '615offer': { domain: '615offer.com', phone: '(615) 314-2897', tel: '6153142897',
    title: 'Get a cash offer on your house in the 615 area code', desc: 'A written cash offer on your Nashville area house, with the math shown. No repairs, no fees, no obligation.' },
  '615buys': { domain: '615buys.com', phone: '(615) 314-2897', tel: '6153142897',
    title: 'We buy houses in the 615 area code', desc: 'Local owners buying houses as-is across the 615 area code. Call, text or send the address.' },
};

const CSS = `:root{color-scheme:light;--ink:#1c2629;--muted:#4d5b5e;--soft:#fbf3e6;--line:#dccfb8;--teal:#0f6b6b;--deep:#0b4f4f;--gold:#f2b705;--bad:#b3261e}
*{box-sizing:border-box;min-width:0}body{margin:0;background:#fff;color:var(--ink);font:18px/1.55 "Public Sans",system-ui,sans-serif}
h1,h2,h3{line-height:1.1;margin:0 0 .45em;font-weight:800;text-wrap:balance}h1{font-size:clamp(38px,6vw,66px);letter-spacing:-.02em}h2{font-size:clamp(26px,3.4vw,38px)}h3{font-size:20px}p{margin:0 0 1em}a{color:var(--teal)}img{display:block}
.wrap{max-width:1080px;margin:0 auto}.band{padding:clamp(36px,6vw,76px) max(5vw,18px)}
header{border-bottom:3px solid var(--gold);padding:8px max(5vw,18px)}header .wrap{display:flex;align-items:center;justify-content:space-between;gap:16px}header img{height:60px;width:auto}
.tphone{font-weight:800;text-decoration:none;white-space:nowrap;padding:8px 0}.tphone small{display:block;font-size:13px;font-weight:400;color:var(--muted)}
.two{display:grid;grid-template-columns:minmax(0,1.1fr) minmax(0,.9fr);gap:clamp(28px,5vw,64px);align-items:center}
.lede{font-size:clamp(18px,2vw,21px);color:var(--muted);max-width:32em}
form{background:#fff;color:var(--ink);border:1px solid var(--line);border-radius:14px;padding:clamp(20px,3vw,30px)}
label{display:grid;gap:6px;font-weight:700;font-size:16px;margin-top:14px}form h2{font-size:25px;margin:0}
input{font:18px "Public Sans",sans-serif;min-height:56px;padding:10px 14px;border:2px solid var(--line);border-radius:10px;width:100%;color:var(--ink);background:#fff}
input[aria-invalid=true]{border-color:var(--bad)}.err{color:var(--bad);font-weight:600;font-size:15px;margin:8px 0 0}.err:empty{display:none}
:focus-visible{outline:3px solid var(--teal);outline-offset:2px}
.cons{display:flex;gap:12px;font-weight:400;font-size:14px;color:var(--muted);align-items:flex-start}.cons input{width:24px;height:24px;min-height:0;flex:none;margin:0}
.btn{display:flex;align-items:center;justify-content:center;min-height:58px;padding:8px 22px;border-radius:10px;font:800 19px "Public Sans",sans-serif;text-decoration:none;border:2px solid var(--gold);cursor:pointer;background:var(--gold);color:var(--ink);text-align:center}form .btn{width:100%;margin-top:18px}.btn:disabled{opacity:.65}
.fine{font-size:14px;color:var(--muted);margin:12px 0 0}.link{background:none;border:0;padding:6px 0;font:600 15px "Public Sans",sans-serif;color:var(--teal);text-decoration:underline;cursor:pointer}
.done{font-size:18px}.done h2{margin-bottom:.4em}[hidden]{display:none!important}
.sheet{width:100%;border-collapse:collapse;font-size:18px;font-variant-numeric:tabular-nums}.sheet td{padding:13px 0;border-bottom:1px solid var(--line)}.sheet td:last-child{text-align:right;font-weight:700;white-space:nowrap;padding-left:14px}.sheet tr:last-child td{border-bottom:0;border-top:3px solid var(--ink);font-weight:800;font-size:22px}
.plain{list-style:none;margin:0;padding:0}.plain li{padding:14px 0;border-bottom:1px solid var(--line)}.plain li:last-child{border:0}.plain b{display:block}
.soft{background:var(--soft)}.teal{background:var(--teal);color:#fff}.teal .lede{color:#e2f0ef}.teal h1{color:#fff}.nb{white-space:nowrap}h1 em{font-style:normal;color:var(--teal)}.teal em{font-style:normal;color:var(--gold)}.towns{font-weight:600;max-width:32em;margin-bottom:1.4em}
.photo{background:linear-gradient(90deg,#083c3cf0 0%,#083c3cd9 50%,#083c3c99 100%),#0b4f4f url("https://images.unsplash.com/photo-1625602812206-5ec545ca1231?auto=format&fit=crop&w=1600&q=70") center/cover}
footer{background:var(--deep);color:#cfe5e3;padding:34px max(5vw,18px) 40px;font-size:14px}footer a{color:#fff}
.callbar{display:none}
@media(max-width:820px){.photo{background-image:linear-gradient(#083c3ce0,#083c3ce0),url("https://images.unsplash.com/photo-1625602812206-5ec545ca1231?auto=format&fit=crop&w=800&q=60")}.two{grid-template-columns:minmax(0,1fr)}header img{height:50px}.band.first{padding-top:28px}
.callbar{display:grid;grid-template-columns:1fr 1fr;gap:10px;position:sticky;bottom:0;background:#fff;border-top:1px solid var(--line);padding:10px 16px calc(10px + env(safe-area-inset-bottom))}.callbar .btn{min-height:50px;font-size:17px}.callbar .alt{background:#fff;border-color:var(--teal);color:var(--teal)}}`;

const PROMISE = `<ul class="plain">
<li><b>The price won't drop after you sign.</b> The only exceptions are hidden structural damage, a title problem you didn't know about, or damage after signing. We show you proof, and you can walk away at no cost.</li>
<li><b>You pay no commissions and no closing costs.</b> The written number is yours, minus any mortgage or lien payoff.</li>
<li><b>You pick the closing date.</b> A licensed local title company handles the money.</li>
<li><b>Take what matters and leave the rest.</b> We haul it away after closing at no cost to you.</li></ul>`;

const consent = `<label class="cons"><input type="checkbox" name="sms_consent"><span>Text me about my offer (optional). Msg &amp; data rates may apply. Reply STOP to opt out.</span></label>`;
const fine = `<p class="fine">No obligation. We never sell your information. <a href="${MAIN}/privacy/">Privacy policy</a></p>`;
const trap = `<input name="website" tabindex="-1" autocomplete="off" aria-hidden="true" style="position:absolute;left:-9999px">`;

const BODY = {
  '615offer': f => `<section class="band first soft"><div class="wrap two"><div>
<h1>Get a cash offer on your house in the <span class="nb"><em>615</em> area code</span></h1>
<p class="lede">Sell as-is, with no repairs, no commissions and no closing costs. You get the offer in writing, with the math shown, and you're free to say no.</p>
<p class="towns">Nashville, Murfreesboro, Franklin, Hendersonville, Gallatin, Lebanon, Smyrna and everywhere in between.</p></div>
<form id="lead" novalidate>
<div data-step="1"><h2>Where's the house?</h2>
<label>Property address<input name="address" autocomplete="street-address" placeholder="Street and city" aria-describedby="e1"></label><p class="err" id="e1" role="alert"></p>
<button class="btn" type="button" id="next">Get my cash offer</button></div>
<div data-step="2" hidden><h2>How do we reach you?</h2><p class="fine" id="where"></p>
<label>Name<input name="name" autocomplete="name"></label>
<label>Phone<input name="phone" type="tel" autocomplete="tel" placeholder="(615) 000-0000" aria-describedby="e2"></label><p class="err" id="e2" role="alert"></p>
${consent}<button class="btn" type="submit">Send my request</button><button class="link" type="button" id="back">Change the address</button></div>
${trap}${fine}</form></div></section>
<section class="band"><div class="wrap two"><div><h2>We show you the math</h2>
<p class="lede">Most cash buyers hand you a number. We hand you the sheet it came from, so you can check it yourself.</p>
<p>A cash offer is usually below full market value. If listing with an agent would clearly put more money in your pocket, we'll tell you.</p></div>
<div><table class="sheet"><caption style="text-align:left;font-weight:800;padding-bottom:8px">Example offer sheet</caption><tbody>
<tr><td>Value after repairs</td><td>$300,000</td></tr><tr><td>Repairs</td><td>&minus; $45,000</td></tr><tr><td>Our costs and profit</td><td>&minus; $90,000</td></tr><tr><td>Your cash offer</td><td>$165,000</td></tr></tbody></table>
<p class="fine">Made-up numbers for illustration. Yours come from your house and recent sales nearby.</p></div></div></section>
<section class="band soft"><div class="wrap two"><div><h2>What we put in writing</h2><p class="lede">Ryan calls you, usually within one business day. We visit for 30 to 45 minutes, then you get your offer.</p></div>${PROMISE}</div></section>`,

  '615buys': f => `<section class="band first teal photo"><div class="wrap two"><div>
<h1>We buy houses in the <span class="nb"><em>615</em> area code</span></h1>
<p class="lede">Any condition, as-is. No repairs, no commissions and no closing costs. You pick the closing date.</p>
<p class="towns">Nashville, Murfreesboro, Franklin, Hendersonville, Gallatin, Lebanon, Smyrna and everywhere in between.</p>
<div style="display:grid;gap:12px;max-width:400px"><a class="btn" href="tel:${f.tel}">Call ${f.phone}</a>
<a class="btn" style="background:transparent;color:#fff;border-color:#fff" href="sms:${f.tel}?&body=${encodeURIComponent('I saw your sign (615buys.com). The house is at: ')}">Text us the address</a></div></div>
<form id="lead" novalidate><h2>Or have us call you</h2>
<label>Property address<input name="address" autocomplete="street-address" placeholder="Street and city" aria-describedby="e1"></label><p class="err" id="e1" role="alert"></p>
<label>Phone<input name="phone" type="tel" autocomplete="tel" placeholder="(615) 000-0000" aria-describedby="e2"></label><p class="err" id="e2" role="alert"></p>
${consent}<button class="btn" type="submit">Call me about my house</button>${trap}${fine}</form></div></section>
<section class="band"><div class="wrap two"><div><h2>Bring us the hard ones</h2><p class="lede">You don't need to clean, fix or explain anything.</p></div>
<ul class="plain"><li><b>It needs a lot of work</b>Roof, foundation, HVAC, water damage or mold.</li><li><b>You inherited it</b>We can sign now and close when the court allows.</li><li><b>There are tenants in it</b>We buy with them in place.</li><li><b>You're behind on payments, taxes or liens</b>These are typically paid from the sale at closing.</li></ul></div></section>
<section class="band soft"><div class="wrap two"><div><h2>How we treat you</h2><p class="lede">You get a written offer with the math shown. It's usually below full market value, and you're free to get other offers.</p></div>${PROMISE}</div></section>`,
};

const script = f => `<script>
(()=>{const f=document.getElementById('lead'),$=n=>f.elements[n],e1=document.getElementById('e1'),e2=document.getElementById('e2'),btn=f.querySelector('[type=submit]'),label=btn.textContent;
const s1=f.querySelector('[data-step="1"]'),s2=f.querySelector('[data-step="2"]');
const flag=(i,e,m)=>{e.textContent=m;i.setAttribute('aria-invalid',!!m);if(m)i.focus();return !m;};
const okAddr=()=>flag($('address'),e1,$('address').value.trim().length<5?'Enter the street and city.':'');
const okPhone=()=>{const n=$('phone').value.replace(/\\D/g,'').replace(/^1/,'').length;return flag($('phone'),e2,n!==10?'Enter a 10-digit phone number.':'');};
f.addEventListener('input',e=>{if(e.target===$('address'))e1.textContent='';if(e.target===$('phone'))e2.textContent='';e.target.removeAttribute('aria-invalid');});
const show=n=>{s1.hidden=n!==1;s2.hidden=n!==2;};
const next=()=>{if(!okAddr())return;document.getElementById('where').textContent=$('address').value.trim();show(2);$('name').focus();};
if(s2){document.getElementById('next').onclick=next;document.getElementById('back').onclick=()=>{show(1);$('address').focus();};
$('address').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();next();}});}
f.addEventListener('submit',async e=>{e.preventDefault();if(!okAddr()||!okPhone())return;
const u=new URLSearchParams(location.search),c=(u.get('c')||u.get('utm_campaign')||'').slice(0,80);
const d={funnel:'${f.domain}',address:$('address').value.trim(),phone:$('phone').value.trim(),name:$('name')?$('name').value.trim():'',sms_consent:$('sms_consent').checked,notes:c?'Campaign: '+c:''};
if($('website').value)return;
btn.disabled=true;btn.textContent='Sending…';
try{const r=await fetch('${API}',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(d)});if(!r.ok)throw 0;if(window.gtag)gtag('event','generate_lead',{form:'${f.domain}'});
f.innerHTML='<div class="done" role="status" tabindex="-1"><h2>Got it. Thank you.</h2><p>Ryan will call you, usually within one business day.</p><p>Want to talk now? Call <a href="tel:${f.tel}"><b>${f.phone}</b></a>.</p></div>';f.firstChild.focus();}
catch(_){e2.innerHTML='That didn\\'t go through. Try again, or call <a href="tel:${f.tel}">${f.phone}</a>.';btn.disabled=false;btn.textContent=label;}});})();
</script>`;

const page = (key, f) => `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, follow">
<title>${f.title} | Four Neighbors Home Buyers</title><meta name="description" content="${f.desc}">
<link rel="icon" type="image/png" sizes="32x32" href="/img/favicon-32.png"><link rel="apple-touch-icon" href="/img/apple-touch-icon.png">
<meta property="og:title" content="${f.title}"><meta property="og:description" content="${f.desc}"><meta property="og:image" content="https://${f.domain}/img/og.jpg">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link href="https://fonts.googleapis.com/css2?family=Public+Sans:wght@400;600;700;800&display=swap" rel="stylesheet">
<style>${CSS}</style>
${ga(f)}</head><body>
<header><div class="wrap"><img src="/img/logo-teal-sm.png" alt="Four Neighbors Home Buyers" width="480" height="284"><a class="tphone" href="tel:${f.tel}"><small>Call or text</small>${f.phone}</a></div></header>
<main>${BODY[key](f)}
<section class="band"><div class="wrap"><h2>You're dealing with the owners</h2><p class="lede" style="max-width:40em">Four Neighbors is owned and run by Jacob Myatt and Ryan Craig. We live in Middle Tennessee, and we put our own names on this business. <a href="${MAIN}/">See our full website</a>.</p></div></section></main>
<footer><div class="wrap"><p><b style="color:#fff">Four Neighbors Home Buyers</b> · <a href="tel:${f.tel}">${f.phone}</a> · <a href="mailto:info@4neighborshomebuyers.com">info@4neighborshomebuyers.com</a> · <a href="${MAIN}/privacy/">Privacy policy</a></p>
<p>We are real estate investors. One of our owners, Ryan Craig, is a licensed Tennessee real estate agent. When Four Neighbors Home Buyers makes you an offer, we are buying for our own account as investors, not acting as your agent, and we do not represent you. We may buy a property ourselves or assign our purchase contract to another buyer, and we disclose this in writing before you sign. A cash offer is usually below full market value; you are always free to list with an agent or get other offers.</p>
<p>By sharing your number you agree that Four Neighbors Home Buyers may call you about your property. We text you only if you ask us to. Message and data rates may apply. Reply STOP to opt out.</p><p style="margin:0">© ${new Date().getFullYear()} Four Neighbors Home Buyers</p></div></footer>
<div class="callbar"><a class="btn" href="tel:${f.tel}">Call</a><a class="btn alt" href="sms:${f.tel}">Text</a></div>
${script(f)}</body></html>
`;

for (const [key, f] of Object.entries(FUNNELS)) {
  const out = path.join(__dirname, 'funnels', key);
  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(path.join(out, 'img'), { recursive: true });
  fs.writeFileSync(path.join(out, 'index.html'), page(key, f));
  fs.writeFileSync(path.join(out, 'robots.txt'), 'User-agent: *\nAllow: /\n');
  for (const i of ['logo-teal-sm.png', 'favicon-32.png', 'apple-touch-icon.png', 'og.jpg']) fs.copyFileSync(path.join(__dirname, 'site/img', i), path.join(out, 'img', i));
  console.log(`funnels/${key} -> ${f.domain}`);
}
