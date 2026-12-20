// Live online auctions for Nashville Unlisted deals.
// - Investors watch live video from the house (phone -> Cloudflare Stream WHIP -> viewers over WHEP, under a second of delay)
//   and bid in real time. Bids and the clock reach every viewer instantly over Server-Sent Events.
// - Soft close: a bid in the last N seconds pushes the end out to N seconds from that bid.
// - Bidders register (name, email, mobile) and accept the auction terms before they can bid.
// - Boaz admin: create and run auctions, go live from a phone, void bids, block bidders.
// Tennessee: real estate auctions must be conducted by a licensed auctioneer who is also a licensed broker
// (Tenn. Code Ann. § 62-19-102). The auctioneer's name and license number are shown on every auction page.
import crypto from 'node:crypto';
import express from 'express';
import { q, pool } from './db.js';
import { esc } from './admin.js';
import { API, DEALS, BRAND, INVESTOR_BRAND, CONTACT_NAME, CONTACT_PHONE, alertEmail, alertSms, sendEmail, sendSms, normalizePhone, smsReady, emailReady } from './notify.js';

const env = process.env;
const TZ = 'America/Chicago';
const usd = n => '$' + Math.round(+n || 0).toLocaleString('en-US');
const when = d => d ? new Date(d).toLocaleString('en-US', { timeZone: TZ, weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }) : '';
const clean = (v, n = 500) => (v == null ? '' : String(v)).trim().slice(0, n);
const dollars = v => { const n = Math.round(+String(v ?? '').replace(/[$,\s]/g, '')); return Number.isFinite(n) && n > 0 ? n : 0; };

export async function migrateAuctions() {
  await q(`
    create table if not exists auctions (
      id serial primary key,
      created_at timestamptz not null default now(),
      deal_id int references deals(id) on delete set null,
      title text not null,
      status text not null default 'draft',          -- draft | scheduled | live | ended | canceled
      published boolean not null default false,
      starts_at timestamptz not null,
      ends_at timestamptz not null,                 -- moves later with soft close
      scheduled_end timestamptz not null,
      starting_bid int not null,
      increment int not null default 1000,
      reserve int,                                  -- null = absolute (no reserve)
      soft_close_sec int not null default 120,       -- 0 = fixed end time
      earnest text,
      closing_by text,
      premium text,
      auctioneer text,
      terms text,
      cf_uid text, cf_whip text, cf_whep text,
      on_air boolean not null default false,
      result text,                                  -- sold | reserve not met | no bids | canceled
      winner_bid_id int,
      ended_at timestamptz
    );
    create table if not exists auction_bidders (
      id serial primary key,
      created_at timestamptz not null default now(),
      auction_id int not null references auctions(id) on delete cascade,
      paddle int not null,
      name text not null, company text, email text not null, phone text not null,
      sms_consent boolean not null default false,
      terms_accepted_at timestamptz not null,
      terms_hash text not null,
      ip text, user_agent text,
      blocked boolean not null default false
    );
    create unique index if not exists auction_bidders_email on auction_bidders (auction_id, lower(email));
    create unique index if not exists auction_bidders_paddle on auction_bidders (auction_id, paddle);
    create table if not exists auction_bids (
      id serial primary key,
      created_at timestamptz not null default now(),
      auction_id int not null references auctions(id) on delete cascade,
      bidder_id int not null references auction_bidders(id) on delete cascade,
      amount int not null,
      voided boolean not null default false,
      voided_by text,
      ip text
    );
    create index if not exists auction_bids_auction on auction_bids (auction_id, amount desc, id);
  `);
}

// ---------- terms ----------
export const TERMS_TEMPLATE = `ONLINE AUCTION TERMS — DRAFT FOR ATTORNEY REVIEW

1. What is being sold. ${BRAND} ("Seller of Contract Rights") has the property under a purchase contract. This auction sells an assignment of that contract (our equitable interest), not a deed. Title transfers from the property owner to you at closing through the title company.

2. Auctioneer. This auction is conducted by {auctioneer}. Bidding is online only.

3. Bids are binding. Every bid is a binding offer to buy the assignment at that price, on these terms. You cannot retract a bid. Do not bid unless you have reviewed the property, the numbers and these terms and have the funds to close.

4. Reserve. {reserve}

5. Ending time and soft close. The auction ends at the posted time. {softclose}

6. If you win. Within 24 hours of the auction ending you must (a) sign our assignment agreement at your winning bid, and (b) deliver a non-refundable earnest money deposit of {earnest} to the title company we name. Closing must happen by {closing}. Buyer's premium: {premium}.

7. If the winner does not perform. If the high bidder does not sign and deposit on time, we may offer the deal to the next highest bidder at their bid, re-market it, and pursue any other remedy the law allows.

8. Condition and information. The property is sold as-is, where-is, with no repairs, warranties or contingencies (no inspection, appraisal or financing contingency) unless stated in writing. ARV, repair, rent and other figures are estimates for convenience only; verify everything yourself before bidding.

9. Our rights. We may reject any bidder, void any bid we believe is not genuine, made in error or made by someone without the ability to close, pause or extend the auction for technical problems, and cancel the auction before it ends. Our records of bids and times are final.

10. Recording. Live video and bidding activity are recorded.

11. Contact. Questions before bidding: ${CONTACT_NAME}, ${CONTACT_PHONE}. ${INVESTOR_BRAND} is the investor brand of ${BRAND}.`;

export function termsFor(a) {
  return String(a.terms || TERMS_TEMPLATE)
    .replaceAll('{auctioneer}', a.auctioneer || '[AUCTIONEER NAME AND TENNESSEE LICENSE NUMBER]')
    .replaceAll('{reserve}', a.reserve ? 'This auction has a reserve price. If bidding does not reach the reserve, we are not required to sell.' : 'This is an absolute auction with no reserve: the highest valid bid wins.')
    .replaceAll('{softclose}', a.soft_close_sec ? `Any bid placed in the last ${Math.round(a.soft_close_sec / 60 * 10) / 10} minute(s) extends the end time to ${Math.round(a.soft_close_sec / 60 * 10) / 10} minute(s) after that bid, so everyone has a fair chance to respond.` : 'The end time does not extend.')
    .replaceAll('{earnest}', a.earnest || '[EARNEST MONEY AMOUNT]')
    .replaceAll('{closing}', a.closing_by || '[CLOSING DATE]')
    .replaceAll('{premium}', a.premium || 'none');
}
const termsHash = a => crypto.createHash('sha256').update(termsFor(a)).digest('hex').slice(0, 16);

// ---------- bidder cookie ----------
const secret = () => env.SESSION_SECRET || crypto.createHash('sha256').update('nu-bid:' + (env.ADMIN_PASSWORD || '')).digest('hex');
const sign = v => crypto.createHmac('sha256', secret()).update(v).digest('base64url');
const cookieName = id => `nu_bid_${id}`;
const bidderToken = (auctionId, bidderId) => `${bidderId}.${sign(`${auctionId}:${bidderId}`)}`;
function readBidder(req, auctionId) {
  const h = (req.get('authorization') || '').match(/^Bearer\s+(\S+)$/i);
  const m = h ? [null, h[1]] : (req.get('cookie') || '').match(new RegExp(`(?:^|;\\s*)${cookieName(auctionId)}=([^;]+)`)); if (!m) return null;
  const [bid, sig] = decodeURIComponent(m[1]).split('.'), good = sign(`${auctionId}:${bid}`);
  if (!sig || sig.length !== good.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(good))) return null;
  return +bid || null;
}

// ---------- live state + Server-Sent Events ----------
const listeners = new Map(); // auctionId -> Set(res)

export async function auctionState(id) {
  const { rows: [a] } = await q('select * from auctions where id = $1', [id]);
  if (!a) return null;
  const { rows: bids } = await q(`select b.amount, b.created_at, p.paddle from auction_bids b join auction_bidders p on p.id = b.bidder_id
    where b.auction_id = $1 and not b.voided and not p.blocked order by b.amount desc, b.id limit 25`, [id]);
  const { rows: [c] } = await q(`select (select count(*)::int from auction_bidders where auction_id = $1) bidders, (select count(*)::int from auction_bids where auction_id = $1 and not voided) bids`, [id]);
  const high = bids[0] || null;
  return {
    id: a.id, title: a.title, status: a.status, now: new Date().toISOString(),
    startsAt: a.starts_at, endsAt: a.ends_at, scheduledEnd: a.scheduled_end, softCloseSec: a.soft_close_sec,
    startingBid: a.starting_bid, increment: a.increment,
    high: high ? { amount: high.amount, paddle: high.paddle } : null,
    nextMin: high ? high.amount + a.increment : a.starting_bid,
    reserve: a.reserve ? (high && high.amount >= a.reserve ? 'met' : 'not met') : 'none',
    bidders: c.bidders, bidCount: c.bids,
    bids: bids.map(b => ({ amount: b.amount, paddle: b.paddle, at: b.created_at })),
    onAir: a.on_air && a.status !== 'ended' && a.status !== 'canceled', whep: a.cf_whep || null,
    result: a.result,
  };
}

export async function broadcast(id) {
  const set = listeners.get(id); if (!set?.size) return;
  const s = await auctionState(id); if (!s) return;
  const msg = `data: ${JSON.stringify(s)}\n\n`;
  for (const res of set) { try { res.write(msg); } catch { /* closed */ } }
}
setInterval(() => { for (const set of listeners.values()) for (const res of set) { try { res.write(': ping\n\n'); } catch { /* closed */ } } }, 20e3).unref();

// ---------- lifecycle: start, end, pick winner ----------
let ticking = false;
export async function auctionTick() {
  if (ticking) return; ticking = true;
  try {
    const { rows: started } = await q(`update auctions set status = 'live' where status = 'scheduled' and published and starts_at <= now() returning id`);
    for (const r of started) broadcast(r.id).catch(() => {});
    const { rows: due } = await q(`select id from auctions where status = 'live' and ends_at <= now()`);
    for (const r of due) await finish(r.id).catch(e => console.error('auction finish', r.id, e));
  } finally { ticking = false; }
}

async function finish(id) {
  const c = await pool.connect();
  let a, win = null;
  try {
    await c.query('begin');
    ({ rows: [a] } = await c.query(`select * from auctions where id = $1 for update`, [id]));
    if (!a || a.status !== 'live' || new Date(a.ends_at) > new Date()) { await c.query('rollback'); return; }
    ({ rows: [win] } = await c.query(`select b.*, p.name, p.email, p.phone, p.company, p.paddle, p.sms_consent from auction_bids b join auction_bidders p on p.id = b.bidder_id
      where b.auction_id = $1 and not b.voided and not p.blocked order by b.amount desc, b.id limit 1`, [id]));
    const result = !win ? 'no bids' : a.reserve && win.amount < a.reserve ? 'reserve not met' : 'sold';
    await c.query(`update auctions set status = 'ended', ended_at = now(), on_air = false, result = $2, winner_bid_id = $3 where id = $1`, [id, result, result === 'sold' ? win.id : null]);
    await c.query('commit');
    a.result = result;
  } catch (e) { await c.query('rollback').catch(() => {}); throw e; } finally { c.release(); }
  broadcast(id).catch(() => {});
  const admin = `${API}/admin/auction/${id}`;
  if (a.result === 'sold') {
    await alertEmail(`Auction won: ${a.title} — ${usd(win.amount)}`, [`Winning bid: ${usd(win.amount)} by paddle #${win.paddle}`, `Name: ${win.name}${win.company ? ` (${win.company})` : ''}`, `Email: ${win.email}`, `Phone: ${win.phone}`, ``, `Next: send the assignment agreement and earnest money instructions within 24 hours.`, admin]);
    await sendEmail({ to: win.email, subject: `You won the auction: ${a.title}`,
      text: `Hi ${win.name.split(' ')[0]},\n\nCongratulations — your bid of ${usd(win.amount)} (paddle #${win.paddle}) won the ${INVESTOR_BRAND} auction for ${a.title}.\n\nNext steps (within 24 hours, per the auction terms):\n1. Sign the assignment agreement we send you.\n2. Deliver earnest money of ${a.earnest || 'the amount in the terms'} to the title company.\nClosing must happen by ${a.closing_by || 'the date in the terms'}.\n\n${CONTACT_NAME} will reach out shortly. Questions: ${CONTACT_PHONE}.\n\n${INVESTOR_BRAND}` });
    if (win.sms_consent) await sendSms(win.phone, `${INVESTOR_BRAND}: you won the auction for ${a.title} at ${usd(win.amount)}. ${CONTACT_NAME} will send the assignment within 24 hours. Questions: ${CONTACT_PHONE}. Reply STOP to opt out.`);
  } else {
    await alertEmail(`Auction ended (${a.result}): ${a.title}`, [win ? `High bid: ${usd(win.amount)} by paddle #${win.paddle} — ${win.name}, ${win.phone}, ${win.email}` : 'No bids.', a.reserve ? `Reserve: ${usd(a.reserve)}` : '', admin]);
  }
}

// ---------- WebRTC helpers ----------
const cfReady = () => !!(env.CF_ACCOUNT_ID && env.CF_STREAM_TOKEN);
async function createLiveInput(a) {
  const r = await fetch(`https://api.cloudflare.com/client/v4/accounts/${env.CF_ACCOUNT_ID}/stream/live_inputs`, {
    method: 'POST', headers: { Authorization: `Bearer ${env.CF_STREAM_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ meta: { name: `Auction ${a.id}: ${a.title}`.slice(0, 120) }, recording: { mode: 'automatic' } }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.result?.webRTC?.url) throw new Error(j.errors?.[0]?.message || `Cloudflare error ${r.status}`);
  await q('update auctions set cf_uid = $2, cf_whip = $3, cf_whep = $4 where id = $1', [a.id, j.result.uid, j.result.webRTC.url, j.result.webRTCPlayback?.url || null]);
  return j.result;
}
async function deleteLiveInput(uid) {
  if (!uid || !cfReady()) return;
  const base = `https://api.cloudflare.com/client/v4/accounts/${env.CF_ACCOUNT_ID}/stream`, h = { Authorization: `Bearer ${env.CF_STREAM_TOKEN}` };
  try {
    const r = await fetch(`${base}/live_inputs/${uid}/videos`, { headers: h }); const j = await r.json().catch(() => ({}));
    for (const v of j.result || []) await fetch(`${base}/${v.uid}`, { method: 'DELETE', headers: h }).catch(() => {});
    await fetch(`${base}/live_inputs/${uid}`, { method: 'DELETE', headers: h });
  } catch (e) { console.error('delete live input', e.message); }
}
// Short-lived TURN credentials (Cloudflare Realtime TURN) keep phones on cellular connected; STUN only if not set up.
async function iceServers() {
  const fallback = [{ urls: 'stun:stun.cloudflare.com:3478' }];
  if (!env.CF_TURN_KEY_ID || !env.CF_TURN_TOKEN) return fallback;
  try {
    const r = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${env.CF_TURN_KEY_ID}/credentials/generate-ice-servers`, {
      method: 'POST', headers: { Authorization: `Bearer ${env.CF_TURN_TOKEN}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ ttl: 86400 }) });
    const j = await r.json();
    const s = j.iceServers; return Array.isArray(s) ? s : s ? [s] : fallback;
  } catch { return fallback; }
}

// Browser code shared by the viewer (WHEP) and the phone (WHIP).
const RTC_JS = `
async function nuIce(){try{const r=await fetch((window.NU_API||'')+'/api/auction-ice');return (await r.json()).iceServers}catch(e){return[{urls:'stun:stun.cloudflare.com:3478'}]}}
function nuGathered(pc){return new Promise(ok=>{if(pc.iceGatheringState==='complete')return ok();const t=setTimeout(ok,3000);pc.addEventListener('icegatheringstatechange',()=>{if(pc.iceGatheringState==='complete'){clearTimeout(t);ok()}})})}
function nuSdp(s){return s.split('\\r\\n').filter(l=>!(l.startsWith('a=candidate:')&&/ IP6 |:[0-9a-f]*:[0-9a-f]*:/i.test(l))).join('\\r\\n')}
function nuVp8(tr){try{const c=RTCRtpSender.getCapabilities('video').codecs;const v=c.filter(x=>/vp8/i.test(x.mimeType));const rest=c.filter(x=>/rtx|red|ulpfec/i.test(x.mimeType));if(v.length&&tr.setCodecPreferences)tr.setCodecPreferences([...v,...rest])}catch(e){}}
async function nuExchange(pc,url){const o=await pc.createOffer();await pc.setLocalDescription(o);await nuGathered(pc);
 const r=await fetch(url,{method:'POST',headers:{'Content-Type':'application/sdp'},body:nuSdp(pc.localDescription.sdp)});
 if(!r.ok)throw new Error('signal '+r.status);const loc=r.headers.get('Location');await pc.setRemoteDescription({type:'answer',sdp:await r.text()});return loc?new URL(loc,url).href:null}
`;

// ---------- public routes ----------
export function auctionPublic(app, { page, dealHtml }) {
  const hits = new Map();
  const limit = (key, max, ms) => (req, res, next) => {
    const k = key + req.ip, now = Date.now(), arr = (hits.get(k) || []).filter(t => now - t < ms);
    if (arr.length >= max) return res.status(429).json({ error: 'Too many requests. Wait a moment and try again.' });
    arr.push(now); hits.set(k, arr); next();
  };
  setInterval(() => { const now = Date.now(); for (const [k, v] of hits) if (!v.some(t => now - t < 3600e3)) hits.delete(k); }, 600e3).unref();

  app.get('/api/auction-ice', async (req, res) => res.set('Cache-Control', 'no-store').json({ iceServers: await iceServers() }));

  // List for the investor site
  app.get('/api/auctions', async (req, res) => {
    const { rows } = await q(`select a.id, a.title, a.status, a.starts_at, a.ends_at, a.starting_bid, d.city, d.facts,
      (select max(b.amount) from auction_bids b where b.auction_id = a.id and not b.voided) high,
      (select min(p.id) from deal_photos p where p.deal_id = a.deal_id) photo
      from auctions a left join deals d on d.id = a.deal_id
      where a.published and (a.status in ('scheduled','live') or (a.status = 'ended' and a.ended_at > now() - interval '3 days'))
      order by (a.status = 'live') desc, a.starts_at limit 12`);
    res.set('Cache-Control', 'public, max-age=20').json(rows.map(a => ({ id: a.id, title: a.title, status: a.status, startsAt: a.starts_at, endsAt: a.ends_at,
      startingBid: a.starting_bid, high: a.high, city: a.city, beds: a.facts?.beds, baths: a.facts?.baths, arv: a.facts?.arv, repairs: a.facts?.repairs,
      photo: a.photo ? `${API}/api/auction-photo/${a.id}/${a.photo}` : null, url: `${DEALS}/auction/${a.id}` })));
  });

  app.get(['/auction/:id/events', '/api/auction/:id/events'], async (req, res) => {
    const id = +req.params.id || 0;
    const s = await auctionState(id);
    if (!s) return res.sendStatus(404);
    res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    res.flushHeaders();
    res.write(`retry: 3000\ndata: ${JSON.stringify(s)}\n\n`);
    if (!listeners.has(id)) listeners.set(id, new Set());
    listeners.get(id).add(res);
    req.on('close', () => listeners.get(id)?.delete(res));
  });

  app.post('/api/auction/:id/register', express.json({ limit: '20kb' }), limit('areg', 10, 3600e3), async (req, res) => {
    try {
      const id = +req.params.id || 0, b = req.body || {};
      const { rows: [a] } = await q('select * from auctions where id = $1 and published', [id]);
      if (!a || ['ended', 'canceled'].includes(a.status)) return res.status(404).json({ error: 'This auction is not open for registration.' });
      const name = clean(b.name, 100), email = clean(b.email, 200).toLowerCase(), phone = clean(b.phone, 40);
      if (!name || !/^\S+@\S+\.\S+$/.test(email) || !normalizePhone(phone)) return res.status(400).json({ error: 'Please enter your name, a valid email and a mobile number.' });
      if (b.terms !== true) return res.status(400).json({ error: 'You must read and accept the auction terms to bid.' });
      const reg = () => q(`insert into auction_bidders (auction_id, paddle, name, company, email, phone, sms_consent, terms_accepted_at, terms_hash, ip, user_agent)
        values ($1, coalesce((select max(paddle) from auction_bidders where auction_id = $1), 100) + 1, $2,$3,$4,$5,$6, now(), $7, $8, $9)
        on conflict (auction_id, lower(email)) do update set name = excluded.name, company = excluded.company, phone = excluded.phone, sms_consent = excluded.sms_consent,
          terms_accepted_at = now(), terms_hash = excluded.terms_hash, ip = excluded.ip, user_agent = excluded.user_agent
        returning id, paddle, blocked`, [id, name, clean(b.company, 100), email, phone, b.sms_consent === true, termsHash(a), req.ip, clean(req.get('user-agent'), 300)]);
      let p; try { ({ rows: [p] } = await reg()); } catch (e) { if (e.code !== '23505') throw e; ({ rows: [p] } = await reg()); }
      if (p.blocked) return res.status(403).json({ error: `Bidding is not available for this account. Call ${CONTACT_NAME} at ${CONTACT_PHONE}.` });
      // also add them to the buyers list
      const nb = await q(`insert into buyers (name, company, email, phone, sms_consent, notes) values ($1,$2,$3,$4,$5,$6) on conflict (lower(email)) do nothing returning id`,
        [name, clean(b.company, 100), email, phone, b.sms_consent === true, `Registered to bid on auction #${id}`]).catch(() => null);
      if (nb?.rows?.length) alertSms([`New investor sign-up (auction bidder, ${INVESTOR_BRAND})`, name, clean(b.company, 100), `Email: ${email}`, `Phone: ${phone}`, `Auction: ${a.title || '#' + id}`].filter(Boolean).join('\n'), process.env.BUYER_ALERT_SMS).catch(e => console.error(e));
      res.json({ ok: true, paddle: p.paddle, token: bidderToken(id, p.id) });
      broadcast(id).catch(() => {});
    } catch (e) { console.error('auction register', e); res.status(500).json({ error: 'Something went wrong. Please try again.' }); }
  });

  app.post('/api/auction/:id/bid', express.json({ limit: '5kb' }), limit('abid', 30, 60e3), async (req, res) => {
    const id = +req.params.id || 0, bidderId = readBidder(req, id), amount = dollars(req.body?.amount);
    if (!bidderId) return res.status(401).json({ error: 'Register to bid first.' });
    const c = await pool.connect();
    try {
      await c.query('begin');
      const { rows: [a] } = await c.query('select * from auctions where id = $1 for update', [id]);
      const { rows: [p] } = await c.query('select * from auction_bidders where id = $1 and auction_id = $2', [bidderId, id]);
      const fail = async (code, error) => { await c.query('rollback'); res.status(code).json({ error, state: await auctionState(id) }); };
      if (!a || !a.published) return fail(404, 'Auction not found.');
      if (!p) return fail(401, 'Register to bid first.');
      if (p.blocked) return fail(403, `Bidding is not available for this account. Call ${CONTACT_NAME} at ${CONTACT_PHONE}.`);
      if (p.terms_hash !== termsHash(a)) return fail(409, 'The auction terms were updated. Please review and accept them again.');
      if (a.status !== 'live' || new Date(a.ends_at) <= new Date()) return fail(409, a.status === 'scheduled' ? 'Bidding has not opened yet.' : 'Bidding is closed.');
      const { rows: [top] } = await c.query(`select b.amount, b.bidder_id from auction_bids b join auction_bidders p on p.id = b.bidder_id where b.auction_id = $1 and not b.voided and not p.blocked order by b.amount desc, b.id limit 1`, [id]);
      const min = top ? top.amount + a.increment : a.starting_bid;
      if (top && top.bidder_id === bidderId) return fail(409, "You're already the high bidder.");
      if (amount < min) return fail(409, `The minimum bid is now ${usd(min)}.`);
      if (amount > min + a.increment * 200) return fail(400, `That bid is much higher than the next minimum (${usd(min)}). Please check the amount.`);
      await c.query('insert into auction_bids (auction_id, bidder_id, amount, ip) values ($1,$2,$3,$4)', [id, bidderId, amount, req.ip]);
      if (a.soft_close_sec > 0) await c.query(`update auctions set ends_at = greatest(ends_at, now() + make_interval(secs => soft_close_sec)) where id = $1`, [id]);
      await c.query('commit');
      const state = await auctionState(id);
      res.json({ ok: true, state });
      broadcast(id).catch(() => {});
    } catch (e) { await c.query('rollback').catch(() => {}); console.error('bid', e); res.status(500).json({ error: 'Your bid did not go through. Please try again.' }); }
    finally { c.release(); }
  });

  // Auction details for the room page on the investor site (nashvilleunlisted.com/auction/<id>)
  app.get('/api/auction/:id', async (req, res) => {
    const id = +req.params.id || 0;
    const { rows: [a] } = await q('select * from auctions where id = $1 and published', [id]);
    if (!a) return res.status(404).json({ error: 'Auction not found.' });
    const { rows: [d] } = a.deal_id ? await q('select * from deals where id = $1', [a.deal_id]) : { rows: [] };
    const { rows: photos } = d ? await q('select id from deal_photos where deal_id = $1 order by id', [d.id]) : { rows: [] };
    const f = d?.facts || {}, sh = d?.sheet || {};
    // who am I (token from this browser)
    const me = readBidder(req, id);
    const { rows: [p] } = me ? await q('select paddle, terms_hash from auction_bidders where id = $1 and auction_id = $2 and not blocked', [me, id]) : { rows: [] };
    res.set('Cache-Control', 'no-store').json({
      auction: { id, title: a.title, auctioneer: a.auctioneer, startsAt: a.starts_at, terms: termsFor(a) },
      deal: d ? { city: d.city, headline: sh.headline, summary: sh.summary, highlights: sh.highlights || [], repairScope: sh.repair_scope || [], idealFor: sh.ideal_for || [],
        beds: f.beds, baths: f.baths, sqft: f.sqft, year: f.year, price: f.price, arv: f.arv, repairs: f.repairs, rent: f.rent, access: f.access } : null,
      photos: photos.map(x => `${API}/api/auction-photo/${id}/${x.id}`),
      me: p && p.terms_hash === termsHash(a) ? { paddle: p.paddle } : null,
      state: await auctionState(id),
      brand: BRAND, investorBrand: INVESTOR_BRAND, contactName: CONTACT_NAME, contactPhone: CONTACT_PHONE,
    });
  });
  app.get('/api/auction-photo/:id/:photo', async (req, res) => {
    const { rows: [ph] } = await q(`select p.mime, p.data from deal_photos p join auctions a on a.deal_id = p.deal_id where a.id = $1 and p.id = $2 and a.published`, [+req.params.id || 0, +req.params.photo || 0]);
    if (!ph) return res.sendStatus(404);
    res.set('Content-Type', ph.mime).set('Cache-Control', 'public, max-age=86400').send(ph.data);
  });
  // Old links on the API domain go to the investor site
  app.get('/auction/:id', (req, res) => res.redirect(301, `${DEALS}/auction/${+req.params.id || 0}`));
}

// ---------- Central-time helpers for admin forms ----------
const fmtLocal = d => { if (!d) return ''; const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(new Date(d)).map(x => [x.type, x.value])); return `${p.year}-${p.month}-${p.day}T${p.hour === '24' ? '00' : p.hour}:${p.minute}`; };
function parseLocal(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(s || ''); if (!m) return null;
  for (const off of [5, 6]) { const t = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4] + off, +m[5])); if (fmtLocal(t) === s) return t; }
  return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4] + 6, +m[5]));
}

// ---------- Boaz admin ----------
export function auctionAdmin() {
  return (r, { page }) => {
    const pill = s => `<span class="pill ${s === 'live' ? 'late' : s === 'scheduled' ? 'due' : s === 'ended' ? 'on' : ''}">${esc(s)}</span>`;

    r.get('/auctions', async (req, res) => {
      const { rows } = await q(`select a.*, (select max(amount) from auction_bids b where b.auction_id = a.id and not voided) high,
        (select count(*)::int from auction_bidders p where p.auction_id = a.id) bidders from auctions a order by a.starts_at desc`);
      res.send(page(req, 'Auctions', `<h1>Live auctions <a class="btn sm" href="/admin/auctions/new">+ New auction</a></h1>
      ${cfReady() ? '' : '<div class="card" style="border-left:5px solid #b8322a"><b>Live video is not set up yet.</b> Add CF_ACCOUNT_ID and CF_STREAM_TOKEN (Cloudflare Stream) on Render to stream from your phone. Bidding works without it.</div>'}
      <div class="card" style="border-left:5px solid #f2b705"><b>Before the first auction:</b> Tennessee requires real estate auctions to be conducted by a licensed auctioneer who is also a licensed real estate broker. Put their name and license number in each auction, and have your attorney approve the terms.</div>
      <div class="scroll"><table><tr><th>Starts</th><th>Auction</th><th>Status</th><th>High bid</th><th>Bidders</th></tr>
      ${rows.map(a => `<tr><td>${esc(when(a.starts_at))}</td><td><a href="/admin/auction/${a.id}"><b>${esc(a.title)}</b></a>${a.published ? '' : ' <span class="pill">not published</span>'}</td><td>${pill(a.status)}${a.result ? `<br><span class="muted">${esc(a.result)}</span>` : ''}</td><td>${a.high ? usd(a.high) : '—'}</td><td>${a.bidders}</td></tr>`).join('') || '<tr><td colspan="5" class="muted">No auctions yet. Open a deal and choose “Run a live auction”, or click + New auction.</td></tr>'}</table></div>`, 'auctions'));
    });

    const form = (a, deals) => {
      const v = k => esc(a[k] ?? '');
      return `<div class="grid">
        <label>Deal<select name="deal_id"><option value="">— none —</option>${deals.map(x => `<option value="${x.id}" ${+a.deal_id === x.id ? 'selected' : ''}>${esc(x.sheet?.headline || x.address)}</option>`).join('')}</select></label>
        <label>Auction title (shown publicly — no street address)<input name="title" required value="${v('title')}"></label>
        <label>Bidding opens (Central)<input type="datetime-local" name="starts_at" required value="${fmtLocal(a.starts_at)}"></label>
        <label>Bidding closes (Central)<input type="datetime-local" name="ends_at" required value="${fmtLocal(a.scheduled_end)}"></label>
        <label>Starting bid<input name="starting_bid" required inputmode="numeric" value="${v('starting_bid')}"></label>
        <label>Bid increment<input name="increment" required inputmode="numeric" value="${v('increment') || 1000}"></label>
        <label>Reserve (blank = no reserve, kept private)<input name="reserve" inputmode="numeric" value="${v('reserve')}"></label>
        <label>Soft close${['0', '60', '120', '180', '300'].reduce((s, o) => s.replace('</select>', `<option value="${o}" ${String(a.soft_close_sec ?? 120) === o ? 'selected' : ''}>${o === '0' ? 'Off — fixed end time' : `Last ${o / 60} min extends`}</option></select>`), '<select name="soft_close_sec"></select>')}</label>
        <label>Earnest money<input name="earnest" placeholder="$5,000" value="${v('earnest')}"></label>
        <label>Close by<input name="closing_by" placeholder="January 30, 2027" value="${v('closing_by')}"></label>
        <label>Buyer's premium<input name="premium" placeholder="none" value="${v('premium')}"></label>
        <label>Auctioneer name + TN license # (required to publish)<input name="auctioneer" value="${v('auctioneer')}"></label>
      </div>
      <label style="margin-top:12px">Auction terms (placeholders in {braces} fill in from the fields above; have your attorney approve)<textarea name="terms" style="min-height:320px;font-size:13px">${esc(a.terms || TERMS_TEMPLATE)}</textarea></label>
      <label style="margin-top:10px;display:flex;gap:8px;align-items:center"><input type="checkbox" name="published" style="width:auto;min-height:0" ${a.published ? 'checked' : ''}> Published (shows on the investor site; bidding opens automatically at the start time)</label>`;
    };
    const dealsList = async () => (await q('select id, address, sheet from deals order by created_at desc limit 200')).rows;
    function readForm(b) {
      const starts = parseLocal(b.starts_at), ends = parseLocal(b.ends_at);
      const f = { deal_id: +b.deal_id || null, title: clean(b.title, 160), starts_at: starts, ends_at: ends, starting_bid: dollars(b.starting_bid), increment: dollars(b.increment) || 1000,
        reserve: dollars(b.reserve) || null, soft_close_sec: [0, 60, 120, 180, 300].includes(+b.soft_close_sec) ? +b.soft_close_sec : 120,
        earnest: clean(b.earnest, 60), closing_by: clean(b.closing_by, 60), premium: clean(b.premium, 120), auctioneer: clean(b.auctioneer, 200), terms: clean(b.terms, 20000), published: b.published === 'on' };
      const err = !f.title ? 'Add a title.' : !starts || !ends ? 'Set the opening and closing times.' : ends <= starts ? 'Closing time must be after the opening time.' : !f.starting_bid ? 'Set a starting bid.'
        : f.published && !f.auctioneer ? 'Add the licensed auctioneer before publishing.' : null;
      return { f, err };
    }

    r.get('/auctions/new', async (req, res) => {
      const deals = await dealsList(), d = deals.find(x => x.id === +req.query.deal);
      const { rows: [full] } = d ? await q('select * from deals where id = $1', [d.id]) : { rows: [] };
      const start = new Date(Date.now() + 7 * 864e5); start.setUTCMinutes(0, 0, 0);
      const a = { deal_id: d?.id, title: d ? (d.sheet?.headline || `${full.city} investment property`) : '', starts_at: start, scheduled_end: new Date(start.getTime() + 3600e3), starting_bid: full?.facts?.price ? Math.round(+full.facts.price * 0.85 / 1000) * 1000 : '', increment: 1000, soft_close_sec: 120 };
      res.send(page(req, 'Auctions', `<p class="muted" style="margin:0"><a href="/admin/auctions">← Auctions</a></p><h1>New live auction</h1><form class="card" method="post" action="/admin/auctions">${form(a, deals)}<button style="margin-top:12px">Create auction</button></form>`, 'auctions'));
    });
    r.post('/auctions', async (req, res) => {
      const { f, err } = readForm(req.body || {});
      if (err) return res.status(400).send(page(req, 'Auctions', `<h1>New live auction</h1><p class="pill late">${esc(err)}</p><form class="card" method="post" action="/admin/auctions">${form({ ...f, scheduled_end: f.ends_at }, await dealsList())}<button style="margin-top:12px">Create auction</button></form>`, 'auctions'));
      const { rows: [a] } = await q(`insert into auctions (deal_id, title, status, published, starts_at, ends_at, scheduled_end, starting_bid, increment, reserve, soft_close_sec, earnest, closing_by, premium, auctioneer, terms)
        values ($1,$2,$3,$4,$5,$6,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) returning id`,
        [f.deal_id, f.title, f.published ? 'scheduled' : 'draft', f.published, f.starts_at, f.ends_at, f.starting_bid, f.increment, f.reserve, f.soft_close_sec, f.earnest, f.closing_by, f.premium, f.auctioneer, f.terms]);
      res.redirect(`/admin/auction/${a.id}`);
    });

    r.get('/auction/:id', async (req, res) => {
      const id = +req.params.id || 0;
      const { rows: [a] } = await q('select * from auctions where id = $1', [id]);
      if (!a) return res.sendStatus(404);
      const { rows: bidders } = await q('select * from auction_bidders where auction_id = $1 order by paddle', [id]);
      const { rows: bids } = await q('select b.*, p.paddle, p.name from auction_bids b join auction_bidders p on p.id = b.bidder_id where b.auction_id = $1 order by b.id desc limit 300', [id]);
      const pub = `${DEALS}/auction/${id}`, locked = ['live', 'ended', 'canceled'].includes(a.status);
      const actBtn = (path, label, confirmText, cls = '') => `<form method="post" action="/admin/auction/${id}/${path}" ${confirmText ? `onsubmit="return confirm('${esc(confirmText)}')"` : ''}><button class="${cls}">${label}</button></form>`;
      res.send(page(req, 'Auction', `<p class="muted" style="margin:0"><a href="/admin/auctions">← Auctions</a></p>
      <h1>${esc(a.title)} ${pill(a.status)}</h1>
      <div class="row" style="margin-bottom:14px">${a.published ? `<a href="${pub}" target="_blank">Open the public auction page</a>` : '<span class="pill">Not published</span>'}${a.deal_id ? ` · <a href="/admin/deal/${a.deal_id}">Deal</a>` : ''}</div>
      <div class="two">
        <div class="card"><h2 style="margin-top:0">Live</h2>
          <div class="kpis" style="margin:0 0 12px"><a><b id="k-high">—</b>High bid</a><a><b id="k-clock">—</b><span id="k-lab">Time left</span></a><a><b id="k-n">0</b>Bids · bidders</a></div>
          <p class="muted" id="k-res"></p>
          <div class="row">
            <a class="btn" href="/admin/auction/${id}/broadcast">📱 Go live from my phone</a>
            ${a.status === 'scheduled' || (a.status === 'draft' && a.published) ? actBtn('start', 'Open bidding now', 'Open bidding now? The end time stays the same unless it already passed.', 'btn2') : ''}
            ${a.status === 'live' ? actBtn('extend', '+5 minutes', '', 'btn2') : ''}
            ${a.status === 'live' ? actBtn('end', 'End now', 'End the auction now and award it to the high bidder?', 'btn2') : ''}
            ${!['ended', 'canceled'].includes(a.status) ? actBtn('cancel', 'Cancel auction', 'Cancel this auction? No one will win.', 'btn2') : ''}
            ${a.status !== 'live' ? actBtn('delete', 'Delete auction', 'Delete this auction for good? Its bidders, bids, page and video recording are removed. This cannot be undone.', 'btn2') : ''}
          </div>
          ${a.published && !['ended', 'canceled'].includes(a.status) ? `<form method="post" action="/admin/auction/${id}/announce" style="margin-top:12px" onsubmit="return confirm('Email every investor on the list (and text those who opted in) about this auction?')"><button class="btn2">Announce to the investor list</button></form>` : ''}
        </div>
        <div class="card"><h2 style="margin-top:0">Bidders (${bidders.length})</h2><div class="scroll"><table><tr><th>#</th><th>Bidder</th><th></th></tr>
          ${bidders.map(p => `<tr><td><b>${p.paddle}</b></td><td>${esc(p.name)}${p.company ? ` · ${esc(p.company)}` : ''}<br><span class="muted"><a href="tel:${esc(p.phone.replace(/\D/g, ''))}">${esc(p.phone)}</a> · ${esc(p.email)}</span>${p.blocked ? ' <span class="pill late">blocked</span>' : ''}</td><td>${actBtn(`bidder/${p.id}/${p.blocked ? 'unblock' : 'block'}`, p.blocked ? 'Unblock' : 'Block', p.blocked ? '' : `Block paddle #${p.paddle}? Their bids stop counting.`, 'btn2 sm')}</td></tr>`).join('') || '<tr><td colspan="3" class="muted">No one has registered yet.</td></tr>'}</table></div></div>
      </div>
      <div class="card"><h2 style="margin-top:0">Bids (${bids.length})</h2><div class="scroll"><table><tr><th>Time</th><th>Paddle</th><th>Amount</th><th></th></tr>
        ${bids.map(b => `<tr style="${b.voided ? 'text-decoration:line-through;color:#8a9a9c' : ''}"><td>${esc(new Date(b.created_at).toLocaleTimeString('en-US', { timeZone: TZ }))}</td><td>#${b.paddle} ${esc(b.name)}</td><td><b>${usd(b.amount)}</b></td><td>${b.voided ? `voided by ${esc(b.voided_by)}` : a.status !== 'ended' ? actBtn(`bid/${b.id}/void`, 'Void', `Void the ${usd(b.amount)} bid from #${b.paddle}?`, 'btn2 sm') : ''}</td></tr>`).join('') || '<tr><td colspan="4" class="muted">No bids yet.</td></tr>'}</table></div></div>
      <form class="card" method="post" action="/admin/auction/${id}"><h2 style="margin-top:0">Settings</h2>${locked ? '<p class="muted">Bidding has started, so prices, times and terms are locked. You can still change the title and publish setting.</p>' : ''}${form(a, await dealsList())}<button style="margin-top:12px">Save</button></form>
      <script>(function(){const usd=n=>'$'+Math.round(n).toLocaleString('en-US');let S,off=0;const $=i=>document.getElementById(i);
       const es=new EventSource('/auction/${id}/events');let last=null;
       es.onmessage=e=>{S=JSON.parse(e.data);off=Date.parse(S.now)-Date.now();$('k-high').textContent=S.high?usd(S.high.amount)+' #'+S.high.paddle:'—';$('k-n').textContent=S.bidCount+' · '+S.bidders;$('k-res').textContent='Reserve: '+S.reserve+(S.onAir?' · 🔴 video on air':'')+(S.result?' · Result: '+S.result:'');
        const k=S.bidCount+'/'+S.bidders+'/'+S.status;if(last&&k!==last)setTimeout(()=>location.reload(),800);last=k};
       setInterval(()=>{if(!S)return;const t=Math.max(0,Date.parse(S.status==='scheduled'?S.startsAt:S.endsAt)-Date.now()-off);$('k-lab').textContent=S.status==='scheduled'?'Opens in':S.status==='live'?'Time left':S.status;
        $('k-clock').textContent=['scheduled','live'].includes(S.status)?Math.floor(t/36e5)+':'+String(Math.floor(t%36e5/6e4)).padStart(2,'0')+':'+String(Math.floor(t%6e4/1e3)).padStart(2,'0'):'—'},500)})()</script>`, 'auctions'));
    });

    r.post('/auction/:id', async (req, res) => {
      const id = +req.params.id || 0;
      const { rows: [a] } = await q('select * from auctions where id = $1', [id]);
      if (!a) return res.sendStatus(404);
      const { f, err } = readForm(req.body || {});
      if (['live', 'ended', 'canceled'].includes(a.status)) {
        await q('update auctions set title = $2, published = $3 where id = $1', [id, f.title || a.title, f.published]);
      } else {
        if (err) return res.status(400).send(page(req, 'Auction', `<p class="pill late">${esc(err)}</p><p><a href="/admin/auction/${id}">Back</a></p>`, 'auctions'));
        await q(`update auctions set deal_id=$2, title=$3, published=$4, status=$5, starts_at=$6, ends_at=$7, scheduled_end=$7, starting_bid=$8, increment=$9, reserve=$10, soft_close_sec=$11, earnest=$12, closing_by=$13, premium=$14, auctioneer=$15, terms=$16 where id=$1`,
          [id, f.deal_id, f.title, f.published, f.published ? 'scheduled' : 'draft', f.starts_at, f.ends_at, f.starting_bid, f.increment, f.reserve, f.soft_close_sec, f.earnest, f.closing_by, f.premium, f.auctioneer, f.terms]);
      }
      broadcast(id).catch(() => {});
      res.redirect(`/admin/auction/${id}`);
    });

    r.post('/auction/:id/start', async (req, res) => {
      const id = +req.params.id || 0;
      await q(`update auctions set status = 'live', published = true, starts_at = least(starts_at, now()), ends_at = greatest(ends_at, now() + interval '10 minutes'), scheduled_end = greatest(scheduled_end, now() + interval '10 minutes')
        where id = $1 and status in ('draft','scheduled') and auctioneer <> ''`, [id]);
      broadcast(id).catch(() => {}); res.redirect(`/admin/auction/${id}`);
    });
    r.post('/auction/:id/extend', async (req, res) => {
      const id = +req.params.id || 0;
      await q(`update auctions set ends_at = ends_at + interval '5 minutes' where id = $1 and status = 'live'`, [id]);
      broadcast(id).catch(() => {}); res.redirect(`/admin/auction/${id}`);
    });
    r.post('/auction/:id/end', async (req, res) => {
      const id = +req.params.id || 0;
      await q(`update auctions set ends_at = now() where id = $1 and status = 'live'`, [id]);
      await finish(id).catch(e => console.error(e)); res.redirect(`/admin/auction/${id}`);
    });
    r.post('/auction/:id/cancel', async (req, res) => {
      const id = +req.params.id || 0;
      await q(`update auctions set status = 'canceled', result = 'canceled', on_air = false, ended_at = now() where id = $1 and status <> 'ended'`, [id]);
      broadcast(id).catch(() => {}); res.redirect(`/admin/auction/${id}`);
    });
    r.post('/auction/:id/delete', async (req, res) => {
      const id = +req.params.id || 0;
      const { rows: [a] } = await q('select * from auctions where id = $1', [id]);
      if (!a) return res.redirect('/admin/auctions');
      if (a.status === 'live') return res.status(409).send(page(req, 'Auction', `<p class="pill late">End or cancel the auction before deleting it.</p><p><a href="/admin/auction/${id}">Back</a></p>`, 'auctions'));
      await q('delete from auctions where id = $1', [id]);
      const set = listeners.get(id); if (set) { for (const r2 of set) { try { r2.end(); } catch { /* closed */ } } listeners.delete(id); }
      await deleteLiveInput(a.cf_uid);
      res.redirect('/admin/auctions');
    });
    r.post('/auction/:id/bid/:bid/void', async (req, res) => {
      const id = +req.params.id || 0;
      await q(`update auction_bids set voided = true, voided_by = $3 where id = $2 and auction_id = $1`, [id, +req.params.bid || 0, req.user.name]);
      broadcast(id).catch(() => {}); res.redirect(`/admin/auction/${id}`);
    });
    r.post('/auction/:id/bidder/:b/:act', async (req, res) => {
      const id = +req.params.id || 0;
      await q(`update auction_bidders set blocked = $3 where id = $2 and auction_id = $1`, [id, +req.params.b || 0, req.params.act === 'block']);
      broadcast(id).catch(() => {}); res.redirect(`/admin/auction/${id}`);
    });
    r.post('/auction/:id/announce', async (req, res) => {
      const id = +req.params.id || 0;
      const { rows: [a] } = await q('select * from auctions where id = $1 and published', [id]);
      if (!a) return res.redirect(`/admin/auction/${id}`);
      const url = `${DEALS}/auction/${id}`, { rows } = await q('select * from buyers where not opted_out');
      let n = 0;
      for (const b of rows) {
        let ok = false;
        if (b.email) ok = !!(await sendEmail({ to: b.email, subject: `Live auction ${when(a.starts_at)}: ${a.title}`, text: `${a.title}\n\nLive online auction with video from the house.\nBidding opens: ${when(a.starts_at)}\nStarting bid: ${usd(a.starting_bid)}${a.reserve ? '' : ' — no reserve'}\n\nWatch, register and bid: ${url}\n\nYou're receiving this because you joined the ${INVESTOR_BRAND} buyers list. Reply "remove" to unsubscribe.` })).ok || ok;
        if (b.sms_consent && b.phone) ok = !!(await sendSms(b.phone, `${INVESTOR_BRAND} live auction ${when(a.starts_at)}: ${a.title}, starting at ${usd(a.starting_bid)}. Watch and bid: ${url} Reply STOP to opt out.`)).ok || ok;
        if (ok) n++;
      }
      await alertEmail(`Auction announced to ${n} investors`, [a.title, url]);
      res.redirect(`/admin/auction/${id}`);
    });

    // ---- phone broadcast page ----
    r.get('/auction/:id/broadcast', async (req, res) => {
      const id = +req.params.id || 0;
      let { rows: [a] } = await q('select * from auctions where id = $1', [id]);
      if (!a) return res.sendStatus(404);
      let problem = '';
      if (!a.cf_whip && cfReady()) { try { await createLiveInput(a); ({ rows: [a] } = await q('select * from auctions where id = $1', [id])); } catch (e) { problem = e.message; } }
      if (!cfReady()) problem = 'Live video needs CF_ACCOUNT_ID and CF_STREAM_TOKEN set on Render (Cloudflare Stream).';
      res.send(`<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><meta name="robots" content="noindex"><title>Go live · ${esc(a.title)}</title>
<style>*{box-sizing:border-box}body{margin:0;background:#000;color:#fff;font:15px system-ui,-apple-system,sans-serif;height:100dvh;overflow:hidden}
video{position:fixed;inset:0;width:100%;height:100%;object-fit:cover}
.top,.bot{position:fixed;left:0;right:0;padding:12px max(12px,env(safe-area-inset-left));background:linear-gradient(#000a,#0000);display:flex;gap:10px;align-items:center;z-index:2}
.top{top:0}.bot{bottom:0;background:linear-gradient(#0000,#000c);flex-direction:column;align-items:stretch;padding-bottom:max(16px,env(safe-area-inset-bottom))}
a{color:#fff}.st{font-weight:800;letter-spacing:.05em}.live{background:#c62828;padding:3px 9px;border-radius:6px}
.bid{font-size:30px;font-weight:800;line-height:1.1}.sm{opacity:.85;font-size:13px}
.btns{display:flex;gap:10px}button{flex:1;min-height:56px;border:0;border-radius:14px;font:800 17px system-ui;cursor:pointer}
.go{background:#c62828;color:#fff}.stop{background:#fff;color:#c62828}.flip{background:#ffffff26;color:#fff;flex:0 0 72px}
.err{background:#fbe3dc;color:#8f241e;padding:10px;border-radius:10px;font-weight:600}</style></head><body>
<video id="pv" playsinline autoplay muted></video>
<div class="top"><a href="/admin/auction/${id}">✕</a><span class="st" id="st">OFF AIR</span><span style="margin-left:auto" class="sm" id="viewers"></span></div>
<div class="bot">
  ${problem ? `<div class="err">${esc(problem)}</div>` : ''}
  <div><div class="sm" id="lab">High bid</div><div class="bid" id="high">—</div><div class="sm" id="clock"></div></div>
  <div class="btns"><button class="flip" id="flip" title="Switch camera">⟲</button><button class="go" id="go" ${a.cf_whip ? '' : 'disabled'}>Go live</button></div>
  <div class="sm">Hold the phone sideways. Keep this screen open while live — the screen stays awake. Wi-Fi at the house is best.</div>
</div>
<script>${RTC_JS}
(function(){const WHIP=${JSON.stringify(a.cf_whip || '')},ID=${id};let pc=null,stream=null,session=null,facing='environment',lock=null,S=null,off=0;
const $=i=>document.getElementById(i),usd=n=>'$'+Math.round(n).toLocaleString('en-US');
async function cam(){if(stream)stream.getTracks().forEach(t=>t.stop());stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:facing,width:{ideal:1280},height:{ideal:720},frameRate:{ideal:30}},audio:{echoCancellation:true,noiseSuppression:true}});$('pv').srcObject=stream;
 if(pc){for(const s of pc.getSenders()){const t=stream.getTracks().find(x=>x.kind===(s.track&&s.track.kind));if(t)await s.replaceTrack(t)}}}
async function air(on){const b=new URLSearchParams({on:on?'1':''});await fetch('/admin/auction/'+ID+'/onair',{method:'POST',body:b}).catch(()=>{})}
async function goLive(){$('go').disabled=true;$('st').textContent='CONNECTING…';try{if(!stream)await cam();
 pc=new RTCPeerConnection({iceServers:await nuIce(),bundlePolicy:'max-bundle'});
 for(const t of stream.getTracks()){const tr=pc.addTransceiver(t,{direction:'sendonly',streams:[stream]});if(t.kind==='video')nuVp8(tr)}
 pc.onconnectionstatechange=()=>{const s=pc&&pc.connectionState;if(s==='connected'){$('st').innerHTML='<span class="live">● LIVE</span>';air(true)}if(s==='failed'||s==='disconnected'){$('st').textContent='RECONNECTING…';retry()}};
 session=await nuExchange(pc,WHIP);try{lock=await navigator.wakeLock.request('screen')}catch(e){}
 $('go').textContent='Stop';$('go').className='stop';$('go').disabled=false;$('go').onclick=stop}catch(e){$('st').textContent='COULD NOT CONNECT';alert('Could not go live: '+e.message);cleanup();$('go').disabled=false}}
let retrying=false;async function retry(){if(retrying)return;retrying=true;cleanup(true);setTimeout(async()=>{retrying=false;await goLive()},2000)}
function cleanup(keepCam){if(session)fetch(session,{method:'DELETE'}).catch(()=>{});session=null;if(pc)try{pc.close()}catch(e){}pc=null;if(!keepCam&&lock){lock.release().catch(()=>{});lock=null}}
async function stop(){if(!confirm('Stop the live video?'))return;cleanup();air(false);$('st').textContent='OFF AIR';$('go').textContent='Go live';$('go').className='go';$('go').onclick=goLive}
$('go').onclick=goLive;$('flip').onclick=async()=>{facing=facing==='environment'?'user':'environment';try{await cam()}catch(e){alert(e.message)}};
document.addEventListener('visibilitychange',async()=>{if(document.visibilityState==='visible'&&session&&!lock){try{lock=await navigator.wakeLock.request('screen')}catch(e){}}});
window.addEventListener('pagehide',()=>{if(session){navigator.sendBeacon('/admin/auction/'+ID+'/onair',new URLSearchParams({on:''}))}});
cam().catch(e=>{$('st').textContent='ALLOW CAMERA ACCESS'});
const es=new EventSource('/auction/'+ID+'/events');es.onmessage=e=>{S=JSON.parse(e.data);off=Date.parse(S.now)-Date.now();$('high').textContent=S.high?usd(S.high.amount)+'  #'+S.high.paddle:usd(S.startingBid)+' start';$('lab').textContent=S.status==='live'?'High bid':S.status;$('viewers').textContent=S.bidCount+' bids · '+S.bidders+' bidders'};
setInterval(()=>{if(!S||!['live','scheduled'].includes(S.status))return $('clock').textContent='';const t=Math.max(0,Date.parse(S.status==='live'?S.endsAt:S.startsAt)-Date.now()-off);$('clock').textContent=(S.status==='live'?'Ends in ':'Opens in ')+Math.floor(t/6e4)+':'+String(Math.floor(t%6e4/1e3)).padStart(2,'0')},500);
})();
</script></body></html>`);
    });
    r.post('/auction/:id/onair', async (req, res) => {
      const id = +req.params.id || 0;
      await q(`update auctions set on_air = $2 where id = $1`, [id, !!req.body?.on && true]);
      broadcast(id).catch(() => {}); res.json({ ok: true });
    });
  };
}

export const auctionHealth = () => ({ video: cfReady(), turn: !!(env.CF_TURN_KEY_ID && env.CF_TURN_TOKEN), sms: smsReady(), email: emailReady() });
