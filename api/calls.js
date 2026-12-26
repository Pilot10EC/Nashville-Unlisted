// "Calls & texts" page in Boaz: the call log and voicemails for the Four Neighbors number, plus every text
// that went through Boaz. The call half is a port of SISI's numberbarn_calls.py.
//
// The number lives at NumberBarn. Its API gives calls (GET /calls) and voicemails (GET /voicemails), read only.
// It has NO way to read text messages (checked Dec 2026: docs list only SMS on/off for a number), so texts sent
// straight to the number are in the NumberBarn phone app. Texts here are the ones Boaz sent or received (Twilio).
//
// Env: NUMBERBARN_API_TOKEN (same token SISI uses). Optional: NUMBERBARN_LINE (default: CONTACT_PHONE),
// NUMBERBARN_START_DATE (YYYY-MM-DD, hide anything older), NUMBERBARN_API_BASE.
// The token can see every number on the NumberBarn account, so everything is filtered to this one line.
import { q } from './db.js';
import { CONTACT_PHONE, smsReady } from './notify.js';

const env = process.env, TZ = 'America/Chicago', PAGE = 300, MAX_PAGES = 40, CACHE_MS = 180e3;
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const token = () => { const t = (env.NUMBERBARN_API_TOKEN || '').trim(); return /^paste/i.test(t) ? '' : t; };
const base = () => ((env.NUMBERBARN_API_BASE || '').trim() || 'https://www.numberbarn.com/api').replace(/\/$/, '');
export const digits = v => { if (v && typeof v === 'object') v = v.number || v.phone || v.tn || v.value; return String(v ?? '').replace(/\D/g, '').slice(-10); };
const pretty = v => { const d = digits(v); return d.length === 10 ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` : (d || 'Unknown'); };
const line = () => digits(env.NUMBERBARN_LINE || CONTACT_PHONE);
const ymd = d => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
const time = d => d ? d.toLocaleTimeString('en-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit' }) : '';
const dayName = d => d.toLocaleDateString('en-US', { timeZone: TZ, weekday: 'long', month: 'short', day: 'numeric' });
const dt = d => d ? new Date(d).toLocaleString('en-US', { timeZone: TZ, weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
const len = s => s == null ? '' : s < 60 ? `${s} sec` : `${Math.floor(s / 60)} min ${s % 60} sec`;

export function when(v) {
  if (v == null || v === '') return null;
  if (typeof v === 'number' || /^\d{10,13}$/.test(v)) { const n = +v; return new Date(n > 1e11 ? n : n * 1000); }
  let s = String(v).trim().replace(' ', 'T');
  if (/T\d/.test(s) && !/(Z|[+-]\d{2}:?\d{2})$/i.test(s)) s += 'Z';            // no zone given: NumberBarn means UTC
  const d = new Date(s); return isNaN(d) ? null : d;
}
export function seconds(v) {
  if (v == null || v === '') return null;
  const s = String(v).trim();
  if (/^\d+(\.\d+)?$/.test(s)) return Math.floor(+s);
  return /^\d+(:\d+){1,2}$/.test(s) ? s.split(':').reduce((t, p) => t * 60 + +p, 0) : null;
}
const mediaUrl = v => typeof v !== 'string' || !v.trim() ? null : /^https?:\/\//.test(v) ? v : v.startsWith('//') ? 'https:' + v : v.startsWith('/') ? new URL(base()).origin + v : null;

const MISSED = ['no-answer', 'no answer', 'noanswer', 'missed', 'busy', 'cancel', 'abandon', 'fail', 'hang', 'unanswered', 'not answered', 'rejected', 'blocked'];
export function callRow(r) {
  const status = String(r.disposition || r.status || ''), st = status.toLowerCase(), duration = seconds(r.duration);
  const kind = st.includes('voicemail') || st.includes('voice mail') || (seconds(r.voicemailDuration) || 0) > 0 ? 'voicemail'
    : MISSED.some(w => st.includes(w)) || duration === 0 ? 'missed' : 'answered';
  return { id: String(r.callId ?? r.id ?? ''), at: when(r.date ?? r.createDate), from: digits(r.callerId ?? r.from), to: digits(r.tn ?? r.to), name: String(r.callerName || '').trim(),
    duration, outbound: String(r.direction || '').toLowerCase().includes('out'), kind, media: mediaUrl(r.mediaUrl) || mediaUrl(r.callRecordingUrl) };
}
export const vmRow = r => ({ id: String(r.voicemailId ?? r.id ?? r.uuid ?? ''), at: when(r.createDate ?? r.date), from: digits(r.callerId ?? r.from), to: digits(r.tn ?? r.to), duration: seconds(r.duration),
  text: typeof (r.transcription ?? r.transcript) === 'string' ? (r.transcription ?? r.transcript) : '', audio: mediaUrl(r.mediaUrl ?? r.audioUrl ?? r.url) });
export const onLine = (row, ln) => row.to === ln || (!!row.outbound && row.from === ln);
// The call that left a voicemail carries its recording: same caller, within 30 minutes, same number first, then closest.
export function recordingFor(vm, calls) {
  if (!vm.at || !vm.from) return null;
  const gap = c => Math.abs(c.at - vm.at);
  return calls.filter(c => c.media && c.at && c.from === vm.from && gap(c) < 1800e3).sort((a, b) => (a.to !== vm.to) - (b.to !== vm.to) || gap(a) - gap(b))[0]?.media || null;
}

// ---------- reading NumberBarn ----------
const cache = {}, styles = {}, SORT = { calls: 'date', voicemails: 'createDate' };
async function getPage(kind, skip) {
  for (let style = styles[kind] || 0; ; style++) {
    const p = new URLSearchParams(style > 1 ? {} : { $skip: skip, $limit: PAGE, ...(style === 0 ? { [`$sort[${SORT[kind]}]`]: -1 } : {}) });
    let r;
    try { r = await fetch(`${base()}/${kind}?${p}`, { headers: { Authorization: `Bearer ${token()}`, Accept: 'application/json' }, signal: AbortSignal.timeout(30e3) }); }
    catch { throw new Error('NumberBarn could not be reached. Try again in a minute.'); }
    if (r.status === 400 && style < 2) continue;
    if (r.status === 401 || r.status === 403) throw new Error('NumberBarn turned down the key. Check NUMBERBARN_API_TOKEN on the Boaz service in Render.');
    if (!r.ok) throw new Error(`NumberBarn did not answer (error ${r.status}).`);
    styles[kind] = style;
    const j = await r.json().catch(() => { throw new Error('NumberBarn sent back something Boaz could not read.'); });
    const recs = (Array.isArray(j) ? j : Array.isArray(j.data) ? j.data : []).filter(x => x && typeof x === 'object');
    return { recs, total: Number.isInteger(j.total) ? j.total : null, size: j.limit || recs.length || 1, whole: style > 1 };
  }
}
async function load(kind, since) {
  const hit = cache[kind];
  if (hit && Date.now() - hit.t < CACHE_MS && hit.covered <= since) return hit.rows;
  const row = kind === 'calls' ? callRow : vmRow, rows = [];
  const add = recs => { const got = recs.map(row); rows.push(...got); return Math.min(...got.filter(x => x.at).map(x => +x.at)); };
  let pg = await getPage(kind, 0);
  const times = pg.recs.map(r => row(r).at).filter(Boolean);
  let done = false;
  if (times.length > 1 && times[0] < times.at(-1) && pg.total > pg.recs.length && !pg.whole) {   // listed oldest first: walk back from the end
    let skip = Math.max(0, pg.total - pg.size);
    for (let i = 0; i < MAX_PAGES; i++) {
      pg = await getPage(kind, skip);
      const oldest = add(pg.recs);
      if (!skip) { done = true; break; }
      if (oldest < since) break;
      skip = Math.max(0, skip - pg.size);
    }
  } else {
    let oldest = add(pg.recs), skip = pg.recs.length;
    for (let i = 0; ; i++) {
      if (!pg.recs.length || pg.whole || (pg.total != null && skip >= pg.total)) { done = true; break; }
      if (oldest < since || i >= MAX_PAGES) break;
      pg = await getPage(kind, skip); skip += pg.recs.length; oldest = Math.min(oldest, add(pg.recs));
    }
  }
  const seen = new Set(), out = rows.filter(x => !x.id || (!seen.has(x.id) && seen.add(x.id)));
  cache[kind] = { t: Date.now(), rows: out, covered: done ? 0 : +since };
  return out;
}
const freshStart = () => /^\d{4}-\d{2}-\d{2}$/.test(env.NUMBERBARN_START_DATE || '') ? +new Date(`${env.NUMBERBARN_START_DATE}T06:00:00Z`) : 0;
const VM_DAYS = 90;

// Lead alerts Boaz texts to the team are logged as texts too; they aren't conversations.
const teamPhones = () => `${env.ALERT_SMS || ''},${env.BUYER_ALERT_SMS || ''}`.split(',').map(digits).filter(d => d.length === 10);

async function people() {
  const map = new Map();
  const put = (rows, href, label) => rows.forEach(p => { const d = digits(p.phone); if (d.length === 10 && !map.has(d)) map.set(d, { href: href + p.id, name: p.name || p.sub || label, sub: p.name ? p.sub : '', label }); });
  put((await q('select id, phone, name, address sub from sellers order by created_at desc')).rows, '/admin/lead/', 'Lead');
  put((await q('select id, phone, name, company sub from buyers order by created_at desc')).rows, '/admin/buyer/', 'Investor');
  return map;
}

const PERIODS = [[1, 'Today'], [7, 'Last 7 days'], [30, 'Last 30 days'], [90, 'Last 90 days']];
export function callsAdmin() {
  return (r, { page }) => {
    r.get('/calls', async (req, res) => {
      const days = PERIODS.some(p => p[0] === +req.query.days) ? +req.query.days : 7, only = req.query.only === 'missed';
      const ln = line(), who = await people();
      const cutoff = ymd(new Date(Date.now() - (days - 1) * 864e5));        // whole Central days
      const since = Math.max(Date.now() - (days + 1) * 864e5, freshStart());
      const person = (d, name) => { const p = who.get(d); return p ? `<a href="${p.href}"><b>${esc(p.name)}</b></a> <span class="pill">${p.label}</span>${p.sub ? `<div class="muted" style="font-size:13px">${esc(p.sub)}</div>` : ''}` : `<b>${esc(name && digits(name) !== d ? name : pretty(d))}</b>`; };
      const numLine = (d, name) => who.get(d) || (name && digits(name) !== d) ? `<div class="muted" style="font-size:13px">${pretty(d)}</div>` : '';
      const act = (d, name = '') => d.length !== 10 ? '' : `<a class="btn sm" href="tel:+1${d}">Call back</a>${who.get(d) ? `<a class="btn btn2 sm" href="${who.get(d).href}">Open</a>` : `<a class="btn btn2 sm" href="/admin/leads/new?phone=${d}&name=${encodeURIComponent(name && digits(name) !== d ? name : '')}">Add as lead</a>`}`;

      let calls = [], vms = [], err = '', vmErr = '';
      if (token()) {
        try { calls = (await load('calls', since)).filter(c => c.at && +c.at >= since && ymd(c.at) >= cutoff && onLine(c, ln)).sort((a, b) => b.at - a.at); } catch (e) { err = e.message; }
        if (!err) try { vms = (await load('voicemails', Math.max(Date.now() - VM_DAYS * 864e5, freshStart()))).filter(v => v.at && +v.at >= freshStart() && ymd(v.at) >= cutoff && onLine(v, ln)).sort((a, b) => b.at - a.at); } catch (e) { vmErr = e.message; }
      }
      const inn = calls.filter(c => !c.outbound), n = k => inn.filter(c => c.kind === k).length;
      const shown = only ? inn.filter(c => c.kind !== 'answered') : calls;
      const pill = c => c.outbound ? '<span class="pill">Outgoing</span>' : c.kind === 'answered' ? '<span class="pill on">Answered</span>' : c.kind === 'voicemail' ? '<span class="pill due">Voicemail</span>' : '<span class="pill off">Missed</span>';
      let last = '';
      const rows = shown.map(c => {
        const other = c.outbound ? c.to : c.from, d = dayName(c.at), head = d !== last ? `<tr><th colspan="5" style="background:#f3f6f6;font-size:13px">${d}</th></tr>` : ''; last = d;
        return `${head}<tr class="cl"><td style="white-space:nowrap">${time(c.at)}</td><td>${person(other, c.name)}${numLine(other, c.name)}</td><td>${pill(c)}</td><td class="hide-sm">${c.kind === 'missed' ? '' : len(c.duration)}</td><td><div class="row" style="gap:6px;justify-content:flex-end">${act(other, c.name)}</div></td></tr>`;
      }).join('');

      const { rows: threads } = await q(`select * from (select distinct on (p) p, body, direction, sent_by, created_at, count(*) over (partition by p)::int n from
        (select right(regexp_replace(phone, '\\D', '', 'g'), 10) p, body, direction, sent_by, created_at, id from messages) m where length(p) = 10 and p <> all($1) order by p, created_at desc, id desc) t order by created_at desc limit 100`, [teamPhones()]);
      const { rows: texts } = threads.length ? await q(`select right(regexp_replace(phone, '\\D', '', 'g'), 10) p, body, direction, sent_by, created_at from messages where right(regexp_replace(phone, '\\D', '', 'g'), 10) = any($1) order by created_at, id`, [threads.map(t => t.p)]) : { rows: [] };
      const link = (d, label, extra = '') => `<a class="btn ${days === d ? '' : 'btn2'} sm" href="/admin/calls?days=${d}${extra}">${label}</a>`;
      const box = (href, label, v, cls = '') => `<a href="${href}" class="${cls}"><b>${v}</b>${label}</a>`;

      res.send(page(req, 'Calls & texts', `<style>@media(max-width:640px){#log tr.top{display:none}#log tr.cl{display:flex;flex-wrap:wrap;border-bottom:1px solid #e6ecec;padding:8px 0}#log tr.cl td{border:0;padding:3px 6px}#log tr.cl td:nth-child(1){width:78px}#log tr.cl td:nth-child(2){flex:1}#log tr.cl td:nth-child(5){width:100%;padding-left:84px}#log tr.cl td:nth-child(5) .row{justify-content:flex-start!important}#log th{display:block}}</style><h1>Calls &amp; texts · ${pretty(ln)}</h1>
        <div class="row" style="margin-bottom:14px">${PERIODS.map(([d, l]) => link(d, l, only ? '&only=missed' : '')).join('')}<a class="btn btn2 sm" href="#texts">Texts (${threads.length})</a></div>
        ${!token() ? `<div class="card" style="border-left:5px solid #f2b705"><b>One step left to show calls.</b><p style="margin:6px 0 0">In Render, open the SISI service, go to Environment and copy the value of <b>NUMBERBARN_API_TOKEN</b>. Then open the <b>nashville-unlisted-api</b> service, go to Environment, add <b>NUMBERBARN_API_TOKEN</b> with that same value, and save. Calls show here a couple of minutes later.</p></div>`
        : err ? `<p class="card" style="border-left:5px solid #c62828"><b>Calls aren't loading.</b> ${esc(err)}</p>` : `
        <div class="kpis">${box(`/admin/calls?days=${days}`, 'Calls in', inn.length)}${box(`/admin/calls?days=${days}`, 'Answered', n('answered'))}${box(`/admin/calls?days=${days}&only=missed`, 'Missed', n('missed'), n('missed') ? 'red' : '')}${box('#voicemails', 'Went to voicemail', n('voicemail'), n('voicemail') ? 'yel' : '')}</div>
        <div class="card" id="voicemails"><h2 style="margin-top:0">Voicemails</h2>${vmErr ? `<p class="muted" style="margin:0">Voicemails aren't loading. ${esc(vmErr)}</p>` : vms.map(v => `<div style="padding:10px 0;border-top:1px solid #e6ecec"><div class="row" style="justify-content:space-between"><div>${person(v.from)}<div class="muted" style="font-size:13px">${who.get(v.from) ? `${pretty(v.from)} · ` : ''}${dt(v.at)}${v.duration ? ` · ${len(v.duration)}` : ''}</div></div><div class="row" style="gap:6px">${act(v.from)}</div></div>${v.text ? `<p style="margin:6px 0">${esc(v.text)}</p>` : ''}${v.id ? `<audio controls preload="none" style="width:100%;max-width:420px;margin-top:6px" src="/admin/calls/voicemail/${encodeURIComponent(v.id)}"></audio>` : ''}</div>`).join('') || '<p class="muted" style="margin:0">No voicemails in this time.</p>'}</div>
        <div class="card"><div class="row" style="justify-content:space-between"><h2 style="margin:0">${only ? 'Missed calls and voicemails' : 'Call log'}</h2><a href="/admin/calls?days=${days}${only ? '' : '&only=missed'}">${only ? 'Show all calls' : 'Only show missed'}</a></div>
          ${rows ? `<div class="scroll"><table id="log"><tr class="top"><th>Time</th><th>Who</th><th>Result</th><th class="hide-sm">Length</th><th></th></tr>${rows}</table></div>` : `<p class="muted" style="margin:8px 0 0">No ${only ? 'missed ' : ''}calls in this time.</p>`}
          <p class="muted" style="margin:10px 0 0;font-size:13px">Straight from NumberBarn. New calls can take about 3 minutes to show.</p></div>`}
        <div class="card" id="texts"><h2 style="margin-top:0">Text messages</h2>
          <p class="muted" style="margin-top:0">These are texts sent and received through Boaz (alerts to our own team are left out). NumberBarn doesn't share texts with other apps, so anything people text straight to ${pretty(ln)} is in the NumberBarn phone app for now.${smsReady() ? '' : ' Texting is not set up in Boaz yet.'}</p>
          ${threads.map(t => { const p = who.get(t.p); return `<details style="border-top:1px solid #e6ecec;padding:10px 0"><summary style="cursor:pointer"><b>${esc(p?.name || pretty(t.p))}</b>${p ? ` <span class="pill">${p.label}</span>` : ''} <span class="muted" style="font-size:13px">${dt(t.created_at)} · ${t.n} text${t.n === 1 ? '' : 's'}</span><div class="muted" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${t.direction === 'in' ? '' : 'Us: '}${esc(t.body)}</div></summary>
            <div style="display:flex;flex-direction:column;gap:8px;margin:10px 0;max-height:420px;overflow-y:auto">${texts.filter(m => m.p === t.p).map(m => `<div style="align-self:${m.direction === 'in' ? 'flex-start' : 'flex-end'};max-width:80%;background:${m.direction === 'in' ? '#eef2f2' : '#0f6b6b'};color:${m.direction === 'in' ? '#1c2629' : '#fff'};border-radius:14px;padding:8px 12px;white-space:pre-wrap;overflow-wrap:anywhere">${esc(m.body)}<div style="font-size:12px;opacity:.75;margin-top:2px">${m.direction === 'in' ? '' : `${esc(m.sent_by || 'Automatic')} · `}${dt(m.created_at)}</div></div>`).join('')}</div>
            <div class="row" style="gap:6px"><a class="btn sm" href="tel:+1${t.p}">Call</a>${p ? `<a class="btn btn2 sm" href="${p.href}#texts">Open and reply</a>` : `<a class="btn btn2 sm" href="/admin/leads/new?phone=${t.p}">Add as lead</a>`}</div></details>`; }).join('') || '<p class="muted" style="margin:0">No texts yet.</p>'}</div>`, 'calls'));
    });

    // Voicemail audio, passed through Boaz so the NumberBarn key never reaches the browser.
    r.get('/calls/voicemail/:id', async (req, res) => {
      if (!token()) return res.sendStatus(404);
      try {
        const vm = (await load('voicemails', Math.max(Date.now() - VM_DAYS * 864e5, freshStart()))).find(v => v.id === req.params.id);
        if (!vm || !onLine(vm, line())) return res.sendStatus(404);
        if (!vm.buf) {
          let src = vm.audio || recordingFor(vm, vm.at ? await load('calls', +vm.at - 3600e3) : []);
          const get = async u => { const h = new URL(u), own = (h.protocol === 'https:' && /(^|\.)numberbarn\.com$/.test(h.hostname)) || u.startsWith(base() + '/'); return fetch(u, { headers: own ? { Authorization: `Bearer ${token()}` } : {}, signal: AbortSignal.timeout(30e3) }); };
          let a = src ? await get(src) : await get(`${base()}/voicemails/${encodeURIComponent(vm.id)}`);
          if (!src && a.ok && /json/.test(a.headers.get('content-type') || '')) {
            const j = await a.json(), rec = j.data || j; src = mediaUrl(rec.mediaUrl ?? rec.audioUrl ?? rec.url ?? rec.recordingUrl);
            if (!src) return res.sendStatus(404);
            a = await get(src);
          }
          const type = a.headers.get('content-type') || '';
          if (!a.ok || /html|json/.test(type)) { console.error(`[calls] voicemail audio: HTTP ${a.status} ${type}`); return res.sendStatus(502); }
          vm.type = /^audio\//.test(type) ? type : 'audio/mpeg'; vm.buf = Buffer.from(await a.arrayBuffer());
        }
        // iPhones only play audio that supports partial requests
        const size = vm.buf.length, m = /^bytes=(\d*)-(\d*)$/.exec(req.get('range') || '');
        res.set({ 'Content-Type': vm.type, 'Accept-Ranges': 'bytes' });
        if (!m || (!m[1] && !m[2])) return res.end(vm.buf);
        const from = m[1] ? +m[1] : Math.max(0, size - +m[2]), to = m[1] && m[2] ? Math.min(+m[2], size - 1) : size - 1;
        if (from > to) return res.status(416).set('Content-Range', `bytes */${size}`).end();
        res.status(206).set('Content-Range', `bytes ${from}-${to}/${size}`).end(vm.buf.subarray(from, to + 1));
      } catch (e) { console.error('[calls] voicemail:', e.message); res.sendStatus(502); }
    });
  };
}
export const callsReady = () => !!token();
