// Boaz transaction coordinator: transactions, checklists, deadlines, documents, updates, and portals
// for the title company and the end buyer.
import express from 'express';
import crypto from 'node:crypto';
import { q } from './db.js';
import { esc, logActivity } from './admin.js';
import { API, BRAND, CONTACT_NAME, CONTACT_PHONE, alertEmail, sendEmail, sendSms, okToTextNow, smsReady, emailReady, normalizePhone } from './notify.js';
import { KINDS, STAGES, DATES, CHECKLISTS, dateLabel, dueDate, taskDef, fmtDate, todayCT, addDays, addBusinessDays, businessDaysBetween, setContact } from './tc-flows.js';
import { DOC_TYPES, makeDoc } from './tc-docs.js';

setContact(CONTACT_NAME, CONTACT_PHONE);
const token = () => crypto.randomBytes(18).toString('base64url');
const t = (v, n = 200) => String(v ?? '').trim().slice(0, n);
const isDate = v => /^\d{4}-\d{2}-\d{2}$/.test(v || '');
const $ = n => { const v = String(n ?? '').replace(/[$,]/g, '').trim(); return v && !isNaN(+v) ? '$' + Math.round(+v).toLocaleString('en-US') : (n || ''); };
const ROLES = { us: 'Us', title: 'Title', buyer: 'End buyer', seller: 'Seller' };
const PARTY = ['seller_name', 'seller_phone', 'seller_email', 'buyer_name', 'buyer_company', 'buyer_phone', 'buyer_email', 'title_company', 'title_contact', 'title_email', 'title_phone'];
const MONEY = ['purchase_price', 'assignment_fee', 'resale_price', 'emd_amount', 'buyer_emd'];
const MONEY_LABEL = { purchase_price: 'Purchase price (our contract)', assignment_fee: 'Assignment fee', resale_price: 'Resale price to end buyer', emd_amount: 'Our earnest money', buyer_emd: "End buyer's deposit" };

export async function migrateTC() {
  await q(`
    create table if not exists tc_deals (
      id serial primary key, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
      kind text not null default 'assignment', stage text not null default 'under contract',
      address text not null, county text, seller_id int references sellers(id) on delete set null, buyer_id int references buyers(id) on delete set null,
      seller_name text, seller_phone text, seller_email text, seller_sms boolean not null default false,
      buyer_name text, buyer_company text, buyer_phone text, buyer_email text,
      title_company text, title_contact text, title_email text, title_phone text,
      purchase_price text, assignment_fee text, resale_price text, emd_amount text, buyer_emd text,
      contract_date date, emd_due date, inspection_end date, assign_date date, closing_date date, closing_time text,
      assigned_to text, notes text, ai jsonb, title_token text, buyer_token text, closed_at timestamptz
    );
    create table if not exists tc_tasks (
      id serial primary key, deal_id int not null references tc_deals(id) on delete cascade,
      key text, title text not null, role text not null default 'us', due date, sort int not null default 0,
      done_at timestamptz, done_by text, notes text
    );
    create index if not exists tc_tasks_deal on tc_tasks (deal_id, sort);
    create table if not exists tc_docs (
      id serial primary key, deal_id int not null references tc_deals(id) on delete cascade, created_at timestamptz not null default now(),
      name text not null, kind text not null default 'upload', mime text not null, data bytea not null, size int not null default 0,
      added_by text, share_title boolean not null default false, share_buyer boolean not null default false
    );
    create table if not exists tc_events (
      id serial primary key, deal_id int not null references tc_deals(id) on delete cascade, created_at timestamptz not null default now(),
      who text, kind text not null, body text
    );
    create table if not exists tc_notices (deal_id int not null references tc_deals(id) on delete cascade, key text not null, sent_at timestamptz not null default now(), primary key (deal_id, key));
  `);
}

const event = (dealId, who, kind, body = '') => q('insert into tc_events (deal_id, who, kind, body) values ($1,$2,$3,$4)', [dealId, who, kind, body]);
export const getDeal = async id => (await q('select * from tc_deals where id = $1', [id])).rows[0];

async function createTasks(deal) {
  const list = CHECKLISTS[deal.kind] || [];
  for (const [i, def] of list.entries()) await q('insert into tc_tasks (deal_id, key, title, role, due, sort) values ($1,$2,$3,$4,$5,$6)', [deal.id, def.key, def.title, def.role, dueDate(def, deal), (i + 1) * 10]);
}
// Recompute due dates of checklist tasks after key dates change (custom tasks keep theirs).
async function syncDue(deal) {
  const { rows } = await q('select id, key from tc_tasks where deal_id = $1 and key is not null and done_at is null', [deal.id]);
  for (const r of rows) { const def = taskDef(deal.kind, r.key); if (def) await q('update tc_tasks set due = $2 where id = $1', [r.id, dueDate(def, deal)]); }
}

export async function createTransaction(fields, who) {
  const f = { kind: KINDS[fields.kind] ? fields.kind : 'assignment', ...fields };
  const { rows: [d] } = await q(`insert into tc_deals (kind, address, county, seller_id, seller_name, seller_phone, seller_email, seller_sms, purchase_price, emd_amount, contract_date, emd_due, inspection_end, closing_date, title_company, assigned_to, notes, ai, title_token, buyer_token)
    values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20) returning *`,
  [f.kind, t(f.address) || 'Address needed', t(f.county, 60) || null, f.seller_id || null, t(f.seller_name, 150) || null, t(f.seller_phone, 40) || null, t(f.seller_email) || null, !!f.seller_sms,
    t(f.purchase_price, 40) || null, t(f.emd_amount, 40) || null, isDate(f.contract_date) ? f.contract_date : null, isDate(f.emd_due) ? f.emd_due : null, isDate(f.inspection_end) ? f.inspection_end : null,
    isDate(f.closing_date) ? f.closing_date : null, t(f.title_company, 150) || null, t(f.assigned_to, 60) || who, t(f.notes, 4000) || null, f.ai || null, token(), token()]);
  await createTasks(d);
  await event(d.id, who, 'Transaction started', `${KINDS[d.kind]}${f.ai ? ' · contract read by AI' : ''}`);
  if (d.seller_id) await logActivity({ sellerId: d.seller_id, user: who, kind: 'Transaction started', body: `${KINDS[d.kind]} · ${API}/admin/tc/${d.id}` });
  return d;
}

export async function saveDoc(dealId, { name, kind = 'upload', mime, data, by, shareTitle = false, shareBuyer = false }) {
  const { rows: [doc] } = await q('insert into tc_docs (deal_id, name, kind, mime, data, size, added_by, share_title, share_buyer) values ($1,$2,$3,$4,$5,$6,$7,$8,$9) returning id, name',
    [dealId, t(name, 160) || 'Document', kind, mime, data, data.length, by, shareTitle, shareBuyer]);
  return doc;
}

export async function generateDoc(dealId, type, who) {
  const d = await getDeal(dealId); if (!d || !DOC_TYPES[type] || !DOC_TYPES[type].kinds.includes(d.kind)) throw new Error('bad request');
  const pdf = await makeDoc(type, { ...d, today: todayCT() });
  const name = `${DOC_TYPES[type].name} - ${d.address}.pdf`.replace(/[^\w .,()-]/g, '');
  const doc = await saveDoc(dealId, { name, kind: type, mime: 'application/pdf', data: pdf, by: who, shareTitle: type === 'title_summary' });
  await event(dealId, who, 'Document generated', name);
  return doc;
}

// ---------- messages to parties ----------
async function sendTo(d, party, body, subject, who) {
  const res = [];
  if (party === 'seller') {
    if (d.seller_sms && d.seller_phone && smsReady()) { const r = await sendSms(d.seller_phone, `${body} Reply STOP to opt out.`, d.seller_id); res.push(r.ok ? 'text' : null); }
    else if (d.seller_email) { const r = await sendEmail({ brand: 'sellers', to: d.seller_email, subject, text: `${body}\n\n${BRAND}` }); res.push(r.ok ? 'email' : null); }
  } else {
    const to = party === 'buyer' ? d.buyer_email : d.title_email;
    if (to) { const r = await sendEmail({ brand: 'sellers', to, subject, text: `${body}\n\n${CONTACT_NAME}\n${BRAND}\n${CONTACT_PHONE}` }); res.push(r.ok ? 'email' : null); }
  }
  const how = res.filter(Boolean)[0];
  await event(d.id, who, how ? `Update sent to ${party} by ${how}` : `Update to ${party} not sent`, how ? body : `${body}\n(No ${party === 'seller' ? 'texting consent/phone or email' : 'email'} on file, or ${party === 'seller' ? 'texting/email' : 'email'} is not set up.)`);
  return !!how;
}
const canReach = (d, party) => party === 'seller' ? !!((d.seller_sms && d.seller_phone) || d.seller_email) : party === 'buyer' ? !!d.buyer_email : !!d.title_email;

// ---------- automations (every 15 minutes) ----------
async function once(dealId, key) { const { rowCount } = await q('insert into tc_notices (deal_id, key) values ($1,$2) on conflict do nothing', [dealId, key]); return rowCount > 0; }
export async function tcTick() {
  const today = todayCT(), tomorrow = addDays(today, 1);
  const { rows: deals } = await q(`select d.*, (select json_object_agg(key, done_at is not null) from tc_tasks where deal_id = d.id and key is not null) done from tc_deals d where stage <> all($1)`, [['closed', 'canceled']]);
  for (const d of deals) {
    const done = d.done || {};
    // Seller: day-before closing reminder (text only in daytime hours)
    if (d.closing_date === tomorrow && done.closing_scheduled && okToTextNow() && await once(d.id, `seller_reminder_${d.closing_date}`))
      await sendTo(d, 'seller', `Reminder: closing for ${d.address} is tomorrow, ${fmtDate(d.closing_date)}${d.closing_time ? ` at ${d.closing_time}` : ''}, with ${d.title_company || 'the title company'}. Bring a photo ID. Questions? Call or text ${CONTACT_NAME} at ${CONTACT_PHONE}.`, `Closing tomorrow: ${d.address}`, 'Automatic');
    // Title: 3 days out and settlement statement not reviewed yet
    if (d.closing_date && d.closing_date <= addDays(today, 3) && d.closing_date >= today && !done.settlement_review && d.title_email && await once(d.id, `title_ctc_${d.closing_date}`))
      await sendTo(d, 'title', `Closing for ${d.address} is ${fmtDate(d.closing_date)}. Could you send the draft settlement statement and let us know anything still needed to clear to close? Thank you.`, `Settlement statement: ${d.address}`, 'Automatic');
    // End buyer: deposit not in a day after signing
    if (d.assign_date && d.assign_date < today && done.buyer_emd === false && d.buyer_email && await once(d.id, `buyer_emd_${d.assign_date}`))
      await sendTo(d, 'buyer', `Friendly reminder: your deposit for ${d.address} was due to ${d.title_company || 'the title company'} after signing on ${fmtDate(d.assign_date)}. Please confirm wire instructions by phone with title before sending, and reply once it's sent.`, `Deposit due: ${d.address}`, 'Automatic');
  }
  await tcDigest(today);
}
async function tcDigest(today) {
  const to = process.env.ALERT_EMAIL; if (!to) return;
  const hour = +new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', hour: 'numeric', hour12: false }).format(new Date()) % 24;
  if (hour < 7) return;
  const { rows: [st] } = await q(`select value from settings where key = 'tc_digest'`); if (st?.value === today) return;
  await q(`insert into settings (key, value) values ('tc_digest', $1) on conflict (key) do update set value = excluded.value`, [today]);
  const { rows } = await q(`select t.title, t.due, d.id, d.address from tc_tasks t join tc_deals d on d.id = t.deal_id where t.done_at is null and t.due <= $1 and d.stage <> all($2) order by t.due, d.address`, [addDays(today, 2), ['closed', 'canceled']]);
  if (!rows.length) return;
  const by = {}; for (const r of rows) (by[r.id] ||= { address: r.address, tasks: [] }).tasks.push(r);
  const lines = Object.entries(by).map(([id, g]) => `${g.address}\n${g.tasks.map(x => `  ${x.due < today ? 'OVERDUE' : x.due === today ? 'TODAY  ' : 'soon   '} ${fmtDate(x.due)}: ${x.title}`).join('\n')}\n  ${API}/admin/tc/${id}`);
  await sendEmail({ brand: 'sellers', to, subject: `[Boaz] ${rows.length} transaction task${rows.length > 1 ? 's' : ''} due`, text: `Transaction tasks overdue, due today or in the next 2 days:\n\n${lines.join('\n\n')}\n\nAll transactions: ${API}/admin/tc` });
}

// ---------- shared rendering ----------
function duePill(task, today = todayCT()) {
  if (task.done_at) return `<span class="pill on">Done</span>`;
  if (!task.due) return '<span class="pill">No date yet</span>';
  if (task.due < today) return `<span class="pill late">Overdue · ${fmtDate(task.due).replace(/, \d{4}$/, '')}</span>`;
  if (task.due === today) return '<span class="pill due">Due today</span>';
  return `<span class="pill">${fmtDate(task.due).replace(/, \d{4}$/, '')}</span>`;
}
function compliance(d, tasks) {
  const out = [], done = k => tasks.find(x => x.key === k)?.done_at, today = todayCT();
  if (['assignment', 'double_close'].includes(d.kind) && done('contract_signed') && !done('seller_disclosure')) out.push('Seller disclosure of intent to market our equitable interest is not checked off. Tennessee requires it in writing before the contract is signed.');
  if (d.kind === 'assignment' && d.assign_date) {
    const sent = done('assign_notice');
    if (!sent) { const dl = tasks.find(x => x.key === 'assign_notice')?.due; if (dl && dl < today) out.push(`The seller's notice of assignment was due by ${fmtDate(dl)} for an assignment effective ${fmtDate(d.assign_date)}. Send it now and move the assignment date to at least 3 business days after it.`); }
    else { const sentDay = new Date(sent).toLocaleDateString('en-CA', { timeZone: 'America/Chicago' }); const n = businessDaysBetween(sentDay, d.assign_date); if (n < 3) out.push(`The seller's notice went out ${fmtDate(sentDay)}, only ${n} business day${n === 1 ? '' : 's'} before the assignment date. Tennessee requires at least 3. Move the assignment date to ${fmtDate(addBusinessDays(sentDay, 3))} or later.`); }
  }
  const ai = d.ai || {};
  if (ai.assignable === 'no' && d.kind === 'assignment') out.push('The contract reader found the contract is NOT assignable. Consider a double close or get an addendum signed.');
  if (ai.wholesale_disclosure_found === 'no' && d.kind !== 'novation') out.push('The contract reader did not find a wholesaling disclosure in the contract. Make sure the seller signed a separate disclosure.');
  return out;
}

// ---------- admin pages ----------
export function tcAdmin(d) {
  return (r, { page }) => {
    // list
    r.get('/tc', async (req, res) => {
      const stage = STAGES.includes(req.query.stage) ? req.query.stage : '', today = todayCT();
      const where = stage ? 'where d.stage = $1' : `where d.stage <> all($1)`;
      const { rows } = await q(`select d.*, (select min(due) from tc_tasks where deal_id = d.id and done_at is null) next_due,
        (select title from tc_tasks where deal_id = d.id and done_at is null and due is not null order by due, sort limit 1) next_task,
        (select count(*)::int from tc_tasks where deal_id = d.id and done_at is null and due < $2) overdue
        from tc_deals d ${where} order by coalesce(d.closing_date, '9999-12-31'), d.created_at desc`, [stage || ['closed', 'canceled'], today]);
      const { rows: counts } = await q('select stage, count(*)::int n from tc_deals group by stage');
      const cnt = Object.fromEntries(counts.map(c => [c.stage, c.n]));
      const week = rows.filter(x => x.closing_date && x.closing_date >= today && x.closing_date <= addDays(today, 7)).length;
      const od = rows.reduce((s, x) => s + x.overdue, 0);
      res.send(page(req, 'Transactions', `<h1>Transactions <a class="btn sm" href="/admin/tc/new">+ New transaction</a></h1>
      <div class="kpis"><a href="/admin/tc"><b>${rows.length}</b>${stage ? esc(stage) : 'Active transactions'}</a><a class="${week ? 'yel' : ''}"><b>${week}</b>Closing in the next 7 days</a><a class="${od ? 'red' : ''}"><b>${od}</b>Overdue tasks</a></div>
      <div class="pipe">${STAGES.map(s => `<a href="/admin/tc?stage=${encodeURIComponent(s)}">${esc(s)}<b>${cnt[s] || 0}</b></a>`).join('')}</div>
      ${rows.length ? `<div class="scroll"><table><tr><th>Property</th><th>Type</th><th>Stage</th><th>Closing</th><th>Next task</th><th class="hide-sm">Owner</th></tr>
      ${rows.map(x => `<tr class="click"><td><a href="/admin/tc/${x.id}"><b>${esc(x.address)}</b></a>${x.seller_name ? `<br><span class="muted">${esc(x.seller_name)}</span>` : ''}</td><td>${esc(KINDS[x.kind])}</td><td><span class="pill">${esc(x.stage)}</span></td><td>${x.closing_date ? fmtDate(x.closing_date) : '<span class="muted">not set</span>'}</td><td>${x.overdue ? `<span class="pill late">${x.overdue} overdue</span> ` : ''}${x.next_task ? `${esc(x.next_task.slice(0, 70))}${x.next_task.length > 70 ? '…' : ''}<br><span class="muted">${fmtDate(x.next_due)}</span>` : '<span class="muted">—</span>'}</td><td class="hide-sm">${esc(x.assigned_to || '')}</td></tr>`).join('')}</table></div>` : '<p class="muted">No transactions here yet. Start one when a contract is signed.</p>'}`, 'tc'));
    });

    // new
    r.get('/tc/new', async (req, res) => {
      const leadId = +req.query.lead || 0;
      const { rows: [lead] } = leadId ? await q('select * from sellers where id = $1', [leadId]) : { rows: [] };
      const { rows: leads } = await q(`select id, address, name from sellers where status <> all($1) order by created_at desc limit 300`, [['dead']]);
      res.send(page(req, 'New transaction', `<p class="muted" style="margin:0"><a href="/admin/tc">← Transactions</a></p><h1>New transaction</h1>
      <form class="card" method="post" action="/admin/tc/new" enctype="multipart/form-data" style="display:grid;gap:12px">
        <label>Signed contract (PDF or photo) ${d.aiReady() ? '— AI reads it and fills in the dates, price and parties' : '<span class="muted">(AI is not set up, so you will enter the details)</span>'}<input type="file" name="contract" accept="application/pdf,image/*"></label>
        <div class="grid"><label>Deal type<select name="kind">${Object.entries(KINDS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label>
        <label>Seller lead<select name="seller_id"><option value="">— none —</option>${leads.map(l => `<option value="${l.id}" ${l.id === leadId ? 'selected' : ''}>${esc(l.address)}${l.name ? ` · ${esc(l.name)}` : ''}</option>`).join('')}</select></label></div>
        <div class="grid"><label>Property address<input name="address" value="${esc(lead?.address || '')}" placeholder="Filled from the contract if left blank"></label><label>Contract date<input type="date" name="contract_date"></label><label>Closing date<input type="date" name="closing_date"></label></div>
        <p class="muted" style="margin:0">You can edit everything on the next page. The checklist and deadlines are built from the deal type and these dates.</p>
        <div><button>Start transaction</button></div></form>`, 'tc'));
    });
    r.post('/tc/new', d.upload.single('contract'), async (req, res) => {
      const b = req.body || {}, file = req.file, who = req.user.name;
      const { rows: [lead] } = +b.seller_id ? await q('select * from sellers where id = $1', [+b.seller_id]) : { rows: [] };
      const f = { kind: b.kind, address: b.address || lead?.address, seller_id: lead?.id, seller_name: lead?.name, seller_phone: lead?.phone, seller_email: lead?.email, seller_sms: lead?.sms_consent && !lead?.opted_out, contract_date: b.contract_date, closing_date: b.closing_date };
      let mime = file?.mimetype, ai = null;
      if (file && !/^(application\/pdf|image\/(jpeg|png|webp|gif))$/.test(mime)) mime = null;
      if (file && mime && d.aiReady()) {
        try {
          ai = await d.readContract({ data: file.buffer, mime });
          const pick = (k, v) => { if (!f[k] && v) f[k] = v; };
          pick('address', ai.address); pick('county', ai.county); pick('seller_name', ai.seller_names); pick('seller_phone', ai.seller_phone); pick('seller_email', ai.seller_email);
          pick('purchase_price', ai.purchase_price && String(ai.purchase_price)); pick('emd_amount', ai.earnest_money && String(ai.earnest_money));
          for (const [k, a] of [['contract_date', 'contract_date'], ['emd_due', 'earnest_money_due'], ['inspection_end', 'inspection_period_end'], ['closing_date', 'closing_date']]) pick(k, isDate(ai[a]) ? ai[a] : '');
          pick('title_company', ai.title_company);
          f.ai = ai;
        } catch (e) { console.error('contract read', e.message); }
      }
      const deal = await createTransaction(f, who);
      if (file && mime) await saveDoc(deal.id, { name: file.originalname || 'Signed contract', kind: 'contract', mime, data: file.buffer, by: who, shareTitle: true });
      if (lead && !['closed', 'under contract'].includes(lead.status)) await q(`update sellers set status = 'under contract' where id = $1`, [lead.id]);
      res.redirect(`/admin/tc/${deal.id}`);
    });

    // detail
    r.get('/tc/:id(\\d+)', async (req, res) => {
      const x = await getDeal(+req.params.id); if (!x) return res.sendStatus(404);
      const [{ rows: tasks }, { rows: docs }, { rows: evs }, { rows: users }, { rows: buyers }] = await Promise.all([
        q('select * from tc_tasks where deal_id = $1 order by sort, id', [x.id]),
        q('select id, created_at, name, kind, size, added_by, share_title, share_buyer from tc_docs where deal_id = $1 order by created_at desc', [x.id]),
        q('select * from tc_events where deal_id = $1 order by created_at desc limit 200', [x.id]),
        q('select name from users order by name'), q('select id, name, company from buyers order by name')]);
      const today = todayCT(), flags = compliance(x, tasks), ai = x.ai;
      const open = tasks.filter(k => !k.done_at), done = tasks.filter(k => k.done_at);
      const nextClose = x.closing_date ? `${fmtDate(x.closing_date)}${x.closing_time ? ` at ${esc(x.closing_time)}` : ''}` : 'not set';
      const taskRow = k => {
        const def = taskDef(x.kind, k.key), msgs = def?.notify ? Object.entries(def.notify) : [];
        return `<li style="padding:10px 0;border-bottom:1px solid #e6ecec"><div class="row" style="justify-content:space-between;align-items:flex-start;flex-wrap:nowrap;gap:10px"><div style="flex:1"><b>${esc(k.title)}</b> <span class="muted" style="font-size:12px">${ROLES[k.role] || ''}</span>${def?.help ? `<div class="muted" style="font-size:13px">${esc(def.help)}</div>` : ''}${k.notes ? `<div style="font-size:13px">${esc(k.notes)}</div>` : ''}</div><div style="flex:none">${duePill(k, today)}</div></div>
        ${k.done_at ? `<div class="muted" style="font-size:12px">Done ${new Date(k.done_at).toLocaleDateString('en-US', { timeZone: 'America/Chicago', month: 'short', day: 'numeric' })} by ${esc(k.done_by)} · <form method="post" action="/admin/tc/${x.id}/task/${k.id}/undo" style="display:inline"><button class="btn2 sm" style="min-height:24px">Undo</button></form></div>`
        : `<details style="border:0"><summary style="font-size:14px;padding:6px 0;color:#0f6b6b">Mark done${msgs.length ? ' and send updates' : ''}</summary><form method="post" action="/admin/tc/${x.id}/task/${k.id}/done" style="display:grid;gap:8px;padding:6px 0 4px">
          ${msgs.map(([party, fn]) => { const ok = canReach(x, party); return `<label style="display:flex;gap:8px;align-items:flex-start;font-weight:500"><input type="checkbox" name="notify" value="${party}" ${ok ? 'checked' : 'disabled'} style="width:auto;min-height:0;margin-top:3px"><span><b>${ROLES[party]}</b>${ok ? '' : ' <span class="pill off">no contact on file</span>'}<br><span class="muted">${esc(fn(x))}</span></span></label>`; }).join('')}
          <input name="note" placeholder="Note (optional)"><div><button class="sm">Mark done</button></div></form></details>`}</li>`;
      };
      const dateInputs = Object.keys(DATES).map(f => `<label>${esc(dateLabel(f, x.kind))}<input type="date" name="${f}" value="${x[f] || ''}"></label>`).join('');
      const role = r => `${API}/tc/p/${r === 'title' ? x.title_token : x.buyer_token}`;
      res.send(page(req, x.address, `<p class="muted" style="margin:0"><a href="/admin/tc">← Transactions</a></p>
      <h1 style="margin-bottom:6px">${esc(x.address)}</h1>
      <div class="row" style="margin-bottom:14px"><span class="pill on">${esc(KINDS[x.kind])}</span><span class="pill">${esc(x.stage)}</span><span class="muted">Closing: <b>${nextClose}</b>${x.assigned_to ? ` · ${esc(x.assigned_to)}` : ''}${x.seller_id ? ` · <a href="/admin/lead/${x.seller_id}">Seller lead</a>` : ''}</span></div>
      ${flags.map(f => `<div class="card" style="border-left:5px solid #b8322a;padding:12px 16px"><b>Compliance:</b> ${esc(f)}</div>`).join('')}
      ${ai ? `<details class="card"><summary style="font-size:15px;padding:0"><b>AI contract read:</b> ${esc(ai.document_type || '')} · assignable: ${esc(ai.assignable)} · signatures: ${esc(ai.signatures_complete)}${ai.red_flags?.length ? ` · <span class="pill late">${ai.red_flags.length} red flag${ai.red_flags.length > 1 ? 's' : ''}</span>` : ''}</summary>
        ${ai.red_flags?.length ? `<p><b>Red flags</b></p><ul>${ai.red_flags.map(f => `<li>${esc(f)}</li>`).join('')}</ul>` : ''}${ai.assignment_clause ? `<p><b>Assignment clause:</b> “${esc(ai.assignment_clause)}”</p>` : ''}
        ${ai.contingencies?.length ? `<p><b>Contingencies:</b> ${ai.contingencies.map(esc).join('; ')}</p>` : ''}${ai.special_terms?.length ? `<p><b>Special terms:</b> ${ai.special_terms.map(esc).join('; ')}</p>` : ''}<p class="muted" style="font-size:13px">Always check the AI's dates and numbers against the contract.</p></details>` : ''}
      <div class="two"><div>
        <div class="card"><h2 style="margin-top:0">Checklist <span class="muted" style="font-size:14px;font-weight:500">${done.length} of ${tasks.length} done</span></h2><ul class="tl">${open.map(taskRow).join('')}</ul>
          ${done.length ? `<details style="border:0;margin-top:8px"><summary style="font-size:14px">Done (${done.length})</summary><ul class="tl">${done.map(taskRow).join('')}</ul></details>` : ''}
          <form method="post" action="/admin/tc/${x.id}/task" class="row" style="margin-top:12px"><input name="title" placeholder="Add a task" required style="flex:2"><input type="date" name="due" style="flex:1"><select name="role" style="flex:1">${Object.entries(ROLES).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select><button class="btn2 sm">Add</button></form></div>
        <form class="card" method="post" action="/admin/tc/${x.id}/message" style="display:grid;gap:10px"><h2 style="margin:0">Send an update</h2>
          <div class="grid"><label>To<select name="party">${['seller', 'buyer', 'title'].map(p => `<option value="${p}" ${canReach(x, p) ? '' : 'disabled'}>${ROLES[p]}${canReach(x, p) ? '' : ' (no contact)'}</option>`).join('')}</select></label></div>
          <label>Message<textarea name="body" required placeholder="Title has everything they need. We're on track for closing Friday."></textarea></label>
          <p class="muted" style="margin:0;font-size:13px">Seller: text if they agreed to texts, otherwise email. Buyer and title: email.</p><div><button>Send</button></div></form>
        <div class="card"><h2 style="margin-top:0">History</h2><ul class="tl">${evs.map(e => `<li><span class="k">${esc(e.kind)}</span> <span class="w">${new Date(e.created_at).toLocaleString('en-US', { timeZone: 'America/Chicago', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })} · ${esc(e.who || '')}</span>${e.body ? `<div>${esc(e.body)}</div>` : ''}</li>`).join('')}</ul></div>
      </div><div>
        <form class="card" method="post" action="/admin/tc/${x.id}/edit" style="display:grid;gap:10px"><h2 style="margin:0">Deal</h2>
          <div class="grid"><label>Stage<select name="stage">${STAGES.map(s => `<option ${s === x.stage ? 'selected' : ''}>${s}</option>`).join('')}</select></label><label>Deal type<select name="kind">${Object.entries(KINDS).map(([k, v]) => `<option value="${k}" ${k === x.kind ? 'selected' : ''}>${v}</option>`).join('')}</select></label><label>Owner<select name="assigned_to"><option value="">—</option>${users.map(u => `<option ${u.name === x.assigned_to ? 'selected' : ''}>${esc(u.name)}</option>`).join('')}</select></label></div>
          <label>Address<input name="address" value="${esc(x.address)}"></label><label>County<input name="county" value="${esc(x.county)}"></label>
          <b style="font-size:13px;margin-top:6px">Key dates (deadlines update automatically)</b><div class="grid">${dateInputs}<label>Closing time<input name="closing_time" value="${esc(x.closing_time)}" placeholder="10:00 AM"></label></div>
          <b style="font-size:13px;margin-top:6px">Money</b><div class="grid">${MONEY.filter(m => m !== (x.kind === 'assignment' ? 'resale_price' : 'assignment_fee')).map(m => `<label>${MONEY_LABEL[m]}<input name="${m}" value="${esc(x[m])}"></label>`).join('')}</div>
          <b style="font-size:13px;margin-top:6px">Seller</b><div class="grid"><label>Name<input name="seller_name" value="${esc(x.seller_name)}"></label><label>Phone<input name="seller_phone" value="${esc(x.seller_phone)}"></label><label>Email<input name="seller_email" value="${esc(x.seller_email)}"></label></div>
          <label style="display:flex;gap:8px;align-items:center;font-weight:500"><input type="checkbox" name="seller_sms" ${x.seller_sms ? 'checked' : ''} style="width:auto;min-height:0"> Seller agreed to get texts</label>
          <b style="font-size:13px;margin-top:6px">End buyer</b><div class="grid"><label>From investor list<select name="buyer_id"><option value="">—</option>${buyers.map(b => `<option value="${b.id}" ${b.id === x.buyer_id ? 'selected' : ''}>${esc(b.name || '')}${b.company ? ` · ${esc(b.company)}` : ''}</option>`).join('')}</select></label><label>Name<input name="buyer_name" value="${esc(x.buyer_name)}"></label><label>Company / LLC<input name="buyer_company" value="${esc(x.buyer_company)}"></label><label>Phone<input name="buyer_phone" value="${esc(x.buyer_phone)}"></label><label>Email<input name="buyer_email" value="${esc(x.buyer_email)}"></label></div>
          <b style="font-size:13px;margin-top:6px">Title company</b><div class="grid"><label>Company<input name="title_company" value="${esc(x.title_company)}"></label><label>Contact<input name="title_contact" value="${esc(x.title_contact)}"></label><label>Email<input name="title_email" value="${esc(x.title_email)}"></label><label>Phone<input name="title_phone" value="${esc(x.title_phone)}"></label></div>
          <label>Notes<textarea name="notes">${esc(x.notes)}</textarea></label><div><button class="btn2">Save deal</button></div></form>
        <div class="card"><h2 style="margin-top:0">Documents</h2>
          ${docs.length ? `<table>${docs.map(o => `<tr><td><a href="/admin/tc/doc/${o.id}" target="_blank">${esc(o.name)}</a><br><span class="muted" style="font-size:12px">${new Date(o.created_at).toLocaleDateString('en-US', { timeZone: 'America/Chicago', month: 'short', day: 'numeric' })} · ${esc(o.added_by || '')} · ${Math.max(1, Math.round(o.size / 1024))} KB</span></td><td style="white-space:nowrap"><form method="post" action="/admin/tc/doc/${o.id}/share" class="row" style="gap:6px"><label style="display:flex;gap:4px;align-items:center;font-weight:500"><input type="checkbox" name="title" ${o.share_title ? 'checked' : ''} onchange="this.form.submit()" style="width:auto;min-height:0">Title</label><label style="display:flex;gap:4px;align-items:center;font-weight:500"><input type="checkbox" name="buyer" ${o.share_buyer ? 'checked' : ''} onchange="this.form.submit()" style="width:auto;min-height:0">Buyer</label></form></td></tr>`).join('')}</table><p class="muted" style="font-size:12px">Checked documents show in that party's portal.</p>` : '<p class="muted">No documents yet.</p>'}
          <form method="post" action="/admin/tc/${x.id}/generate" class="row" style="margin-top:10px"><select name="type" style="flex:1">${Object.entries(DOC_TYPES).filter(([, v]) => v.kinds.includes(x.kind)).map(([k, v]) => `<option value="${k}">${esc(v.name)}</option>`).join('')}</select><button class="btn2 sm">Generate PDF</button></form>
          <form method="post" action="/admin/tc/${x.id}/upload" enctype="multipart/form-data" class="row" style="margin-top:10px"><input type="file" name="file" required style="flex:2"><input name="name" placeholder="Name (optional)" style="flex:1"><button class="btn2 sm">Upload</button></form>
          <p class="muted" style="font-size:12px;margin-bottom:0">Generated documents are templates. Have a Tennessee real estate attorney review them before you use them.</p></div>
        <div class="card"><h2 style="margin-top:0">Portals</h2><p class="muted" style="margin-top:0">Private links. Each party sees the closing date, their tasks and the documents you share, and can upload files to you.</p>
          <label>Title company<input readonly value="${esc(role('title'))}" onclick="this.select()"></label><label style="margin-top:8px">End buyer<input readonly value="${esc(role('buyer'))}" onclick="this.select()"></label>
          <form method="post" action="/admin/tc/${x.id}/rotate" style="margin-top:8px" onsubmit="return confirm('Make new portal links? The old links stop working.')"><button class="btn2 sm">Make new links</button></form></div>
      </div></div>`, 'tc'));
    });

    r.post('/tc/:id(\\d+)/edit', async (req, res) => {
      const id = +req.params.id, b = req.body, old = await getDeal(id); if (!old) return res.sendStatus(404);
      const kind = KINDS[b.kind] ? b.kind : old.kind, stage = STAGES.includes(b.stage) ? b.stage : old.stage;
      let buyer = {};
      if (+b.buyer_id && +b.buyer_id !== old.buyer_id) { const { rows: [bb] } = await q('select * from buyers where id = $1', [+b.buyer_id]); if (bb) buyer = { buyer_name: bb.name, buyer_company: bb.company, buyer_phone: bb.phone, buyer_email: bb.email }; }
      const vals = { kind, stage, address: t(b.address) || old.address, county: t(b.county, 60) || null, assigned_to: t(b.assigned_to, 60) || null, closing_time: t(b.closing_time, 30) || null, notes: t(b.notes, 4000) || null, seller_sms: b.seller_sms === 'on', buyer_id: +b.buyer_id || null };
      for (const f of Object.keys(DATES)) vals[f] = isDate(b[f]) ? b[f] : null;
      for (const f of MONEY) vals[f] = b[f] === undefined ? old[f] : (t(b[f], 40) || null);
      for (const f of PARTY) vals[f] = buyer[f] ?? (t(b[f], 150) || null);
      if (stage === 'closed' && old.stage !== 'closed') vals.closed_at = new Date();
      const keys = Object.keys(vals);
      await q(`update tc_deals set ${keys.map((k, i) => `${k} = $${i + 2}`).join(', ')}, updated_at = now() where id = $1`, [id, ...keys.map(k => vals[k])]);
      const changes = keys.filter(k => String(old[k] ?? '') !== String(vals[k] ?? '') && k !== 'closed_at').map(k => `${k.replace(/_/g, ' ')}: ${old[k] ?? '—'} → ${vals[k] ?? '—'}`);
      if (kind !== old.kind) { await q('delete from tc_tasks where deal_id = $1 and key is not null and done_at is null', [id]); const { rows: kept } = await q('select key from tc_tasks where deal_id = $1 and key is not null', [id]); const have = new Set(kept.map(k => k.key)); const nd = await getDeal(id); for (const [i, def] of CHECKLISTS[kind].entries()) if (!have.has(def.key)) await q('insert into tc_tasks (deal_id, key, title, role, due, sort) values ($1,$2,$3,$4,$5,$6)', [id, def.key, def.title, def.role, dueDate(def, nd), (i + 1) * 10]); }
      await syncDue(await getDeal(id));
      if (changes.length) await event(id, req.user.name, 'Deal updated', changes.join('\n'));
      if (stage === 'closed' && old.stage !== 'closed' && old.seller_id) await q(`update sellers set status = 'closed' where id = $1`, [old.seller_id]);
      res.redirect(`/admin/tc/${id}`);
    });

    r.post('/tc/:id(\\d+)/task/:tid(\\d+)/done', async (req, res) => {
      const id = +req.params.id, x = await getDeal(id);
      const { rows: [k] } = await q('update tc_tasks set done_at = now(), done_by = $3, notes = coalesce(nullif($4, \'\'), notes) where id = $2 and deal_id = $1 and done_at is null returning *', [id, +req.params.tid, req.user.name, t(req.body.note, 1000)]);
      if (k) {
        await event(id, req.user.name, 'Task done', k.title + (req.body.note ? `\n${t(req.body.note, 1000)}` : ''));
        const def = taskDef(x.kind, k.key);
        if (def?.stage && STAGES.indexOf(def.stage) > STAGES.indexOf(x.stage)) { await q('update tc_deals set stage = $2, updated_at = now(), closed_at = case when $2 = \'closed\' then now() else closed_at end where id = $1', [id, def.stage]); await event(id, 'Automatic', 'Stage changed', `${x.stage} → ${def.stage}`); if (def.stage === 'closed' && x.seller_id) await q(`update sellers set status = 'closed' where id = $1`, [x.seller_id]); }
        for (const party of [].concat(req.body.notify || [])) if (def?.notify?.[party]) await sendTo(x, party, def.notify[party](x), `Update: ${x.address}`, req.user.name);
      }
      res.redirect(`/admin/tc/${id}`);
    });
    r.post('/tc/:id(\\d+)/task/:tid(\\d+)/undo', async (req, res) => {
      const { rows: [k] } = await q('update tc_tasks set done_at = null, done_by = null where id = $2 and deal_id = $1 returning title', [+req.params.id, +req.params.tid]);
      if (k) { await event(+req.params.id, req.user.name, 'Task reopened', k.title); await syncDue(await getDeal(+req.params.id)); }
      res.redirect(`/admin/tc/${+req.params.id}`);
    });
    r.post('/tc/:id(\\d+)/task', async (req, res) => {
      const id = +req.params.id, b = req.body;
      if (t(b.title)) { await q('insert into tc_tasks (deal_id, title, role, due, sort) values ($1,$2,$3,$4,1000)', [id, t(b.title, 300), ROLES[b.role] ? b.role : 'us', isDate(b.due) ? b.due : null]); await event(id, req.user.name, 'Task added', t(b.title, 300)); }
      res.redirect(`/admin/tc/${id}`);
    });
    r.post('/tc/:id(\\d+)/message', async (req, res) => {
      const x = await getDeal(+req.params.id), party = ['seller', 'buyer', 'title'].includes(req.body.party) ? req.body.party : null;
      if (x && party && t(req.body.body)) await sendTo(x, party, t(req.body.body, 1500), `Update: ${x.address}`, req.user.name);
      res.redirect(`/admin/tc/${+req.params.id}`);
    });
    r.post('/tc/:id(\\d+)/generate', async (req, res) => {
      try { await generateDoc(+req.params.id, req.body.type, req.user.name); } catch (e) { console.error('generate', e.message); }
      res.redirect(`/admin/tc/${+req.params.id}`);
    });
    r.post('/tc/:id(\\d+)/upload', d.upload.single('file'), async (req, res) => {
      const f = req.file;
      if (f) { const doc = await saveDoc(+req.params.id, { name: t(req.body.name, 160) || f.originalname, mime: f.mimetype || 'application/octet-stream', data: f.buffer, by: req.user.name }); await event(+req.params.id, req.user.name, 'Document uploaded', doc.name); }
      res.redirect(`/admin/tc/${+req.params.id}`);
    });
    r.post('/tc/:id(\\d+)/rotate', async (req, res) => {
      await q('update tc_deals set title_token = $2, buyer_token = $3 where id = $1', [+req.params.id, token(), token()]);
      await event(+req.params.id, req.user.name, 'Portal links replaced'); res.redirect(`/admin/tc/${+req.params.id}`);
    });
    r.get('/tc/doc/:id(\\d+)', async (req, res) => {
      const { rows: [o] } = await q('select name, mime, data from tc_docs where id = $1', [+req.params.id]);
      if (!o) return res.sendStatus(404);
      res.set('Content-Type', o.mime).set('Content-Disposition', `inline; filename="${o.name.replace(/[^\w .,()-]/g, '')}"`).send(o.data);
    });
    r.post('/tc/doc/:id(\\d+)/share', async (req, res) => {
      const { rows: [o] } = await q('update tc_docs set share_title = $2, share_buyer = $3 where id = $1 returning deal_id, name', [+req.params.id, req.body.title === 'on', req.body.buyer === 'on']);
      if (o) await event(o.deal_id, req.user.name, 'Sharing changed', `${o.name}: title ${req.body.title === 'on' ? 'yes' : 'no'}, buyer ${req.body.buyer === 'on' ? 'yes' : 'no'}`);
      res.redirect(o ? `/admin/tc/${o.deal_id}` : '/admin/tc');
    });
  };
}

// ---------- portals for the title company and the end buyer (no login, private link) ----------
export function tcPortal(upload) {
  const r = express.Router();
  const hits = new Map();
  r.use((req, res, next) => { res.set('Cache-Control', 'no-store').set('X-Robots-Tag', 'noindex'); next(); });
  async function who(tok) {
    if (!tok || tok.length < 20) return null;
    const { rows: [x] } = await q('select * from tc_deals where title_token = $1 or buyer_token = $1', [tok]);
    if (!x) return null;
    return { deal: x, role: x.title_token === tok ? 'title' : 'buyer' };
  }
  const shell = (title, body) => `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>${esc(title)} · ${BRAND}</title>
<style>:root{color-scheme:light}*{box-sizing:border-box}body{margin:0;font:16px/1.55 system-ui,-apple-system,sans-serif;color:#1c2629;background:#f3f6f6}header{background:#fff;border-bottom:3px solid #f2b705;padding:10px 16px;text-align:center}header img{height:64px}main{max-width:760px;margin:0 auto;padding:20px 16px 60px}h1{font-size:24px;margin:.2em 0}.card{background:#fff;border:1px solid #dfe6e6;border-radius:12px;padding:16px;margin:14px 0}.muted{color:#4d5b5e}.pill{display:inline-block;padding:2px 9px;border-radius:999px;font-size:12px;font-weight:700;background:#e6ecec}.on{background:#d5efe9;color:#0b5151}ul{padding-left:20px}a{color:#0f6b6b}input{font:15px system-ui;padding:8px;border:1px solid #cfd8d8;border-radius:8px;width:100%}button{background:#0f6b6b;color:#fff;border:0;border-radius:8px;padding:10px 16px;font-weight:700;cursor:pointer;margin-top:8px}</style></head>
<body><header><img src="https://4neighborshomebuyers.com/img/logo-teal-sm.png" alt="${BRAND}"></header><main>${body}</main></body></html>`;
  r.get('/p/:tok', async (req, res) => {
    const w = await who(req.params.tok); if (!w) return res.status(404).send(shell('Not found', '<h1>This link is not active</h1><p>Ask us for a new one.</p>'));
    const x = w.deal;
    const [{ rows: tasks }, { rows: docs }] = await Promise.all([
      q('select title, due, done_at from tc_tasks where deal_id = $1 and role = $2 order by sort, id', [x.id, w.role]),
      q(`select id, name, created_at from tc_docs where deal_id = $1 and ${w.role === 'title' ? 'share_title' : 'share_buyer'} order by created_at desc`, [x.id])]);
    const msg = req.query.m === 'ok' ? '<div class="card" style="border-left:5px solid #0f6b6b">Thank you. We got your file.</div>' : '';
    res.send(shell(x.address, `<p class="muted" style="margin:0">${w.role === 'title' ? 'Title company portal' : 'Buyer portal'} · ${esc(KINDS[x.kind])}</p><h1>${esc(x.address)}</h1>${msg}
      <div class="card"><b>Status:</b> <span class="pill">${esc(x.stage)}</span><br><b>Closing:</b> ${x.closing_date ? `${fmtDate(x.closing_date)}${x.closing_time ? ` at ${esc(x.closing_time)}` : ''}` : 'to be scheduled'}${w.role === 'buyer' && x.title_company ? `<br><b>Title company:</b> ${esc(x.title_company)}${x.title_phone ? `, ${esc(x.title_phone)}` : ''}` : ''}${w.role === 'title' ? `<br><b>Seller:</b> ${esc(x.seller_name || '-')}<br><b>Buyer:</b> ${esc(x.buyer_company || x.buyer_name || '-')}` : ''}</div>
      ${tasks.length ? `<div class="card"><b>Your items</b><ul>${tasks.map(k => `<li>${k.done_at ? '<span class="pill on">Done</span> ' : ''}${esc(k.title)}${!k.done_at && k.due ? ` <span class="muted">· by ${fmtDate(k.due)}</span>` : ''}</li>`).join('')}</ul></div>` : ''}
      <div class="card"><b>Documents</b>${docs.length ? `<ul>${docs.map(o => `<li><a href="/tc/p/${esc(req.params.tok)}/doc/${o.id}" target="_blank">${esc(o.name)}</a></li>`).join('')}</ul>` : '<p class="muted">Nothing shared yet.</p>'}</div>
      <form class="card" method="post" action="/tc/p/${esc(req.params.tok)}/upload" enctype="multipart/form-data"><b>Send us a file</b><p class="muted" style="margin:4px 0 8px">${w.role === 'title' ? 'Title commitment, settlement statement, payoff letters…' : 'Proof of funds, signed assignment, deposit receipt…'}</p><input type="file" name="file" required><input name="note" placeholder="What is it? (optional)" style="margin-top:8px"><button>Upload</button></form>
      <p class="muted">Questions? Call or text ${esc(CONTACT_NAME)} at <a href="tel:${CONTACT_PHONE.replace(/\D/g, '')}">${esc(CONTACT_PHONE)}</a>. Always confirm wire instructions by phone with the title company before sending money.</p>`));
  });
  r.get('/p/:tok/doc/:id(\\d+)', async (req, res) => {
    const w = await who(req.params.tok); if (!w) return res.sendStatus(404);
    const { rows: [o] } = await q(`select name, mime, data from tc_docs where id = $1 and deal_id = $2 and ${w.role === 'title' ? 'share_title' : 'share_buyer'}`, [+req.params.id, w.deal.id]);
    if (!o) return res.sendStatus(404);
    res.set('Content-Type', o.mime).set('Content-Disposition', `inline; filename="${o.name.replace(/[^\w .,()-]/g, '')}"`).send(o.data);
  });
  r.post('/p/:tok/upload', (req, res, next) => {
    const k = req.ip, now = Date.now(), list = (hits.get(k) || []).filter(x => now - x < 3600e3);
    if (list.length >= 20) return res.status(429).send('Too many uploads. Please try again later.');
    list.push(now); hits.set(k, list); next();
  }, upload.single('file'), async (req, res) => {
    const w = await who(req.params.tok); if (!w) return res.sendStatus(404);
    const f = req.file; if (!f) return res.redirect(`/tc/p/${req.params.tok}`);
    const label = w.role === 'title' ? 'Title company' : 'End buyer';
    const name = `${label}: ${t(req.body.note, 120) || f.originalname}`;
    await saveDoc(w.deal.id, { name, mime: f.mimetype || 'application/octet-stream', data: f.buffer, by: label, shareTitle: w.role === 'title', shareBuyer: w.role === 'buyer' });
    await event(w.deal.id, label, 'File uploaded in portal', name);
    alertEmail(`${label} uploaded a file: ${w.deal.address}`, [name, `${API}/admin/tc/${w.deal.id}`]).catch(() => {});
    res.redirect(`/tc/p/${req.params.tok}?m=ok`);
  });
  return r;
}

export { normalizePhone };
