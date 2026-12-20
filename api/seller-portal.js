// Seller portal: every seller gets a private page (/my-sale/<token>) with
//   - their written offer, with every number shown (value after repairs, repairs, costs, our fee)
//   - our no-lowering-the-price promise
//   - a live tracker of where their sale stands (from the lead and its transaction in Boaz)
// In Boaz, the lead page gets an "Offer & seller page" card to enter the numbers and send the link.
import express from 'express';
import crypto from 'node:crypto';
import { q } from './db.js';
import { API, SITE, BRAND, CONTACT_NAME, CONTACT_PHONE, sendSms, smsReady } from './notify.js';
import { KINDS, fmtDate } from './tc-flows.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const usd = n => '$' + Math.round(+n || 0).toLocaleString('en-US');
const num = v => { const n = Number(String(v ?? '').replace(/[^0-9.]/g, '')); return Number.isFinite(n) ? Math.round(n) : 0; };
const TEL = String(CONTACT_PHONE).replace(/\D/g, '');
export const portalUrl = tok => `${API}/my-sale/${tok}`;

export async function migrateSellerPortal() {
  await q(`alter table sellers add column if not exists portal_token text;
    alter table sellers add column if not exists offer jsonb;
    alter table sellers add column if not exists lang text;
    create unique index if not exists sellers_portal_token on sellers (portal_token);`);
}

async function ensureToken(id) {
  const { rows: [s] } = await q('select portal_token from sellers where id = $1', [id]);
  if (!s) return null;
  if (s.portal_token) return s.portal_token;
  const tok = crypto.randomBytes(18).toString('base64url');
  await q('update sellers set portal_token = $2 where id = $1 and portal_token is null', [id, tok]);
  return (await q('select portal_token from sellers where id = $1', [id])).rows[0].portal_token;
}

// The offer formula, shown line by line to the seller.
export function offerLines(o) {
  const lines = [
    ['Value after repairs', o.arv, 'What the house should sell for once it is fixed up, based on recent nearby sales.'],
    ['Repairs', -o.repairs, o.repair_notes || 'What it will cost to fix the house up.'],
    ['Closing and resale costs', -o.sell_costs, 'Title, closing costs and agent fees when the house is sold again after repairs.'],
    ['Holding costs', -o.hold_costs, 'Taxes, insurance, utilities and financing while the work gets done.'],
    ['Our fee', -o.fee, 'What we earn for buying as-is, taking on the risk and doing the work. We show it because you should know it.'],
  ];
  return lines.filter(l => l[1] !== 0 || l[0] === 'Value after repairs' || l[0] === 'Our fee');
}
const calcOffer = o => o.arv - o.repairs - o.sell_costs - o.hold_costs - o.fee;

// ---------- Boaz: card on the lead page ----------
export function offerCard(s, flash) {
  const o = s.offer || {};
  const field = (name, label, help) => `<label>${label}<input name="${name}" inputmode="numeric" value="${o[name] ? esc(o[name]) : ''}" placeholder="$0" data-n>${help ? `<span class="muted" style="font-weight:400;font-size:12px">${help}</span>` : ''}</label>`;
  return `<div class="card" id="offer"><h2 style="margin-top:0">Written offer &amp; seller page</h2>
    <p class="muted" style="margin-top:0">The seller sees these numbers line by line on their private page, plus a live tracker of their sale.</p>
    ${flash ? `<p style="margin:0 0 10px;color:${flash === 'ok' || flash === 'texted' ? '#2e7d32' : '#c62828'}"><b>${flash === 'ok' ? 'Offer saved. The seller page shows it now.' : flash === 'texted' ? 'Link texted to the seller.' : esc(flash)}</b></p>` : ''}
    <form method="post" action="/admin/lead/${s.id}/offer" style="display:grid;gap:10px" id="offerForm">
      <div class="grid">${field('arv', 'Value after repairs')}${field('repairs', 'Repairs')}${field('sell_costs', 'Closing &amp; resale costs', 'About 8–10% of value')}${field('hold_costs', 'Holding costs')}${field('fee', 'Our fee')}</div>
      <label>Repair notes (shown to the seller)<input name="repair_notes" value="${esc(o.repair_notes || '')}" placeholder="Roof $12,000 · HVAC $7,500 · paint and flooring $9,000" maxlength="400"></label>
      <div class="row" style="justify-content:space-between"><div style="font-size:20px">Offer: <b id="offerTotal">${o.offer != null ? usd(o.offer) : '—'}</b></div><button>${o.offer != null ? 'Update offer' : 'Save offer'}</button></div>
    </form>
    <script>(() => { const f = document.getElementById('offerForm'), n = k => Number((f[k].value || '').replace(/[^0-9.]/g, '')) || 0;
      const up = () => { const v = n('arv') - n('repairs') - n('sell_costs') - n('hold_costs') - n('fee'); document.getElementById('offerTotal').textContent = n('arv') ? '$' + Math.round(v).toLocaleString('en-US') : '—'; };
      f.querySelectorAll('[data-n]').forEach(i => i.addEventListener('input', up)); })();</script>
    <hr style="border:0;border-top:1px solid #e6ecec;margin:14px 0">
    <div class="row">${s.portal_token ? `<a class="btn btn2" href="${portalUrl(s.portal_token)}" target="_blank">Open seller page</a>` : `<form method="post" action="/admin/lead/${s.id}/portal" style="margin:0"><button class="btn2">Create seller page</button></form>`}
      ${s.portal_token && s.phone && !s.opted_out && smsReady() ? `<form method="post" action="/admin/lead/${s.id}/portal-text" style="margin:0" onsubmit="return confirm('Text the seller a link to their page?')"><button class="btn2">Text link to seller</button></form>` : ''}
      ${s.portal_token ? `<input readonly value="${portalUrl(s.portal_token)}" onclick="this.select()" style="flex:1;min-width:220px;font-size:13px">` : ''}</div></div>`;
}

export function sellerPortalAdmin() {
  return (r) => {
    r.post('/lead/:id/offer', async (req, res) => {
      const id = +req.params.id || 0, b = req.body;
      const o = { arv: num(b.arv), repairs: num(b.repairs), sell_costs: num(b.sell_costs), hold_costs: num(b.hold_costs), fee: num(b.fee),
        repair_notes: String(b.repair_notes || '').trim().slice(0, 400) };
      if (!o.arv) return res.redirect(`/admin/lead/${id}?offer=${encodeURIComponent('Enter the value after repairs.')}#offer`);
      o.offer = calcOffer(o);
      if (o.offer <= 0) return res.redirect(`/admin/lead/${id}?offer=${encodeURIComponent('Those numbers make the offer $0 or less. Check them.')}#offer`);
      const { rows: [old] } = await q('select offer, status from sellers where id = $1', [id]);
      if (!old) return res.sendStatus(404);
      o.made_at = new Date().toISOString(); o.made_by = req.user.name;
      if (old.offer?.offer && old.offer.offer !== o.offer) o.previous = old.offer.offer;
      await q(`update sellers set offer = $2, status = case when status in ('new','replied','contacted','walkthrough set','nurture') then 'offer made' else status end, last_contacted_at = now() where id = $1`, [id, o]);
      await ensureToken(id);
      await q('insert into activities (seller_id, user_name, kind, body) values ($1,$2,$3,$4)', [id, req.user.name, 'Written offer', `${usd(o.offer)} (value ${usd(o.arv)} − repairs ${usd(o.repairs)} − resale costs ${usd(o.sell_costs)} − holding ${usd(o.hold_costs)} − our fee ${usd(o.fee)})${o.previous ? `\nPrevious offer: ${usd(o.previous)}` : ''}`]);
      res.redirect(`/admin/lead/${id}?offer=ok#offer`);
    });
    r.post('/lead/:id/portal', async (req, res) => { await ensureToken(+req.params.id || 0); res.redirect(`/admin/lead/${+req.params.id || 0}#offer`); });
    r.post('/lead/:id/portal-text', async (req, res) => {
      const id = +req.params.id || 0;
      const { rows: [s] } = await q('select * from sellers where id = $1', [id]);
      if (!s) return res.sendStatus(404);
      const back = m => res.redirect(`/admin/lead/${id}?offer=${encodeURIComponent(m)}#offer`);
      if (s.opted_out) return back('This seller opted out of texts.');
      const tok = await ensureToken(id), first = String(s.name || '').split(' ')[0];
      const r2 = await sendSms(s.phone, `Hi${first ? ' ' + first : ''}, this is ${req.user.name.split(' ')[0]} with ${BRAND}. Here's your private page with ${s.offer ? 'your written offer and ' : ''}a live tracker for your sale: ${portalUrl(tok)} Reply STOP to opt out.`, id, req.user.name);
      if (!r2.ok) return back(`Text not sent: ${r2.error || r2.skipped}`);
      await q('update sellers set last_text_at = now(), last_contacted_at = now() where id = $1', [id]);
      back('texted');
    });
  };
}

// ---------- Public seller page ----------
function steps(s, deal, visit) {
  const st = s.status, stage = deal?.stage;
  const after = (...list) => list.includes(st);
  const contacted = !!s.last_contacted_at || !after('new', 'replied');
  const visited = (visit && new Date(visit.ends_at) < new Date()) || !!s.offer || after('offer made', 'under contract', 'closed');
  const contract = !!deal || after('under contract', 'closed');
  const titleWork = deal && ['marketing', 'buyer secured', 'clear to close', 'closed'].includes(stage);
  const ctc = deal && ['clear to close', 'closed'].includes(stage);
  const closed = stage === 'closed' || st === 'closed';
  return [
    ['We got your request', true, `Came in ${new Date(s.created_at).toLocaleDateString('en-US', { timeZone: 'America/Chicago', month: 'short', day: 'numeric' })}`],
    [`You talked with ${CONTACT_NAME}`, contacted, contacted ? '' : `${CONTACT_NAME} will call you soon.`],
    ['Home visit', visited, visit ? `${new Date(visit.starts_at).toLocaleString('en-US', { timeZone: 'America/Chicago', weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}` : 'We set this up together on the phone.'],
    ['Your written offer', !!s.offer, s.offer ? `${usd(s.offer.offer)}, every number shown below` : 'Every number will be shown here.'],
    ['Signed contract', contract, deal?.contract_date ? `Signed ${fmtDate(deal.contract_date)}` : ''],
    ['Title company at work', !!titleWork, deal?.title_company ? `${deal.title_company} is checking the title and preparing closing papers.` : 'A licensed title company handles the paperwork and the money.'],
    ['Clear to close', !!ctc, ''],
    ['Closed and paid', !!closed, deal?.closing_date ? `${closed ? 'Closed' : 'Closing'} ${fmtDate(deal.closing_date)}${deal.closing_time && !closed ? ` at ${deal.closing_time}` : ''}` : 'You pick the closing date.'],
  ];
}

export function sellerPortal() {
  const r = express.Router();
  r.use((req, res, next) => { res.set('Cache-Control', 'no-store').set('X-Robots-Tag', 'noindex'); next(); });
  r.get('/:tok', async (req, res) => {
    const tok = String(req.params.tok || '');
    const { rows: [s] } = tok.length >= 20 ? await q('select * from sellers where portal_token = $1', [tok]) : { rows: [] };
    if (!s) return res.status(404).send(shell('Not found', `<div class="card"><h1>This link is not active</h1><p>Call or text ${esc(CONTACT_NAME)} at <a href="tel:${TEL}">${esc(CONTACT_PHONE)}</a> for a new one.</p></div>`));
    const [{ rows: [deal] }, { rows: [visit] }] = await Promise.all([
      q(`select * from tc_deals where seller_id = $1 and stage <> 'canceled' order by created_at desc limit 1`, [s.id]).catch(() => ({ rows: [] })),
      q(`select * from appointments where seller_id = $1 and status = 'booked' order by starts_at desc limit 1`, [s.id]).catch(() => ({ rows: [] }))]);
    const first = String(s.name || '').split(' ')[0];
    const list = steps(s, deal, visit), cur = list.findIndex(x => !x[1]);
    const o = s.offer;
    const offerHtml = o ? `<section class="card"><h2>Your written offer</h2>
      <p class="muted">Here is exactly how we got to your number. Ask us about any line.</p>
      <table class="math">${offerLines(o).map(([label, v, help], i) => `<tr><td><b>${label}</b><span>${esc(help)}</span></td><td class="${v < 0 ? 'neg' : ''}">${i ? '− ' : ''}${usd(Math.abs(v))}</td></tr>`).join('')}
      <tr class="tot"><td><b>Your cash offer</b><span>No commissions, no closing costs, no repairs. Paid at closing by the title company.</span></td><td>${usd(o.offer)}</td></tr></table>
      <p class="muted" style="font-size:14px;margin:10px 0 0">Offer from ${esc(o.made_by || CONTACT_NAME)}, ${new Date(o.made_at).toLocaleDateString('en-US', { timeZone: 'America/Chicago', month: 'long', day: 'numeric', year: 'numeric' })}. This page explains the offer; the signed purchase contract is what makes it final.</p>
      <p style="margin:12px 0 0"><a href="${SITE}/#cash-vs-list">Compare it with listing the house →</a> If listing would clearly put more in your pocket, we'll tell you.</p></section>` : '';
    const assignment = deal && deal.kind === 'assignment' ? `<section class="card"><h2>About your contract</h2><p>Your contract lets us assign it to another buyer, often a local investor who will fix the house up. <b>Your price and closing terms do not change</b> if we do. Tennessee law requires us to tell you in writing at least 3 business days before an assignment takes effect${deal.assign_date ? `; the planned date is <b>${fmtDate(deal.assign_date)}</b>` : ''}.</p></section>`
      : deal && deal.kind === 'novation' ? `<section class="card"><h2>About your contract</h2><p>Yours is a novation agreement: we fix up and market the house, and it sells to a retail buyer. We'll keep you posted on every showing and offer here.</p></section>` : '';
    res.send(shell(`Your sale · ${s.address}`, `
      <p class="muted" style="margin:0">Your private page${first ? ` · Hi ${esc(first)}` : ''}</p>
      <h1>${esc(s.address)}</h1>
      ${['dead'].includes(s.status) ? `<div class="card"><p style="margin:0">This file is closed on our end. If anything changes, call or text ${esc(CONTACT_NAME)} at <a href="tel:${TEL}">${esc(CONTACT_PHONE)}</a>. We're glad to help any time.</p></div>` : ''}
      <section class="card"><h2>Where things stand</h2><ol class="track">${list.map(([label, done, note], i) => `<li class="${done ? 'done' : i === cur ? 'now' : ''}"><b>${label}</b>${note ? `<span>${esc(note)}</span>` : ''}</li>`).join('')}</ol></section>
      ${offerHtml}
      <section class="card promise"><h2>Our promise: the price won't drop</h2><p>Once you have our written offer, we won't come back later with a lower number. The only exception is something neither of us could have known at the walkthrough, such as structural damage hidden under the floor or a lien you didn't know about. If that ever happens, we show you the proof first, and you can walk away with no cost or penalty.</p></section>
      ${assignment}
      <section class="card"><h2>Leave what you don't want</h2><p>Take what matters to you. Anything you leave behind, our own crew hauls away after closing, at no cost to you.</p></section>
      <section class="card contact"><h2>Questions? Talk to a neighbor.</h2><p>${esc(CONTACT_NAME)} answers his own phone.</p><div class="row"><a class="btn" href="tel:${TEL}">Call ${esc(CONTACT_PHONE)}</a><a class="btn ghost" href="sms:${TEL}">Text us</a></div></section>`));
  });
  return r;
}

const shell = (title, body) => `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>${esc(title)} · ${BRAND}</title>
<link rel="icon" href="${SITE}/img/favicon-64.png">
<style>:root{color-scheme:light}*{box-sizing:border-box}body{margin:0;font:17px/1.55 system-ui,-apple-system,sans-serif;color:#1c2629;background:#fbf3e6}
header{background:#fff;border-bottom:3px solid #f2b705;padding:10px 16px;text-align:center}header img{height:64px;width:auto}
main{max-width:720px;margin:0 auto;padding:22px 16px 70px}h1{font-size:clamp(24px,5vw,32px);margin:.15em 0 .5em;line-height:1.2}h2{font-size:20px;margin:0 0 8px}
.card{background:#fff;border:1px solid #ecdfca;border-radius:16px;padding:18px 20px;margin:0 0 16px}.card p{margin:0 0 8px}.muted{color:#4d5b5e}a{color:#0f6b6b}
.track{list-style:none;margin:6px 0 0;padding:0;position:relative}.track li{position:relative;padding:0 0 16px 36px}.track li:last-child{padding-bottom:0}
.track li::before{content:"";position:absolute;left:0;top:2px;width:22px;height:22px;border-radius:50%;border:2px solid #cfd8d8;background:#fff}
.track li::after{content:"";position:absolute;left:11px;top:26px;bottom:2px;width:2px;background:#e6ecec}.track li:last-child::after{display:none}
.track li.done::before{background:#0f6b6b;border-color:#0f6b6b;content:"✓";color:#fff;font-size:13px;font-weight:800;text-align:center;line-height:18px}.track li.done::after{background:#0f6b6b}
.track li.now::before{border-color:#f2b705;box-shadow:0 0 0 4px #f2b70533}.track li.now b{color:#0f6b6b}.track b{display:block}.track span{display:block;color:#4d5b5e;font-size:15px}
.math{width:100%;border-collapse:collapse}.math td{padding:10px 0;border-bottom:1px solid #f0e6d4;vertical-align:top}.math td:last-child{text-align:right;font-weight:700;white-space:nowrap;padding-left:14px}.math span{display:block;color:#4d5b5e;font-size:14px;font-weight:400}
.math .neg{color:#8f241e}.math .tot td{border-bottom:0;border-top:2px solid #1c2629;padding-top:12px;font-size:20px}.math .tot td:last-child{color:#0f6b6b;font-size:26px}
.promise{border-left:6px solid #f2b705}.row{display:flex;gap:10px;flex-wrap:wrap}
.btn{display:inline-flex;align-items:center;justify-content:center;min-height:48px;padding:0 20px;border-radius:10px;font-weight:700;text-decoration:none;background:#f2b705;color:#1c2629}.btn.ghost{background:#fff;border:2px solid #ecdfca}
</style></head><body><header><a href="${SITE}"><img src="${SITE}/img/logo-teal-sm.png" alt="${BRAND}"></a></header><main>${body}</main></body></html>`;
