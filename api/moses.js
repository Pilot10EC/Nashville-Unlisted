// Moses: the AI assistant inside Boaz. Ask for any file or record in the CRM and he finds it.
// He can read everything in Boaz and make draft documents; he cannot send messages, delete or change records.
import { q } from './db.js';
import { esc } from './admin.js';
import { ai, aiReady, MODEL } from './ai.js';
import { KINDS, fmtDate, todayCT, addDays } from './tc-flows.js';
import { DOC_TYPES } from './tc-docs.js';
import { generateDoc } from './tc.js';

export async function migrateMoses() {
  await q(`create table if not exists moses_messages (id serial primary key, user_id int not null, created_at timestamptz not null default now(), role text not null, body text not null);
    create index if not exists moses_user on moses_messages (user_id, id);`);
}

const like = s => `%${String(s || '').trim().replace(/[%_]/g, '')}%`;
const kb = n => `${Math.max(1, Math.round((n || 0) / 1024))} KB`;

const TOOLS = [
  { name: 'search', description: 'Search Boaz for seller leads, investors (buyers list), marketed deals, transactions and emails (to and from the company mailbox) by address, street, city, county, name, company, phone or email. Use a short distinctive term such as a street name or last name.',
    input_schema: { type: 'object', properties: { query: { type: 'string' }, types: { type: 'array', items: { type: 'string', enum: ['leads', 'investors', 'deals', 'transactions', 'emails'] }, description: 'Leave out to search everything' } }, required: ['query'] } },
  { name: 'get_record', description: 'Full details of one record: a lead (with history), an investor, a marketed deal, or a transaction (with checklist, deadlines, documents and history).',
    input_schema: { type: 'object', properties: { type: { type: 'string', enum: ['lead', 'investor', 'deal', 'transaction'] }, id: { type: 'integer' } }, required: ['type', 'id'] } },
  { name: 'find_files', description: 'Find stored files: transaction documents (contracts, assignments, notices, title docs, uploads from title or buyers), seller photos and deal photos. Filter by words in the file name or property address, or by record id.',
    input_schema: { type: 'object', properties: { query: { type: 'string', description: 'Words from the file name or property address, e.g. "assignment Elm" or "contract"' }, transaction_id: { type: 'integer' }, lead_id: { type: 'integer' }, deal_id: { type: 'integer' } } } },
  { name: 'due', description: 'What needs attention: transaction tasks and lead follow-ups that are overdue or due within the next N days, plus upcoming closings.',
    input_schema: { type: 'object', properties: { days: { type: 'integer', description: 'Look ahead this many days, default 7' } } } },
  { name: 'pipeline', description: 'Counts and totals: leads by status, transactions by stage, closings in the next 30 days with expected assignment fees.', input_schema: { type: 'object', properties: {} } },
  { name: 'generate_document', description: `Create a draft PDF for a transaction and save it to its documents. Types: ${Object.entries(DOC_TYPES).map(([k, v]) => `${k} (${v.name}; for ${v.kinds.join('/')})`).join(', ')}. Only do this when the user asks for the document to be made.`,
    input_schema: { type: 'object', properties: { transaction_id: { type: 'integer' }, type: { type: 'string', enum: Object.keys(DOC_TYPES) } }, required: ['transaction_id', 'type'] } },
];

export async function run(name, a, user) {
  switch (name) {
    case 'search': {
      const types = a.types?.length ? a.types : ['leads', 'investors', 'deals', 'transactions', 'emails'], p = [like(a.query)], out = {};
      if (types.includes('leads')) out.leads = (await q(`select id, address, name, phone, status, created_at::date from sellers where address ilike $1 or name ilike $1 or phone ilike $1 or email ilike $1 or notes ilike $1 order by created_at desc limit 15`, p)).rows.map(r => ({ ...r, url: `/admin/lead/${r.id}` }));
      if (types.includes('investors')) out.investors = (await q(`select id, name, company, email, phone, areas, strategy from buyers where name ilike $1 or company ilike $1 or email ilike $1 or phone ilike $1 or areas ilike $1 or notes ilike $1 limit 15`, p)).rows.map(r => ({ ...r, url: `/admin/buyer/${r.id}` }));
      if (types.includes('deals')) out.deals = (await q(`select id, address, city, published, sheet->>'headline' headline from deals where address ilike $1 or city ilike $1 or sheet->>'headline' ilike $1 order by created_at desc limit 15`, p)).rows.map(r => ({ ...r, url: `/admin/deal/${r.id}` }));
      if (types.includes('transactions')) out.transactions = (await q(`select id, address, county, kind, stage, seller_name, coalesce(buyer_company, buyer_name) end_buyer, title_company, closing_date from tc_deals where address ilike $1 or county ilike $1 or seller_name ilike $1 or buyer_name ilike $1 or buyer_company ilike $1 or title_company ilike $1 order by created_at desc limit 15`, p)).rows.map(r => ({ ...r, kind: KINDS[r.kind], url: `/admin/tc/${r.id}` }));
      if (types.includes('emails')) out.emails = (await q(`select id, sent_at, direction, from_name, from_email, to_emails, subject, left(body, 1500) body, attachments, seller_id, buyer_id from emails where subject ilike $1 or body ilike $1 or from_email ilike $1 or from_name ilike $1 or to_emails ilike $1 order by sent_at desc limit 15`, p)).rows.map(r => ({ ...r, url: r.seller_id ? `/admin/lead/${r.seller_id}#emails` : r.buyer_id ? `/admin/buyer/${r.buyer_id}#emails` : '/admin/email?all=1' }));
      return out;
    }
    case 'get_record': {
      const id = +a.id;
      if (a.type === 'lead') {
        const { rows: [s] } = await q('select id, created_at, source, status, address, name, phone, email, motivation, timeline, asking_price, assigned_to, next_followup_at, last_contacted_at, notes, estimate->>\'total_low\' repair_low, estimate->>\'total_high\' repair_high from sellers where id = $1', [id]);
        if (!s) return { error: 'not found' };
        const { rows: acts } = await q('select created_at, user_name, kind, left(body, 300) body from activities where seller_id = $1 order by created_at desc limit 15', [id]);
        const { rows: tx } = await q('select id, stage, kind from tc_deals where seller_id = $1', [id]);
        const { rows: em } = await q('select sent_at, direction, from_email, to_emails, subject, left(body, 800) body, attachments from emails where seller_id = $1 order by sent_at desc limit 10', [id]);
        return { ...s, url: `/admin/lead/${id}`, history: acts, emails: em, transactions: tx.map(x => ({ ...x, kind: KINDS[x.kind], url: `/admin/tc/${x.id}` })) };
      }
      if (a.type === 'investor') { const { rows: [b] } = await q('select * from buyers where id = $1', [id]); if (!b) return { error: 'not found' }; const { rows: em } = await q('select sent_at, direction, from_email, to_emails, subject, left(body, 800) body, attachments from emails where buyer_id = $1 order by sent_at desc limit 10', [id]); return { ...b, url: `/admin/buyer/${id}`, emails: em }; }
      if (a.type === 'deal') { const { rows: [x] } = await q('select id, created_at, address, city, facts, sheet, published, sent_at, sent_count from deals where id = $1', [id]); return x ? { ...x, url: `/admin/deal/${id}`, public_url: x.published ? `/deal/${id}` : null } : { error: 'not found' }; }
      if (a.type === 'transaction') {
        const { rows: [x] } = await q('select * from tc_deals where id = $1', [id]); if (!x) return { error: 'not found' };
        const [{ rows: tasks }, { rows: docs }, { rows: evs }] = await Promise.all([
          q('select title, role, due, done_at::date done, done_by from tc_tasks where deal_id = $1 order by sort, id', [id]),
          q('select id, name, kind, created_at::date added, added_by, size, share_title, share_buyer from tc_docs where deal_id = $1 order by created_at desc', [id]),
          q('select created_at, who, kind, left(body, 300) body from tc_events where deal_id = $1 order by created_at desc limit 15', [id])]);
        const { title_token, buyer_token, ai: aiRead, ...rest } = x;
        return { ...rest, kind: KINDS[x.kind], url: `/admin/tc/${id}`, ai_contract_red_flags: aiRead?.red_flags || [], checklist: tasks, documents: docs.map(o => ({ ...o, size: kb(o.size), url: `/admin/tc/doc/${o.id}` })), recent_history: evs };
      }
      return { error: 'unknown type' };
    }
    case 'find_files': {
      const words = String(a.query || '').split(/\s+/).filter(w => w.length > 1).slice(0, 5);
      const files = [];
      { const p = [], w = [];
        if (a.transaction_id) { p.push(+a.transaction_id); w.push(`o.deal_id = $${p.length}`); }
        for (const word of words) { p.push(like(word)); w.push(`(o.name ilike $${p.length} or d.address ilike $${p.length} or o.kind ilike $${p.length})`); }
        if (!a.lead_id && !a.deal_id) {
          const { rows } = await q(`select o.id, o.name, o.kind, o.created_at::date added, o.added_by, o.size, d.id tid, d.address from tc_docs o join tc_deals d on d.id = o.deal_id ${w.length ? 'where ' + w.join(' and ') : ''} order by o.created_at desc limit 25`, p);
          files.push(...rows.map(r => ({ file: r.name, type: r.kind, property: r.address, added: r.added, by: r.added_by, size: kb(r.size), url: `/admin/tc/doc/${r.id}`, transaction_url: `/admin/tc/${r.tid}` })));
        } }
      if (!a.transaction_id && !a.deal_id) {
        const p = [], w = [];
        if (a.lead_id) { p.push(+a.lead_id); w.push(`s.id = $${p.length}`); }
        for (const word of words.filter(x => !/^(photos?|pictures?|pics?|images?)$/i.test(x))) { p.push(like(word)); w.push(`s.address ilike $${p.length}`); }
        if (w.length) { const { rows } = await q(`select ph.id, s.id sid, s.address from seller_photos ph join sellers s on s.id = ph.seller_id where ${w.join(' and ')} order by ph.id limit 20`, p);
          files.push(...rows.map(r => ({ file: `Seller photo #${r.id}`, type: 'seller photo', property: r.address, url: `/admin/photo/${r.id}`, lead_url: `/admin/lead/${r.sid}` }))); }
      }
      if (!a.transaction_id && !a.lead_id) {
        const p = [], w = [];
        if (a.deal_id) { p.push(+a.deal_id); w.push(`d.id = $${p.length}`); }
        for (const word of words.filter(x => !/^(photos?|pictures?|pics?|images?)$/i.test(x))) { p.push(like(word)); w.push(`(d.address ilike $${p.length} or d.city ilike $${p.length})`); }
        if (w.length) { const { rows } = await q(`select ph.id, d.id did, d.address from deal_photos ph join deals d on d.id = ph.deal_id where ${w.join(' and ')} order by ph.id limit 20`, p);
          files.push(...rows.map(r => ({ file: `Deal photo #${r.id}`, type: 'deal photo', property: r.address, url: `/admin/deal-photo/${r.id}`, deal_url: `/admin/deal/${r.did}` }))); }
      }
      return { count: files.length, files };
    }
    case 'due': {
      const today = todayCT(), until = addDays(today, Math.min(60, Math.max(0, +a.days || 7)));
      const { rows: tasks } = await q(`select t.title, t.due, t.role, d.id, d.address from tc_tasks t join tc_deals d on d.id = t.deal_id where t.done_at is null and t.due <= $1 and d.stage <> all($2) order by t.due`, [until, ['closed', 'canceled']]);
      const { rows: closings } = await q(`select id, address, closing_date, closing_time, stage from tc_deals where closing_date between $1 and $2 and stage <> all($3) order by closing_date`, [today, until, ['closed', 'canceled']]);
      const { rows: follow } = await q(`select id, address, name, status, next_followup_at::date due from sellers where status = any($1) and (next_followup_at is null or next_followup_at < ($2::date + 1)) order by next_followup_at nulls first limit 40`, [['new', 'replied', 'contacted', 'walkthrough set', 'offer made', 'under contract', 'nurture'], until]);
      return { today, transaction_tasks: tasks.map(x => ({ ...x, overdue: x.due < today, url: `/admin/tc/${x.id}` })), closings: closings.map(x => ({ ...x, url: `/admin/tc/${x.id}` })), lead_followups: follow.map(x => ({ ...x, url: `/admin/lead/${x.id}` })) };
    }
    case 'pipeline': {
      const today = todayCT();
      const [{ rows: leads }, { rows: tx }, { rows: soon }] = await Promise.all([
        q('select status, count(*)::int n from sellers group by status'), q('select stage, kind, count(*)::int n from tc_deals group by stage, kind'),
        q(`select id, address, closing_date, kind, assignment_fee, purchase_price, resale_price from tc_deals where closing_date between $1 and $2 and stage <> all($3) order by closing_date`, [today, addDays(today, 30), ['closed', 'canceled']])]);
      const num = v => +String(v || '').replace(/[$,]/g, '') || 0;
      const fees = soon.reduce((s, x) => s + (x.kind === 'assignment' ? num(x.assignment_fee) : Math.max(0, num(x.resale_price) - num(x.purchase_price))), 0);
      return { leads_by_status: leads, transactions: tx.map(x => ({ ...x, kind: KINDS[x.kind] })), closings_next_30_days: soon.map(x => ({ ...x, kind: KINDS[x.kind], url: `/admin/tc/${x.id}` })), expected_fees_next_30_days: fees };
    }
    case 'generate_document': {
      const { rows: [x] } = await q('select id, kind, address from tc_deals where id = $1', [+a.transaction_id]);
      if (!x) return { error: 'transaction not found' };
      if (!DOC_TYPES[a.type]?.kinds.includes(x.kind)) return { error: `${DOC_TYPES[a.type]?.name || a.type} is not used for a ${KINDS[x.kind]} deal` };
      const doc = await generateDoc(x.id, a.type, `Moses (for ${user.name})`);
      return { created: doc.name, url: `/admin/tc/doc/${doc.id}`, transaction_url: `/admin/tc/${x.id}`, note: 'Draft template; an attorney should review before use.' };
    }
  }
  return { error: 'unknown tool' };
}

export async function askMoses(user, text) {
  const { rows: hist } = await q('select role, body from (select * from moses_messages where user_id = $1 order by id desc limit 16) h order by id', [user.id]);
  const messages = [...hist.map(h => ({ role: h.role, content: h.body })), { role: 'user', content: text }];
  while (messages.length && messages[0].role !== 'user') messages.shift();
  const system = `You are Moses, the assistant inside Boaz, the CRM of Four Neighbors Home Buyers, a Tennessee home buying company (wholesaling: assignments, double closes and novations). You are talking with ${user.name}, a team member. Today is ${fmtDate(todayCT())}.
Your job: find any record or file in Boaz, and answer questions about leads, investors, deals and transactions.
Rules:
- Use your tools. Never invent records, files, dates, names or numbers. If you can't find something, say so and say what you searched.
- When you mention a record or file, link it in markdown using the url from the tool, e.g. [Assignment - 12 Elm St.pdf](/admin/tc/doc/5). Use only urls the tools gave you.
- If several things match, list them briefly and ask which one.
- You can read everything and create draft documents. You cannot send texts or emails, change or delete records; tell the user where in Boaz to do that (link the page).
- Be brief and plain: short sentences, bullet lists for several items. Dates like "Tue, Dec 22".
- Generated documents are drafts; remind the user once that an attorney should review legal documents.`;
  let reply = '', steps = 0;
  while (steps++ < 8) {
    const res = await ai().messages.create({ model: MODEL, max_tokens: 1500, system, tools: TOOLS, messages });
    messages.push({ role: 'assistant', content: res.content });
    const uses = res.content.filter(c => c.type === 'tool_use');
    if (!uses.length || res.stop_reason !== 'tool_use') { reply = res.content.filter(c => c.type === 'text').map(c => c.text).join('\n').trim(); break; }
    const results = [];
    for (const u of uses) {
      let out; try { out = await run(u.name, u.input || {}, user); } catch (e) { console.error('moses tool', u.name, e.message); out = { error: 'That lookup failed.' }; }
      results.push({ type: 'tool_result', tool_use_id: u.id, content: JSON.stringify(out).slice(0, 30000) });
    }
    messages.push({ role: 'user', content: results });
  }
  reply ||= "Sorry, I couldn't finish that one. Try asking a narrower question.";
  await q('insert into moses_messages (user_id, role, body) values ($1,$2,$3), ($1,$4,$5)', [user.id, 'user', text, 'assistant', reply]);
  return reply;
}

// Safe markdown: escape everything, then allow **bold**, links to Boaz pages, and bullet lines.
export function renderReply(md) {
  let h = esc(md);
  h = h.replace(/\[([^\]]+)\]\((\/(?:admin|deal|tc)\/[^\s)]*)\)/g, (m, txt, url) => `<a href="${url}" target="_blank">${txt}</a>`);
  h = h.replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>');
  h = h.split('\n').map(l => /^\s*[-•*]\s+/.test(l) ? `<li>${l.replace(/^\s*[-•*]\s+/, '')}</li>` : l).join('\n');
  h = h.replace(/(<li>.*<\/li>\n?)+/g, m => `<ul>${m.replace(/\n/g, '')}</ul>`);
  return h.replace(/\n/g, '<br>');
}

export function mosesAdmin() {
  return (r, { page, keepSignedIn }) => {
    r.get('/moses', async (req, res) => {
      const { rows } = await q('select role, body, created_at from moses_messages where user_id = $1 order by id desc limit 40', [req.user.id]);
      const msgs = rows.reverse();
      const examples = ['Pull the signed contract for the Elm Street deal', "What's due this week?", 'Which deals close in the next 30 days and what are the fees?', 'Find the photos for the Gallatin lead', 'Make the seller notice of assignment for the Madison deal'];
      res.send(page(req, 'Moses', `<h1>Moses <span class="muted" style="font-size:15px;font-weight:500">your Boaz assistant</span></h1>
      <p class="muted" style="margin-top:-6px">On your phone? Open <a href="/admin/app">the Moses app</a>, then Share → Add to Home Screen.</p>
      ${aiReady() ? '' : '<div class="card" style="border-left:5px solid #b8322a">Moses needs the ANTHROPIC_API_KEY setting on Render before he can answer.</div>'}
      <div class="card" id="chat" style="display:grid;gap:12px">${msgs.length ? msgs.map(m => m.role === 'user'
        ? `<div style="justify-self:end;max-width:85%;background:#0f6b6b;color:#fff;border-radius:14px 14px 4px 14px;padding:10px 14px;white-space:pre-wrap">${esc(m.body)}</div>`
        : `<div style="max-width:92%;background:#f3f6f6;border-radius:14px 14px 14px 4px;padding:10px 14px"><b style="font-size:12px;color:#0f6b6b">MOSES</b><div>${renderReply(m.body)}</div></div>`).join('')
        : `<p class="muted" style="margin:0">Ask me for any file or record in Boaz. For example:</p><div class="quick">${examples.map(e => `<label onclick="document.getElementById('ask').value=this.textContent;document.getElementById('ask').focus()">${esc(e)}</label>`).join('')}</div>`}</div>
      <form method="post" action="/admin/moses" class="card row" id="mform" onsubmit="var b=this.querySelector('button');b.disabled=true;b.textContent='Moses is looking…'" style="position:sticky;bottom:8px">
        <input name="q" id="ask" required maxlength="2000" placeholder="Ask Moses…" autocomplete="off" style="flex:1" autofocus><button>Ask</button></form>
      ${msgs.length ? `<form method="post" action="/admin/moses/clear" style="text-align:right"><button class="btn2 sm">Start a new conversation</button></form>` : ''}
      <script>window.scrollTo(0, document.body.scrollHeight)</script>`, 'moses'));
    });
    r.post('/moses', async (req, res) => {
      const text = String(req.body.q || '').trim().slice(0, 2000);
      if (text && aiReady()) { try { await askMoses(req.user, text); } catch (e) { console.error('moses', e.message); await q('insert into moses_messages (user_id, role, body) values ($1,$2,$3), ($1,$4,$5)', [req.user.id, 'user', text, 'assistant', 'Sorry, something went wrong on my end. Please try again in a minute.']); } }
      res.redirect('/admin/moses');
    });
    r.post('/moses/clear', async (req, res) => { await q('delete from moses_messages where user_id = $1', [req.user.id]); res.redirect('/admin/moses'); });
    // ---------- Moses phone app (add to home screen) ----------
    // Same conversation as the Moses page in Boaz, in a full-screen chat built for phones.
    r.get('/app', async (req, res) => {
      keepSignedIn?.(res, req.user.id);
      const { rows } = await q('select role, body from moses_messages where user_id = $1 order by id desc limit 40', [req.user.id]);
      const bubble = m => m.role === 'user' ? `<div class="u">${esc(m.body)}</div>` : `<div class="a"><div>${renderReply(m.body)}</div></div>`;
      const examples = ["What's due this week?", 'Which leads need a call today?', 'Which deals close in the next 30 days?', 'Find the photos for the Gallatin lead'];
      res.set('Cache-Control', 'no-store').send(`<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content">
<title>Moses</title><meta name="apple-mobile-web-app-capable" content="yes"><meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="Moses"><meta name="apple-mobile-web-app-status-bar-style" content="black-translucent"><meta name="theme-color" content="#0f6b6b">
<link rel="manifest" href="/moses-app/manifest.json"><link rel="apple-touch-icon" href="/moses-app/moses-180.png"><link rel="icon" href="/moses-app/moses-192.png">
<style>
*{box-sizing:border-box}html,body{height:100%;margin:0}body{font:16px/1.45 -apple-system,system-ui,sans-serif;color:#1c2629;background:#f3f6f6;display:flex;flex-direction:column;height:100dvh}
header{background:#0f6b6b;color:#fff;padding:calc(env(safe-area-inset-top) + 10px) 16px 10px;display:flex;align-items:center;gap:10px;flex:none}header img{width:34px;height:34px;border-radius:9px}header b{font-size:18px}header span{font-size:12px;opacity:.8;display:block;line-height:1.1}
header button{margin-left:auto;background:transparent;border:1px solid #ffffff88;color:#fff;border-radius:8px;padding:6px 10px;font:600 13px system-ui}
#chat{flex:1;overflow-y:auto;padding:14px 12px;display:flex;flex-direction:column;gap:10px;-webkit-overflow-scrolling:touch}
.u{align-self:flex-end;max-width:85%;background:#0f6b6b;color:#fff;border-radius:16px 16px 4px 16px;padding:9px 13px;white-space:pre-wrap;word-wrap:break-word}
.a{align-self:flex-start;max-width:92%;background:#fff;border:1px solid #e1e8e8;border-radius:16px 16px 16px 4px;padding:9px 13px;word-wrap:break-word}.a ul{margin:4px 0;padding-left:20px}.a a{color:#0f6b6b;font-weight:600}
.typing span{display:inline-block;width:7px;height:7px;margin:0 2px;border-radius:50%;background:#7a8a8d;animation:b 1s infinite}.typing span:nth-child(2){animation-delay:.15s}.typing span:nth-child(3){animation-delay:.3s}@keyframes b{0%,60%,100%{opacity:.3}30%{opacity:1}}
.hello{color:#4d5b5e;text-align:center;margin:auto 0}.hello h2{color:#1c2629;margin:0 0 4px;font-size:20px}.chips{display:flex;flex-direction:column;gap:8px;margin-top:14px}.chips button{background:#fff;border:1px solid #cfd8d8;border-radius:12px;padding:10px 12px;font:15px system-ui;color:#1c2629;text-align:left}
form{flex:none;display:flex;gap:8px;padding:10px 12px calc(env(safe-area-inset-bottom) + 10px);background:#fff;border-top:1px solid #e1e8e8}
textarea{flex:1;font:16px system-ui;padding:10px 12px;border:1px solid #cfd8d8;border-radius:20px;resize:none;max-height:140px;min-height:44px;outline:none}textarea:focus{border-color:#0f6b6b}
form button{background:#0f6b6b;color:#fff;border:0;border-radius:22px;min-width:64px;font:700 15px system-ui}form button:disabled{opacity:.5}
${aiReady() ? '' : '.off{background:#fbe3dc;color:#8f241e;padding:10px 14px;font-size:14px}'}
</style></head><body>
<header><img src="/moses-app/moses-180.png" alt=""><div><b>Moses</b><span>Boaz assistant · ${esc(req.user.name)}</span></div><button id="new" type="button">New chat</button></header>
${aiReady() ? '' : '<div class="off">Moses is offline: the AI key is not set up on the server.</div>'}
<div id="chat">${rows.length ? rows.reverse().map(bubble).join('') : `<div class="hello" id="hello"><h2>Hi ${esc(String(req.user.name || '').split(' ')[0])}, ask me anything in Boaz.</h2>Leads, investors, deals, transactions and files.<div class="chips">${examples.map(e => `<button type="button">${esc(e)}</button>`).join('')}</div></div>`}</div>
<form id="f"><textarea id="q" rows="1" placeholder="Ask Moses…" maxlength="2000" enterkeyhint="send"></textarea><button id="go">Send</button></form>
<script>
const chat = document.getElementById('chat'), f = document.getElementById('f'), box = document.getElementById('q'), go = document.getElementById('go');
const down = () => chat.scrollTop = chat.scrollHeight; down();
const esc = s => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const add = (cls, html) => { document.getElementById('hello')?.remove(); const d = document.createElement('div'); d.className = cls; d.innerHTML = html; chat.append(d); down(); return d; };
box.addEventListener('input', () => { box.style.height = 'auto'; box.style.height = Math.min(box.scrollHeight, 140) + 'px'; });
box.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !('ontouchstart' in window)) { e.preventDefault(); f.requestSubmit(); } });
document.querySelectorAll('.chips button').forEach(b => b.onclick = () => { box.value = b.textContent; f.requestSubmit(); });
f.onsubmit = async e => {
  e.preventDefault(); const text = box.value.trim(); if (!text || go.disabled) return;
  add('u', esc(text)); box.value = ''; box.style.height = 'auto'; go.disabled = true;
  const t = add('a typing', '<span></span><span></span><span></span>');
  try {
    const r = await fetch('/admin/app/ask', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ q: text }), credentials: 'same-origin' });
    if (r.redirected || r.status === 401) { location.href = '/admin/login?next=/admin/app'; return; }
    const j = await r.json(); t.className = 'a'; t.innerHTML = '<div>' + j.html + '</div>';
  } catch { t.className = 'a'; t.textContent = 'No connection. Check your signal and try again.'; }
  go.disabled = false; down();
};
document.getElementById('new').onclick = async () => { if (!confirm('Start a new conversation?')) return; await fetch('/admin/app/clear', { method: 'POST', credentials: 'same-origin' }); location.reload(); };
</script></body></html>`);
    });
    r.post('/app/ask', async (req, res) => {
      const text = String(req.body.q || '').trim().slice(0, 2000);
      if (!text) return res.json({ html: '' });
      if (!aiReady()) return res.json({ html: 'Moses is offline: the AI key is not set up on the server.' });
      try { res.json({ html: renderReply(await askMoses(req.user, text)) }); }
      catch (e) { console.error('moses app', e.message); res.json({ html: 'Sorry, something went wrong on my end. Please try again in a minute.' }); }
    });
    r.post('/app/clear', async (req, res) => { await q('delete from moses_messages where user_id = $1', [req.user.id]); res.json({ ok: true }); });

  };
}
