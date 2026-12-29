// Tells Meta (Conversions API) when a lead that came from a Facebook or Instagram click moves to a later stage.
// Matching uses only Facebook's own click and browser IDs. Never send names, phone numbers, emails or addresses:
// the privacy policy (build.js) promises we don't.
// Off until META_CAPI_TOKEN is set. Leads that came in before that are never sent.
import { q } from './db.js';

const DATASET_ID = process.env.META_DATASET_ID || '1119771571108932';
const VERSION = 'v25.0';
export const metaReady = () => !!process.env.META_CAPI_TOKEN;

// Boaz status -> event name in Events Manager. The website pixel already sends the first "Lead" event.
const EVENTS = { 'contacted': 'Contacted', 'walkthrough set': 'Walkthrough Set', 'offer made': 'Offer Made', 'under contract': 'Under Contract', 'closed': 'Closed' };

// Facebook IDs posted by the website forms, or null when the visitor didn't come from Facebook.
export function metaIds(b) {
  const m = b?.meta;
  if (!metaReady() || !m || typeof m !== 'object') return null;
  const s = v => (typeof v === 'string' ? v : '');
  const fbc = /^fb\.\d\.\d{10,13}\.[\w-]{10,500}$/.test(s(m.fbc)) ? m.fbc
    : /^[\w-]{10,500}$/.test(s(m.fbclid)) ? `fb.1.${Date.now()}.${m.fbclid}` : null;
  if (!fbc) return null;
  return { fbc, ...(/^fb\.\d\.\d{10,13}\.\d{1,20}$/.test(s(m.fbp)) ? { fbp: m.fbp } : {}) };
}

// A trigger queues the events, so every screen that changes a lead's status is covered.
export async function migrateMeta() {
  await q(`
    alter table sellers add column if not exists meta_ids jsonb;
    create table if not exists meta_events (
      id serial primary key,
      created_at timestamptz not null default now(),
      seller_id int not null references sellers(id) on delete cascade,
      status text not null,
      sent_at timestamptz,
      error text,
      unique (seller_id, status)
    );
    create or replace function queue_meta_event() returns trigger language plpgsql as $f$
    begin
      if new.meta_ids is not null and new.status in (${Object.keys(EVENTS).map(k => `'${k}'`).join(',')}) then
        insert into meta_events (seller_id, status) values (new.id, new.status) on conflict do nothing;
      end if;
      return null;
    end $f$;
    create or replace trigger sellers_meta_event after insert or update of status on sellers for each row execute function queue_meta_event();
  `);
}

let busy = false;
export async function metaTick() {
  if (busy || !metaReady()) return;
  busy = true;
  try {
    // Meta refuses events more than 7 days old.
    const { rows } = await q(`select e.*, s.meta_ids from meta_events e join sellers s on s.id = e.seller_id
      where e.sent_at is null and e.created_at > now() - interval '6 days 20 hours' order by e.id limit 50`);
    for (const e of rows) {
      const name = EVENTS[e.status];
      if (!name) continue;
      const error = await send({ event_name: name, event_time: Math.floor(new Date(e.created_at) / 1000), event_id: `boaz-${e.id}`, action_source: 'system_generated',
        user_data: e.meta_ids, custom_data: { lead_event_source: 'Boaz', event_source: 'crm' } });
      if (error) {
        if (error !== e.error) console.error(`[meta] lead ${e.seller_id} "${name}": ${error}`);
        await q('update meta_events set error = $2 where id = $1', [e.id, error]);
        continue;
      }
      await q('update meta_events set sent_at = now(), error = null where id = $1', [e.id]);
      await q(`insert into activities (seller_id, user_name, kind, body) values ($1, 'Automatic', 'Facebook updated', $2)`, [e.seller_id, `Told Facebook this ad lead reached: ${name}`]);
    }
  } finally { busy = false; }
}

// Returns an error message, or null when Meta accepted the event.
async function send(event) {
  try {
    const r = await fetch(`${process.env.META_API_BASE || 'https://graph.facebook.com'}/${VERSION}/${DATASET_ID}/events`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.META_CAPI_TOKEN}` },
      body: JSON.stringify({ data: [event] }), signal: AbortSignal.timeout(15e3) });
    const j = await r.json().catch(() => ({}));
    if (r.ok && j.events_received === 1) return null;
    return String(j.error?.error_user_msg || j.error?.message || `HTTP ${r.status}`).slice(0, 500);
  } catch (e) { return String(e.message).slice(0, 500); }
}
