// Email into Boaz. Every couple of minutes Boaz reads the company mailbox (info@4neighborshomebuyers.com
// by default) through Microsoft Graph, read only: nothing in Outlook is moved, deleted or marked read.
// Mail that comes in (Inbox) and mail the team sends from that mailbox in Outlook (Sent Items) is saved,
// matched to the seller lead or investor with that email address, and shown on their record next to
// their texts. Mail that matches no one shows on the Email inbox page, where it can be linked by hand.
//
// Setup: the Microsoft app registration Boaz already uses to send email (MS_TENANT_ID, MS_CLIENT_ID,
// MS_CLIENT_SECRET) needs the Microsoft Graph application permission Mail.Read, with admin consent.
// Optional env: INBOUND_MAILBOXES (comma-separated, default info@4neighborshomebuyers.com).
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
    create index if not exists emails_buyer on emails (buyer_id, sent_at);`);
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
      const { rowCount } = await q(`insert into emails (sent_at, mailbox, graph_id, direction, from_email, from_name, to_emails, subject, body, attachments, seller_id, buyer_id)
        values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) on conflict (mailbox, graph_id) do nothing`,
        [when, mailbox, m.id, direction, from, m.from?.emailAddress?.name || null, to.join(', '), m.subject || '', trimBody(m.uniqueBody?.content || m.body?.content), attachments, who.sellerId || null, who.buyerId || null]);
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
  if (!graphConfigured()) { if (!warned) console.log('[email] not checking mail: MS_TENANT_ID, MS_CLIENT_ID or MS_CLIENT_SECRET is empty'); warned = true; return; }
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
  for (const [table, col, order] of [['sellers', 'seller_id', 'created_at desc'], ['buyers', 'buyer_id', 'id']]) {
    await q(`update emails e set ${col} = p.id from (select distinct on (lower(email)) id, lower(email) em from ${table} where coalesce(email, '') <> '' order by lower(email), ${order}) p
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

export function emailAdmin() {
  return (r, { page }) => {
    r.get('/email', async (req, res) => {
      const all = req.query.all === '1';
      const { rows } = await q(`select e.*, s.address, b.name buyer_name, b.email buyer_email from emails e left join sellers s on s.id = e.seller_id left join buyers b on b.id = e.buyer_id
        ${all ? '' : `where e.seller_id is null and e.buyer_id is null and not e.dismissed and e.direction = 'in'`} order by e.sent_at desc limit 200`);
      const setup = !graphConfigured() ? `<p class="card" style="border-left:5px solid #c62828">Email isn't connected: the Microsoft 365 settings (MS_TENANT_ID, MS_CLIENT_ID, MS_CLIENT_SECRET) are missing.</p>`
        : status.error ? `<p class="card" style="border-left:5px solid #c62828"><b>Email isn't coming in.</b> ${esc(status.error)}</p>`
        : `<p class="muted">Checking ${mailboxes().map(esc).join(', ')} every 2 minutes${status.lastRun ? `, last checked ${dt(status.lastRun)}` : ''}. Emails from a seller's or investor's address go on their record automatically.</p>`;
      res.send(page(req, 'Email', `<h1>Email inbox</h1>${setup}
        <p><a href="/admin/email${all ? '' : '?all=1'}">${all ? '← Only unmatched email' : 'Show all email, matched too'}</a></p>
        ${!all ? '<p class="muted">These came from addresses that aren\'t on any lead or investor. Add the lead or investor (or put this email address on their record) and it moves there, or dismiss junk.</p>' : ''}
        ${rows.map(m => `<div class="card"><div class="row" style="justify-content:space-between"><div><b>${esc(m.subject || '(no subject)')}</b><div class="muted" style="font-size:13px">${m.direction === 'in' ? `From ${esc(m.from_name ? `${m.from_name} <${m.from_email}>` : m.from_email)}` : `Sent to ${esc(m.to_emails)}`} · ${dt(m.sent_at)}</div>
          ${m.seller_id ? `<div style="font-size:13px">Lead: <a href="/admin/lead/${m.seller_id}#emails">${esc(m.address)}</a></div>` : m.buyer_id ? `<div style="font-size:13px">Investor: <a href="/admin/buyer/${m.buyer_id}#emails">${esc(m.buyer_name || m.buyer_email)}</a></div>` : ''}</div>
          ${!m.seller_id && !m.buyer_id ? `<div class="row"><a class="btn btn2 sm" href="/admin/leads/new?email=${encodeURIComponent(m.from_email || '')}&name=${encodeURIComponent(m.from_name || '')}">Add as lead</a><form method="post" action="/admin/email/${m.id}/dismiss" style="margin:0"><button class="btn2 sm">Dismiss</button></form></div>` : ''}</div>
          ${m.body ? `<details><summary class="muted" style="cursor:pointer;font-size:13px">Message</summary><div style="white-space:pre-line">${esc(m.body)}</div></details>` : ''}${m.attachments ? `<div class="muted" style="font-size:13px">Attachments (open in Outlook): ${esc(m.attachments)}</div>` : ''}</div>`).join('') || '<p class="card muted">Nothing here.</p>'}`, 'email'));
    });
    r.post('/email/:id/dismiss', async (req, res) => { await q('update emails set dismissed = true where id = $1', [+req.params.id || 0]); res.redirect('/admin/email'); });
    r.post('/email/check', async (req, res) => { await emailTick(); res.redirect('/admin/email'); });
  };
}

export const emailStatus = () => status;
