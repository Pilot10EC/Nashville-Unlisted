import express from 'express';
import { emailCard } from './email-in.js';
import crypto from 'node:crypto';
import { q } from './db.js';
import { API, BRAND, INVESTOR_BRAND, SITE, CONTACT_NAME, CONTACT_PHONE, alertSms, alertEmail, sendEmail, sendSms, smsReady } from './notify.js';
import { offerCard } from './seller-portal.js';
import { getSchedule, saveSchedule, DAYS, fmtDay, fmtTime, fmtWhen, book, ics, central } from './schedule.js';

export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $ = n => (n || n === 0) && !isNaN(+n) && String(n).trim() !== '' ? '$' + Math.round(+n).toLocaleString('en-US') : (n || '');
const TZ = 'America/Chicago';
const dt = d => d ? new Date(d).toLocaleString('en-US', { timeZone: TZ, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
const day = d => d ? new Date(d).toLocaleDateString('en-US', { timeZone: TZ, weekday: 'short', month: 'short', day: 'numeric' }) : '';
const ago = d => { if (!d) return ''; const m = Math.round((Date.now() - new Date(d)) / 60000); return m < 60 ? `${m}m ago` : m < 1440 ? `${Math.round(m / 60)}h ago` : `${Math.round(m / 1440)}d ago`; };
const ymd = d => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
const hourCT = d => +new Intl.DateTimeFormat('en-US', { timeZone: TZ, hour: 'numeric', hour12: false }).format(d) % 24;
// "YYYY-MM-DD" in Central time -> 9:00am Central that day
function centralMorning(dateStr) {
  const [y, m, dd] = dateStr.split('-').map(Number);
  for (const off of [5, 6]) { const t = new Date(Date.UTC(y, m - 1, dd, 9 + off)); if (ymd(t) === dateStr && hourCT(t) === 9) return t; }
  return new Date(Date.UTC(y, m - 1, dd, 15));
}
const startOfToday = () => new Date(centralMorning(ymd(new Date())).getTime() - 9 * 3600e3);
const plusDays = n => centralMorning(ymd(new Date(Date.now() + n * 864e5)));

export const OPEN = ['new', 'replied', 'contacted', 'walkthrough set', 'offer made', 'under contract', 'nurture'];
export const STATUSES = [...OPEN, 'closed', 'dead'];
const SOURCES = ['website form', '615offer.com', '615buys.com', 'partnership page', 'photo estimator', 'phone call', 'text', 'email', 'referral', 'driving for dollars', 'mailer', 'other'];
const KINDS = ['Call', 'Text', 'Voicemail', 'Email', 'Walkthrough', 'Offer sent', 'Note'];
const STRATS = ['Fix and flip', 'Buy and hold', 'BRRRR', 'New construction / lots', 'Wholesale'];
const CAPS = { 'Under $150K': 150000, '$150K–$250K': 250000, '$250K–$400K': 400000, '$400K+': Infinity };

// ---------- auth ----------
const hashPw = pw => { const salt = crypto.randomBytes(16).toString('hex'); return `${salt}:${crypto.scryptSync(pw, salt, 64).toString('hex')}`; };
const checkPw = (pw, stored) => { const [salt, h] = String(stored).split(':'); if (!salt || !h) return false; const a = crypto.scryptSync(pw, salt, 64), b = Buffer.from(h, 'hex'); return a.length === b.length && crypto.timingSafeEqual(a, b); };
const secret = () => process.env.SESSION_SECRET || crypto.createHash('sha256').update('nu:' + (process.env.ADMIN_PASSWORD || '')).digest('hex');
const sign = v => crypto.createHmac('sha256', secret()).update(v).digest('base64url');
const makeCookie = (uid, days = 30) => { const v = `${uid}.${Date.now() + days * 864e5}`; return `${v}.${sign(v)}`; };
function readCookie(req) {
  const m = (req.get('cookie') || '').match(/(?:^|;\s*)nu_s=([^;]+)/); if (!m) return null;
  const [uid, exp, sig] = decodeURIComponent(m[1]).split('.'); const v = `${uid}.${exp}`, good = sign(v);
  if (!sig || sig.length !== good.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(good))) return null;
  return +exp > Date.now() ? +uid : null;
}
const secure = () => process.env.NODE_ENV === 'development' ? '' : ' Secure;';
const setCookie = (res, val, maxAge) => res.set('Set-Cookie', `nu_s=${val}; Path=/admin; HttpOnly;${secure()} SameSite=Lax; Max-Age=${maxAge}`);
const tries = new Map();

function shell(title, body, user, tab = '') {
  const nav = (href, label, key) => `<a href="${href}" class="${tab === key ? 'on' : ''}">${label}</a>`;
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><link rel="icon" href="https://4neighborshomebuyers.com/img/favicon-64.png"><title>${esc(title)} · Boaz</title>
<style>:root{color-scheme:light}*{box-sizing:border-box;min-width:0}body{margin:0;font:15px/1.5 system-ui,-apple-system,sans-serif;color:#1c2629;background:#f3f6f6}
header{background:#0f6b6b;color:#fff;padding:0 16px;display:flex;gap:4px 18px;align-items:center;flex-wrap:wrap;min-height:56px;position:sticky;top:0;z-index:5}header a{color:#fff;text-decoration:none;font-weight:600;padding:14px 0;opacity:.88}header a:hover,header a.on{opacity:1;box-shadow:inset 0 -3px 0 #f2b705;background:none;color:#fff}header .me{margin-left:auto;font-size:13px;opacity:.85}
main{max-width:1200px;margin:0 auto;padding:20px 16px 70px}h1{font-size:24px;margin:.2em 0 .6em}h2{font-size:18px;margin:1.6em 0 .6em}
.card{background:#fff;border:1px solid #dfe6e6;border-radius:12px;padding:16px;margin-bottom:16px}.scroll{overflow-x:auto}
table{border-collapse:collapse;width:100%;background:#fff}th,td{text-align:left;padding:9px 10px;border-bottom:1px solid #e6ecec;vertical-align:top}th{font-size:12px;color:#4d5b5e;font-weight:600}tr.click:hover td{background:#f7fbfb}
a{color:#0f6b6b}.pill{display:inline-block;padding:2px 9px;border-radius:999px;font-size:12px;font-weight:700;background:#e6ecec;white-space:nowrap}.on{background:#d5efe9;color:#0b5151}.off,.late{background:#fbe3dc;color:#8f241e}.due{background:#fff1c2;color:#6b5200}
input,select,textarea{font:15px system-ui,sans-serif;padding:8px 10px;border:1px solid #cfd8d8;border-radius:8px;width:100%;min-height:42px;background:#fff}textarea{min-height:80px}label{display:grid;gap:4px;font-weight:600;font-size:13px}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:12px}button,.btn{background:#0f6b6b;color:#fff;border:0;border-radius:8px;padding:10px 16px;font-weight:700;cursor:pointer;text-decoration:none;display:inline-flex;align-items:center;justify-content:center;font-size:15px;min-height:42px}.btn2{background:#fff;color:#0f6b6b;border:1px solid #0f6b6b}.sm{min-height:32px;padding:4px 10px;font-size:13px}
.gal{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:8px}.gal img{width:100%;aspect-ratio:4/3;object-fit:cover;border-radius:8px}.muted{color:#4d5b5e}.row{display:flex;gap:10px;flex-wrap:wrap;align-items:center}
.kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin-bottom:18px}.kpis a{display:block;background:#fff;border:1px solid #dfe6e6;border-radius:12px;padding:14px;text-decoration:none;color:#4d5b5e;font-size:13px}.kpis b{display:block;font-size:28px;color:#1c2629;line-height:1.1}.kpis .red b{color:#b8322a}.kpis .yel b{color:#8a6a00}
.pipe{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:18px}.pipe a{background:#fff;border:1px solid #dfe6e6;border-radius:999px;padding:6px 12px;text-decoration:none;color:#1c2629;font-size:13px}.pipe a b{margin-left:5px}
.tl{list-style:none;margin:0;padding:0}.tl li{padding:10px 0;border-bottom:1px solid #e6ecec}.tl .k{font-weight:700}.tl .w{font-size:12px;color:#4d5b5e}.tl div{white-space:pre-line}
.quick{display:flex;gap:6px;flex-wrap:wrap}.quick label{display:flex;align-items:center;gap:6px;font-weight:500;border:1px solid #cfd8d8;border-radius:999px;padding:6px 12px;background:#fff;cursor:pointer}.quick input{width:auto;min-height:0;margin:0}
.two{display:grid;grid-template-columns:minmax(0,1.2fr) minmax(0,1fr);gap:16px}@media(max-width:860px){.two{grid-template-columns:1fr}}
@media(max-width:640px){.hide-sm{display:none}}</style>
</head><body>${user ? `<header><a href="/admin" style="font-weight:800;letter-spacing:.04em;opacity:1;margin-right:6px">BOAZ</a>${nav('/admin', 'Today', 'today')}${nav('/admin/leads', 'Leads', 'leads')}${nav('/admin/visits', 'Home visits', 'visits')}${nav('/admin/leads/new', '+ Add lead', 'add')}${nav('/admin/calls', 'Calls & texts', 'calls')}${nav('/admin/email', 'Email', 'email')}${nav('/admin/buyers', 'Investors', 'buyers')}${nav('/admin/deals', 'Deals', 'deals')}${nav('/admin/auctions', 'Auctions', 'auctions')}${nav('/admin/tc', 'Transactions', 'tc')}${nav('/admin/moses', 'Ask Moses', 'moses')}${nav('/admin/team', 'Team', 'team')}<span class="me">${esc(user.name)} · <a href="/admin/logout" style="padding:0;display:inline">Log out</a></span></header>` : ''}<main>${body}</main></body></html>`;
}

function fuBadge(s) {
  if (!OPEN.includes(s.status)) return '';
  if (!s.next_followup_at) return '<span class="pill late">No follow-up set</span>';
  const t = new Date(s.next_followup_at);
  if (t < startOfToday()) return `<span class="pill late">Overdue · ${day(t)}</span>`;
  if (ymd(t) === ymd(new Date())) return '<span class="pill due">Due today</span>';
  return `<span class="pill">${day(t)}</span>`;
}

function followupPicker(name = 'next', def = '1') {
  const opts = [['0', 'Later today'], ['1', 'Tomorrow'], ['3', '3 days'], ['7', '1 week'], ['14', '2 weeks'], ['30', '1 month'], ['90', '3 months']];
  return `<div class="quick">${opts.map(([v, l]) => `<label><input type="radio" name="${name}" value="${v}" ${v === def ? 'checked' : ''}>${l}</label>`).join('')}<label><input type="radio" name="${name}" value="date">On <input type="date" name="${name}_date" style="min-height:30px;padding:2px 6px;width:auto"></label><label><input type="radio" name="${name}" value="none">No follow-up</label></div>`;
}
function readFollowup(b, name = 'next') {
  const v = b[name];
  if (v === 'none') return null;
  if (v === 'date' && /^\d{4}-\d{2}-\d{2}$/.test(b[`${name}_date`] || '')) return centralMorning(b[`${name}_date`]);
  if (v === '0') return new Date(Date.now() + 3 * 3600e3);
  const n = parseInt(v, 10);
  return isNaN(n) ? plusDays(1) : plusDays(n);
}

// Text conversation card shared by lead and investor pages.
const phone10 = p => String(p || '').replace(/\D/g, '').slice(-10);
const textThread = ({ msgs, them, action, flash, canText, needOk, optedOut, label }) => `<div class="card" id="texts"><h2 style="margin-top:0">Text conversation</h2>
  <div style="max-height:420px;overflow-y:auto;display:flex;flex-direction:column;gap:8px;margin-bottom:12px" id="thread">${msgs.map(m => `<div style="align-self:${m.direction === 'in' ? 'flex-start' : 'flex-end'};max-width:80%;background:${m.direction === 'in' ? '#eef2f2' : '#0f6b6b'};color:${m.direction === 'in' ? '#1c2629' : '#fff'};border-radius:14px;padding:8px 12px;white-space:pre-wrap">${esc(m.body)}<div style="font-size:12px;opacity:.75;margin-top:2px">${m.direction === 'in' ? esc(them) : esc(m.sent_by || 'Automatic text')} · ${dt(m.created_at)}</div></div>`).join('') || '<p class="muted" style="margin:0">No texts yet.</p>'}</div>
  ${flash ? `<p style="margin:0 0 10px;color:${flash === 'ok' ? '#2e7d32' : '#c62828'}"><b>${flash === 'ok' ? 'Text sent and saved to this record.' : `Text not sent: ${esc(flash)}`}</b></p>` : ''}
  ${canText ? `<form method="post" action="${action}" style="display:grid;gap:8px"><textarea name="body" required maxlength="1000" placeholder="Type a text to ${esc(them)}…"></textarea>${needOk ? `<label style="display:flex;gap:8px;align-items:center;font-weight:400"><input type="checkbox" name="ok" value="1" required style="width:18px;height:18px;min-height:0;margin:0"> ${esc(them)} said it's OK to text them</label>` : ''}<div><button>Send text</button></div><p class="muted" style="margin:0;font-size:13px">Sent from the business number. Replies come back here automatically.</p></form>`
    : `<p class="muted" style="margin:0">${optedOut ? `${label[0].toUpperCase() + label.slice(1)} opted out of texts.` : !smsReady() ? 'Texting is not set up on the server.' : `Add a phone number to text ${label}.`}</p>`}</div>
  <script>const th = document.getElementById('thread'); if (th) th.scrollTop = th.scrollHeight;</script>`;
const leadRow = (s, pick) => `<tr class="click">${pick ? `<td style="width:28px"><input type="checkbox" name="ids" value="${s.id}" form="bulkdel" style="width:18px;height:18px;min-height:0;margin:2px 0 0" aria-label="Select lead"></td>` : ''}<td><a href="/admin/lead/${s.id}"><b>${esc(s.address)}</b></a>${s.name ? `<br><span class="muted">${esc(s.name)}</span>` : ''}</td><td><a href="tel:${esc(String(s.phone || '').replace(/\D/g, ''))}">${esc(s.phone)}</a></td><td><span class="pill">${esc(s.status)}</span></td><td>${fuBadge(s)}</td><td class="hide-sm">${esc(s.source)}<br><span class="muted">${ago(s.created_at)}</span></td><td class="hide-sm">${s.last_contacted_at ? ago(s.last_contacted_at) : '<span class="muted">never</span>'}</td><td class="hide-sm">${esc(s.assigned_to || '')}</td></tr>`;
const leadTable = (rows, pick = false) => `<div class="scroll"><table><tr>${pick ? '<th><input type="checkbox" style="width:18px;height:18px;min-height:0;margin:0" aria-label="Select all" onclick="document.querySelectorAll(\'input[name=ids]\').forEach(c => c.checked = this.checked)"></th>' : ''}<th>Property</th><th>Phone</th><th>Status</th><th>Next follow-up</th><th class="hide-sm">Source</th><th class="hide-sm">Last contact</th><th class="hide-sm">Owner</th></tr>${rows.map(x => leadRow(x, pick)).join('')}</table></div>`;

const visitTable = (rows, cancel = true) => `<div class="scroll"><table><tr><th>When</th><th>Property</th><th>Seller</th>${cancel ? '<th></th>' : ''}</tr>${rows.map(v => `<tr><td><b>${fmtDay(v.starts_at)}</b><br>${fmtTime(v.starts_at)} – ${fmtTime(v.ends_at)}</td><td>${v.seller_id ? `<a href="/admin/lead/${v.seller_id}"><b>${esc(v.address)}</b></a>` : '<span class="muted">—</span>'}</td><td>${esc(v.name || '')}${v.phone ? `<br><a href="tel:${esc(String(v.phone).replace(/\D/g, ''))}">${esc(v.phone)}</a>` : ''}</td>${cancel ? `<td><form method="post" action="/admin/visit/${v.id}/cancel" onsubmit="return confirm('Cancel this visit and free up the time? Call the seller to let them know.')"><button class="btn2 sm">Cancel visit</button></form></td>` : ''}</tr>`).join('')}</table></div>`;
const TIMES = Array.from({ length: 31 }, (_, i) => { const m = 360 + i * 30; return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; });
const tLabel = t => { const [h, m] = t.split(':').map(Number); return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`; };
const sel = (name, opts, cur) => `<select name="${name}">${opts.map(([v, l]) => `<option value="${v}" ${String(v) === String(cur) ? 'selected' : ''}>${l}</option>`).join('')}</select>`;

const teamBtn = id => `<form method="post" action="/admin/lead/${id}/text-team" style="margin:0"><button class="btn2">Text to Ryan</button></form>`;

export async function logActivity({ sellerId = null, buyerId = null, user = 'System', kind, body = '' }) {
  await q('insert into activities (seller_id, buyer_id, user_name, kind, body) values ($1,$2,$3,$4,$5)', [sellerId, buyerId, user, kind, body]);
}

// Daily digest, once each morning after 7am Central: everything due today, overdue or missing a follow-up.
export async function digest(sendEmail) {
  const to = process.env.ALERT_EMAIL; if (!to) return;
  const today = ymd(new Date());
  if (hourCT(new Date()) < 7) return;
  const { rows: [st] } = await q(`select value from settings where key = 'digest'`);
  if (st?.value === today) return;
  await q(`insert into settings (key, value) values ('digest', $1) on conflict (key) do update set value = excluded.value`, [today]);
  const { rows } = await q(`select * from sellers where status = any($1) and (next_followup_at is null or next_followup_at < $2) order by next_followup_at nulls first`, [OPEN, plusDays(1)]);
  if (!rows.length) return;
  const lines = rows.map(s => `• ${s.address} (${s.status}) — ${s.next_followup_at ? `due ${day(s.next_followup_at)}` : 'NO follow-up set'}${s.phone ? ` — ${s.phone}` : ''}\n  ${API}/admin/lead/${s.id}`);
  await sendEmail({ brand: 'sellers', to, subject: `[${BRAND}] ${rows.length} lead${rows.length > 1 ? 's' : ''} to follow up today`, text: `Good morning. These leads need a follow-up today:\n\n${lines.join('\n')}\n\nOpen the tracker: ${API}/admin` });
}

export function adminRouter(d) {
  const r = express.Router();
  r.use(express.urlencoded({ extended: false, limit: '200kb' }));
  r.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

  // ---------- login ----------
  const userCount = async () => (await q('select count(*)::int n from users')).rows[0].n;
  const loginPage = (msg = '', first = false, next = '') => shell('Log in', `<div class="card" style="max-width:420px;margin:8vh auto"><img src="https://4neighborshomebuyers.com/img/logo-teal-sm.png" alt="${BRAND}" style="width:100%;height:auto;display:block;margin-bottom:8px"><p style="text-align:center;font-weight:800;letter-spacing:.08em;color:#0f6b6b;margin:0">BOAZ</p><p class="muted">${first ? 'First-time setup: create your login. Enter the ADMIN_PASSWORD from Render as the setup code.' : 'Log in to see your leads and investors.'}</p>${msg ? `<p class="pill late">${esc(msg)}</p>` : ''}
    <form method="post" action="/admin/login${next ? `?next=${encodeURIComponent(next)}` : ''}" style="display:grid;gap:12px">${first ? '<label>Your name<input name="name" required autocomplete="name"></label>' : ''}<label>Email<input name="email" type="email" required autocomplete="username"></label><label>${first ? 'Setup code' : 'Password'}<input name="password" type="password" required autocomplete="${first ? 'off' : 'current-password'}"></label>${first ? '<label>Choose your password (8+ characters)<input name="newpass" type="password" minlength="8" required autocomplete="new-password"></label>' : ''}<button>${first ? 'Create my login' : 'Log in'}</button></form>${first ? '' : '<p style="text-align:center;margin:14px 0 0"><a href="/admin/reset">Forgot password?</a></p>'}</div>`);

  r.get('/login', async (req, res) => res.send(loginPage('', (await userCount()) === 0, String(req.query.next || ''))));
  r.post('/login', async (req, res) => {
    const k = req.ip, now = Date.now(), list = (tries.get(k) || []).filter(t => now - t < 15 * 60e3);
    if (list.length >= 10) return res.status(429).send(loginPage('Too many attempts. Wait 15 minutes and try again.'));
    list.push(now); tries.set(k, list);
    const b = req.body || {}, email = String(b.email || '').trim().toLowerCase(), pw = String(b.password || '');
    const nextUrl = String(req.query.next || ''), dest = nextUrl.startsWith('/admin') && !nextUrl.startsWith('//') ? nextUrl : '/admin';
    if ((await userCount()) === 0) {
      const code = process.env.ADMIN_PASSWORD || '';
      if (!code || pw !== code) return res.status(401).send(loginPage('That setup code is not right.', true));
      if (String(b.newpass || '').length < 8) return res.status(400).send(loginPage('Choose a password with at least 8 characters.', true));
      const { rows: [u] } = await q('insert into users (name, email, pass_hash) values ($1,$2,$3) returning id', [String(b.name || 'Owner').slice(0, 60), email, hashPw(String(b.newpass))]);
      setCookie(res, makeCookie(u.id), 30 * 86400); return res.redirect('/admin');
    }
    const { rows: [u] } = await q('select * from users where lower(email) = $1', [email]);
    if (!u || !checkPw(pw, u.pass_hash)) return res.status(401).send(loginPage('Wrong email or password.', false, nextUrl));
    tries.delete(k); setCookie(res, makeCookie(u.id), 30 * 86400); res.redirect(dest);
  });
  r.get('/logout', (req, res) => { setCookie(res, '', 0); res.redirect('/admin/login'); });

  // ---------- password reset with the setup code (ADMIN_PASSWORD on Render) ----------
  const resetPage = (msg = '') => shell('Reset password', `<div class="card" style="max-width:420px;margin:8vh auto"><p style="text-align:center;font-weight:800;letter-spacing:.08em;color:#0f6b6b;margin:0 0 8px">BOAZ</p><h1 style="font-size:20px">Reset your password</h1>
    <p class="muted">You need the setup code: in Render, open <b>nashville-unlisted-api</b> → <b>Environment</b> and copy the value of <b>ADMIN_PASSWORD</b>.</p>${msg ? `<p class="pill late">${esc(msg)}</p>` : ''}
    <form method="post" action="/admin/reset" style="display:grid;gap:12px"><label>Email<input name="email" type="email" required autocomplete="username"></label><label>Setup code<input name="code" type="password" required autocomplete="off"></label><label>New password (8+ characters)<input name="newpass" type="password" minlength="8" required autocomplete="new-password"></label><button>Set new password and log in</button></form>
    <p style="text-align:center;margin:14px 0 0"><a href="/admin/login">Back to log in</a></p></div>`);
  r.get('/reset', (req, res) => res.send(resetPage()));
  r.post('/reset', async (req, res) => {
    const k = 'reset:' + req.ip, now = Date.now(), list = (tries.get(k) || []).filter(t => now - t < 15 * 60e3);
    if (list.length >= 5) return res.status(429).send(resetPage('Too many attempts. Wait 15 minutes and try again.'));
    list.push(now); tries.set(k, list);
    const b = req.body || {}, email = String(b.email || '').trim().toLowerCase(), code = String(b.code || ''), np = String(b.newpass || '');
    const setup = process.env.ADMIN_PASSWORD || '';
    const okCode = setup && code.length === setup.length && crypto.timingSafeEqual(Buffer.from(code), Buffer.from(setup));
    if (!okCode) return res.status(401).send(resetPage('That setup code is not right.'));
    if (np.length < 8) return res.status(400).send(resetPage('Choose a password with at least 8 characters.'));
    const { rows: [u] } = await q('update users set pass_hash = $2 where lower(email) = $1 returning id', [email, hashPw(np)]);
    if (!u) return res.status(404).send(resetPage('No Boaz login uses that email.'));
    tries.delete(k); setCookie(res, makeCookie(u.id), 30 * 86400); res.redirect('/admin');
  });

  r.use(async (req, res, next) => {
    const uid = readCookie(req);
    const u = uid && (await q('select id, name, email from users where id = $1', [uid])).rows[0];
    if (!u) return req.method === 'GET' ? res.redirect(`/admin/login?next=${encodeURIComponent(req.originalUrl)}`) : res.redirect('/admin/login');
    req.user = u; next();
  });
  const page = (req, title, body, tab) => shell(title, body, req.user, tab);

  // ---------- Today ----------
  r.get('/', async (req, res) => {
    const sot = startOfToday(), tomorrow = plusDays(1), weekOut = new Date(Date.now() + 8 * 864e5);
    const { rows: open } = await q('select * from sellers where status = any($1) order by next_followup_at nulls first, created_at desc', [OPEN]);
    const fresh = open.filter(s => !s.last_contacted_at && ['new', 'replied'].includes(s.status));
    const freshIds = new Set(fresh.map(s => s.id));
    const rest = open.filter(s => !freshIds.has(s.id));
    const overdue = rest.filter(s => s.next_followup_at && new Date(s.next_followup_at) < sot);
    const today = rest.filter(s => s.next_followup_at && new Date(s.next_followup_at) >= sot && new Date(s.next_followup_at) < tomorrow);
    const none = rest.filter(s => !s.next_followup_at);
    const upcoming = rest.filter(s => s.next_followup_at && new Date(s.next_followup_at) >= tomorrow && new Date(s.next_followup_at) < weekOut);
    const { rows: counts } = await q('select status, count(*)::int n from sellers group by status');
    const cnt = Object.fromEntries(counts.map(c => [c.status, c.n]));
    const { rows: [bc] } = await q(`select count(*)::int n, count(*) filter (where created_at > now() - interval '7 days')::int wk from buyers`);
    const chip = (name, ok) => `<span class="pill ${ok ? 'on' : 'off'}">${name}: ${ok ? 'on' : 'not set up'}</span>`;
    const { rows: visits } = await q(`select a.*, s.address, s.name, s.phone from appointments a left join sellers s on s.id = a.seller_id where a.status = 'booked' and a.ends_at > now() and a.starts_at < now() + interval '8 days' order by a.starts_at`);
    const { rows: tcDue } = await q(`select t.title, t.due, t.deal_id, d.address from tc_tasks t join tc_deals d on d.id = t.deal_id where t.done_at is null and t.due <= $1 and d.stage <> all($2) order by t.due limit 50`, [ymd(new Date()), ['closed', 'canceled']]).catch(() => ({ rows: [] }));
    // Extra counts for the buckets. Each query falls back to zero if its table isn't there yet.
    const one = (sql, p = []) => q(sql, p).then(r => r.rows[0] || {}).catch(() => ({}));
    const [lc, tx, dl, au, tc] = await Promise.all([
      one(`select count(*) filter (where created_at >= $1)::int today, count(*) filter (where created_at > now() - interval '7 days')::int week, count(*) filter (where created_at > now() - interval '30 days')::int month, count(*) filter (where status = 'replied')::int replied from sellers`, [sot]),
      one(`select count(*) filter (where direction = 'in')::int inn, count(*) filter (where direction = 'out')::int outt from messages where created_at > now() - interval '7 days'`),
      one(`select count(*) filter (where published)::int live, count(*) filter (where status = 'pending')::int pending from deals`),
      one(`select count(*) filter (where status in ('scheduled','live'))::int upcoming, count(*) filter (where status = 'live')::int live from auctions`),
      one(`select count(*) filter (where stage <> all($1))::int active, count(*) filter (where stage = 'closed' and closed_at > now() - interval '90 days')::int closed90 from tc_deals`, [['closed', 'canceled']])]);
    const { rows: srcs } = await q(`select source, count(*)::int n from sellers where created_at > now() - interval '30 days' group by source order by n desc limit 6`);
    const tcLate = tcDue.filter(k => k.due < ymd(new Date())).length;
    const first = String(req.user.name || '').split(' ')[0];
    const hr = +new Date().toLocaleString('en-US', { timeZone: 'America/Chicago', hour: 'numeric', hour12: false });
    const greet = hr < 12 ? 'Good morning' : hr < 17 ? 'Good afternoon' : 'Good evening';
    const dateStr = new Date().toLocaleDateString('en-US', { timeZone: 'America/Chicago', weekday: 'long', month: 'long', day: 'numeric' });
    const C = { red: '#d64541', amber: '#e3a008', orange: '#ea7a2b', blue: '#3b6fd8', purple: '#7b5bd6', teal: '#0f8c8c', green: '#2e9a5b', gray: '#8a99a8', pink: '#d24f9a', navy: '#2d4a7a' };
    // A bucket either opens a list on this page (panel) or links to another page (href).
    const bucket = (label, n, color, { panel, href, sub, alert } = {}) => {
      const hot = alert && n > 0, attrs = panel ? `href="#${panel}" data-panel="${panel}"` : `href="${href}"`;
      return `<a class="bk${hot ? ' hot' : ''}" ${attrs} style="--c:${color}"><small>${label}</small><strong>${n ?? 0}</strong>${sub ? `<span>${sub}</span>` : ''}</a>`;
    };
    const group = (title, subtitle, color, buckets) => `<section class="grp" style="--g:${color}"><div class="gh"><h2>${title}</h2><p>${subtitle}</p></div><div class="bks">${buckets.join('')}</div></section>`;
    const panel = (id, title, rows, empty) => `<div class="pnl card" id="${id}" hidden><div class="row" style="justify-content:space-between;margin-bottom:8px"><h2 style="margin:0">${title} (${rows.length})</h2><a href="#" data-close class="muted">Close</a></div>${rows.length ? leadTable(rows) : `<p class="muted" style="margin:0">${empty}</p>`}</div>`;
    const stColor = { new: C.red, replied: C.purple, contacted: C.blue, 'walkthrough set': C.amber, 'offer made': C.orange, 'under contract': C.teal, nurture: C.gray, closed: C.green, dead: '#b0b8c1' };
    const allClear = !fresh.length && !overdue.length && !today.length && !none.length;
    res.send(page(req, 'Today', `<style>
.hero{background:linear-gradient(120deg,#0f6b6b,#13817f);color:#fff;border-radius:16px;padding:22px 24px;margin-bottom:18px;display:flex;justify-content:space-between;align-items:center;gap:14px;flex-wrap:wrap}.hero h1{margin:0;font-size:26px;color:#fff}.hero p{margin:2px 0 0;opacity:.88}.hero .btn{background:#fff;color:#0f6b6b}.hero .btn2{background:transparent;color:#fff;border-color:#ffffffaa}
.grp{background:#fff;border:1px solid #e1e8e8;border-radius:15px;padding:14px;margin-bottom:14px;border-top:4px solid var(--g)}.gh{display:flex;align-items:baseline;gap:6px 14px;flex-wrap:wrap;margin:0 0 10px}.gh h2{margin:0;font-size:17px}.gh p{margin:0;color:#5f6f72;font-size:13px}
.bks{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:9px}@media(max-width:1100px){.bks{grid-template-columns:repeat(3,minmax(0,1fr))}}@media(max-width:560px){.bks{grid-template-columns:repeat(2,minmax(0,1fr))}}
.bk{display:flex;flex-direction:column;gap:2px;min-height:92px;padding:10px 12px;border:1px solid #e1e8e8;border-left:4px solid var(--c);border-radius:11px;background:#fff;text-decoration:none;color:#1c2629;transition:box-shadow .15s,background .15s}.bk:hover{background:#f7fafa;box-shadow:0 2px 10px #0f2b2b12}.bk.sel{background:#f1f7f7;box-shadow:inset 0 0 0 2px var(--c)}
.bk small{font-size:12.5px;color:#4d5b5e;font-weight:600;line-height:1.3}.bk strong{font-size:30px;line-height:1.1;color:#1c2629}.bk span{font-size:12px;color:#6b7a7d}.bk.hot{background:color-mix(in srgb,var(--c) 9%,#fff)}.bk.hot strong{color:var(--c)}
.ok{background:#e9f6ef;border:1px solid #bfe3cd;color:#1f6b40;border-radius:12px;padding:10px 14px;margin-bottom:14px;font-weight:600}
</style>
    <div class="hero"><div><h1>${greet}${first ? `, ${esc(first)}` : ''}</h1><p>${dateStr} · ${fresh.length + overdue.length + today.length} lead${fresh.length + overdue.length + today.length === 1 ? '' : 's'} to work today</p></div><div class="row"><a class="btn" href="/admin/leads/new">+ Add lead</a><a class="btn btn2" href="/admin/leads">All leads</a></div></div>
    ${allClear ? '<div class="ok">You\'re all caught up. Every lead has been contacted and has a next step.</div>' : ''}
    ${group('Follow-ups', 'What needs a call or text today. Tap a bucket to see the list.', C.red, [
      bucket('New — not contacted', fresh.length, C.red, { panel: 'p-new', alert: true, sub: 'Call these first' }),
      bucket('Overdue', overdue.length, C.red, { panel: 'p-overdue', alert: true }),
      bucket('Due today', today.length, C.amber, { panel: 'p-today', alert: true }),
      bucket('No follow-up set', none.length, C.orange, { panel: 'p-none', alert: true }),
      bucket('Coming up this week', upcoming.length, C.blue, { panel: 'p-week' }),
      bucket('Sellers replied', lc.replied, C.purple, { href: '/admin/leads?status=replied', alert: true, sub: 'Waiting on you' })])}
    ${panel('p-new', 'New leads — call these first', fresh, 'Every new lead has been contacted.')}
    ${panel('p-overdue', 'Overdue', overdue, 'Nothing overdue.')}
    ${panel('p-today', 'Due today', today, 'Nothing else due today.')}
    ${panel('p-none', 'No follow-up set', none, 'Every open lead has a next step.')}
    ${panel('p-week', 'Coming up this week', upcoming, 'Nothing scheduled this week.')}
    ${group('Seller pipeline', 'Every lead by stage. Tap one to open the list.', C.teal, STATUSES.map(st => bucket(st[0].toUpperCase() + st.slice(1), cnt[st] || 0, stColor[st] || C.gray, { href: `/admin/leads?status=${encodeURIComponent(st)}` })))}
    ${group('Lead flow', 'How many sellers are coming in, and from where.', C.blue, [
      bucket('New today', lc.today, C.blue, { href: '/admin/leads' }),
      bucket('Last 7 days', lc.week, C.blue, { href: '/admin/leads?all=1' }),
      bucket('Last 30 days', lc.month, C.navy, { href: '/admin/leads?all=1' }),
      bucket('Texts received', tx.inn, C.purple, { href: '/admin/leads', sub: 'Last 7 days' }),
      bucket('Texts sent', tx.outt, C.purple, { href: '/admin/leads', sub: 'Last 7 days' }),
      bucket('Top source', srcs[0]?.n || 0, C.teal, { href: '/admin/leads?all=1', sub: srcs[0] ? esc(srcs[0].source) + ' · 30 days' : 'No leads yet' })])}
    ${group('Visits & transactions', 'Appointments on the calendar and deals under contract.', C.amber, [
      bucket('Home visits this week', visits.length, C.amber, { panel: 'p-visits' }),
      bucket('Walkthroughs set', cnt['walkthrough set'] || 0, C.amber, { href: '/admin/leads?status=walkthrough%20set' }),
      bucket('Offers out', cnt['offer made'] || 0, C.orange, { href: '/admin/leads?status=offer%20made' }),
      bucket('Active transactions', tc.active, C.teal, { href: '/admin/tc' }),
      bucket('TC tasks due', tcDue.length, tcLate ? C.red : C.amber, { panel: 'p-tc', alert: true, sub: tcLate ? `${tcLate} overdue` : '' }),
      bucket('Closed', tc.closed90, C.green, { href: '/admin/tc', sub: 'Last 90 days' })])}
    <div class="pnl card" id="p-visits" hidden><div class="row" style="justify-content:space-between;margin-bottom:8px"><h2 style="margin:0">Home visits this week (${visits.length})</h2><a href="#" data-close class="muted">Close</a></div>${visits.length ? visitTable(visits, false) : '<p class="muted" style="margin:0">No visits booked this week.</p>'}</div>
    <div class="pnl card" id="p-tc" hidden><div class="row" style="justify-content:space-between;margin-bottom:8px"><h2 style="margin:0">Transaction tasks due (${tcDue.length})</h2><a href="#" data-close class="muted">Close</a></div>${tcDue.length ? `<div class="scroll"><table><tr><th>Due</th><th>Task</th><th>Property</th></tr>${tcDue.map(k => `<tr><td>${k.due < ymd(new Date()) ? '<span class="pill late">Overdue</span>' : '<span class="pill due">Today</span>'}</td><td>${esc(k.title)}</td><td><a href="/admin/tc/${k.deal_id}">${esc(k.address)}</a></td></tr>`).join('')}</table></div>` : '<p class="muted" style="margin:0">No tasks due.</p>'}</div>
    ${group('Investors & deals', 'Buyers list, deals on the site and auctions.', C.navy, [
      bucket('Investors', bc.n, C.navy, { href: '/admin/buyers' }),
      bucket('New investors', bc.wk, C.blue, { href: '/admin/buyers', sub: 'This week' }),
      bucket('Deals live', dl.live, C.green, { href: '/admin/deals' }),
      bucket('Deals to review', dl.pending, C.pink, { href: '/admin/deals', alert: true, sub: 'Posted by members' }),
      bucket('Auctions coming up', au.upcoming, C.purple, { href: '/admin/auctions' }),
      bucket('Auctions live now', au.live, C.red, { href: '/admin/auctions', alert: true })])}
    <p class="row" style="margin-top:20px">${chip('AI', d.aiReady())} ${chip('Texting', d.smsReady())} ${chip('Email alerts', d.emailReady())}</p>
    <script>
    (() => {
      const show = id => { document.querySelectorAll('.pnl').forEach(p => p.hidden = p.id !== id); document.querySelectorAll('.bk[data-panel]').forEach(b => b.classList.toggle('sel', b.dataset.panel === id));
        const p = id && document.getElementById(id); if (p) p.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); };
      document.querySelectorAll('.bk[data-panel]').forEach(b => b.addEventListener('click', e => { e.preventDefault(); const id = b.dataset.panel, open = !document.getElementById(id).hidden; show(open ? null : id); history.replaceState(null, '', open ? location.pathname : '#' + id); }));
      document.querySelectorAll('[data-close]').forEach(a => a.addEventListener('click', e => { e.preventDefault(); show(null); history.replaceState(null, '', location.pathname); }));
      if (/^#p-/.test(location.hash)) show(location.hash.slice(1));
    })();
    </script>`, 'today'));
  });

  // ---------- Home visits ----------
  r.get('/visits', async (req, res) => {
    const sc = await getSchedule();
    const { rows: visits } = await q(`select a.*, s.address, s.name, s.phone from appointments a left join sellers s on s.id = a.seller_id where a.status = 'booked' and a.ends_at > now() order by a.starts_at`);
    const tOpts = TIMES.map(t => [t, tLabel(t)]);
    const dayRows = DAYS.map((name, i) => { const h = sc.days[i]; return `<tr><td><label style="display:flex;gap:8px;align-items:center;font-weight:600"><input type="checkbox" name="open_${i}" ${h ? 'checked' : ''} style="width:auto;min-height:0">${name}</label></td><td>${sel(`start_${i}`, tOpts, h ? h[0] : '09:00')}</td><td>${sel(`end_${i}`, tOpts, h ? h[1] : '17:00')}</td></tr>`; }).join('');
    const today = new Date().toISOString().slice(0, 10);
    const blocked = sc.blocked.filter(d => d >= today).sort();
    res.send(page(req, 'Home visits', `<h1>Home visits</h1>
    <p class="muted">Sellers request a visit on the website and answer a few screening questions. After you call and qualify them, schedule the visit from their lead page. The seller gets a confirmation text (if they opted in), an email invite (if they gave an email), and a reminder text the day before.</p>
    <div class="card"><h2 style="margin-top:0">Booked visits (${visits.length})</h2>${visits.length ? visitTable(visits) : '<p class="muted">No visits booked yet.</p>'}</div>
    <form class="card" method="post" action="/admin/visits/settings" style="display:grid;gap:14px"><h2 style="margin:0">Visit hours (not used right now)</h2><p class="muted" style="margin:0">Online self-booking is turned off on the website. Sellers request a visit instead and you schedule it from their lead page.</p>
      <div class="scroll"><table><tr><th>Day</th><th>From</th><th>Until</th></tr>${dayRows}</table></div>
      <div class="grid">
        <label>Visit length (incl. drive time)${sel('slotMin', [[30, '30 minutes'], [45, '45 minutes'], [60, '1 hour'], [90, '1½ hours'], [120, '2 hours']], sc.slotMin)}</label>
        <label>Minimum notice${sel('noticeHours', [[2, '2 hours'], [4, '4 hours'], [12, '12 hours'], [18, 'Next day'], [24, '24 hours'], [48, '2 days']], sc.noticeHours)}</label>
        <label>Book up to${sel('aheadDays', [[7, '1 week ahead'], [14, '2 weeks ahead'], [21, '3 weeks ahead'], [30, '1 month ahead'], [60, '2 months ahead']], sc.aheadDays)}</label>
        <label>Visits at the same time${sel('perSlot', [[1, '1 (one of us)'], [2, '2'], [3, '3'], [4, '4 (all of us)']], sc.perSlot)}</label>
      </div>
      <div><b style="font-size:13px">Days off</b><div class="quick" style="margin-top:6px">${blocked.map(d => `<label><input type="checkbox" name="keep" value="${d}" checked>${fmtDay(d + 'T18:00:00Z')}</label>`).join('') || '<span class="muted">None</span>'}</div>
        <label style="margin-top:8px;max-width:260px">Add a day off<input type="date" name="add_block" min="${today}"></label></div>
      <div><button>Save hours</button></div></form>`, 'visits'));
  });
  r.post('/visits/settings', async (req, res) => {
    const b = req.body, sc = await getSchedule(), ok = t => TIMES.includes(t);
    const days = DAYS.map((_, i) => b[`open_${i}`] && ok(b[`start_${i}`]) && ok(b[`end_${i}`]) && b[`start_${i}`] < b[`end_${i}`] ? [b[`start_${i}`], b[`end_${i}`]] : null);
    const pick = (v, list, def) => list.includes(+v) ? +v : def;
    let keep = [].concat(b.keep || []).filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d));
    if (/^\d{4}-\d{2}-\d{2}$/.test(b.add_block || '')) keep.push(b.add_block);
    await saveSchedule({ days, slotMin: pick(b.slotMin, [30, 45, 60, 90, 120], sc.slotMin), noticeHours: pick(b.noticeHours, [2, 4, 12, 18, 24, 48], sc.noticeHours),
      aheadDays: pick(b.aheadDays, [7, 14, 21, 30, 60], sc.aheadDays), perSlot: pick(b.perSlot, [1, 2, 3, 4], sc.perSlot), blocked: [...new Set(keep)].sort() });
    res.redirect('/admin/visits');
  });
  r.post('/visit/:id/cancel', async (req, res) => {
    const { rows: [a] } = await q(`update appointments set status = 'canceled', canceled_by = $2 where id = $1 and status = 'booked' returning *`, [+req.params.id || 0, req.user.name]);
    if (a?.seller_id) {
      await q(`update sellers set next_followup_at = now(), status = case when status = 'walkthrough set' then 'contacted' else status end where id = $1`, [a.seller_id]);
      await logActivity({ sellerId: a.seller_id, user: req.user.name, kind: 'Home visit canceled', body: `Was ${fmtWhen(a.starts_at)}. Call the seller to reschedule.` });
    }
    res.redirect(req.get('referer')?.includes('/admin/lead/') ? `/admin/lead/${a?.seller_id}` : '/admin/visits');
  });

  // ---------- Leads list ----------
  r.get('/leads', async (req, res) => {
    const st = STATUSES.includes(req.query.status) ? req.query.status : '', term = String(req.query.q || '').trim().slice(0, 100), all = req.query.all === '1';
    const where = [], params = [];
    if (st) { params.push(st); where.push(`status = $${params.length}`); } else if (!all) { params.push(OPEN); where.push(`status = any($${params.length})`); }
    if (term) { params.push(`%${term}%`); const p = `$${params.length}`; where.push(`(address ilike ${p} or name ilike ${p} or phone ilike ${p} or email ilike ${p} or notes ilike ${p})`); }
    const { rows } = await q(`select * from sellers ${where.length ? 'where ' + where.join(' and ') : ''} order by next_followup_at nulls first, created_at desc limit 500`, params);
    res.send(page(req, 'Leads', `<h1>Leads</h1><form class="row" style="margin-bottom:14px"><input name="q" value="${esc(term)}" placeholder="Search address, name, phone" style="max-width:300px"><select name="status" style="max-width:200px"><option value="">All open leads</option>${STATUSES.map(s => `<option ${s === st ? 'selected' : ''}>${s}</option>`).join('')}</select><button>Filter</button><a href="/admin/leads?all=1" class="btn btn2">Include closed & dead</a><a href="/admin/export/sellers.csv" class="btn btn2">Export CSV</a></form>${req.query.deleted ? `<p class="card" style="border-left:5px solid #2e7d32">Deleted ${+req.query.deleted || 0} lead${+req.query.deleted === 1 ? '' : 's'}.</p>` : ''}${rows.length ? `<form id="bulkdel" method="post" action="/admin/leads/delete" onsubmit="const n = this.ownerDocument.querySelectorAll('input[name=ids]:checked').length; if (!n) { alert('Check the leads you want to delete first.'); return false; } return confirm('Permanently delete ' + n + ' lead' + (n > 1 ? 's' : '') + '? Their notes, history and photos are deleted too, and any booked home visits are canceled. This cannot be undone.')" style="margin:0 0 10px"><button class="btn2 sm" style="color:#c62828;border-color:#c62828">Delete selected</button></form>` + leadTable(rows, true) : '<p class="muted">No leads match.</p>'}`, 'leads'));
  });

  // ---------- Add lead ----------
  r.get('/leads/new', async (req, res) => {
    const { rows: users } = await q('select name from users order by name');
    res.send(page(req, 'Add lead', `<h1>Add a lead</h1><p class="muted">For calls, texts, referrals or anything that didn't come through the website.</p><form class="card" method="post" action="/admin/leads/new" style="display:grid;gap:12px">
    <div class="grid"><label>Property address<input name="address" required></label><label>Owner name<input name="name" value="${esc(req.query.name || '')}"></label><label>Phone<input name="phone" type="tel" value="${esc(req.query.phone || '')}"></label><label>Email<input name="email" type="email" value="${esc(req.query.email || '')}"></label><label>Source<select name="source">${SOURCES.map(s => `<option ${s === (req.query.email && SOURCES.includes('email') ? 'email' : 'phone call') ? 'selected' : ''}>${s}</option>`).join('')}</select></label><label>Assigned to<select name="assigned_to">${users.map(u => `<option ${u.name === req.user.name ? 'selected' : ''}>${esc(u.name)}</option>`).join('')}</select></label></div>
    <div class="grid"><label>Motivation / situation<input name="motivation" placeholder="Inherited, behind on payments…"></label><label>Timeline<input name="timeline" placeholder="ASAP, 30 days, flexible…"></label><label>Asking price<input name="asking_price"></label></div>
    <label>Notes<textarea name="notes"></textarea></label>
    <label>Next follow-up</label>${followupPicker()}
    <div><button>Save lead</button></div></form>`, 'add'));
  });
  r.post('/leads/new', async (req, res) => {
    const b = req.body, t = (v, n) => String(v || '').trim().slice(0, n);
    if (!t(b.address, 200)) return res.redirect('/admin/leads/new');
    const src = SOURCES.includes(b.source) ? b.source : 'other';
    const { rows: [s] } = await q(`insert into sellers (source, address, phone, name, email, notes, motivation, timeline, asking_price, assigned_to, next_followup_at, status) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'new') returning id`,
      [src, t(b.address, 200), t(b.phone, 40), t(b.name, 100), t(b.email, 200), t(b.notes, 3000), t(b.motivation, 300), t(b.timeline, 100), t(b.asking_price, 40), t(b.assigned_to, 60) || req.user.name, readFollowup(b)]);
    await logActivity({ sellerId: s.id, user: req.user.name, kind: 'Lead added', body: `Source: ${src}` });
    res.redirect(`/admin/lead/${s.id}`);
  });

  // ---------- Lead detail ----------
  r.get('/lead/:id', async (req, res) => {
    const id = +req.params.id || 0;
    const { rows: [s] } = await q('select * from sellers where id = $1', [id]);
    if (!s) return res.sendStatus(404);
    const [{ rows: photos }, { rows: acts }, { rows: msgs }, { rows: users }] = await Promise.all([
      q('select id from seller_photos where seller_id = $1 order by id', [id]),
      q('select created_at, user_name who, kind, body from activities where seller_id = $1', [id]),
      // every text to or from this seller: linked to the lead, or from their number before the lead existed
      q(`select created_at, direction, sent_by, body from messages where seller_id = $1 or (seller_id is null and length($2) = 10 and right(regexp_replace(phone, '\\D', '', 'g'), 10) = $2) order by created_at`, [id, String((await q('select phone from sellers where id = $1', [id])).rows[0]?.phone || '').replace(/\D/g, '').slice(-10)]),
      q('select name from users order by name')]);
    const { rows: lv } = await q(`select * from appointments where seller_id = $1 and status = 'booked' and ends_at > now() order by starts_at`, [id]);
    const tl = acts.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
    const canText = smsReady() && !!String(s.phone || '').replace(/\D/g, '') && !s.opted_out, needOk = !s.sms_consent && !s.replied_at;
    const emailsHtml = await emailCard({ sellerId: id });
    const convo = textThread({ msgs, them: s.name || 'Seller', action: `/admin/lead/${id}/text`, flash: req.query.sms, canText, needOk, optedOut: s.opted_out, label: 'this seller' });
    const e = s.estimate, digits = String(s.phone || '').replace(/\D/g, '');
    const nextStatus = ['new', 'replied'].includes(s.status) ? 'contacted' : s.status;
    res.send(page(req, 'Lead', `<p class="muted" style="margin:0"><a href="/admin/leads">← All leads</a></p><h1 style="margin-bottom:6px">${esc(s.address)}</h1>
    <div class="row" style="margin-bottom:14px"><span class="pill">${esc(s.status)}</span>${fuBadge(s)}<span class="muted">${esc(s.source)} · came in ${dt(s.created_at)}${s.assigned_to ? ` · ${esc(s.assigned_to)}` : ''}</span>${s.opted_out ? '<span class="pill off">Opted out of texts</span>' : ''}${s.lang === 'es' ? '<span class="pill due">Habla español: Spanish speaker</span>' : ''}</div>
    ${lv.map(v => `<div class="card row" style="border-left:5px solid #f2b705;justify-content:space-between"><div><b>Home visit booked:</b> ${fmtWhen(v.starts_at)}</div><form method="post" action="/admin/visit/${v.id}/cancel" onsubmit="return confirm('Cancel this visit? Call the seller to let them know.')"><button class="btn2 sm">Cancel visit</button></form></div>`).join('')}
    ${req.query.visit ? `<p class="card" style="border-left:5px solid ${req.query.visit === 'ok' ? '#2e7d32' : '#c62828'}">${req.query.visit === 'ok' ? 'Home visit scheduled. The seller was sent their confirmation.' : `Visit not scheduled: ${esc(req.query.visit)}`}</p>` : ''}
    ${lv.length ? '' : `<details class="card" ${s.source === 'home visit request' ? 'open' : ''}><summary style="cursor:pointer;font-weight:800;font-size:18px">Schedule a home visit</summary>
      <p class="muted">Call the seller first. Once they qualify and you agree on a time, set it here. ${s.sms_consent && !s.opted_out ? 'They get a confirmation text now and a reminder the day before.' : 'They did not opt in to texts, so tell them the time on the call.'}${s.email ? ' They also get an email with a calendar invite.' : ''}</p>
      <form method="post" action="/admin/lead/${id}/visit" class="grid" style="align-items:end">
        <label>Day<input type="date" name="date" required min="${new Date().toLocaleDateString('en-CA', { timeZone: 'America/Chicago' })}"></label>
        <label>Time<input type="time" name="time" required step="900" value="10:00"></label>
        <label>Length<select name="minutes"><option value="30">30 min</option><option value="45">45 min</option><option value="60" selected>1 hour</option><option value="90">1.5 hours</option></select></label>
        <div><button>Schedule visit</button></div>
      </form></details>`}
    ${digits ? `<div class="row" style="margin-bottom:16px"><a class="btn" href="tel:${digits}">Call ${esc(s.phone)}</a><a class="btn btn2" href="#texts">Text</a>${s.email ? `<a class="btn btn2" href="mailto:${esc(s.email)}">Email</a>` : ''}<a class="btn btn2" href="/admin/tc/new?lead=${id}">Start transaction</a>${teamBtn(id)}</div>` : `<div class="row" style="margin-bottom:16px"><a class="btn btn2" href="/admin/tc/new?lead=${id}">Start transaction</a>${teamBtn(id)}</div>`}
    ${req.query.texted ? `<p class="card" style="border-left:5px solid ${req.query.texted === 'ok' ? '#2e7d32' : '#c62828'}">${req.query.texted === 'ok' ? 'Lead texted to the team.' : `Text not sent: ${esc(req.query.texted)}`}</p>` : ''}
    <div class="two"><div>
      ${convo}
      ${emailsHtml}
      <form class="card" method="post" action="/admin/lead/${id}/log" style="display:grid;gap:12px"><h2 style="margin:0">Log a follow-up</h2>
        <div class="grid"><label>What happened<select name="kind">${KINDS.map(k => `<option>${k}</option>`).join('')}</select></label><label>Status<select name="status">${STATUSES.map(x => `<option ${x === nextStatus ? 'selected' : ''}>${x}</option>`).join('')}</select></label></div>
        <label>Notes<textarea name="body" placeholder="Talked to the owner, wants to sell in 60 days, roof leaks…"></textarea></label>
        <label>Next follow-up</label>${followupPicker()}
        <div><button>Save follow-up</button></div><p class="muted" style="margin:0;font-size:13px">Logging a call, text, email or walkthrough marks the lead as contacted and stops the automatic follow-up texts.</p></form>
      <div class="card"><h2 style="margin-top:0">History</h2><ul class="tl">${tl.map(a => `<li><span class="k">${esc(a.kind)}</span> <span class="w">${dt(a.created_at)} · ${esc(a.who || '')}</span>${a.body ? `<div>${esc(a.body)}</div>` : ''}</li>`).join('') || '<li class="muted">No activity yet.</li>'}</ul></div>
    </div><div>
      ${offerCard(s, req.query.offer)}
      <form class="card" method="post" action="/admin/lead/${id}/edit" style="display:grid;gap:10px"><h2 style="margin:0">Details</h2>
        <div class="grid"><label>Owner name<input name="name" value="${esc(s.name)}"></label><label>Phone<input name="phone" value="${esc(s.phone)}"></label><label>Email<input name="email" value="${esc(s.email)}"></label><label>Assigned to<select name="assigned_to"><option value="">—</option>${users.map(u => `<option ${u.name === s.assigned_to ? 'selected' : ''}>${esc(u.name)}</option>`).join('')}</select></label></div>
        <label>Address<input name="address" value="${esc(s.address)}"></label>
        <div class="grid"><label>Motivation<input name="motivation" value="${esc(s.motivation)}"></label><label>Timeline<input name="timeline" value="${esc(s.timeline)}"></label><label>Asking price<input name="asking_price" value="${esc(s.asking_price)}"></label></div>
        <label>Notes<textarea name="notes">${esc(s.notes)}</textarea></label>
        <label>Next follow-up date<input type="date" name="fu_date" value="${s.next_followup_at ? ymd(new Date(s.next_followup_at)) : ''}"></label>
        <div><button class="btn2">Save details</button></div></form>
      <form method="post" action="/admin/lead/${id}/delete" onsubmit="return confirm('Permanently delete this lead? Its notes, history and photos are deleted too, and any booked home visit is canceled. This cannot be undone.')" style="margin:0 0 16px;text-align:right"><button class="btn2 sm" style="color:#c62828;border-color:#c62828">Delete lead</button></form>
      ${e ? `<div class="card"><h2 style="margin-top:0">AI repair estimate: ${$(e.total_low)} – ${$(e.total_high)}</h2><p class="muted">${esc(e.overall_condition)} · ${esc(e.confidence)} confidence</p><p>${esc(e.summary)}</p><div class="scroll"><table>${(e.items || []).map(i => `<tr><td><b>${esc(i.area)}</b><br><span class="muted">${esc(i.finding)}</span></td><td>${esc(i.work)}</td><td style="white-space:nowrap">${$(i.low)}–${$(i.high)}</td></tr>`).join('')}</table></div>${e.not_visible?.length ? `<p class="muted"><b>Not visible:</b> ${e.not_visible.map(esc).join('; ')}</p>` : ''}</div>` : ''}
      ${photos.length ? `<div class="card"><h2 style="margin-top:0">Photos</h2><div class="gal">${photos.map(p => `<a href="/admin/photo/${p.id}" target="_blank"><img src="/admin/photo/${p.id}" alt="Seller photo"></a>`).join('')}</div></div>` : ''}
    </div></div>`, 'leads'));
  });
  r.post('/lead/:id/visit', async (req, res) => {
    const id = +req.params.id || 0, b = req.body;
    const { rows: [s] } = await q('select * from sellers where id = $1', [id]);
    if (!s) return res.sendStatus(404);
    const back = m => res.redirect(`/admin/lead/${id}?visit=${encodeURIComponent(m)}`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(b.date || '') || !/^\d{2}:\d{2}$/.test(b.time || '')) return back('Pick a day and time.');
    const start = central(b.date, b.time);
    if (start < new Date()) return back('That time has already passed.');
    const minutes = [30, 45, 60, 90].includes(+b.minutes) ? +b.minutes : 60;
    const r2 = await book({ sellerId: id, start, minutes, force: true });
    if (r2.error) return back(r2.error);
    const a = r2.appointment, when = fmtWhen(a.starts_at), first = String(s.name || '').split(' ')[0] || 'there';
    await q(`update sellers set status = 'walkthrough set', next_followup_at = $2, assigned_to = coalesce(assigned_to, $3) where id = $1`, [id, a.starts_at, req.user.name]);
    await logActivity({ sellerId: id, user: req.user.name, kind: 'Home visit booked', body: `Scheduled by ${req.user.name} for ${when}` });
    const sellerInvite = ics({ id: a.id, start: a.starts_at, end: a.ends_at, summary: `Home visit with ${BRAND}`, location: s.address,
      description: `${CONTACT_NAME} with ${BRAND} will meet you at ${s.address}. Need to change the time? Call or text ${CONTACT_PHONE}.` });
    const teamInvite = ics({ id: a.id, start: a.starts_at, end: a.ends_at, summary: `Home visit: ${s.address}`, location: s.address,
      description: [`Seller: ${s.name || ''}`, `Phone: ${s.phone || ''}`, s.notes && `\n${s.notes}`, API && `\nLead: ${API}/admin/lead/${id}`].filter(Boolean).join('\n') });
    const cal = c => [{ filename: 'home-visit.ics', content: c, contentType: 'text/calendar; charset=utf-8; method=PUBLISH' }];
    (async () => {
      if (s.sms_consent && !s.opted_out && s.phone) {
        const t = await sendSms(s.phone, `Hi ${first}, this is ${CONTACT_NAME} with ${BRAND}. You're set for a home visit at ${s.address} on ${when}. Need to change it? Reply here or call ${CONTACT_PHONE}. Reply STOP to opt out.`, id);
        if (t.ok) await q('update sellers set last_text_at = now() where id = $1', [id]);
      }
      if (s.email) await sendEmail({ brand: 'sellers', to: s.email, subject: `Your home visit with ${BRAND}: ${when}`,
        text: `Hi ${first},\n\nThanks for talking with us. You're all set:\n\n${when}\n${s.address}\n\nWe'll sit down with you for about 30 to 45 minutes, look at the house together and talk through your options. Family is welcome to join. There's no cost and no obligation.\n\nNeed to change the time? Call or text ${CONTACT_NAME} at ${CONTACT_PHONE}.\n\n${BRAND}\n${SITE}`, attachments: cal(sellerInvite) });
      await alertEmail(`Home visit scheduled: ${fmtDay(a.starts_at)} ${fmtTime(a.starts_at)} — ${s.address}`, [`${req.user.name} scheduled a home visit.`, ``, `When: ${when}`, `Address: ${s.address}`, `Seller: ${s.name || ''}`, `Phone: ${s.phone || ''}`, ``, `The attached invite adds it to your calendar.`, API && `Open the lead: ${API}/admin/lead/${id}`], cal(teamInvite));
    })().catch(e => console.error('visit notify', e));
    back('ok');
  });
  r.post('/lead/:id/text-team', async (req, res) => {
    const id = +req.params.id || 0;
    const { rows: [s] } = await q('select * from sellers where id = $1', [id]);
    if (!s) return res.sendStatus(404);
    const body = [`Seller lead (${s.source})`, s.address, s.name && `Name: ${s.name}`, `Phone: ${s.phone || '-'}`, API && `${API}/admin/lead/${id}`].filter(Boolean).join('\n');
    const results = process.env.ALERT_SMS ? await alertSms(body) : [{ skipped: 'ALERT_SMS not set' }];
    const bad = results.find(x => !x.ok);
    const note = bad ? (bad.error || bad.skipped || 'failed') : 'ok';
    await logActivity({ sellerId: id, user: req.user.name, kind: 'Note', body: bad ? `Tried to text this lead to the team: ${note}` : `Texted this lead to the team (${process.env.ALERT_SMS})` });
    res.redirect(`/admin/lead/${id}?texted=${encodeURIComponent(note)}`);
  });
  r.get('/seller/:id', (req, res) => res.redirect(`/admin/lead/${+req.params.id || 0}`));

  r.post('/lead/:id/log', async (req, res) => {
    const id = +req.params.id || 0, b = req.body;
    const kind = KINDS.includes(b.kind) ? b.kind : 'Note', status = STATUSES.includes(b.status) ? b.status : null;
    const next = readFollowup(b), contact = kind !== 'Note';
    const { rows: [old] } = await q('select status from sellers where id = $1', [id]);
    if (!old) return res.sendStatus(404);
    await q(`update sellers set status = coalesce($2, status), next_followup_at = $3, last_contacted_at = case when $4 then now() else last_contacted_at end, assigned_to = coalesce(assigned_to, $5) where id = $1`, [id, status, next, contact, req.user.name]);
    const extra = [status && status !== old.status ? `Status: ${old.status} → ${status}` : '', next ? `Next follow-up: ${day(next)}` : 'No follow-up scheduled'].filter(Boolean).join(' · ');
    await logActivity({ sellerId: id, user: req.user.name, kind, body: [String(b.body || '').trim().slice(0, 3000), extra].filter(Boolean).join('\n') });
    res.redirect(`/admin/lead/${id}`);
  });
  r.post('/lead/:id/text', async (req, res) => {
    const id = +req.params.id || 0, body = String(req.body.body || '').trim().slice(0, 1000);
    const { rows: [s] } = await q('select * from sellers where id = $1', [id]);
    if (!s) return res.sendStatus(404);
    const back = m => res.redirect(`/admin/lead/${id}?sms=${encodeURIComponent(m)}#texts`);
    if (!body) return back('the message was empty');
    if (s.opted_out) return back('this seller opted out of texts');
    if (!s.sms_consent && !s.replied_at && req.body.ok !== '1') return back('check the box confirming the seller said it is OK to text them');
    const r = await sendSms(s.phone, body, id, req.user.name);
    if (!r.ok) return back(r.error || r.skipped || 'unknown error');
    await q(`update sellers set sms_consent = true, last_text_at = now(), last_contacted_at = now(), assigned_to = coalesce(assigned_to, $2), status = case when status in ('new', 'replied') then 'contacted' else status end where id = $1`, [id, req.user.name]);
    back('ok');
  });
  r.post('/lead/:id/edit', async (req, res) => {
    const id = +req.params.id || 0, b = req.body, t = (v, n) => String(v || '').trim().slice(0, n);
    const fu = /^\d{4}-\d{2}-\d{2}$/.test(b.fu_date || '') ? centralMorning(b.fu_date) : null;
    await q(`update sellers set name=$2, phone=$3, email=$4, assigned_to=nullif($5,''), address=coalesce(nullif($6,''), address), motivation=$7, timeline=$8, asking_price=$9, notes=$10, next_followup_at=$11 where id=$1`,
      [id, t(b.name, 100), t(b.phone, 40), t(b.email, 200), t(b.assigned_to, 60), t(b.address, 200), t(b.motivation, 300), t(b.timeline, 100), t(b.asking_price, 40), t(b.notes, 3000), fu]);
    await logActivity({ sellerId: id, user: req.user.name, kind: 'Details updated', body: fu ? `Next follow-up: ${day(fu)}` : '' });
    res.redirect(`/admin/lead/${id}`);
  });
  // Permanently delete leads. Photos and history go with them (on delete cascade); booked
  // home visits are canceled first so the time frees up; texts and transactions keep their rows.
  const deleteLeads = async (ids, who) => {
    ids = [...new Set(ids.map(Number).filter(n => Number.isInteger(n) && n > 0))].slice(0, 500);
    if (!ids.length) return 0;
    await q(`update appointments set status = 'canceled', canceled_by = $2 where seller_id = any($1::int[]) and status = 'booked'`, [ids, who]);
    const { rows } = await q('delete from sellers where id = any($1::int[]) returning id, address', [ids]);
    if (rows.length) console.log(`[boaz] ${who} deleted ${rows.length} lead(s): ${rows.map(x => `#${x.id} ${x.address}`).join('; ')}`);
    return rows.length;
  };
  r.post('/lead/:id/delete', async (req, res) => {
    const n = await deleteLeads([req.params.id], req.user.name);
    res.redirect(`/admin/leads?deleted=${n}`);
  });
  r.post('/leads/delete', async (req, res) => {
    const ids = [].concat(req.body.ids || []);
    const n = await deleteLeads(ids, req.user.name);
    res.redirect(`/admin/leads?deleted=${n}`);
  });
  // Voicemail audio from Twilio (recordings need our Twilio login, so Boaz fetches and plays them).
  r.get('/voicemail/:sid', async (req, res) => {
    const sid = String(req.params.sid || ''), ac = process.env.TWILIO_ACCOUNT_SID, tok = process.env.TWILIO_AUTH_TOKEN;
    if (!/^RE[0-9a-f]{32}$/i.test(sid) || !ac || !tok) return res.sendStatus(404);
    const r2 = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${ac}/Recordings/${sid}.mp3`, { headers: { Authorization: 'Basic ' + Buffer.from(`${ac}:${tok}`).toString('base64') } }).catch(() => null);
    if (!r2?.ok) return res.status(404).send('Recording not found.');
    res.set('Content-Type', 'audio/mpeg').set('Cache-Control', 'private, max-age=3600').send(Buffer.from(await r2.arrayBuffer()));
  });
  r.get('/photo/:id', async (req, res) => {
    const { rows: [p] } = await q('select mime, data from seller_photos where id = $1', [+req.params.id || 0]);
    p ? res.set('Content-Type', p.mime).send(p.data) : res.sendStatus(404);
  });

  // ---------- Investors ----------
  r.get('/buyers', async (req, res) => {
    const term = String(req.query.q || '').trim().slice(0, 100), params = [];
    let where = '';
    if (term) { params.push(`%${term}%`); where = 'where name ilike $1 or company ilike $1 or email ilike $1 or phone ilike $1 or areas ilike $1 or strategy ilike $1 or notes ilike $1'; }
    const { rows } = await q(`select * from buyers ${where} order by created_at desc`, params);
    res.send(page(req, 'Investors', `<h1>Investors (${rows.length})</h1><form class="row" style="margin-bottom:14px"><input name="q" value="${esc(term)}" placeholder="Search name, area, strategy" style="max-width:300px"><button>Search</button><a href="/admin/export/buyers.csv" class="btn btn2">Export CSV</a></form>
    ${req.query.deleted ? `<p class="card" style="border-left:5px solid #2e7d32">Deleted ${+req.query.deleted || 0} investor${+req.query.deleted === 1 ? '' : 's'}.</p>` : ''}
    ${rows.length ? `<form id="bulkdel" method="post" action="/admin/buyers/delete" onsubmit="const n = document.querySelectorAll('input[name=ids]:checked').length; if (!n) { alert('Check the investors you want to delete first.'); return false; } return confirm('Permanently delete ' + n + ' investor' + (n > 1 ? 's' : '') + '? Their notes and history are deleted too. This cannot be undone.')" style="margin:0 0 10px"><button class="btn2 sm" style="color:#c62828;border-color:#c62828">Delete selected</button></form>` : ''}
    <div class="scroll"><table><tr><th style="width:28px"><input type="checkbox" style="width:18px;height:18px;min-height:0;margin:2px 0 0" aria-label="Select all" onclick="document.querySelectorAll('input[name=ids]').forEach(c => c.checked = this.checked)"></th><th>Joined</th><th>Investor</th><th>Contact</th><th>Buys</th><th>Areas</th><th class="hide-sm">Notes</th></tr>
    ${rows.map(b => `<tr class="click"><td><input type="checkbox" name="ids" value="${b.id}" form="bulkdel" style="width:18px;height:18px;min-height:0;margin:2px 0 0" aria-label="Select investor"></td><td>${day(b.created_at)}</td><td><a href="/admin/buyer/${b.id}"><b>${esc(b.name || b.email)}</b></a>${b.company ? `<br><span class="muted">${esc(b.company)}</span>` : ''}</td><td>${esc(b.email)}<br>${b.phone ? `<a href="tel:${esc(b.phone.replace(/\D/g, ''))}">${esc(b.phone)}</a>` : ''} ${b.opted_out ? '<span class="pill off">no deals</span>' : b.sms_consent ? '<span class="pill on">texts ok</span>' : ''}</td><td>${esc(b.strategy)}<br><span class="muted">${esc(b.max_price)}</span></td><td>${esc(b.areas) || 'Any'}</td><td class="hide-sm">${esc((b.notes || '').slice(0, 80))}</td></tr>`).join('') || '<tr><td colspan="7" class="muted">No investors yet.</td></tr>'}</table></div>`, 'buyers'));
  });
  r.get('/buyer/:id', async (req, res) => {
    const { rows: [b] } = await q('select * from buyers where id = $1', [+req.params.id || 0]);
    if (!b) return res.sendStatus(404);
    const { rows: acts } = await q('select * from activities where buyer_id = $1 order by created_at desc', [b.id]);
    const { rows: msgs } = phone10(b.phone).length === 10 ? await q(`select created_at, direction, sent_by, body from messages where seller_id is null and right(regexp_replace(phone, '\\D', '', 'g'), 10) = $1 order by created_at`, [phone10(b.phone)]) : { rows: [] };
    const convo = textThread({ msgs, them: b.name || 'Investor', action: `/admin/buyer/${b.id}/text`, flash: req.query.sms, canText: smsReady() && phone10(b.phone).length === 10 && !b.opted_out, needOk: !b.sms_consent && !msgs.some(m => m.direction === 'in'), optedOut: b.opted_out, label: 'this investor' });
    const emailsHtml = await emailCard({ buyerId: b.id });
    res.send(page(req, 'Investor', `<p class="muted" style="margin:0"><a href="/admin/buyers">← Investors</a></p><h1>${esc(b.name || b.email)}</h1>
    <div class="row" style="margin-bottom:14px">${b.phone ? `<a class="btn" href="tel:${esc(b.phone.replace(/\D/g, ''))}">Call ${esc(b.phone)}</a>` : ''}<a class="btn btn2" href="mailto:${esc(b.email)}">Email</a><a class="btn btn2" href="#texts">Text</a><span class="muted">Joined ${dt(b.created_at)}</span></div>
    ${convo}
    ${emailsHtml}
    <form class="card" method="post" action="/admin/buyer/${b.id}" style="display:grid;gap:10px"><div class="grid"><label>Name<input name="name" value="${esc(b.name)}"></label><label>Company<input name="company" value="${esc(b.company)}"></label><label>Email<input name="email" value="${esc(b.email)}"></label><label>Phone<input name="phone" value="${esc(b.phone)}"></label><label>Strategy<select name="strategy">${STRATS.map(s => `<option ${s === b.strategy ? 'selected' : ''}>${s}</option>`).join('')}</select></label><label>Max price<select name="max_price">${Object.keys(CAPS).map(s => `<option ${s === b.max_price ? 'selected' : ''}>${s}</option>`).join('')}</select></label></div>
    <label>Areas<input name="areas" value="${esc(b.areas)}"></label><label>Notes (proof of funds, deals closed, how they like to be contacted)<textarea name="notes">${esc(b.notes)}</textarea></label>
    <label style="display:flex;gap:8px;align-items:center"><input type="checkbox" name="opted_out" style="width:auto;min-height:0" ${b.opted_out ? 'checked' : ''}> Do not send deals</label><div><button>Save</button></div></form>
    <form method="post" action="/admin/buyer/${b.id}/delete" onsubmit="return confirm('Permanently delete this investor? Their notes and history are deleted too. This cannot be undone.')" style="margin:0 0 16px;text-align:right"><button class="btn2 sm" style="color:#c62828;border-color:#c62828">Delete investor</button></form>
    ${acts.length ? `<div class="card"><h2 style="margin-top:0">History</h2><ul class="tl">${acts.map(a => `<li><span class="k">${esc(a.kind)}</span> <span class="w">${dt(a.created_at)} · ${esc(a.user_name)}</span>${a.body ? `<div>${esc(a.body)}</div>` : ''}</li>`).join('')}</ul></div>` : ''}`, 'buyers'));
  });
  // Permanently delete investors. Their history goes with them; texts and transactions keep their rows.
  const deleteBuyers = async (ids, who) => {
    ids = [...new Set(ids.map(Number).filter(n => Number.isInteger(n) && n > 0))].slice(0, 500);
    if (!ids.length) return 0;
    const { rows } = await q('delete from buyers where id = any($1::int[]) returning id, coalesce(name, email) who', [ids]);
    if (rows.length) console.log(`[boaz] ${who} deleted ${rows.length} investor(s): ${rows.map(x => `#${x.id} ${x.who}`).join('; ')}`);
    return rows.length;
  };
  r.post('/buyer/:id/delete', async (req, res) => res.redirect(`/admin/buyers?deleted=${await deleteBuyers([req.params.id], req.user.name)}`));
  r.post('/buyers/delete', async (req, res) => res.redirect(`/admin/buyers?deleted=${await deleteBuyers([].concat(req.body.ids || []), req.user.name)}`));
  r.post('/buyer/:id/text', async (req, res) => {
    const id = +req.params.id || 0, body = String(req.body.body || '').trim().slice(0, 1000);
    const { rows: [b] } = await q('select * from buyers where id = $1', [id]);
    if (!b) return res.sendStatus(404);
    const back = m => res.redirect(`/admin/buyer/${id}?sms=${encodeURIComponent(m)}#texts`);
    if (!body) return back('the message was empty');
    if (b.opted_out) return back('this investor opted out of texts');
    const { rows: [{ n }] } = await q(`select count(*)::int n from messages where direction = 'in' and seller_id is null and right(regexp_replace(phone, '\\D', '', 'g'), 10) = $1`, [phone10(b.phone)]);
    if (!b.sms_consent && !n && req.body.ok !== '1') return back('check the box confirming the investor said it is OK to text them');
    const r = await sendSms(b.phone, body, null, req.user.name);
    if (!r.ok) return back(r.error || r.skipped || 'unknown error');
    await q('update buyers set sms_consent = true where id = $1', [id]);
    back('ok');
  });
  r.post('/buyer/:id', async (req, res) => {
    const id = +req.params.id || 0, b = req.body, t = (v, n) => String(v || '').trim().slice(0, n);
    try {
      await q(`update buyers set name=$2, company=$3, email=coalesce(nullif($4,''), email), phone=$5, strategy=$6, max_price=$7, areas=$8, notes=$9, opted_out=$10 where id=$1`, [id, t(b.name, 100), t(b.company, 100), t(b.email, 200).toLowerCase(), t(b.phone, 40), t(b.strategy, 60), t(b.max_price, 40), t(b.areas, 300), t(b.notes, 3000), b.opted_out === 'on']);
      await logActivity({ buyerId: id, user: req.user.name, kind: 'Updated' });
    } catch (e) { console.error(e.message); }
    res.redirect(`/admin/buyer/${id}`);
  });

  // ---------- Team ----------
  r.get('/team', async (req, res) => {
    const { rows } = await q('select id, name, email, created_at from users order by created_at');
    const msg = { added: 'Team member added. Send them the link and their temporary password.', pw: 'Password changed.', bad: 'Current password was wrong or the new one is too short.', exists: 'That email already has a login.' }[req.query.m] || '';
    res.send(page(req, 'Team', `<h1>Team</h1>${msg ? `<p class="pill ${req.query.m === 'bad' || req.query.m === 'exists' ? 'late' : 'on'}">${esc(msg)}</p>` : ''}<div class="card"><table><tr><th>Name</th><th>Email</th><th>Added</th></tr>${rows.map(u => `<tr><td>${esc(u.name)}</td><td>${esc(u.email)}</td><td>${day(u.created_at)}</td></tr>`).join('')}</table><p class="muted" style="margin-bottom:0">Login link: <a href="${API}/admin">${API}/admin</a></p></div>
    <div class="two"><form class="card" method="post" action="/admin/team" style="display:grid;gap:10px"><h2 style="margin:0">Add a team member</h2><label>Name<input name="name" required></label><label>Email<input name="email" type="email" required></label><label>Temporary password (8+ characters)<input name="password" minlength="8" required autocomplete="off"></label><div><button>Add</button></div></form>
    <form class="card" method="post" action="/admin/password" style="display:grid;gap:10px"><h2 style="margin:0">Change my password</h2><label>Current password<input name="current" type="password" required autocomplete="current-password"></label><label>New password (8+ characters)<input name="newpass" type="password" minlength="8" required autocomplete="new-password"></label><div><button class="btn2">Change password</button></div></form></div>`, 'team'));
  });
  r.post('/team', async (req, res) => {
    const b = req.body, email = String(b.email || '').trim().toLowerCase();
    if (String(b.password || '').length < 8 || !email) return res.redirect('/admin/team?m=bad');
    const { rowCount } = await q('insert into users (name, email, pass_hash) values ($1,$2,$3) on conflict do nothing', [String(b.name || '').slice(0, 60), email, hashPw(String(b.password))]);
    res.redirect(`/admin/team?m=${rowCount ? 'added' : 'exists'}`);
  });
  r.post('/password', async (req, res) => {
    const { rows: [u] } = await q('select * from users where id = $1', [req.user.id]);
    if (!checkPw(String(req.body.current || ''), u.pass_hash) || String(req.body.newpass || '').length < 8) return res.redirect('/admin/team?m=bad');
    await q('update users set pass_hash = $1 where id = $2', [hashPw(String(req.body.newpass)), u.id]);
    res.redirect('/admin/team?m=pw');
  });

  // ---------- Deals ----------
  r.get('/deals', async (req, res) => {
    const { rows } = await q(`select d.*, a.id auction_id, a.status auction_status, m.name poster_name from deals d
      left join members m on m.id = d.member_id
      left join lateral (select id, status from auctions where deal_id = d.id and status not in ('ended','canceled') order by id desc limit 1) a on true
      order by d.created_at desc`).catch(() => q('select * from deals order by created_at desc'));
    res.send(page(req, 'Deals', `<h1>Deals <a class="btn sm" href="/admin/deals/new">+ New deal</a></h1><div class="scroll"><table><tr><th>Created</th><th>Deal</th><th>Price</th><th>Status</th><th>Sent</th><th>Auction</th></tr>
    ${rows.map(x => `<tr><td>${day(x.created_at)}</td><td><a href="/admin/deal/${x.id}">${esc(x.sheet?.headline || x.address)}</a><br><span class="muted">${esc(x.address)}</span></td><td>${$(x.facts.price)}</td><td>${x.published ? '<span class="pill on">published</span>' : x.member_id && x.status === 'pending' ? '<span class="pill due">needs review</span>' : x.member_id ? `<span class="pill">${esc(x.status || 'draft')}</span>` : '<span class="pill">draft</span>'}${x.member_id ? `<br><span class="muted">Posted by ${esc(x.poster_name || 'member')}</span>` : ''}</td><td>${x.sent_at ? `${dt(x.sent_at)} to ${x.sent_count}` : ''}</td><td>${x.auction_id ? `<a href="/admin/auction/${x.auction_id}"><span class="pill ${x.auction_status === 'live' ? 'late' : 'due'}">${esc(x.auction_status)}</span></a>` : `<a class="btn btn2 sm" href="/admin/auctions/new?deal=${x.id}">Move to auction</a>`}</td></tr>`).join('') || '<tr><td colspan="6" class="muted">No deals yet.</td></tr>'}</table></div>`, 'deals'));
  });
  const factFields = [['address', 'Street address (kept private)'], ['city', 'City or area (shown)'], ['beds', 'Beds'], ['baths', 'Baths'], ['sqft', 'Sq ft'], ['year', 'Year built'], ['price', 'Asking price'], ['arv', 'ARV'], ['repairs', 'Repair estimate'], ['rent', 'Rent estimate'], ['access', 'Showing / access info']];
  r.get('/deals/new', (req, res) => {
    res.send(page(req, 'Deals', `<h1>New deal</h1><form class="card" method="post" action="/admin/deals" enctype="multipart/form-data">
    <div class="grid">${factFields.map(([k, l]) => `<label>${l}<input name="${k}" ${k === 'address' ? 'required' : ''}></label>`).join('')}</div>
    <label style="margin-top:12px">Your notes (condition, why it's a deal, anything the AI should know)<textarea name="notes"></textarea></label>
    <label style="margin-top:12px">Photos (up to 8)<input type="file" name="photos" accept="image/*" multiple></label>
    <p class="muted">${d.aiReady() ? 'AI will write the deal sheet from your facts, notes and photos. You can edit everything before publishing.' : 'AI is not set up yet, so you will write the sheet yourself.'}</p>
    <button>Create deal</button></form>`, 'deals'));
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
    const { rows: [x] } = await q('insert into deals (address, city, facts) values ($1,$2,$3) returning id', [String(b.address || '').slice(0, 200), String(b.city || '').slice(0, 80), facts]);
    for (const f of (req.files || []).filter(f => /^image\//.test(f.mimetype))) {
      try { await q('insert into deal_photos (deal_id, mime, data) values ($1,$2,$3)', [x.id, 'image/jpeg', await d.prepImage(f.buffer)]); } catch { /* skip unreadable */ }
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
    const { rows: [x] } = await q(`select d.*, m.name poster_name, m.company poster_company, m.phone poster_phone, m.email poster_email, m.blocked poster_blocked, m.created_at poster_since,
      (select count(*)::int from deals d2 where d2.member_id = d.member_id) poster_posts from deals d left join members m on m.id = d.member_id where d.id = $1`, [+req.params.id || 0]);
    if (!x) return res.sendStatus(404);
    const { rows: photos } = await q('select id from deal_photos where deal_id = $1 order by id', [x.id]);
    const s = x.sheet || {}, m = await matches(x);
    const smsN = m.filter(b => b.sms_consent && b.phone).length;
    res.send(page(req, 'Deal', `<p class="muted" style="margin:0"><a href="/admin/deals">← Deals</a></p><h1>${esc(s.headline || x.address)}</h1>
    <div class="row" style="margin-bottom:12px">${x.published ? `<span class="pill on">Published</span> <a href="${API}/deal/${x.id}" target="_blank">View public page</a>` : '<span class="pill">Draft — not public yet</span>'}</div>
    ${x.member_id ? `<div class="card" style="border-left:5px solid ${x.status === 'pending' ? '#f2b705' : x.published ? '#2e7d32' : '#9aa5a7'}"><h2 style="margin-top:0">Member deal · ${esc(x.status || 'pending')}</h2>
      <p>Posted by <b>${esc(x.poster_name)}</b>${x.poster_company ? ` (${esc(x.poster_company)})` : ''} · <a href="tel:${esc(String(x.poster_phone || '').replace(/\D/g, ''))}">${esc(x.poster_phone)}</a> · <a href="mailto:${esc(x.poster_email)}">${esc(x.poster_email)}</a><br><span class="muted">Member since ${day(x.poster_since)} · ${x.poster_posts} deal${x.poster_posts === 1 ? '' : 's'} posted${x.poster_blocked ? ' · <b>blocked</b>' : ''}</span></p>
      <p class="muted">Full address: <b>${esc(x.address)}, ${esc(x.city)}, ${esc(x.state || 'TN')} ${esc(x.zip || '')}</b>. Buyers contact the poster directly. Check the sheet below, then approve.</p>
      <form method="post" action="/admin/deal/${x.id}/review" style="display:grid;gap:10px"><label>Note to the poster (shown on their My deals page; required to reject)<input name="note" value="${esc(x.review_note)}"></label>
        <div class="row"><button name="decision" value="approve">Approve and publish</button><button class="btn2" name="decision" value="reject">Reject</button>${x.poster_blocked ? '' : `<button class="btn2" name="decision" value="block" onclick="return confirm('Block this member from posting and take down all their deals?')">Block member</button>`}</div></form></div>` : ''}
    <form class="card" method="post" action="/admin/deal/${x.id}">
      <label>Headline<input name="headline" value="${esc(s.headline)}"></label>
      <label style="margin-top:10px">Summary<textarea name="summary">${esc(s.summary)}</textarea></label>
      <div class="grid" style="margin-top:10px"><label>Highlights (one per line)<textarea name="highlights">${esc((s.highlights || []).join('\n'))}</textarea></label><label>Repair scope (one per line)<textarea name="repair_scope">${esc((s.repair_scope || []).join('\n'))}</textarea></label></div>
      <label style="margin-top:10px">Good fit for<select name="ideal_for" multiple size="5">${STRATS.map(t => `<option ${(s.ideal_for || []).includes(t) ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
      <label style="margin-top:10px">Text alert (link and STOP line are added automatically)<textarea name="sms_text" maxlength="280">${esc(s.sms_text)}</textarea></label>
      <div class="grid" style="margin-top:10px">${factFields.filter(([k]) => k !== 'address').map(([k, l]) => `<label>${l}<input name="f_${k}" value="${esc(k === 'city' ? x.city : x.facts[k])}"></label>`).join('')}</div>
      <label style="margin-top:10px;display:flex;gap:8px;align-items:center"><input type="checkbox" name="published" style="width:auto;min-height:0" ${x.published ? 'checked' : ''}> Published (shows on the investor site and its own deal page)</label>
      <div class="row" style="margin-top:12px"><button>Save</button>${d.aiReady() ? `<button formaction="/admin/deal/${x.id}/regenerate" class="btn2">Rewrite with AI</button>` : ''}</div>
    </form>
    ${await (async () => {
      const { rows: au } = await q(`select id, status, starts_at, published from auctions where deal_id = $1 order by id desc`, [x.id]).catch(() => ({ rows: [] }));
      const open = au.find(a => !['ended', 'canceled'].includes(a.status));
      return `<div class="card" style="border-left:5px solid #c62828"><h2 style="margin-top:0">🔴 Live auction</h2>${open
        ? `<p>This deal has an auction: <b>${esc(open.status)}</b>${open.published ? '' : ' (not published yet)'}, opens ${dt(open.starts_at)}.</p><a class="btn" href="/admin/auction/${open.id}">Open the auction</a>`
        : `<p class="muted">Sell this deal in a live online auction: investors watch video from the house and bid in real time on nashvilleunlisted.com.</p><a class="btn" href="/admin/auctions/new?deal=${x.id}">Move this deal to auction</a>`}</div>`;
    })()}
    <div class="card"><h2 style="margin-top:0">Send to matching investors</h2><p>${m.length} investor${m.length === 1 ? '' : 's'} match by area and price (${smsN} by text${d.smsReady() ? '' : ' — texting not set up'}, ${m.length} by email${d.emailReady() ? '' : ' — email not set up'}).${x.sent_at ? ` Last sent ${dt(x.sent_at)} to ${x.sent_count}.` : ''}</p>
      <p class="muted">${m.slice(0, 30).map(b => esc(b.name || b.email)).join(', ')}${m.length > 30 ? '…' : ''}</p>
      ${x.published ? `<form method="post" action="/admin/deal/${x.id}/send" onsubmit="return confirm('Send this deal to ${m.length} investors now?')"><button>Send deal to ${m.length} investors</button></form>` : '<p><b>Publish the deal first, then send it.</b></p>'}</div>
    <h2>Preview</h2><div class="card">${d.dealHtml(x, photos).replaceAll('/deal-photo/', '/admin/deal-photo/')}</div>`, 'deals'));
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
    await q(`update deals set sheet = $1, facts = $2, city = $3, published = $4,
      status = case when member_id is null then status when $4 then 'approved' when status = 'approved' then 'withdrawn' else status end where id = $5`, [sheet, facts, String(b.f_city || '').slice(0, 80), b.published === 'on', id]);
    res.redirect(`/admin/deal/${id}`);
  });
  r.post('/deal/:id/review', async (req, res) => {
    const id = +req.params.id || 0, b = req.body, note = String(b.note || '').trim().slice(0, 500);
    const { rows: [x] } = await q(`select d.id, d.member_id, d.address, d.city, d.sheet, m.name, m.email from deals d join members m on m.id = d.member_id where d.id = $1`, [id]);
    if (!x?.member_id) return res.redirect(`/admin/deal/${id}`);
    const first = String(x.name || '').split(' ')[0] || 'there', what = `${x.address}${x.city ? `, ${x.city}` : ''}`;
    const tell = (subject, text) => sendEmail({ to: x.email, subject, text: `Hi ${first},\n\n${text}\n\nSee all your deals: ${API}/post\n\n${INVESTOR_BRAND}` }).catch(() => {});
    if (b.decision === 'approve') {
      await q(`update deals set status = 'approved', published = true, review_note = nullif($2, '') where id = $1`, [id, note]);
      tell(`Your deal is live: ${what}`, `Good news: your deal at ${what} is approved and live for our buyers.\n\nPublic page: ${API}/deal/${id}${note ? `\n\nNote from our team: ${note}` : ''}\n\nInterested buyers will contact you directly.`);
    }
    else if (b.decision === 'reject') {
      if (!note) return res.redirect(`/admin/deal/${id}`);
      await q(`update deals set status = 'rejected', published = false, review_note = $2 where id = $1`, [id, note]);
      tell(`About your deal at ${what}`, `We weren't able to approve your deal at ${what}.\n\nNote from our team: ${note}\n\nYou're welcome to post it again with the changes.`);
    } else if (b.decision === 'block') {
      await q('update members set blocked = true where id = $1', [x.member_id]);
      await q(`update deals set status = 'rejected', published = false, review_note = coalesce(nullif($2, ''), review_note) where member_id = $1 and status in ('pending','approved')`, [x.member_id, note]);
    }
    res.redirect(`/admin/deal/${id}`);
  });
  r.post('/deal/:id/regenerate', async (req, res) => {
    try { await generate(+req.params.id || 0); } catch (e) { console.error(e.message); }
    res.redirect(`/admin/deal/${+req.params.id || 0}`);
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
      if (b.email) sent = !!(await d.sendEmail({ to: b.email, subject: `Off-market deal: ${s.headline || x.city}`, text: `${s.headline}\n\n${s.summary || ''}\n\nPrice: ${$(x.facts.price)}  ARV: ${$(x.facts.arv)}  Repairs: ${$(x.facts.repairs)}\n\nPhotos and details: ${url}\n\nYou're receiving this because you joined the ${INVESTOR_BRAND} buyers list. Reply "remove" to unsubscribe.` })).ok || sent;
      if (sent) { n++; await logActivity({ buyerId: b.id, user: req.user.name, kind: 'Deal sent', body: s.headline || x.city }); }
    }
    await q('update deals set sent_at = now(), sent_count = $1 where id = $2', [n, id]);
    res.redirect(`/admin/deal/${id}`);
  });

  // ---------- CSV ----------
  const csv = rows => { if (!rows.length) return ''; const k = Object.keys(rows[0]); return [k.join(','), ...rows.map(row => k.map(c => `"${String(row[c] ?? '').replace(/"/g, '""')}"`).join(','))].join('\n'); };
  r.get('/export/buyers.csv', async (req, res) => { const { rows } = await q('select created_at,name,company,email,phone,strategy,max_price,areas,notes,sms_consent,opted_out from buyers order by created_at'); res.type('text/csv').attachment('investors.csv').send(csv(rows)); });
  r.get('/export/sellers.csv', async (req, res) => { const { rows } = await q("select created_at,source,status,address,name,phone,email,motivation,timeline,asking_price,assigned_to,next_followup_at,last_contacted_at,notes,estimate->>'total_low' repair_low,estimate->>'total_high' repair_high,sms_consent,opted_out from sellers order by created_at"); res.type('text/csv').attachment('leads.csv').send(csv(rows)); });

  // The Moses phone app keeps people signed in for a year so they rarely see the login.
  const keepSignedIn = (res, uid) => setCookie(res, makeCookie(uid, 365), 365 * 86400);
  for (const ext of d.extensions || []) ext(r, { page, keepSignedIn });
  return r;
}
