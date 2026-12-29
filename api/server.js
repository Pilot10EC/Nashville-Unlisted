import express from 'express';
import multer from 'multer';
import { q, migrate } from './db.js';
import { aiReady, estimateRepairs, prepImage, writeDealSheet, readContract, money } from './ai.js';
import { migrateTC, tcAdmin, tcPortal, tcTick } from './tc.js';
import { migrateMoses, mosesAdmin } from './moses.js';
import { migrateSellerPortal, sellerPortal, sellerPortalAdmin } from './seller-portal.js';
import { migrateMembers, membersRouter } from './members.js';
import { migrateAuctions, auctionPublic, auctionAdmin, auctionTick, auctionHealth } from './auction.js';
import { alertEmail, alertSms, emailReady, sendEmail, sendSms, smsReady, normalizePhone, twilioSignatureValid, okToTextNow, SITE, API, DEALS, CONTACT_NAME, CONTACT_PHONE, BRAND, INVESTOR_BRAND } from './notify.js';
import { adminRouter, esc, logActivity, digest } from './admin.js';
import { migrateEmail, emailTick, emailAdmin, resendInbound } from './email-in.js';
import { migrateMeta, metaIds, metaReady, metaTick } from './meta.js';
import { callsAdmin, callsReady } from './calls.js';
import { migrateSchedule, openSlots, book, ics, fmtWhen, fmtDay, fmtTime } from './schedule.js';

const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024, files: 8 } });

// ---- CORS for the website ----
const ORIGINS = (process.env.ALLOWED_ORIGINS || 'https://4neighborshomebuyers.com,https://www.4neighborshomebuyers.com,https://nashvilleunlisted.com,https://www.nashvilleunlisted.com,https://nashville-unlisted.onrender.com,https://deals.nashvilleunlisted.com,https://nashville-unlisted-deals.onrender.com,https://615offer.com,https://www.615offer.com,https://615buys.com,https://www.615buys.com,https://funnel-615offer.onrender.com,https://funnel-615buys.onrender.com').split(',').map(s => s.trim());
app.use('/api', (req, res, next) => {
  const o = req.get('origin');
  if (o && (ORIGINS.includes(o) || /^http:\/\/localhost(:\d+)?$/.test(o))) {
    res.set('Access-Control-Allow-Origin', o);
    res.set('Vary', 'Origin');
    res.set('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
    res.set('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  }
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

// ---- simple per-IP rate limit ----
const hits = new Map();
function limit(key, max, windowMs) {
  return (req, res, next) => {
    const k = key + ':' + req.ip, now = Date.now();
    const arr = (hits.get(k) || []).filter(t => now - t < windowMs);
    if (arr.length >= max) return res.status(429).json({ error: `Too many requests. Please call or text ${CONTACT_NAME} at ${CONTACT_PHONE}.` });
    arr.push(now); hits.set(k, arr); next();
  };
}
setInterval(() => { const now = Date.now(); for (const [k, v] of hits) if (!v.some(t => now - t < 3600e3)) hits.delete(k); }, 600e3).unref();

const clean = (v, n = 500) => (v == null ? '' : String(v)).trim().slice(0, n);
const yes = v => v === true || v === 'true' || v === 'on' || v === '1';

// ---- seller text-back ----
function firstText(s) {
  if (s.lang === 'es') return `${s.name ? `Hola ${s.name.split(' ')[0]}, ` : 'Hola, '}habla ${CONTACT_NAME} de ${BRAND}. Recibimos su información sobre ${s.address}. Le contactaremos pronto, o responda aquí con una buena hora para hablar. Responda STOP para no recibir más mensajes.`;
  const hi = s.name ? `Hi ${s.name.split(' ')[0]}, ` : 'Hi, ';
  return `${hi}this is ${CONTACT_NAME} with ${BRAND}. Got your info for ${s.address}. I'll reach out shortly to set up a quick walkthrough, or reply here with a good time to talk. Reply STOP to opt out.`;
}
const FOLLOWUPS = [
  { afterH: 24, text: s => s.lang === 'es' ? `Hola, ${CONTACT_NAME} de ${BRAND} otra vez sobre ${s.address}. ¿Todavía piensa vender? Con gusto respondo sus preguntas, sin presión. Responda STOP para no recibir más mensajes.` : `Hi, ${CONTACT_NAME} with ${BRAND} again about ${s.address}. Still thinking about selling? Happy to answer any questions, no pressure. Reply STOP to opt out.` },
  { afterH: 72, text: s => s.lang === 'es' ? `Un saludo sobre ${s.address}. Si no es buen momento, dígamelo y dejo de escribirle. Responda STOP para no recibir más mensajes.` : `Quick check-in about ${s.address}. If now isn't the right time, just say so and I'll stop texting. Reply STOP to opt out.` },
  { afterH: 168, text: s => s.lang === 'es' ? `Último mensaje sobre ${s.address}. Si algún día quiere una oferta en efectivo sin compromiso, responda aquí o llame al ${CONTACT_PHONE}. Responda STOP para no recibir más mensajes.` : `Last note from me about ${s.address}. If you ever want a no-obligation cash offer, reply here or call ${CONTACT_NAME} at ${CONTACT_PHONE}. Reply STOP to opt out.` },
];

// Quick read on whether a home-visit request is worth the drive.
function visitFit(qz = {}) {
  const t = String(qz.timeline || ''), o = String(qz.owner || '');
  if (/just curious|not sure/i.test(t) || /not the owner|other/i.test(o)) return 'LOW (curious / not the decision maker)';
  if (/asap|30 days|1.?3 months/i.test(t) && /on the title|heir|family/i.test(o)) return 'HIGH';
  return 'MEDIUM';
}

async function afterSellerSaved(s, extraLines = []) {
  await logActivity({ sellerId: s.id, kind: 'Lead came in', body: [`From the ${s.source}`, ...extraLines].join('\n') });
  const link = API ? `${API}/admin/lead/${s.id}` : '';
  await alertEmail(`New seller lead: ${s.address}`, [
    `Address: ${s.address}`, `Phone: ${s.phone || '-'}`, s.name && `Name: ${s.name}`, s.email && `Email: ${s.email}`,
    `Source: ${s.source}`, s.notes && `Notes: ${s.notes}`, ...extraLines, link && `\nOpen in admin: ${link}`,
  ]).catch(e => console.error(e));
  await alertSms([s.lang === 'es' && 'SPANISH SPEAKER', s.source === 'home visit request' ? 'Home visit request: call to qualify, then schedule in Boaz' : `New seller lead (${s.source})`, s.address, s.name && `Name: ${s.name}`, `Phone: ${s.phone || '-'}`,
    s.source === 'home visit request' && String(s.notes || '').split('\n').slice(0, 7).join('\n'), link].filter(Boolean).join('\n')).catch(e => console.error(e));
  if (s.sms_consent && s.phone) {
    const r = await sendSms(s.phone, firstText(s), s.id);
    if (r.ok) await q('update sellers set last_text_at = now() where id = $1', [s.id]);
  }
}

const FUNNELS = ['615offer.com', '615buys.com', 'partnership page'];
app.post('/api/leads/seller', express.json({ limit: '50kb' }), limit('lead', 10, 3600e3), async (req, res) => {
  try {
    const b = req.body || {};
    const address = clean(b.address, 200), phone = clean(b.phone, 40);
    if (!address || !normalizePhone(phone)) return res.status(400).json({ error: b.lang === 'es' ? 'Escriba la dirección de la propiedad y un número de teléfono válido.' : 'Please enter the property address and a valid phone number.' });
    // The one-page funnels (build-funnels.js) say which domain the lead came from.
    let source = FUNNELS.includes(b.funnel) ? b.funnel : 'website form', notes = clean(b.notes, 2000);
    if (b.qualify && typeof b.qualify === 'object') {
      const v = k => clean(b.qualify[k], 200);
      const fit = visitFit(b.qualify);
      source = 'home visit request';
      notes = [`HOME VISIT REQUEST · Fit: ${fit}`, `Owner: ${v('owner') || '-'}`, `Timeline: ${v('timeline') || '-'}`, `Why selling: ${v('reason') || '-'}`, `Condition: ${v('condition') || '-'}`,
        v('occupancy') && `Occupancy: ${v('occupancy')}`, v('price') && `Hoping to get: ${v('price')}`, `Best time to call: ${v('call_time') || '-'}`, clean(b.notes, 1000) && `Note: ${clean(b.notes, 1000)}`].filter(Boolean).join('\n');
    }
    const lang = b.lang === 'es' ? 'es' : null;
    if (lang) notes = ['SPANISH SPEAKER (came in on the Spanish page)', notes].filter(Boolean).join('\n');
    if (source === 'home visit request' && !clean(b.name, 100)) return res.status(400).json({ error: lang ? 'Por favor escriba su nombre.' : 'Please enter your name.' });
    const { rows: [s] } = await q(
      `insert into sellers (source, address, phone, name, email, notes, sms_consent, next_followup_at, lang, meta_ids) values ($7,$1,$2,$3,$4,$5,$6, now(), $8, $9) returning *`,
      [address, phone, clean(b.name, 100), clean(b.email, 200), notes, yes(b.sms_consent), source, lang, metaIds(b)]);
    res.json({ ok: true, id: s.id, texted: s.sms_consent && smsReady() });
    afterSellerSaved(s).catch(e => console.error(e));
  } catch (e) { console.error(e); res.status(500).json({ error: `Something went wrong. Please call or text ${CONTACT_NAME} at ${CONTACT_PHONE}.` }); }
});

// ---- online home-visit booking ----
app.get('/api/slots', async (req, res) => {
  try { res.set('Cache-Control', 'no-store').json(await openSlots()); }
  catch (e) { console.error(e); res.status(500).json({ error: 'Could not load times.' }); }
});

app.post('/api/book', express.json({ limit: '50kb' }), limit('book', 6, 3600e3), async (req, res) => {
  try {
    const b = req.body || {};
    const name = clean(b.name, 100), address = clean(b.address, 200), phone = clean(b.phone, 40), email = clean(b.email, 200);
    if (!name || !address || !normalizePhone(phone)) return res.status(400).json({ error: 'Please enter your name, the property address and a valid phone number.' });
    if (email && !/^\S+@\S+\.\S+$/.test(email)) return res.status(400).json({ error: 'Please check your email address.' });
    const r = await book({ sellerId: null, start: clean(b.start, 40) });
    if (r.error) return res.status(r.taken ? 409 : 400).json({ error: r.error, taken: !!r.taken });
    const a = r.appointment, when = fmtWhen(a.starts_at), note = clean(b.note, 1500);
    const { rows: [s] } = await q(
      `insert into sellers (source, address, phone, name, email, notes, sms_consent, status, next_followup_at) values ('online booking',$1,$2,$3,$4,$5,$6,'walkthrough set',$7) returning *`,
      [address, phone, name, email, [`Home visit booked online for ${when}.`, note].filter(Boolean).join(' '), yes(b.sms_consent), a.starts_at]);
    await q('update appointments set seller_id = $1 where id = $2', [s.id, a.id]);
    const invite = ics({ id: a.id, start: a.starts_at, end: a.ends_at, summary: `Home visit: ${address}`, location: address,
      description: [`Seller: ${name}`, `Phone: ${phone}`, email && `Email: ${email}`, note && `Note: ${note}`, API && `Lead: ${API}/admin/lead/${s.id}`].filter(Boolean).join('\n') });
    const sellerInvite = ics({ id: a.id, start: a.starts_at, end: a.ends_at, summary: `Home visit with ${BRAND}`, location: address,
      description: `${CONTACT_NAME} with ${BRAND} will meet you at ${address}. Need to change the time? Call or text ${CONTACT_PHONE}.` });
    res.json({ ok: true, when, day: fmtDay(a.starts_at), time: fmtTime(a.starts_at), start: a.starts_at, end: a.ends_at, ics: sellerInvite, texted: s.sms_consent && smsReady() });

    (async () => {
      await logActivity({ sellerId: s.id, kind: 'Home visit booked', body: `Booked online for ${when}${note ? `\nNote: ${note}` : ''}` });
      await alertEmail(`Home visit booked: ${fmtDay(a.starts_at)} ${fmtTime(a.starts_at)} — ${address}`, [
        `A seller booked a home visit on the website.`, ``, `When: ${when}`, `Address: ${address}`, `Name: ${name}`, `Phone: ${phone}`, email && `Email: ${email}`, note && `Note: ${note}`,
        ``, `The attached invite adds it to your calendar.`, API && `Open the lead: ${API}/admin/lead/${s.id}`,
      ], [{ filename: 'home-visit.ics', content: invite, contentType: 'text/calendar; charset=utf-8; method=PUBLISH' }]).catch(e => console.error(e));
      await alertSms([`Home visit booked: ${when}`, address, `Name: ${name}`, `Phone: ${phone}`, API && `${API}/admin/lead/${s.id}`].filter(Boolean).join('\n')).catch(e => console.error(e));
      if (s.sms_consent) {
        const t = await sendSms(phone, `Hi ${name.split(' ')[0]}, this is ${CONTACT_NAME} with ${BRAND}. You're booked for a home visit at ${address} on ${when}. Need to change it? Reply here or call ${CONTACT_PHONE}. Reply STOP to opt out.`, s.id);
        if (t.ok) await q('update sellers set last_text_at = now() where id = $1', [s.id]);
      }
      if (email) await sendEmail({ brand: 'sellers', to: email, subject: `Your home visit with ${BRAND}: ${when}`,
        text: `Hi ${name.split(' ')[0]},\n\nThanks for booking. You're all set:\n\n${when}\n${address}\n\nWe'll sit down with you for about 30 to 45 minutes, look at the house together and talk through your options. Family is welcome to join. There's no cost and no obligation.\n\nNeed to change the time? Call or text ${CONTACT_NAME} at ${CONTACT_PHONE}.\n\n${BRAND}\n${SITE}`,
        attachments: [{ filename: 'home-visit.ics', content: sellerInvite, contentType: 'text/calendar; charset=utf-8; method=PUBLISH' }] });
    })().catch(e => console.error('booking notify', e));
  } catch (e) { console.error(e); res.status(500).json({ error: `Something went wrong. Please call or text ${CONTACT_NAME} at ${CONTACT_PHONE}.` }); }
});

// Day-before reminder text
async function visitReminders() {
  if (!smsReady() || !okToTextNow()) return;
  const { rows } = await q(`select a.id, a.starts_at, s.id sid, s.name, s.phone, s.address from appointments a join sellers s on s.id = a.seller_id
    where a.status = 'booked' and not a.reminder_sent and a.starts_at between now() + interval '2 hours' and now() + interval '26 hours'
      and s.sms_consent and not s.opted_out and s.phone is not null`);
  for (const r of rows) {
    const t = await sendSms(r.phone, `Reminder from ${BRAND}: ${CONTACT_NAME} will see you ${fmtWhen(r.starts_at)} at ${r.address}. Need to change it? Reply here or call ${CONTACT_PHONE}. Reply STOP to opt out.`, r.sid);
    await q('update appointments set reminder_sent = true where id = $1', [r.id]);
    if (!t.ok) console.error('reminder failed', r.id, t.error || t.skipped);
  }
}

app.post('/api/estimate', limit('est', 6, 3600e3), upload.array('photos', 8), async (req, res) => {
  try {
    const b = req.body || {};
    const address = clean(b.address, 200), phone = clean(b.phone, 40);
    if (!address || !normalizePhone(phone)) return res.status(400).json({ error: 'Please enter the property address and a valid phone number.' });
    const files = (req.files || []).filter(f => /^image\//.test(f.mimetype));
    if (!files.length) return res.status(400).json({ error: 'Please add at least one photo of the house.' });
    const images = [];
    for (const f of files) { try { images.push(await prepImage(f.buffer)); } catch { /* skip unreadable */ } }
    if (!images.length) return res.status(400).json({ error: "We couldn't read those photos. Try JPG or PNG files." });
    const facts = { 'Square feet': clean(b.sqft, 10), Bedrooms: clean(b.beds, 5), Bathrooms: clean(b.baths, 5), 'Year built': clean(b.year, 6), 'Homeowner notes': clean(b.notes, 1500) };
    const { rows: [s] } = await q(
      `insert into sellers (source, address, phone, name, email, notes, sms_consent, next_followup_at) values ('photo estimator',$1,$2,$3,$4,$5,$6, now()) returning *`,
      [address, phone, clean(b.name, 100), clean(b.email, 200), [facts['Homeowner notes'], b.sqft && `${b.sqft} sq ft`, b.beds && `${b.beds} bd`, b.baths && `${b.baths} ba`, b.year && `built ${b.year}`].filter(Boolean).join(' · '), yes(b.sms_consent)]);
    for (const img of images) await q('insert into seller_photos (seller_id, mime, data) values ($1,$2,$3)', [s.id, 'image/jpeg', img]);

    let estimate = null;
    if (aiReady()) {
      try {
        estimate = await estimateRepairs({ images, facts });
        await q('update sellers set estimate = $1 where id = $2', [estimate, s.id]);
      } catch (e) { console.error('estimate failed', e.message); }
    }
    res.json({ ok: true, id: s.id, estimate, texted: s.sms_consent && smsReady() });
    afterSellerSaved(s, [
      `Photos: ${images.length}`,
      estimate ? `AI repair estimate: ${money(estimate.total_low)} – ${money(estimate.total_high)} (${estimate.overall_condition}, ${estimate.confidence} confidence)` : 'AI estimate: not available',
    ]).catch(e => console.error(e));
  } catch (e) { console.error(e); res.status(500).json({ error: `Something went wrong. Please call or text ${CONTACT_NAME} at ${CONTACT_PHONE}.` }); }
});

app.post('/api/buyers', express.json({ limit: '50kb' }), limit('buyer', 10, 3600e3), async (req, res) => {
  try {
    const b = req.body || {};
    const email = clean(b.email, 200).toLowerCase();
    if (!/^\S+@\S+\.\S+$/.test(email)) return res.status(400).json({ error: 'Please enter a valid email.' });
    const phone = clean(b.phone, 40);
    const { rows: [r] } = await q(
      `insert into buyers (name, company, email, phone, strategy, max_price, areas, sms_consent)
       values ($1,$2,$3,$4,$5,$6,$7,$8)
       on conflict (lower(email)) do update set name=excluded.name, company=excluded.company, phone=excluded.phone,
         strategy=excluded.strategy, max_price=excluded.max_price, areas=excluded.areas, sms_consent=excluded.sms_consent, opted_out=false
       returning *`,
      [clean(b.name, 100), clean(b.company, 100), email, phone, clean(b.strategy, 60), clean(b.maxPrice, 40), clean(b.areas, 300), yes(b.sms_consent)]);
    res.json({ ok: true });
    alertEmail(`New buyer: ${r.name || r.email}`, [`Name: ${r.name}`, r.company && `Company: ${r.company}`, `Email: ${r.email}`, `Phone: ${r.phone || '-'}`, `Strategy: ${r.strategy}`, `Max price: ${r.max_price}`, `Areas: ${r.areas || 'any'}`]).catch(() => {});
    alertSms([`New investor sign-up (${INVESTOR_BRAND})`, r.name, r.company, `Email: ${r.email}`, `Phone: ${r.phone || '-'}`, r.strategy && `Strategy: ${r.strategy}`, r.max_price && `Max price: ${r.max_price}`, `Areas: ${r.areas || 'any'}`].filter(Boolean).join('\n'), process.env.BUYER_ALERT_SMS).catch(e => console.error(e));
    if (r.sms_consent && r.phone) sendSms(r.phone, `You're on the ${INVESTOR_BRAND} buyers list. We'll text off-market deals that fit ${r.areas || 'Middle Tennessee'}${r.max_price ? ` up to ${r.max_price}` : ''}. Reply STOP to opt out.`).catch(() => {});
  } catch (e) { console.error(e); res.status(500).json({ error: 'Something went wrong. Please try again.' }); }
});

// ---- public deals ----
const dealCard = d => ({ id: d.id, city: d.city, headline: d.sheet?.headline || d.address, price: d.facts.price, arv: d.facts.arv, repairs: d.facts.repairs, beds: d.facts.beds, baths: d.facts.baths, sqft: d.facts.sqft, photos: d.photo_count, member: !!d.member_id, url: `${API}/deal/${d.id}` });
app.get('/api/deals', async (req, res) => {
  const { rows } = await q(`select d.*, (select count(*)::int from deal_photos p where p.deal_id = d.id) photo_count from deals d where published order by created_at desc limit 12`);
  res.set('Cache-Control', 'public, max-age=120').json(rows.map(dealCard));
});
app.get('/deal-photo/:id', async (req, res) => {
  const { rows: [p] } = await q(`select p.mime, p.data from deal_photos p join deals d on d.id = p.deal_id where p.id = $1 and d.published`, [+req.params.id || 0]);
  if (!p) return res.sendStatus(404);
  res.set('Content-Type', p.mime).set('Cache-Control', 'public, max-age=86400').send(p.data);
});
app.get('/deal/:id', async (req, res) => {
  const { rows: [d] } = await q(`select d.*, m.name poster_name, m.company poster_company, m.phone poster_phone, m.email poster_email from deals d left join members m on m.id = d.member_id where d.id = $1 and d.published`, [+req.params.id || 0]);
  if (!d) return res.status(404).send(page('Deal not found', `<h1>That deal isn't available</h1><p>It may be under contract. <a href="${DEALS}/#join">Join the buyers list</a> to see new deals first.</p>`));
  const { rows: photos } = await q('select id from deal_photos where deal_id = $1 order by id', [d.id]);
  const { rows: [au] } = await q(`select id, status, starts_at from auctions where deal_id = $1 and published and status in ('scheduled','live') order by starts_at limit 1`, [d.id]);
  const banner = au ? `<div class="cta" style="background:#c62828"><b>${au.status === 'live' ? '● Live auction happening now.' : `Live online auction: ${new Date(au.starts_at).toLocaleString('en-US', { timeZone: 'America/Chicago', weekday: 'long', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })} Central.`}</b> Watch live video from the house and bid online. <a href="${DEALS}/auction/${au.id}">Go to the auction</a></div>` : '';
  res.send(page(d.sheet?.headline || d.address, banner + dealHtml(d, photos)));
});

export function dealHtml(d, photos) {
  const f = d.facts, s = d.sheet || {};
  const num = (label, v) => v ? `<div><b>${esc(/^\d+$/.test(String(v)) ? money(+v) : v)}</b>${label}</div>` : '';
  return `<p class="crumb"><a href="${DEALS}">${INVESTOR_BRAND} Deals</a> · Off-market deal</p>
  <h1>${esc(s.headline || d.address)}</h1>
  <p class="lede">${esc(d.city || '')}${f.beds ? ` · ${esc(f.beds)} bd` : ''}${f.baths ? ` / ${esc(f.baths)} ba` : ''}${f.sqft ? ` · ${esc(f.sqft)} sq ft` : ''}${f.year ? ` · built ${esc(f.year)}` : ''}</p>
  <div class="nums">${num('Price', f.price)}${num('ARV', f.arv)}${num('Est. repairs', f.repairs)}${num('Rent estimate', f.rent)}</div>
  ${photos.length ? `<div class="gal">${photos.map(p => `<img src="/deal-photo/${p.id}" alt="Property photo" loading="lazy">`).join('')}</div>` : ''}
  ${s.summary ? `<p>${esc(s.summary)}</p>` : ''}
  ${s.highlights?.length ? `<h2>Highlights</h2><ul>${s.highlights.map(h => `<li>${esc(h)}</li>`).join('')}</ul>` : ''}
  ${s.repair_scope?.length ? `<h2>Repair scope</h2><ul>${s.repair_scope.map(h => `<li>${esc(h)}</li>`).join('')}</ul>` : ''}
  ${s.ideal_for?.length ? `<p><b>Good fit for:</b> ${s.ideal_for.map(esc).join(', ')}</p>` : ''}
  ${f.access ? `<p><b>Showings:</b> ${esc(f.access)}</p>` : ''}
  ${d.member_id ? `<div class="cta"><b>Interested?</b> This deal was posted by ${esc(d.poster_name || 'a member')}${d.poster_company ? ` of ${esc(d.poster_company)}` : ''}. Contact them directly: ${d.poster_phone ? `call or text <a href="tel:${esc(String(d.poster_phone).replace(/\D/g, ''))}">${esc(d.poster_phone)}</a>` : ''}${d.poster_phone && d.poster_email ? ' or ' : ''}${d.poster_email ? `email <a href="mailto:${esc(d.poster_email)}">${esc(d.poster_email)}</a>` : ''}. Not on the buyers list yet? <a href="${DEALS}/#join">Join here</a>.</div>
  <p class="fine">Figures are estimates from the poster; buyers should verify all information, including ARV, repairs, rents and the poster's contract rights, before contracting. This deal was posted by an independent member of ${INVESTOR_BRAND}. ${BRAND} does not hold a contract on this property, has not verified the information and is not a party to any transaction between the poster and a buyer. Have a Tennessee deal of your own? <a href="${API}/post">Post it free</a>.</p>`
  : `<div class="cta"><b>Interested?</b> Call or text ${esc(CONTACT_NAME)} at <a href="tel:${CONTACT_PHONE.replace(/\D/g, '')}">${esc(CONTACT_PHONE)}</a>. Proof of funds required. Address and access details shared with qualified buyers. Not on the list yet? <a href="${DEALS}/#join">Join here</a>.</div>
  <p class="fine">Figures are estimates provided for convenience; buyers should verify all information, including ARV, repairs and rents, before contracting. ${INVESTOR_BRAND} is the investor brand of ${BRAND}, a real estate investor, not a licensed broker. Unless stated otherwise, this deal is offered as an assignment of ${BRAND}'s equitable interest in a purchase contract; ${BRAND} holds contract rights, not title to the property.</p>`}`;
}

export function page(title, body) {
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)} · ${INVESTOR_BRAND}</title>
<link href="https://fonts.googleapis.com/css2?family=Public+Sans:wght@400;700;800&display=swap" rel="stylesheet">
<style>:root{color-scheme:light}*{box-sizing:border-box}body{margin:0;font:17px/1.6 "Public Sans",system-ui,sans-serif;color:#1c2629;background:#fff}main{max-width:860px;margin:0 auto;padding:32px 16px 64px}h1{font-size:clamp(28px,4vw,40px);line-height:1.1;margin:.2em 0}h2{font-size:21px;margin:1.4em 0 .4em}a{color:#0f6b6b}.crumb,.lede,.fine{color:#4d5b5e}.fine{font-size:13px}.nums{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:10px;margin:18px 0}.nums div{background:#f3f6f6;border-radius:12px;padding:14px;color:#4d5b5e;font-size:14px}.nums b{display:block;font-size:24px;color:#1c2629}.gal{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:8px;margin:18px 0}.gal img{width:100%;aspect-ratio:4/3;object-fit:cover;border-radius:10px}.cta{background:#0f6b6b;color:#fff;border-radius:12px;padding:16px 18px;margin:24px 0}.cta a{color:#fff;font-weight:700}</style>
<link rel="icon" href="https://deals.nashvilleunlisted.com/img/favicon-64.png"></head><body><header style="background:#fff;border-bottom:3px solid #f2b705;padding:10px 16px"><a href="${DEALS}"><img src="https://deals.nashvilleunlisted.com/img/logo-teal-sm.png" alt="${INVESTOR_BRAND}" style="height:72px;width:auto;display:block;margin:0 auto"></a></header><main>${body}</main></body></html>`;
}

// ---- inbound SMS from Twilio ----
// ---- inbound email via Resend receiving (see email-in.js) ----
app.post('/api/email/inbound', express.raw({ type: '*/*', limit: '2mb' }), resendInbound);

app.post('/api/sms/inbound', express.urlencoded({ extended: false }), async (req, res) => {
  if (!twilioSignatureValid(req)) return res.sendStatus(403);
  const from = normalizePhone(req.body.From), body = clean(req.body.Body, 1600);
  res.type('text/xml').send('<Response></Response>');
  if (!from) return;
  try {
    const { rows: [s] } = await q(`select * from sellers where regexp_replace(phone, '\\D', '', 'g') like '%' || $1 order by created_at desc limit 1`, [from.slice(-10)]);
    await q('insert into messages (direction, phone, body, seller_id) values ($1,$2,$3,$4)', ['in', from, body, s?.id || null]);
    const stop = /^\s*(stop|stopall|unsubscribe|cancel|end|quit)\s*$/i.test(body);
    if (stop) {
      await q(`update sellers set opted_out = true where regexp_replace(phone, '\\D', '', 'g') like '%' || $1`, [from.slice(-10)]);
      await q(`update buyers set opted_out = true where regexp_replace(phone, '\\D', '', 'g') like '%' || $1`, [from.slice(-10)]);
    } else if (s && !s.replied_at) {
      await q(`update sellers set replied_at = now(), status = case when status = 'new' then 'replied' else status end where id = $1`, [s.id]);
    }
    if (s && !stop) {
      await q('update sellers set next_followup_at = now() where id = $1 and status <> all($2)', [s.id, ['closed', 'dead']]);
    }
    const { rows: [bu] } = s ? { rows: [] } : await q(`select id, name, email from buyers where regexp_replace(phone, '\\D', '', 'g') like '%' || $1 order by created_at desc limit 1`, [from.slice(-10)]);
    await alertEmail(`${stop ? 'Opt-out' : 'Text reply'} from ${from}`, [s ? `Seller: ${s.address}` : bu ? `Investor: ${bu.name || bu.email}` : 'Not matched to a seller lead or investor', `Message: ${body}`, s && API && `Open: ${API}/admin/lead/${s.id}#texts`, bu && API && `Open: ${API}/admin/buyer/${bu.id}#texts`]);
  } catch (e) { console.error('inbound', e); }
});

// ---- inbound calls to the business number (Twilio voice) ----
// Rings the team (CALL_FORWARD_TO, comma-separated; defaults to the first ALERT_SMS number) with the
// caller's number showing. No answer: the caller leaves a voicemail, which is logged on the matching
// lead in Boaz and emailed to the team.
const xml = s => String(s).replace(/[<>&"']/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[c]));
const forwardTo = () => String(process.env.CALL_FORWARD_TO || String(process.env.ALERT_SMS || '').split(',')[0] || '').split(',').map(normalizePhone).filter(Boolean);
async function sellerByPhone(from) {
  const d = String(from || '').replace(/\D/g, '').slice(-10);
  if (d.length < 10) return null;
  return (await q(`select * from sellers where regexp_replace(phone, '\\D', '', 'g') like '%' || $1 order by created_at desc limit 1`, [d])).rows[0] || null;
}
app.post('/api/voice/inbound', express.urlencoded({ extended: false }), async (req, res) => {
  if (!twilioSignatureValid(req)) return res.sendStatus(403);
  const from = normalizePhone(req.body.From) || req.body.From || '';
  const nums = forwardTo(), base = (API || `https://${req.get('host')}`).replace(/\/$/, '');
  const s = await sellerByPhone(from).catch(() => null);
  if (s) logActivity({ sellerId: s.id, kind: 'Call', body: `Incoming call from ${from}` }).catch(() => {});
  const vm = `<Say voice="Polly.Joanna">Sorry we missed you. Please leave your name, the property address and a good time to call back, and we'll get right back to you.</Say><Record maxLength="180" playBeep="true" action="${base}/api/voice/voicemail" recordingStatusCallback="${base}/api/voice/recording" recordingStatusCallbackMethod="POST"/>`;
  res.type('text/xml').send(nums.length
    ? `<Response><Dial timeout="22" callerId="${xml(from)}" action="${base}/api/voice/after-dial">${nums.map(n => `<Number>${xml(n)}</Number>`).join('')}</Dial></Response>`
    : `<Response>${vm}</Response>`);
});
app.post('/api/voice/after-dial', express.urlencoded({ extended: false }), (req, res) => {
  if (!twilioSignatureValid(req)) return res.sendStatus(403);
  const base = (API || `https://${req.get('host')}`).replace(/\/$/, '');
  if (req.body.DialCallStatus === 'completed') return res.type('text/xml').send('<Response><Hangup/></Response>');
  res.type('text/xml').send(`<Response><Say voice="Polly.Joanna">Sorry we missed you. Please leave your name, the property address and a good time to call back, and we'll get right back to you.</Say><Record maxLength="180" playBeep="true" action="${base}/api/voice/voicemail" recordingStatusCallback="${base}/api/voice/recording" recordingStatusCallbackMethod="POST"/></Response>`);
});
app.post('/api/voice/voicemail', express.urlencoded({ extended: false }), (req, res) => {
  if (!twilioSignatureValid(req)) return res.sendStatus(403);
  res.type('text/xml').send('<Response><Say voice="Polly.Joanna">Thank you. Goodbye.</Say><Hangup/></Response>');
});
app.post('/api/voice/recording', express.urlencoded({ extended: false }), async (req, res) => {
  if (!twilioSignatureValid(req)) return res.sendStatus(403);
  res.sendStatus(204);
  try {
    if (req.body.RecordingStatus !== 'completed' || !req.body.RecordingUrl) return;
    const from = normalizePhone(req.body.From) || req.body.From || 'unknown number', secs = +req.body.RecordingDuration || 0;
    const sid = String(req.body.RecordingSid || '').replace(/[^A-Za-z0-9]/g, ''), url = `${(API || `https://${req.get('host')}`).replace(/\/$/, '')}/admin/voicemail/${sid}`;
    const s = await sellerByPhone(from);
    if (s) {
      await logActivity({ sellerId: s.id, kind: 'Voicemail', body: `${secs}-second voicemail from ${from}. Listen: ${url}` });
      await q('update sellers set next_followup_at = now() where id = $1 and status <> all($2)', [s.id, ['closed', 'dead']]);
    }
    await alertEmail(`Voicemail from ${s ? s.address : from}`, [`From: ${from}`, s ? `Seller: ${s.name || ''} · ${s.address}` : 'Not matched to a seller lead', `Length: ${secs} seconds`, `Listen: ${url}`, s && API && `Lead: ${API}/admin/lead/${s.id}`]);
    await alertSms([`Voicemail (${secs}s) from ${from}`, s && s.address, `Listen: ${url}`].filter(Boolean).join('\n')).catch(() => {});
  } catch (e) { console.error('voicemail', e); }
});

// ---- follow-up loop ----
async function followUps() {
  if (!smsReady() || !okToTextNow()) return;
  const { rows } = await q(`select * from sellers where sms_consent and not opted_out and replied_at is null and status = 'new' and followups_sent < $1 and phone is not null`, [FOLLOWUPS.length]);
  for (const s of rows) {
    const step = FOLLOWUPS[s.followups_sent];
    if (Date.now() - new Date(s.created_at).getTime() < step.afterH * 3600e3) continue;
    const r = await sendSms(s.phone, step.text(s), s.id);
    await q('update sellers set followups_sent = followups_sent + 1, last_text_at = case when $2 then now() else last_text_at end where id = $1', [s.id, !!r.ok]);
  }
}

// ---- Moses phone app: icon and manifest are public so phones can add it to the home screen ----
const MOSES_DIR = new URL('./public/', import.meta.url).pathname;
for (const n of [180, 192, 512]) app.get(`/moses-app/moses-${n}.png`, (req, res) => res.set('Cache-Control', 'public, max-age=86400').sendFile(`${MOSES_DIR}moses-${n}.png`));
app.get('/moses-app/manifest.json', (req, res) => res.type('application/manifest+json').json({
  name: 'Moses', short_name: 'Moses', description: 'Boaz assistant for the Four Neighbors team', start_url: '/admin/app', scope: '/admin/', display: 'standalone',
  background_color: '#f3f6f6', theme_color: '#0f6b6b', icons: [192, 512].map(n => ({ src: `/moses-app/moses-${n}.png`, sizes: `${n}x${n}`, type: 'image/png', purpose: 'any maskable' })) }));
app.get('/moses', (req, res) => res.redirect('/admin/app'));

app.get('/health', (req, res) => res.json({ ok: true, ai: aiReady(), sms: smsReady(), calls: callsReady(), meta: metaReady(), email: emailReady(), auctionVideo: auctionHealth().video }));
auctionPublic(app, { page, dealHtml });
const docUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 25 * 1024 * 1024, files: 1 } });
app.use('/admin', adminRouter({ upload, writeDealSheet, prepImage, aiReady, smsReady, emailReady, sendSms, sendEmail, dealHtml, page,
  extensions: [tcAdmin({ upload: docUpload, aiReady, readContract }), mosesAdmin(), auctionAdmin(), sellerPortalAdmin(), emailAdmin(), callsAdmin()] }));
app.use('/tc', tcPortal(docUpload));
app.use('/my-sale', sellerPortal());
app.use('/post', membersRouter({ page, upload, prepImage, writeDealSheet, aiReady }));
// boaz.<domain> is the team's login address: send it straight to Boaz.
app.get('/', (req, res) => res.redirect(/^boaz\./i.test(req.hostname) ? '/admin' : SITE));

const port = process.env.PORT || 10000;
migrate().then(migrateMembers).then(migrateSchedule).then(migrateTC).then(migrateMoses).then(migrateSellerPortal).then(migrateAuctions).then(migrateEmail).then(migrateMeta).then(() => {
  app.listen(port, () => console.log('API listening on', port));
  setInterval(() => followUps().catch(e => console.error('followups', e)), 15 * 60e3).unref();
  setInterval(() => digest(sendEmail).catch(e => console.error('digest', e)), 15 * 60e3).unref();
  setInterval(() => visitReminders().catch(e => console.error('reminders', e)), 15 * 60e3).unref();
  setInterval(() => tcTick().catch(e => console.error('tc tick', e)), 15 * 60e3).unref();
  setTimeout(() => emailTick(), 20e3).unref();
  setInterval(() => emailTick(), 2 * 60e3).unref();
  setInterval(() => metaTick().catch(e => console.error('meta tick', e)), 60e3).unref();
  setInterval(() => auctionTick().catch(e => console.error('auction tick', e)), 1000).unref();
}).catch(e => { console.error('migration failed', e); process.exit(1); });
