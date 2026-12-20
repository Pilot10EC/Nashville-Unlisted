// Free member accounts on Nashville Unlisted: anyone can sign up and post a Tennessee deal.
// Posts wait for review in Boaz (Deals) before they go public.
import express from 'express';
import crypto from 'node:crypto';
import { q } from './db.js';
import { esc } from './admin.js';
import { alertSms, alertEmail, sendEmail, normalizePhone, API, DEALS, INVESTOR_BRAND } from './notify.js';

export async function migrateMembers() {
  await q(`
    create table if not exists members (
      id serial primary key,
      created_at timestamptz not null default now(),
      name text not null,
      company text,
      email text not null,
      phone text,
      pass_hash text not null,
      blocked boolean not null default false
    );
    create unique index if not exists members_email_uq on members (lower(email));
    alter table deals add column if not exists member_id int references members(id) on delete set null;
    alter table deals add column if not exists status text;
    alter table deals add column if not exists state text;
    alter table deals add column if not exists zip text;
    alter table deals add column if not exists review_note text;
    create table if not exists member_resets (
      token_hash text primary key,
      member_id int not null references members(id) on delete cascade,
      expires_at timestamptz not null,
      used_at timestamptz
    );
  `);
}

// Tennessee ZIP codes run 37010–38589.
export const isTnZip = z => /^\d{5}$/.test(String(z || '')) && +z >= 37010 && +z <= 38589;
const STATES = 'AL|AK|AZ|AR|CA|CO|CT|DE|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TX|UT|VT|VA|WA|WV|WI|WY|DC|Alabama|Alaska|Arizona|Arkansas|California|Colorado|Connecticut|Delaware|Florida|Georgia|Hawaii|Idaho|Illinois|Indiana|Iowa|Kansas|Kentucky|Louisiana|Maine|Maryland|Massachusetts|Michigan|Minnesota|Mississippi|Missouri|Montana|Nebraska|Nevada|New Hampshire|New Jersey|New Mexico|New York|North Carolina|North Dakota|Ohio|Oklahoma|Oregon|Pennsylvania|Rhode Island|South Carolina|South Dakota|Texas|Utah|Vermont|Virginia|Washington|West Virginia|Wisconsin|Wyoming';
// A state written after a comma at the end of the address or city, e.g. "Bowling Green, KY" or "..., Georgia 30301".
const OTHER_STATES = new RegExp(`,\\s*(${STATES})\\.?(\\s+\\d{5}(-\\d{4})?)?\\s*$`, 'i');

const hashPw = pw => { const salt = crypto.randomBytes(16).toString('hex'); return `${salt}:${crypto.scryptSync(pw, salt, 64).toString('hex')}`; };
const checkPw = (pw, stored) => { const [salt, h] = String(stored).split(':'); if (!salt || !h) return false; const a = crypto.scryptSync(pw, salt, 64), b = Buffer.from(h, 'hex'); return a.length === b.length && crypto.timingSafeEqual(a, b); };
const secret = () => 'member:' + (process.env.SESSION_SECRET || crypto.createHash('sha256').update('nu:' + (process.env.ADMIN_PASSWORD || '')).digest('hex'));
const sign = v => crypto.createHmac('sha256', secret()).update(v).digest('base64url');
const makeCookie = id => { const v = `${id}.${Date.now() + 60 * 864e5}`; return `${v}.${sign(v)}`; };
function readCookie(req) {
  const m = (req.get('cookie') || '').match(/(?:^|;\s*)nu_m=([^;]+)/); if (!m) return null;
  const [id, exp, sig] = decodeURIComponent(m[1]).split('.'); const good = sign(`${id}.${exp}`);
  if (!sig || sig.length !== good.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(good))) return null;
  return +exp > Date.now() ? +id : null;
}
const secure = () => process.env.NODE_ENV === 'development' ? '' : ' Secure;';
const setCookie = (res, val, maxAge) => res.set('Set-Cookie', `nu_m=${val}; Path=/post; HttpOnly;${secure()} SameSite=Lax; Max-Age=${maxAge}`);

const clean = (v, n) => String(v ?? '').trim().slice(0, n);
const num = v => String(v || '').replace(/[$,\s]/g, '').slice(0, 12);
const STATUS = { pending: ['Waiting for review', ''], approved: ['Live', 'on'], rejected: ['Not approved', 'off'], withdrawn: ['Withdrawn', ''], under_contract: ['Under contract', ''] };

const css = `<style>.box{background:#f3f6f6;border-radius:14px;padding:18px;margin:16px 0}form.f{display:grid;gap:12px}form.f label{display:grid;gap:4px;font-weight:700;font-size:14px}form.f input,form.f select,form.f textarea{font:16px "Public Sans",system-ui,sans-serif;padding:10px 12px;border:1px solid #cfd8d8;border-radius:10px;width:100%;min-height:46px;background:#fff}form.f textarea{min-height:100px}.g2{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:12px}.btnp{background:#0f6b6b;color:#fff;border:0;border-radius:10px;padding:12px 18px;font:700 16px "Public Sans",system-ui,sans-serif;cursor:pointer;min-height:48px;text-decoration:none;display:inline-flex;align-items:center;justify-content:center}.btns{background:#fff;color:#0f6b6b;border:1px solid #0f6b6b}.chk{display:flex!important;gap:10px;align-items:flex-start;font-weight:400!important}.chk input{width:auto!important;min-height:0!important;margin-top:5px}.err{background:#fbe3dc;color:#8f241e;border-radius:10px;padding:10px 14px}.msg{background:#d5efe9;color:#0b5151;border-radius:10px;padding:10px 14px}.two{display:grid;grid-template-columns:1fr 1fr;gap:24px}@media(max-width:760px){.two{grid-template-columns:1fr}}table{border-collapse:collapse;width:100%}td,th{text-align:left;padding:10px 8px;border-bottom:1px solid #e6ecec;vertical-align:top}.pill{display:inline-block;padding:2px 10px;border-radius:999px;font-size:13px;font-weight:700;background:#e6ecec}.pill.on{background:#d5efe9;color:#0b5151}.pill.off{background:#fbe3dc;color:#8f241e}.top{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap}</style>`;

export function membersRouter({ page, upload, prepImage, writeDealSheet, aiReady }) {
  const r = express.Router();
  r.use(express.urlencoded({ extended: false, limit: '200kb' }));
  r.use((req, res, next) => { res.set('X-Robots-Tag', 'noindex'); next(); });
  const view = (title, body) => page(title, css + body);

  const tries = new Map();
  const tooMany = (req, key, max = 8) => {
    const k = key + req.ip, now = Date.now(), a = (tries.get(k) || []).filter(t => now - t < 3600e3);
    a.push(now); tries.set(k, a); return a.length > max;
  };

  async function me(req) {
    const id = readCookie(req);
    if (!id) return null;
    const { rows: [m] } = await q('select id, name, company, email, phone, blocked from members where id = $1', [id]);
    return m && !m.blocked ? m : null;
  }

  // ---- landing: sign up or log in ----
  const landing = (err = '', vals = {}, tab = 'signup') => view('Post a deal', `<p class="crumb"><a href="${DEALS}">${INVESTOR_BRAND} Deals</a> · Post a deal</p>
    <h1>Post your Tennessee deal free. No subscription required.</h1>
    <p class="lede">Wholesalers, agents and owners: put your off-market Tennessee deal in front of our buyers list at no cost. Sign up, post the deal with photos, and we review it, usually within a business day.</p>
    <ul><li><b>100% free: no subscription, no listing fees, no credit card</b></li><li>Free to sign up and free to post as many deals as you have</li><li>Tennessee properties only</li><li>Buyers contact you directly. We don't take a cut.</li><li>Every post is reviewed before it goes live</li></ul>
    ${err ? `<p class="err">${esc(err)}</p>` : ''}
    <div class="two">
      <div class="box"><h2 style="margin-top:0">Create a free account</h2><p class="fine" style="margin-top:-6px">No subscription and no credit card. Ever.</p><form class="f" method="post" action="/post/signup">
        <label>Your name<input name="name" required autocomplete="name" value="${esc(vals.name)}"></label>
        <label>Company (optional)<input name="company" autocomplete="organization" value="${esc(vals.company)}"></label>
        <label>Email<input name="email" type="email" required autocomplete="email" value="${esc(vals.email)}"></label>
        <label>Mobile (buyers will call or text this)<input name="phone" type="tel" required autocomplete="tel" value="${esc(vals.phone)}"></label>
        <label>Password (8 or more characters)<input name="password" type="password" required minlength="8" autocomplete="new-password"></label>
        <label class="chk"><input type="checkbox" name="terms" required> <span>I agree to post only Tennessee properties I have under contract or written permission to market, and to describe them honestly.</span></label>
        <button class="btnp">Create my free account</button></form></div>
      <div class="box"><h2 style="margin-top:0">Already have an account?</h2><form class="f" method="post" action="/post/login">
        <label>Email<input name="email" type="email" required autocomplete="email" value="${tab === 'login' ? esc(vals.email) : ''}"></label>
        <label>Password<input name="password" type="password" required autocomplete="current-password"></label>
        <button class="btnp btns">Log in</button></form>
        <p class="fine"><a href="/post/forgot">Forgot your password?</a></p></div>
    </div>`);

  r.get('/', async (req, res) => {
    const m = await me(req);
    if (!m) return res.send(landing());
    const { rows } = await q(`select id, created_at, address, city, facts, sheet, status, published, review_note from deals where member_id = $1 order by created_at desc`, [m.id]);
    const flash = { posted: 'Thanks! Your deal is in. We review every post, usually within a business day, and you can see its status below.', welcome: `Welcome, ${m.name.split(' ')[0]}. Your account is ready. Post your first deal.`, withdrawn: 'Deal withdrawn. It is no longer shown to buyers.', pw: 'Your new password is saved, and you are signed in.' }[req.query.m] || '';
    res.send(view('My deals', `<div class="top"><p class="crumb" style="margin:0"><a href="${DEALS}">${INVESTOR_BRAND} Deals</a> · My deals</p><form method="post" action="/post/logout" style="margin:0"><button class="btnp btns" style="min-height:38px;padding:6px 14px;font-size:14px">Log out</button></form></div>
      <div class="top"><h1>My deals</h1><a class="btnp" href="/post/new">+ Post a deal</a></div>
      ${flash ? `<p class="msg">${esc(flash)}</p>` : ''}
      ${rows.length ? `<table><tr><th>Deal</th><th>Price</th><th>Status</th><th></th></tr>${rows.map(d => {
        const [label, cls] = STATUS[d.status] || STATUS.pending;
        return `<tr><td><b>${esc(d.sheet?.headline || d.address)}</b><br><span class="fine">${esc(d.address)}${d.city ? `, ${esc(d.city)}` : ''} · posted ${new Date(d.created_at).toLocaleDateString('en-US', { timeZone: 'America/Chicago' })}</span>${d.review_note ? `<br><span class="fine"><b>Note from our team:</b> ${esc(d.review_note)}</span>` : ''}</td>
        <td>${d.facts.price ? '$' + Number(d.facts.price).toLocaleString('en-US') : ''}</td>
        <td><span class="pill ${cls}">${label}</span>${d.published ? `<br><a href="${API}/deal/${d.id}" target="_blank">View public page</a>` : ''}</td>
        <td>${['pending', 'approved'].includes(d.status) ? `<form method="post" action="/post/deal/${d.id}/withdraw" onsubmit="return confirm('Take this deal down? Buyers will no longer see it.')"><button class="btnp btns" style="min-height:36px;padding:4px 12px;font-size:14px">Withdraw</button></form>` : ''}</td></tr>`;
      }).join('')}</table>` : `<div class="box"><p style="margin-top:0"><b>No deals yet.</b> Post your first Tennessee deal. It takes about five minutes.</p><a class="btnp" href="/post/new">Post a deal</a></div>`}
      <p class="fine">Signed in as ${esc(m.email)}. Buyers who see your deals contact you at ${esc(m.phone || 'the number on your account')}.</p>`));
  });

  r.post('/signup', async (req, res) => {
    const b = req.body || {};
    if (tooMany(req, 'su', 6)) return res.status(429).send(landing('Too many tries. Please wait a bit and try again.', b));
    const name = clean(b.name, 100), email = clean(b.email, 200).toLowerCase(), phone = clean(b.phone, 40), pw = String(b.password || '');
    if (!name || !/^\S+@\S+\.\S+$/.test(email) || !normalizePhone(phone)) return res.status(400).send(landing('Please enter your name, a valid email and a mobile number.', b));
    if (pw.length < 8) return res.status(400).send(landing('Choose a password with at least 8 characters.', b));
    if (b.terms !== 'on') return res.status(400).send(landing('Please check the box to agree to the posting rules.', b));
    try {
      const { rows: [m] } = await q('insert into members (name, company, email, phone, pass_hash) values ($1,$2,$3,$4,$5) returning id', [name, clean(b.company, 100), email, phone, hashPw(pw)]);
      setCookie(res, makeCookie(m.id), 60 * 86400);
      alertSms([`New deal-poster sign-up (${INVESTOR_BRAND})`, name, clean(b.company, 100), `Email: ${email}`, `Phone: ${phone}`].filter(Boolean).join('\n'), process.env.BUYER_ALERT_SMS).catch(() => {});
      sendEmail({ to: email, subject: `Welcome to ${INVESTOR_BRAND}`, text: `Hi ${name.split(' ')[0]},\n\nYour free ${INVESTOR_BRAND} account is ready. Post a Tennessee deal any time:\n\n${API}/post\n\nWe review every post, usually within a business day, and email you when it goes live. Buyers who are interested contact you directly at ${phone}.\n\n${INVESTOR_BRAND}\n${DEALS}` }).catch(() => {});
      res.redirect('/post?m=welcome');
    } catch (e) {
      if (e.code === '23505') return res.status(409).send(landing('That email already has an account. Log in on the right.', b, 'login'));
      console.error(e); res.status(500).send(landing('Something went wrong. Please try again.', b));
    }
  });

  r.post('/login', async (req, res) => {
    const b = req.body || {}, email = clean(b.email, 200).toLowerCase();
    if (tooMany(req, 'li', 10)) return res.status(429).send(landing('Too many tries. Please wait a bit and try again.', b, 'login'));
    const { rows: [m] } = await q('select id, pass_hash, blocked from members where lower(email) = $1', [email]);
    if (!m || !checkPw(String(b.password || ''), m.pass_hash)) return res.status(401).send(landing('Wrong email or password.', b, 'login'));
    if (m.blocked) return res.status(403).send(landing('This account cannot post deals. Please contact us.', b, 'login'));
    setCookie(res, makeCookie(m.id), 60 * 86400);
    res.redirect('/post');
  });

  r.post('/logout', (req, res) => { setCookie(res, '', 0); res.redirect('/post'); });

  // ---- password reset by email ----
  const simple = (title, inner) => view(title, `<p class="crumb"><a href="/post">Post a deal</a> · ${esc(title)}</p><h1>${esc(title)}</h1><div class="box" style="max-width:520px">${inner}</div>`);
  const forgotForm = (msg = '') => simple('Reset your password', `${msg}<form class="f" method="post" action="/post/forgot"><label>Email on your account<input name="email" type="email" required autocomplete="email"></label><button class="btnp">Email me a reset link</button></form>`);
  r.get('/forgot', (req, res) => res.send(forgotForm()));
  r.post('/forgot', async (req, res) => {
    if (tooMany(req, 'fg', 5)) return res.status(429).send(forgotForm('<p class="err">Too many tries. Please wait a bit and try again.</p>'));
    const email = clean(req.body?.email, 200).toLowerCase();
    const done = '<p class="msg">If that email has an account, a reset link is on its way. It works for 1 hour. Check your spam folder if you don\'t see it.</p>';
    const { rows: [m] } = await q('select id, name, email, blocked from members where lower(email) = $1', [email]);
    if (!m || m.blocked) return res.send(forgotForm(done));
    const token = crypto.randomBytes(32).toString('base64url');
    await q(`insert into member_resets (token_hash, member_id, expires_at) values ($1,$2, now() + interval '1 hour')`, [crypto.createHash('sha256').update(token).digest('hex'), m.id]);
    const link = `${API}/post/reset?t=${token}`;
    const r2 = await sendEmail({ to: m.email, subject: `Reset your ${INVESTOR_BRAND} password`,
      text: `Hi ${m.name.split(' ')[0]},\n\nSomeone asked to reset the password for your ${INVESTOR_BRAND} account. To choose a new password, open this link within 1 hour:\n\n${link}\n\nIf you didn't ask for this, you can ignore this email. Your password won't change.\n\n${INVESTOR_BRAND}\n${DEALS}` });
    if (!r2.ok) console.error('reset email not sent', r2.error || r2.skipped);
    res.send(forgotForm(done));
  });
  const findReset = async t => {
    if (!t) return null;
    const { rows: [x] } = await q(`select * from member_resets where token_hash = $1 and used_at is null and expires_at > now()`, [crypto.createHash('sha256').update(String(t)).digest('hex')]);
    return x || null;
  };
  const resetForm = (t, msg = '') => simple('Choose a new password', `${msg}<form class="f" method="post" action="/post/reset"><input type="hidden" name="t" value="${esc(t)}"><label>New password (8 or more characters)<input name="password" type="password" required minlength="8" autocomplete="new-password"></label><button class="btnp">Save new password</button></form>`);
  const expired = () => simple('Link expired', '<p style="margin-top:0">That reset link has expired or was already used.</p><a class="btnp" href="/post/forgot">Send a new link</a>');
  r.get('/reset', async (req, res) => (await findReset(req.query.t)) ? res.send(resetForm(req.query.t)) : res.status(400).send(expired()));
  r.post('/reset', async (req, res) => {
    const t = String(req.body?.t || ''), pw = String(req.body?.password || '');
    const x = await findReset(t);
    if (!x) return res.status(400).send(expired());
    if (pw.length < 8) return res.status(400).send(resetForm(t, '<p class="err">Choose a password with at least 8 characters.</p>'));
    await q('update members set pass_hash = $1 where id = $2', [hashPw(pw), x.member_id]);
    await q('update member_resets set used_at = now() where member_id = $1 and used_at is null', [x.member_id]);
    setCookie(res, makeCookie(x.member_id), 60 * 86400);
    res.redirect('/post?m=pw');
  });

  // everything below needs a signed-in member
  r.use(async (req, res, next) => {
    const m = await me(req);
    if (!m) return res.redirect('/post');
    req.member = m; next();
  });

  const fields = [['beds', 'Beds'], ['baths', 'Baths'], ['sqft', 'Sq ft'], ['year', 'Year built'], ['price', 'Asking price'], ['arv', 'ARV (after-repair value)'], ['repairs', 'Repair estimate'], ['rent', 'Rent estimate (optional)']];
  const form = (err = '', v = {}) => view('Post a deal', `<p class="crumb"><a href="/post">My deals</a> · Post a deal</p><h1>Post a Tennessee deal</h1>
    ${err ? `<p class="err">${esc(err)}</p>` : ''}
    <form class="f" method="post" action="/post/new" enctype="multipart/form-data">
      <div class="box" style="margin:0"><h2 style="margin-top:0">Where is it?</h2><div class="g2">
        <label style="grid-column:1/-1">Street address (kept private, shared only with serious buyers)<input name="address" required value="${esc(v.address)}" placeholder="123 Main St"></label>
        <label>City<input name="city" required value="${esc(v.city)}" placeholder="Gallatin"></label>
        <label>State<select name="state"><option value="TN" selected>Tennessee</option></select></label>
        <label>ZIP code<input name="zip" required inputmode="numeric" maxlength="5" pattern="3[78][0-9]{3}" value="${esc(v.zip)}" placeholder="37066"></label>
      </div><p class="fine" style="margin-bottom:0">Tennessee properties only. Out-of-state deals are not accepted.</p></div>
      <div class="box" style="margin:0"><h2 style="margin-top:0">The numbers</h2><div class="g2">${fields.map(([k, l]) => `<label>${l}<input name="${k}" ${['price'].includes(k) ? 'required' : ''} inputmode="${['baths'].includes(k) ? 'decimal' : 'numeric'}" value="${esc(v[k])}"></label>`).join('')}</div></div>
      <label>Showings / access<input name="access" value="${esc(v.access)}" placeholder="e.g. Lockbox, call to schedule; occupied, 24 hours notice"></label>
      <label>About the deal (condition, why it's a deal, closing timeline, earnest money)<textarea name="notes">${esc(v.notes)}</textarea></label>
      <label>Photos (up to 8)<input type="file" name="photos" accept="image/*" multiple></label>
      <label class="chk"><input type="checkbox" name="authority" required> <span>I have this property under contract or have the owner's written permission to market it. If I'm selling my contract rights (an assignment), I'll tell buyers that, as Tennessee law requires.</span></label>
      <label class="chk"><input type="checkbox" name="accurate" required> <span>The information and photos are accurate to the best of my knowledge.</span></label>
      <button class="btnp">Submit for review</button>
      <p class="fine">We review every post, usually within a business day. ${aiReady() ? 'Our AI writes a clean deal sheet from your details and photos, and our team checks it before it goes live.' : ''}</p>
    </form>`);

  r.get('/new', (req, res) => res.send(form()));

  r.post('/new', (req, res, next) => upload.array('photos', 8)(req, res, err => err ? res.status(400).send(form('Photos must be images under 15 MB each, 8 at most.')) : next()), async (req, res) => {
    const b = req.body || {}, m = req.member;
    if (tooMany(req, 'pd', 15)) return res.status(429).send(form('You have posted a lot of deals in the last hour. Please try again later.', b));
    const address = clean(b.address, 200), city = clean(b.city, 80), zip = clean(b.zip, 5);
    if (!address || !city) return res.status(400).send(form('Please enter the street address and city.', b));
    if (b.state !== 'TN' || !isTnZip(zip)) return res.status(400).send(form('We only accept Tennessee properties. Please enter a Tennessee ZIP code (37010 to 38589).', b));
    if (OTHER_STATES.test(address) || OTHER_STATES.test(city) || OTHER_STATES.test(', ' + city)) return res.status(400).send(form('That address looks like it is outside Tennessee. We only accept Tennessee properties.', b));
    if (!num(b.price)) return res.status(400).send(form('Please enter an asking price.', b));
    if (b.authority !== 'on' || b.accurate !== 'on') return res.status(400).send(form('Please check both boxes to confirm you can market this property.', b));
    const facts = { notes: clean(b.notes, 3000), access: clean(b.access, 300) };
    for (const [k] of fields) facts[k] = num(b[k]);
    const { rows: [d] } = await q(`insert into deals (address, city, state, zip, facts, member_id, status, published) values ($1,$2,'TN',$3,$4,$5,'pending',false) returning id`, [address, city, zip, facts, m.id]);
    const images = [];
    for (const f of (req.files || []).filter(f => /^image\//.test(f.mimetype))) {
      try { const img = await prepImage(f.buffer); images.push(img); await q('insert into deal_photos (deal_id, mime, data) values ($1,$2,$3)', [d.id, 'image/jpeg', img]); } catch { /* skip unreadable */ }
    }
    res.redirect('/post?m=posted');
    (async () => {
      if (aiReady()) {
        try {
          const money = v => v ? '$' + Number(v).toLocaleString('en-US') : '';
          const sheet = await writeDealSheet({ images, facts: { City: `${city}, TN ${zip}`, Beds: facts.beds, Baths: facts.baths, 'Sq ft': facts.sqft, 'Year built': facts.year, 'Asking price': money(facts.price), ARV: money(facts.arv), 'Repair estimate': money(facts.repairs), 'Rent estimate': money(facts.rent), Notes: facts.notes } });
          await q('update deals set sheet = $1 where id = $2', [sheet, d.id]);
        } catch (e) { console.error('member deal sheet', e.message); }
      }
      const link = API ? `${API}/admin/deal/${d.id}` : '';
      await alertSms([`New member deal to review (${INVESTOR_BRAND})`, `${address}, ${city} TN ${zip}`, `Asking: $${Number(facts.price).toLocaleString('en-US')}`, `Posted by ${m.name}${m.company ? `, ${m.company}` : ''} ${m.phone || ''}`, link].filter(Boolean).join('\n'), process.env.BUYER_ALERT_SMS).catch(() => {});
      await alertEmail(`Member deal to review: ${address}, ${city}`, [`Posted by: ${m.name}${m.company ? ` (${m.company})` : ''}`, `Email: ${m.email}`, `Phone: ${m.phone}`, `Address: ${address}, ${city}, TN ${zip}`, `Asking: $${facts.price}`, link && `\nReview in Boaz: ${link}`]).catch(() => {});
    })().catch(e => console.error(e));
  });

  r.post('/deal/:id/withdraw', async (req, res) => {
    await q(`update deals set status = 'withdrawn', published = false where id = $1 and member_id = $2`, [+req.params.id || 0, req.member.id]);
    res.redirect('/post?m=withdrawn');
  });

  return r;
}
