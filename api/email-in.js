// Email into Boaz. Every couple of minutes Boaz reads the company mailbox (info@4neighborshomebuyers.com
// by default) through Microsoft Graph, read only: nothing in Outlook is moved, deleted or marked read.
// Mail that comes in (Inbox) and mail the team sends from that mailbox in Outlook (Sent Items) is saved,
// matched to the seller lead or investor with that email address, and shown on their record next to
// their texts. Mail that matches no one shows on the Email inbox page, where it can be linked by hand.
//
// Setup: the Microsoft app registration Boaz already uses to send email (MS_TENANT_ID, MS_CLIENT_ID,
// MS_CLIENT_SECRET) needs the Microsoft Graph application permission Mail.Read, with admin consent.
// Optional env: INBOUND_MAILBOXES (comma-separated, default info@4neighborshomebuyers.com).
//
// Second way in, no Microsoft admin needed: Resend receiving. info@ forwards a copy of every email to an
// address on a Resend receiving domain; Resend posts an email.received webhook to /api/email/inbound,
// and Boaz fetches the full email from Resend and saves it the same way. Needs RESEND_API_KEY and
// RESEND_WEBHOOK_SECRET (the webhook's signing secret, whsec_...).
import crypto from 'node:crypto';
import { q } from './db.js';
import { graphAuth, graphConfigured } from './notify.js';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const env = process.env;
const TZ = 'America/Chicago';
const OURS = /@(4neighborshomebuyers|forneighborshomebuyers|nashvilleunlisted)\.com$/i;
export const mailboxes = () => String(env.INBOUND_MAILBOXES || 'info@4neighborshomebuyers.com').split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
const status = { lastRun: null, error: null, saved: 0 };
const dt = d => d ? new Date(d).toLocaleString('en-US', { timeZone: TZ, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';

export async function migrateEmail() {
  await q(`create table if not exists emails (
      id serial primary key,
      created_at timestamptz not null default now(),
      sent_at timestamptz not null,
      mailbox text not null,
      graph_id text not null,
      direction text not null,
      from_email text,
      from_name text,
      to_emails text,
      subject text,
      body text,
      attachments text,
      seller_id int references sellers(id) on delete set null,
      buyer_id int references buyers(id) on delete set null,
      dismissed boolean not null default false
    );
    create unique index if not exists emails_graph_uq on emails (mailbox, graph_id);
    create index if not exists emails_seller on emails (seller_id, sent_at);
    create index if not exists emails_buyer on emails (buyer_id, sent_at);
    alter table emails add column if not exists audience text;
    update emails set audience = case when buyer_id is not null then 'investors' when seller_id is not null then 'homeowners'
      when to_emails ilike '%uaustaunex%' or mailbox ilike '%nashvilleunlisted%' then 'investors' else 'homeowners' end where audience is null;`);
}

// The other person in the email: the sender for incoming mail, the first outside recipient for mail we sent.
const addr = r => String(r?.emailAddress?.address || '').trim().toLowerCase();
async function match(emails) {
  for (const e of emails.filter(e => e && !OURS.test(e))) {
    const { rows: [s] } = await q('select id from sellers where lower(email) = $1 order by created_at desc limit 1', [e]);
    if (s) return { sellerId: s.id };
    const { rows: [b] } = await q('select id from buyers where lower(email) = $1 limit 1', [e]);
    if (b) return { buyerId: b.id };
  }
  return {};
}
// Keep the new part of a reply, not the whole quoted chain under it.
const trimBody = t => String(t || '').replace(/\r/g, '').split(/\n(?:On .{5,200}wrote:|-{2,}\s*Original Message\s*-{2,}|From: .+\n(?:Sent|Date): )/i)[0].replace(/\n{3,}/g, '\n\n').trim().slice(0, 20000);

async function pull(mailbox, folder) {
  const key = `email_cursor:${mailbox}:${folder}`;
  const { rows: [c] } = await q('select value from settings where key = $1', [key]);
  const since = c?.value || new Date(Date.now() - 30 * 864e5).toISOString(); // first run: last 30 days
  const field = folder === 'sentitems' ? 'sentDateTime' : 'receivedDateTime';
  let url = `https://graph.microsoft.com/v1.0/users/${encodeURIComponent(mailbox)}/mailFolders/${folder}/messages?` + new URLSearchParams({
    $filter: `${field} ge ${since}`, $orderby: `${field} asc`, $top: '50',
    $select: 'id,subject,from,toRecipients,ccRecipients,receivedDateTime,sentDateTime,uniqueBody,body,hasAttachments',
  });
  let newest = since, saved = 0;
  for (let pages = 0; url && pages < 10; pages++) {
    const r = await fetch(url, { signal: AbortSignal.timeout(30e3), headers: { Authorization: `Bearer ${await graphAuth()}`, Prefer: 'outlook.body-content-type="text"' } });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(r.status === 403 ? `Microsoft says Boaz isn't allowed to read ${mailbox}. Add the Mail.Read application permission to the Microsoft app and grant admin consent.` : r.status === 404 ? `Mailbox ${mailbox} wasn't found in this Microsoft 365 account.` : `Reading ${mailbox} failed: ${j.error?.message || r.status}`);
    for (const m of j.value || []) {
      const when = m[field] || m.receivedDateTime;
      if (when > newest) newest = when;
      const from = addr(m.from), to = [...(m.toRecipients || []), ...(m.ccRecipients || [])].map(addr).filter(Boolean);
      const direction = folder === 'sentitems' ? 'out' : 'in';
      const who = await match(direction === 'in' ? [from] : to);
      let attachments = null;
      if (m.hasAttachments) {
        const a = await fetch(`https://graph.microsoft.com/v1.0/users/${encodeURIComponent(mailbox)}/messages/${encodeURIComponent(m.id)}/attachments?$select=name,size`, { signal: AbortSignal.timeout(30e3), headers: { Authorization: `Bearer ${await graphAuth()}` } }).then(x => x.json()).catch(() => ({}));
        attachments = (a.value || []).map(x => x.name).filter(Boolean).join(', ') || null;
      }
      const audience = who.buyerId ? 'investors' : who.sellerId ? 'homeowners' : /nashvilleunlisted/i.test(mailbox) ? 'investors' : 'homeowners';
      const { rowCount } = await q(`insert into emails (sent_at, mailbox, graph_id, direction, from_email, from_name, to_emails, subject, body, attachments, seller_id, buyer_id, audience)
        values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) on conflict (mailbox, graph_id) do nothing`,
        [when, mailbox, m.id, direction, from, m.from?.emailAddress?.name || null, to.join(', '), m.subject || '', trimBody(m.uniqueBody?.content || m.body?.content), attachments, who.sellerId || null, who.buyerId || null, audience]);
      saved += rowCount;
      // A seller emailing us counts as a reply, the same as a text: stop automatic follow-ups and flag it.
      if (rowCount && direction === 'in' && who.sellerId) {
        await q(`update sellers set replied_at = coalesce(replied_at, now()), status = case when status = 'new' then 'replied' else status end where id = $1`, [who.sellerId]);
        await q('update sellers set next_followup_at = now() where id = $1 and status <> all($2)', [who.sellerId, ['closed', 'dead']]);
      }
    }
    url = j['@odata.nextLink'] || null;
  }
  await q('insert into settings (key, value) values ($1,$2) on conflict (key) do update set value = excluded.value', [key, newest]);
  return saved;
}

let running = false;
let warned = false;
export async function emailTick() {
  if (!graphConfigured()) { if (!warned && !resendInboundReady()) console.log('[email] not checking mail: no Microsoft settings and no RESEND_WEBHOOK_SECRET'); warned = true; await relinkAll().catch(() => {}); return; }
  if (running) return;
  running = true;
  if (!status.lastRun) console.log(`[email] checking ${mailboxes().join(', ')} every 2 minutes`);
  try {
    let n = 0;
    for (const mb of mailboxes()) for (const f of ['inbox', 'sentitems']) n += await pull(mb, f);
    await relinkAll();
    status.saved += n; status.error = null;
    if (n || !status.ok) console.log(`[email] OK, saved ${n} new email(s)`);
    status.ok = true;
  } catch (e) {
    if (status.error !== e.message) console.error('[email] ERROR', e.message);
    status.ok = false;
    status.error = e.message;
  } finally { status.lastRun = new Date(); running = false; }
}

// Emails that matched no one get linked once that address is put on a lead or investor (checked every run).
async function relinkAll() {
  for (const [table, col, order, aud] of [['sellers', 'seller_id', 'created_at desc', 'homeowners'], ['buyers', 'buyer_id', 'id', 'investors']]) {
    await q(`update emails e set ${col} = p.id, audience = '${aud}' from (select distinct on (lower(email)) id, lower(email) em from ${table} where coalesce(email, '') <> '' order by lower(email), ${order}) p
      where e.seller_id is null and e.buyer_id is null and p.em !~ '@(4neighborshomebuyers|forneighborshomebuyers|nashvilleunlisted)\\.com$'
      and (lower(e.from_email) = p.em or (e.direction = 'out' and (', ' || lower(e.to_emails) || ',') like '%, ' || p.em || ',%'))`);
  }
}

// The Email card shown on a lead or investor record.
export async function emailCard({ sellerId = null, buyerId = null }) {
  const { rows } = await q(`select * from emails where ${sellerId ? 'seller_id' : 'buyer_id'} = $1 order by sent_at`, [sellerId || buyerId]);
  if (!rows.length) return '';
  return `<div class="card" id="emails"><h2 style="margin-top:0">Emails (${rows.length})</h2>${list(rows)}</div>`;
}
const list = rows => `<ul class="tl">${rows.map(m => `<li><span class="k">${m.direction === 'in' ? `From ${esc(m.from_name || m.from_email)}` : `Sent to ${esc(m.to_emails)}`}</span> <span class="w">${dt(m.sent_at)}${m.direction === 'out' ? ` · from ${esc(m.mailbox)}` : ''}</span>
  <div><b>${esc(m.subject || '(no subject)')}</b></div>${m.body ? `<details${rows.length < 6 ? ' open' : ''}><summary class="muted" style="cursor:pointer;font-size:13px">Message</summary><div style="white-space:pre-line">${esc(m.body)}</div></details>` : ''}${m.attachments ? `<div class="muted" style="font-size:13px">Attachments (open in Outlook): ${esc(m.attachments)}</div>` : ''}</li>`).join('')}</ul>`;


// ---------- Resend receiving ----------
// Resend signs webhooks the Svix way: HMAC-SHA256 over "id.timestamp.body" with the base64 secret after "whsec_".
// Two Resend teams: 4 Neighbors (RESEND_WEBHOOK_SECRET_SELLERS + RESEND_API_KEY_SELLERS) and Nashville Unlisted
// (RESEND_WEBHOOK_SECRET + RESEND_API_KEY). Returns the API key of the team whose secret signed the webhook.
function resendSignatureOk(req, raw) {
  const id = req.get('svix-id'), ts = req.get('svix-timestamp'), sigs = String(req.get('svix-signature') || '');
  if (!id || !ts || !sigs || Math.abs(Date.now() / 1000 - Number(ts)) > 600) return null;
  for (const [secret, apiKey, audience] of [[env.RESEND_WEBHOOK_SECRET_SELLERS, env.RESEND_API_KEY_SELLERS || env.RESEND_API_KEY, 'homeowners'], [env.RESEND_WEBHOOK_SECRET, env.RESEND_API_KEY, 'investors']]) {
    if (!secret) continue;
    const key = Buffer.from(String(secret).replace(/^whsec_/, ''), 'base64');
    const want = crypto.createHmac('sha256', key).update(`${id}.${ts}.${raw}`).digest();
    if (sigs.split(' ').some(p => { const b = Buffer.from(p.split(',')[1] || '', 'base64'); return b.length === want.length && crypto.timingSafeEqual(b, want); })) return { apiKey, audience };
  }
  return null;
}
const bare = v => { const m = String(v || '').match(/<([^>]+)>/); return (m ? m[1] : String(v || '')).trim().toLowerCase(); };
const nameOf = v => { const m = String(v || '').match(/^\s*"?([^"<]*?)"?\s*</); return m && m[1] ? m[1].trim() : null; };
const htmlText = h => String(h || '').replace(/<(br|\/p|\/div|\/li|\/tr)[^>]*>/gi, '\n').replace(/<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>/gi, '').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");

export async function resendInbound(req, res) {
  const raw = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : '';
  const team = resendSignatureOk(req, raw);
  if (!team) { console.error('[email] Resend webhook with a bad or unknown signature'); return res.sendStatus(401); }
  let ev; try { ev = JSON.parse(raw); } catch { return res.sendStatus(400); }
  res.sendStatus(200);
  if (ev.type !== 'email.received' || !ev.data?.email_id) return;
  try {
    const r = await fetch(`https://api.resend.com/emails/receiving/${encodeURIComponent(ev.data.email_id)}`, { signal: AbortSignal.timeout(30e3), headers: { Authorization: `Bearer ${team.apiKey}` } });
    const m = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`Resend fetch failed: ${m.message || r.status}`);
    let from = bare(m.from || ev.data.from), fromName = nameOf(m.from);
    let body = m.text || htmlText(m.html);
    // Forwarded with "Fw:" (not redirected): the real sender is in the forwarded header block.
    if (OURS.test(from)) {
      const fm = String(body).match(/^\s*From:\s*(.*@.+)$/im);
      if (fm && !OURS.test(bare(fm[1]))) { from = bare(fm[1]); fromName = nameOf(fm[1]) || fromName; body = String(body).slice(String(body).indexOf(fm[0]) + fm[0].length).replace(/^(\s*(Sent|Date|To|Cc|Subject):.*\n)+/im, ''); }
    }
    // Our own mail (Boaz alerts, deal blasts) forwarded back from the mailbox: not a conversation, skip it.
    if (OURS.test(from)) { console.log(`[email] skipped our own email via Resend: ${m.subject || ev.data.subject || ''}`); return; }
    const to = [].concat(m.to || ev.data.to || [], m.cc || ev.data.cc || []).map(bare).filter(Boolean);
    const who = await match([from]);
    const subject = String(m.subject || ev.data.subject || '').replace(/^\s*(fw|fwd):\s*/i, '');
    const audience = who.buyerId ? 'investors' : who.sellerId ? 'homeowners' : team.audience;
    const { rowCount } = await q(`insert into emails (sent_at, mailbox, graph_id, direction, from_email, from_name, to_emails, subject, body, attachments, seller_id, buyer_id, audience)
      values ($1,'resend',$2,'in',$3,$4,$5,$6,$7,$8,$9,$10,$11) on conflict (mailbox, graph_id) do nothing`,
      [m.created_at || ev.data.created_at || new Date().toISOString(), ev.data.email_id, from, fromName, to.join(', '), subject, trimBody(body),
        (m.attachments || ev.data.attachments || []).map(a => a.filename).filter(Boolean).join(', ') || null, who.sellerId || null, who.buyerId || null, audience]);
    if (rowCount && who.sellerId) {
      await q(`update sellers set replied_at = coalesce(replied_at, now()), status = case when status = 'new' then 'replied' else status end where id = $1`, [who.sellerId]);
      await q('update sellers set next_followup_at = now() where id = $1 and status <> all($2)', [who.sellerId, ['closed', 'dead']]);
    }
    status.resendLast = new Date(); status.resendError = null;
    console.log(`[email] received from ${from} via Resend${who.sellerId ? ` (lead #${who.sellerId})` : who.buyerId ? ` (investor #${who.buyerId})` : ' (unmatched)'}`);
  } catch (e) { status.resendError = e.message; console.error('[email] Resend inbound', e.message); }
}
export const resendInboundReady = () => !!((env.RESEND_API_KEY || env.RESEND_API_KEY_SELLERS) && (env.RESEND_WEBHOOK_SECRET || env.RESEND_WEBHOOK_SECRET_SELLERS));

export function emailAdmin() {
  return (r, { page }) => {
    r.get('/email', async (req, res) => {
      const all = req.query.all === '1', aud = req.query.a === 'investors' ? 'investors' : 'homeowners', isInv = aud === 'investors';
      const { rows } = await q(`select e.*, s.address, b.name buyer_name, b.email buyer_email from emails e left join sellers s on s.id = e.seller_id left join buyers b on b.id = e.buyer_id
        where coalesce(e.audience, 'homeowners') = $1 ${all ? '' : `and e.seller_id is null and e.buyer_id is null and not e.dismissed and e.direction = 'in'`} order by e.sent_at desc limit 200`, [aud]);
      const { rows: cnt } = await q(`select coalesce(audience, 'homeowners') a, count(*)::int n from emails where seller_id is null and buyer_id is null and not dismissed and direction = 'in' group by 1`);
      const n = a => cnt.find(c => c.a === a)?.n || 0;
      const tab = (a, label) => `<a href="/admin/email?a=${a}${all ? '&all=1' : ''}" class="btn ${aud === a ? '' : 'btn2'} sm">${label}${n(a) ? ` (${n(a)})` : ''}</a>`;
      const setup = graphConfigured() && status.error ? `<p class="card" style="border-left:5px solid #c62828"><b>Email isn't coming in.</b> ${esc(status.error)}</p>`
        : status.resendError ? `<p class="card" style="border-left:5px solid #c62828">${esc(status.resendError)}</p>`
        : !graphConfigured() && !resendInboundReady() ? `<p class="card" style="border-left:5px solid #c62828">Email isn't connected yet.</p>` : '';
      res.send(page(req, 'Email', `<h1>Email inbox</h1>${setup}
        <div class="row" style="margin-bottom:12px">${tab('homeowners', 'Homeowners · info@4neighborshomebuyers.com')}${tab('investors', 'Investors · support@nashvilleunlisted.com')}</div>
        <p class="muted">${isInv ? 'Email to Nashville Unlisted. Emails from an investor on your list go on their investor record automatically.' : 'Email to Four Neighbors. Emails from a seller lead go on their lead automatically.'}
          ${all ? '' : ` Shown here: email from addresses that aren't in Boaz yet. Add them ${isInv ? 'as an investor' : 'as a lead'} and their email moves to their record, or dismiss junk.`}
          <a href="/admin/email?a=${aud}${all ? '' : '&all=1'}">${all ? 'Only show new senders' : 'Show all, matched too'}</a></p>
        ${rows.map(m => `<div class="card"><div class="row" style="justify-content:space-between"><div><b>${esc(m.subject || '(no subject)')}</b><div class="muted" style="font-size:13px">${m.direction === 'in' ? `From ${esc(m.from_name ? `${m.from_name} <${m.from_email}>` : m.from_email)}` : `Sent to ${esc(m.to_emails)}`} · ${dt(m.sent_at)}</div>
          ${m.seller_id ? `<div style="font-size:13px">Lead: <a href="/admin/lead/${m.seller_id}#emails">${esc(m.address)}</a></div>` : m.buyer_id ? `<div style="font-size:13px">Investor: <a href="/admin/buyer/${m.buyer_id}#emails">${esc(m.buyer_name || m.buyer_email)}</a></div>` : ''}</div>
          ${!m.seller_id && !m.buyer_id ? `<div class="row">${isInv ? `<form method="post" action="/admin/email/${m.id}/add-investor" style="margin:0"><button class="btn2 sm">Add as investor</button></form>` : `<a class="btn btn2 sm" href="/admin/leads/new?email=${encodeURIComponent(m.from_email || '')}&name=${encodeURIComponent(m.from_name || '')}">Add as lead</a>`}
            <form method="post" action="/admin/email/${m.id}/move" style="margin:0"><button class="btn2 sm" title="Move to the other inbox">Move to ${isInv ? 'Homeowners' : 'Investors'}</button></form>
            <form method="post" action="/admin/email/${m.id}/dismiss" style="margin:0"><button class="btn2 sm">Dismiss</button></form></div>` : ''}</div>
          ${m.body ? `<details><summary class="muted" style="cursor:pointer;font-size:13px">Message</summary><div style="white-space:pre-line">${esc(m.body)}</div></details>` : ''}${m.attachments ? `<div class="muted" style="font-size:13px">Attachments (open in Outlook): ${esc(m.attachments)}</div>` : ''}</div>`).join('') || '<p class="card muted">Nothing here.</p>'}`, 'email'));
    });
    const back = async (id, res) => { const { rows: [e] } = await q('select audience from emails where id = $1', [id]); res.redirect(`/admin/email?a=${e?.audience === 'investors' ? 'investors' : 'homeowners'}`); };
    r.post('/email/:id/dismiss', async (req, res) => { const id = +req.params.id || 0; await q('update emails set dismissed = true where id = $1', [id]); await back(id, res); });
    r.post('/email/:id/move', async (req, res) => { const id = +req.params.id || 0; await q(`update emails set audience = case when audience = 'investors' then 'homeowners' else 'investors' end where id = $1 and seller_id is null and buyer_id is null`, [id]); await back(id, res); });
    // Add the sender to the investors list (or find them there) and move all their email onto that record.
    r.post('/email/:id/add-investor', async (req, res) => {
      const { rows: [e] } = await q('select from_email, from_name from emails where id = $1', [+req.params.id || 0]);
      const email = String(e?.from_email || '').trim().toLowerCase();
      if (!email || OURS.test(email)) return res.redirect('/admin/email?a=investors');
      const { rows: [b] } = await q(`insert into buyers (email, name, notes) values ($1, $2, 'Added from an email in Boaz') on conflict (lower(email)) do update set email = buyers.email returning id`, [email, e.from_name || null]);
      await q(`update emails set buyer_id = $1, audience = 'investors' where seller_id is null and buyer_id is null and lower(from_email) = $2`, [b.id, email]);
      res.redirect(`/admin/buyer/${b.id}#emails`);
    });
    r.post('/email/check', async (req, res) => { await emailTick(); res.redirect('/admin/email'); });
  };
}

export const emailStatus = () => status;
