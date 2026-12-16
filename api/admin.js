import express from 'express';
import crypto from 'node:crypto';
import { q } from './db.js';
import { API, BRAND } from './notify.js';

export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $ = n => (n || n === 0) && !isNaN(+n) ? '$' + Math.round(+n).toLocaleString('en-US') : (n || '');
const dt = d => d ? new Date(d).toLocaleString('en-US', { timeZone: 'America/Chicago', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
const STATUSES = ['new', 'replied', 'contacted', 'walkthrough set', 'offer made', 'under contract', 'closed', 'dead'];
const STRATS = ['Fix and flip', 'Buy and hold', 'BRRRR', 'New construction / lots', 'Wholesale'];
const CAPS = { 'Under $150K': 150000, '$150K–$250K': 250000, '$250K–$400K': 400000, '$400K+': Infinity };

function auth(req, res, next) {
  const pw = process.env.ADMIN_PASSWORD;
  if (!pw) return res.status(503).send('Admin is off until ADMIN_PASSWORD is set on Render.');
  const [type, val] = (req.get('authorization') || '').split(' ');
  if (type === 'Basic' && val) {
    const [, pass] = Buffer.from(val, 'base64').toString().split(/:(.*)/s);
    const a = Buffer.from(pass || ''), b = Buffer.from(pw);
    if (a.length === b.length && crypto.timingSafeEqual(a, b)) return next();
  }
  res.set('WWW-Authenticate', `Basic realm="${BRAND} admin"`).status(401).send('Sign in required.');
}

function shell(title, body) {
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>${esc(title)} · Admin</title>
<style>:root{color-scheme:light}*{box-sizing:border-box}body{margin:0;font:15px/1.5 system-ui,sans-serif;color:#1c2629;background:#f3f6f6}header{background:#0f6b6b;color:#fff;padding:12px 16px;display:flex;gap:16px;align-items:center;flex-wrap:wrap}header a{color:#fff;text-decoration:none;font-weight:700}main{max-width:1200px;margin:0 auto;padding:20px 16px 60px}h1{font-size:24px;margin:.2em 0 .6em}h2{font-size:18px;margin:1.6em 0 .5em}.card{background:#fff;border:1px solid #dfe6e6;border-radius:12px;padding:16px;margin-bottom:16px}.scroll{overflow-x:auto}table{border-collapse:collapse;width:100%;background:#fff}th,td{text-align:left;padding:8px 10px;border-bottom:1px solid #e6ecec;vertical-align:top}th{font-size:13px;color:#4d5b5e}a{color:#0f6b6b}.pill{display:inline-block;padding:2px 9px;border-radius:999px;font-size:12px;font-weight:700;background:#e6ecec}.on{background:#d5efe9;color:#0b5151}.off{background:#fbe3dc;color:#8f241e}input,select,textarea{font:15px system-ui,sans-serif;padding:8px 10px;border:1px solid #cfd8d8;border-radius:8px;width:100%;min-height:40px}textarea{min-height:90px}label{display:grid;gap:4px;font-weight:600;font-size:13px}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:12px}button,.btn{background:#0f6b6b;color:#fff;border:0;border-radius:8px;padding:10px 16px;font-weight:700;cursor:pointer;text-decoration:none;display:inline-block;font-size:15px}.btn2{background:#fff;color:#0f6b6b;border:1px solid #0f6b6b}.gal{display:grid;grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:8px}.gal img{width:100%;aspect-ratio:4/3;object-fit:cover;border-radius:8px}.muted{color:#4d5b5e}.row{display:flex;gap:10px;flex-wrap:wrap;align-items:center}</style>
</head><body><header><a href="/admin">${BRAND} admin</a><a href="/admin">Leads</a><a href="/admin/buyers">Buyers</a><a href="/admin/deals">Deals</a></header><main>${body}</main></body></html>`;
}

export function adminRouter(d) {
  const r = express.Router();
  r.use(auth);
  r.use(express.urlencoded({ extended: false, limit: '200kb' }));

  r.get('/', async (req, res) => {
    const { rows } = await q(`select s.*, (select count(*)::int from seller_photos p where p.seller_id = s.id) photos from sellers s order by created_at desc limit 200`);
    const chip = (name, ok, hint) => `<span class="pill ${ok ? 'on' : 'off'}" title="${esc(hint)}">${name}: ${ok ? 'on' : 'not set up'}</span>`;
    res.send(shell('Leads', `<div class="row" style="margin-bottom:12px">${chip('AI', d.aiReady(), 'ANTHROPIC_API_KEY')} ${chip('Texting', d.smsReady(), 'TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM')} ${chip('Email alerts', d.emailReady(), 'SMTP_HOST, SMTP_USER, SMTP_PASS, ALERT_EMAIL')}</div>
    <h1>Seller leads <a class="btn btn2" href="/admin/export/sellers.csv" style="font-size:13px;padding:6px 10px">Export CSV</a></h1>
    <div class="scroll"><table><tr><th>When</th><th>Address</th><th>Phone</th><th>Source</th><th>AI repairs</th><th>Status</th><th>Texts</th></tr>
    ${rows.map(s => `<tr><td>${dt(s.created_at)}</td><td><a href="/admin/seller/${s.id}">${esc(s.address)}</a>${s.name ? `<br><span class="muted">${esc(s.name)}</span>` : ''}</td><td>${esc(s.phone)}</td><td>${esc(s.source)}${s.photos ? ` · ${s.photos} photos` : ''}</td><td>${s.estimate ? `${$(s.estimate.total_low)} – ${$(s.estimate.total_high)}` : ''}</td><td><span class="pill">${esc(s.status)}</span>${s.opted_out ? ' <span class="pill off">opted out</span>' : ''}</td><td>${s.replied_at ? 'replied' : `${s.followups_sent} follow-ups`}</td></tr>`).join('') || '<tr><td colspan="7" class="muted">No leads yet.</td></tr>'}
    </table></div>`));
  });

  r.get('/seller/:id', async (req, res) => {
    const { rows: [s] } = await q('select * from sellers where id = $1', [+req.params.id || 0]);
    if (!s) return res.sendStatus(404);
    const { rows: photos } = await q('select id from seller_photos where seller_id = $1 order by id', [s.id]);
    const { rows: msgs } = await q('select * from messages where seller_id = $1 order by created_at', [s.id]);
    const e = s.estimate;
    res.send(shell(s.address, `<h1>${esc(s.address)}</h1>
    <div class="card"><div class="grid"><div><b>Phone</b><br><a href="tel:${esc(s.phone)}">${esc(s.phone)}</a></div><div><b>Name</b><br>${esc(s.name) || '—'}</div><div><b>Email</b><br>${esc(s.email) || '—'}</div><div><b>Received</b><br>${dt(s.created_at)} via ${esc(s.source)}</div><div><b>Texting</b><br>${s.opted_out ? 'Opted out' : s.sms_consent ? 'Consented' : 'No consent'}</div></div>${s.notes ? `<p><b>Notes:</b> ${esc(s.notes)}</p>` : ''}
    <form method="post" action="/admin/seller/${s.id}/status" class="row" style="margin-top:10px"><label style="max-width:240px">Status (anything but "new" stops automatic follow-ups)<select name="status">${STATUSES.map(x => `<option ${x === s.status ? 'selected' : ''}>${x}</option>`).join('')}</select></label><button>Save</button></form></div>
    ${photos.length ? `<h2>Photos</h2><div class="gal">${photos.map(p => `<a href="/admin/photo/${p.id}" target="_blank"><img src="/admin/photo/${p.id}" alt="Seller photo"></a>`).join('')}</div>` : ''}
    ${e ? `<h2>AI repair estimate: ${$(e.total_low)} – ${$(e.total_high)} <span class="pill">${esc(e.overall_condition)}</span> <span class="pill">${esc(e.confidence)} confidence</span></h2>
      <p>${esc(e.summary)}</p><div class="scroll"><table><tr><th>Area</th><th>Seen</th><th>Work</th><th>Range</th></tr>${e.items.map(i => `<tr><td>${esc(i.area)}</td><td>${esc(i.finding)}</td><td>${esc(i.work)}</td><td>${$(i.low)} – ${$(i.high)}</td></tr>`).join('')}</table></div>
      ${e.not_visible?.length ? `<p><b>Not visible in photos:</b> ${e.not_visible.map(esc).join('; ')}</p>` : ''}` : ''}
    <h2>Texts</h2>${msgs.length ? `<table>${msgs.map(m => `<tr><td style="width:150px">${dt(m.created_at)}</td><td style="width:60px">${m.direction === 'in' ? '<b>Seller</b>' : 'Auto'}</td><td>${esc(m.body)}</td></tr>`).join('')}</table>` : '<p class="muted">No texts yet.</p>'}`));
  });

  r.post('/seller/:id/status', async (req, res) => {
    if (STATUSES.includes(req.body.status)) await q('update sellers set status = $1 where id = $2', [req.body.status, +req.params.id || 0]);
    res.redirect(`/admin/seller/${+req.params.id}`);
  });
  r.get('/photo/:id', async (req, res) => {
    const { rows: [p] } = await q('select mime, data from seller_photos where id = $1', [+req.params.id || 0]);
    p ? res.set('Content-Type', p.mime).send(p.data) : res.sendStatus(404);
  });

  r.get('/buyers', async (req, res) => {
    const { rows } = await q('select * from buyers order by created_at desc');
    res.send(shell('Buyers', `<h1>Buyers list (${rows.length}) <a class="btn btn2" href="/admin/export/buyers.csv" style="font-size:13px;padding:6px 10px">Export CSV</a></h1><div class="scroll"><table><tr><th>Joined</th><th>Name</th><th>Email</th><th>Phone</th><th>Strategy</th><th>Max</th><th>Areas</th><th>Texts</th></tr>
    ${rows.map(b => `<tr><td>${dt(b.created_at)}</td><td>${esc(b.name)}${b.company ? `<br><span class="muted">${esc(b.company)}</span>` : ''}</td><td>${esc(b.email)}</td><td>${esc(b.phone)}</td><td>${esc(b.strategy)}</td><td>${esc(b.max_price)}</td><td>${esc(b.areas) || 'Any'}</td><td>${b.opted_out ? 'opted out' : b.sms_consent ? 'yes' : 'no'}</td></tr>`).join('') || '<tr><td colspan="8" class="muted">No buyers yet.</td></tr>'}</table></div>`));
  });

  // ---- deals ----
  r.get('/deals', async (req, res) => {
    const { rows } = await q('select * from deals order by created_at desc');
    res.send(shell('Deals', `<h1>Deals <a class="btn" href="/admin/deals/new" style="font-size:14px">+ New deal</a></h1><div class="scroll"><table><tr><th>Created</th><th>Deal</th><th>Price</th><th>Status</th><th>Sent</th></tr>
    ${rows.map(x => `<tr><td>${dt(x.created_at)}</td><td><a href="/admin/deal/${x.id}">${esc(x.sheet?.headline || x.address)}</a><br><span class="muted">${esc(x.address)}</span></td><td>${$(x.facts.price)}</td><td>${x.published ? '<span class="pill on">published</span>' : '<span class="pill">draft</span>'}</td><td>${x.sent_at ? `${dt(x.sent_at)} to ${x.sent_count}` : ''}</td></tr>`).join('') || '<tr><td colspan="5" class="muted">No deals yet.</td></tr>'}</table></div>`));
  });

  const factFields = [['address', 'Street address (kept private)'], ['city', 'City or area (shown)'], ['beds', 'Beds'], ['baths', 'Baths'], ['sqft', 'Sq ft'], ['year', 'Year built'], ['price', 'Asking price'], ['arv', 'ARV'], ['repairs', 'Repair estimate'], ['rent', 'Rent estimate'], ['access', 'Showing / access info']];
  r.get('/deals/new', (req, res) => {
    res.send(shell('New deal', `<h1>New deal</h1><form class="card" method="post" action="/admin/deals" enctype="multipart/form-data">
    <div class="grid">${factFields.map(([k, l]) => `<label>${l}<input name="${k}" ${k === 'address' ? 'required' : ''}></label>`).join('')}</div>
    <label style="margin-top:12px">Your notes (condition, why it's a deal, anything the AI should know)<textarea name="notes"></textarea></label>
    <label style="margin-top:12px">Photos (up to 8)<input type="file" name="photos" accept="image/*" multiple></label>
    <p class="muted">${d.aiReady() ? 'AI will write the deal sheet from your facts, notes and photos. You can edit everything before publishing.' : 'AI is not set up yet, so you will write the sheet yourself.'}</p>
    <button>Create deal</button></form>`));
  });

  async function generate(dealId) {
    const { rows: [x] } = await q('select * from deals where id = $1', [dealId]);
    const { rows: ph } = await q('select data from deal_photos where deal_id = $1 order by id limit 8', [dealId]);
    const facts = { City: x.city, Beds: x.facts.beds, Baths: x.facts.baths, 'Sq ft': x.facts.sqft, 'Year built': x.facts.year, 'Asking price': $(x.facts.price), ARV: $(x.facts.arv), 'Repair estimate': $(x.facts.repairs), 'Rent estimate': $(x.facts.rent), Notes: x.facts.notes };
    const sheet = await d.writeDealSheet({ images: ph.map(p => p.data), facts });
    await q('update deals set sheet = $1 where id = $2', [sheet, dealId]);
  }

  r.post('/deals', d.upload.array('photos', 8), async (req, res) => {
    const b = req.body || {};
    const facts = {}; for (const [k] of factFields) if (!['address', 'city'].includes(k)) facts[k] = String(b[k] || '').replace(/[$,]/g, '').trim();
    facts.notes = String(b.notes || '').slice(0, 3000);
    const { rows: [x] } = await q('insert into deals (address, city, facts) values ($1,$2,$3) returning id', [String(b.address).slice(0, 200), String(b.city || '').slice(0, 80), facts]);
    for (const f of (req.files || []).filter(f => /^image\//.test(f.mimetype))) {
      try { await q('insert into deal_photos (deal_id, mime, data) values ($1,$2,$3)', [x.id, 'image/jpeg', await d.prepImage(f.buffer)]); } catch { /* skip */ }
    }
    if (d.aiReady()) { try { await generate(x.id); } catch (e) { console.error('deal sheet', e.message); } }
    res.redirect(`/admin/deal/${x.id}`);
  });

  async function matches(x) {
    const { rows } = await q('select * from buyers where not opted_out');
    const price = +x.facts.price || 0, place = `${x.city} ${x.address}`.toLowerCase();
    return rows.filter(b => {
      const cap = CAPS[b.max_price] ?? Infinity;
      if (price && price > cap) return false;
      const areas = (b.areas || '').toLowerCase().split(/[,;/]| and /).map(s => s.trim()).filter(Boolean);
      return !areas.length || areas.some(a => ['any', 'anywhere', 'all', 'middle tn', 'middle tennessee'].includes(a) || place.includes(a) || (x.city && a.includes(x.city.toLowerCase())));
    });
  }

  r.get('/deal/:id', async (req, res) => {
    const { rows: [x] } = await q('select * from deals where id = $1', [+req.params.id || 0]);
    if (!x) return res.sendStatus(404);
    const { rows: photos } = await q('select id from deal_photos where deal_id = $1 order by id', [x.id]);
    const s = x.sheet || {}, m = await matches(x);
    const smsN = m.filter(b => b.sms_consent && b.phone).length;
    res.send(shell('Deal', `<h1>${esc(s.headline || x.address)}</h1>
    <div class="row" style="margin-bottom:12px">${x.published ? `<span class="pill on">Published</span> <a href="${API}/deal/${x.id}" target="_blank">View public page</a>` : '<span class="pill">Draft — not public yet</span>'}</div>
    <form class="card" method="post" action="/admin/deal/${x.id}">
      <label>Headline<input name="headline" value="${esc(s.headline)}"></label>
      <label style="margin-top:10px">Summary<textarea name="summary">${esc(s.summary)}</textarea></label>
      <div class="grid" style="margin-top:10px"><label>Highlights (one per line)<textarea name="highlights">${esc((s.highlights || []).join('\n'))}</textarea></label><label>Repair scope (one per line)<textarea name="repair_scope">${esc((s.repair_scope || []).join('\n'))}</textarea></label></div>
      <label style="margin-top:10px">Good fit for<select name="ideal_for" multiple size="5">${STRATS.map(t => `<option ${(s.ideal_for || []).includes(t) ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
      <label style="margin-top:10px">Text alert (link and STOP line are added automatically)<textarea name="sms_text" maxlength="280">${esc(s.sms_text)}</textarea></label>
      <div class="grid" style="margin-top:10px">${factFields.filter(([k]) => k !== 'address').map(([k, l]) => `<label>${l}<input name="f_${k}" value="${esc(k === 'city' ? x.city : x.facts[k])}"></label>`).join('')}</div>
      <label style="margin-top:10px;display:flex;gap:8px;align-items:center"><input type="checkbox" name="published" style="width:auto;min-height:0" ${x.published ? 'checked' : ''}> Published (shows on the website and its own deal page)</label>
      <div class="row" style="margin-top:12px"><button>Save</button>${d.aiReady() ? `<button formaction="/admin/deal/${x.id}/regenerate" class="btn2">Rewrite with AI</button>` : ''}</div>
    </form>
    <div class="card"><h2 style="margin-top:0">Send to matching buyers</h2><p>${m.length} buyer${m.length === 1 ? '' : 's'} match by area and price (${smsN} by text${d.smsReady() ? '' : ' — texting not set up'}, ${m.length} by email${d.emailReady() ? '' : ' — email not set up'}).${x.sent_at ? ` Last sent ${dt(x.sent_at)} to ${x.sent_count}.` : ''}</p>
      <p class="muted">${m.slice(0, 30).map(b => esc(b.name || b.email)).join(', ')}${m.length > 30 ? '…' : ''}</p>
      ${x.published ? `<form method="post" action="/admin/deal/${x.id}/send" onsubmit="return confirm('Send this deal to ${m.length} buyers now?')"><button>Send deal to ${m.length} buyers</button></form>` : '<p><b>Publish the deal first, then send it.</b></p>'}</div>
    <h2>Preview</h2><div class="card">${d.dealHtml(x, photos).replaceAll('/deal-photo/', '/admin/deal-photo/')}</div>`));
  });

  r.get('/deal-photo/:id', async (req, res) => {
    const { rows: [p] } = await q('select mime, data from deal_photos where id = $1', [+req.params.id || 0]);
    p ? res.set('Content-Type', p.mime).send(p.data) : res.sendStatus(404);
  });

  r.post('/deal/:id', async (req, res) => {
    const id = +req.params.id || 0, b = req.body;
    const { rows: [x] } = await q('select * from deals where id = $1', [id]);
    if (!x) return res.sendStatus(404);
    const lines = v => String(v || '').split('\n').map(s => s.trim()).filter(Boolean);
    const ideal = [].concat(b.ideal_for || []).filter(t => STRATS.includes(t));
    const sheet = { headline: String(b.headline || '').slice(0, 200), summary: String(b.summary || '').slice(0, 2000), highlights: lines(b.highlights), repair_scope: lines(b.repair_scope), ideal_for: ideal, sms_text: String(b.sms_text || '').slice(0, 280) };
    const facts = { ...x.facts }; for (const [k] of factFields) if (!['address', 'city'].includes(k)) facts[k] = String(b[`f_${k}`] || '').replace(/[$,]/g, '').trim();
    await q('update deals set sheet = $1, facts = $2, city = $3, published = $4 where id = $5', [sheet, facts, String(b.f_city || '').slice(0, 80), b.published === 'on', id]);
    res.redirect(`/admin/deal/${id}`);
  });

  r.post('/deal/:id/regenerate', async (req, res) => {
    try { await generate(+req.params.id || 0); } catch (e) { console.error(e.message); }
    res.redirect(`/admin/deal/${+req.params.id}`);
  });

  r.post('/deal/:id/send', async (req, res) => {
    const id = +req.params.id || 0;
    const { rows: [x] } = await q('select * from deals where id = $1 and published', [id]);
    if (!x) return res.redirect(`/admin/deal/${id}`);
    const s = x.sheet || {}, url = `${API}/deal/${id}`, m = await matches(x);
    let n = 0;
    for (const b of m) {
      let sent = false;
      if (b.sms_consent && b.phone) sent = !!(await d.sendSms(b.phone, `${s.sms_text || s.headline} ${url} Reply STOP to opt out.`)).ok || sent;
      if (b.email) sent = !!(await d.sendEmail({ to: b.email, subject: `Off-market deal: ${s.headline || x.city}`, text: `${s.headline}\n\n${s.summary || ''}\n\nPrice: ${$(x.facts.price)}  ARV: ${$(x.facts.arv)}  Repairs: ${$(x.facts.repairs)}\n\nPhotos and details: ${url}\n\nYou're receiving this because you joined the ${BRAND} buyers list. Reply "remove" to unsubscribe.` })).ok || sent;
      if (sent) n++;
    }
    await q('update deals set sent_at = now(), sent_count = $1 where id = $2', [n, id]);
    res.redirect(`/admin/deal/${id}`);
  });

  // ---- CSV exports ----
  const csv = rows => { if (!rows.length) return ''; const k = Object.keys(rows[0]); return [k.join(','), ...rows.map(r => k.map(c => `"${String(r[c] ?? '').replace(/"/g, '""')}"`).join(','))].join('\n'); };
  r.get('/export/buyers.csv', async (req, res) => { const { rows } = await q('select created_at,name,company,email,phone,strategy,max_price,areas,sms_consent,opted_out from buyers order by created_at'); res.type('text/csv').attachment('buyers.csv').send(csv(rows)); });
  r.get('/export/sellers.csv', async (req, res) => { const { rows } = await q("select created_at,source,address,phone,name,email,status,notes,estimate->>'total_low' repair_low,estimate->>'total_high' repair_high,sms_consent,opted_out from sellers order by created_at"); res.type('text/csv').attachment('sellers.csv').send(csv(rows)); });

  return r;
}
