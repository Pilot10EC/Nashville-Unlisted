// Online home-visit booking: open hours, available slots, bookings, reminders.
import { q, pool } from './db.js';

export const TZ = 'America/Chicago';
const ymd = d => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
const hm = d => new Intl.DateTimeFormat('en-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit', hour12: false }).format(d).replace(/^24/, '00');
export const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export const DEFAULTS = {
  // per weekday (0 = Sunday): null = closed, otherwise [start, end] as "HH:MM" Central time
  days: [null, ['09:00', '19:00'], ['09:00', '19:00'], ['09:00', '19:00'], ['09:00', '19:00'], ['09:00', '19:00'], ['09:00', '14:00']],
  slotMin: 60,       // length of each visit slot, travel time included
  noticeHours: 18,   // earliest a seller can book, from now
  aheadDays: 21,     // how far out sellers can book
  perSlot: 1,        // visits at the same time (how many of you can go out at once)
  blocked: [],       // "YYYY-MM-DD" days off
};

export async function migrateSchedule() {
  await q(`
    create table if not exists appointments (
      id serial primary key,
      created_at timestamptz not null default now(),
      seller_id int references sellers(id) on delete set null,
      starts_at timestamptz not null,
      ends_at timestamptz not null,
      status text not null default 'booked',
      assigned_to text,
      reminder_sent boolean not null default false,
      canceled_by text
    );
    create index if not exists appointments_start on appointments (starts_at) where status = 'booked';
  `);
}

export async function getSchedule() {
  const { rows: [r] } = await q(`select value from settings where key = 'schedule'`);
  let s = {};
  try { s = r ? JSON.parse(r.value) : {}; } catch { s = {}; }
  return { ...DEFAULTS, ...s };
}
export async function saveSchedule(s) {
  await q(`insert into settings (key, value) values ('schedule', $1) on conflict (key) do update set value = excluded.value`, [JSON.stringify(s)]);
}

// A wall-clock time in Central on a given day -> the real moment
export function central(dateStr, timeStr) {
  const [y, m, d] = dateStr.split('-').map(Number), [h, mi] = timeStr.split(':').map(Number);
  for (const off of [5, 6]) {
    const t = new Date(Date.UTC(y, m - 1, d, h + off, mi));
    if (ymd(t) === dateStr && hm(t) === `${String(h).padStart(2, '0')}:${String(mi).padStart(2, '0')}`) return t;
  }
  return new Date(Date.UTC(y, m - 1, d, h + 6, mi));
}
const addDays = (dateStr, n) => { const [y, m, d] = dateStr.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d + n, 12)).toISOString().slice(0, 10); };
const weekday = dateStr => new Date(dateStr + 'T12:00:00Z').getUTCDay();
export const fmtDay = d => new Date(d).toLocaleDateString('en-US', { timeZone: TZ, weekday: 'short', month: 'short', day: 'numeric' });
export const fmtTime = d => new Date(d).toLocaleTimeString('en-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit' });
export const fmtWhen = d => `${new Date(d).toLocaleDateString('en-US', { timeZone: TZ, weekday: 'long', month: 'long', day: 'numeric' })} at ${fmtTime(d)}`;

// Every open slot, grouped by day
export async function openSlots(now = new Date()) {
  const s = await getSchedule();
  const earliest = new Date(now.getTime() + s.noticeHours * 3600e3);
  const today = ymd(now), last = addDays(today, s.aheadDays);
  const { rows: booked } = await q(`select starts_at, ends_at from appointments where status = 'booked' and ends_at > $1`, [now]);
  const out = [];
  for (let ds = today; ds <= last; ds = addDays(ds, 1)) {
    const hours = s.days[weekday(ds)];
    if (!hours || s.blocked.includes(ds)) continue;
    const end = central(ds, hours[1]), times = [];
    for (let t = central(ds, hours[0]); t.getTime() + s.slotMin * 60e3 <= end.getTime(); t = new Date(t.getTime() + s.slotMin * 60e3)) {
      if (t < earliest) continue;
      const tEnd = t.getTime() + s.slotMin * 60e3;
      const overlap = booked.filter(b => new Date(b.starts_at).getTime() < tEnd && new Date(b.ends_at).getTime() > t.getTime()).length;
      if (overlap < s.perSlot) times.push({ start: t.toISOString(), label: fmtTime(t) });
    }
    if (times.length) out.push({ date: ds, label: fmtDay(central(ds, '12:00')), times });
  }
  return { slotMin: s.slotMin, days: out };
}

// Book one slot. Returns { appointment } or { error, taken }.
export async function book({ sellerId, start, minutes, force = false }) {
  const t = new Date(start);
  if (isNaN(t)) return { error: 'Please pick a time.' };
  const { days, slotMin: openMin } = await openSlots();
  const slotMin = minutes || openMin;
  if (!force) {
    const ok = days.some(d => d.times.some(x => x.start === t.toISOString()));
    if (!ok) return { error: 'That time was just taken. Please pick another.', taken: true };
  }
  const s = await getSchedule();
  const client = await pool.connect();
  try {
    await client.query('begin');
    await client.query('select pg_advisory_xact_lock(4242)');
    const end = new Date(t.getTime() + slotMin * 60e3);
    const { rows: [{ n }] } = await client.query(`select count(*)::int n from appointments where status = 'booked' and starts_at < $2 and ends_at > $1`, [t, end]);
    if (!force && n >= s.perSlot) { await client.query('rollback'); return { error: 'That time was just taken. Please pick another.', taken: true }; }
    const { rows: [a] } = await client.query(`insert into appointments (seller_id, starts_at, ends_at) values ($1,$2,$3) returning *`, [sellerId, t, end]);
    await client.query('commit');
    return { appointment: a };
  } catch (e) { await client.query('rollback').catch(() => {}); throw e; } finally { client.release(); }
}

// Calendar invite (.ics) for a visit
export function ics({ id, start, end, summary, location, description }) {
  const f = d => new Date(d).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const e = s => String(s || '').replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/([,;])/g, '\\$1');
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Four Neighbors Home Buyers//Visits//EN', 'METHOD:PUBLISH', 'BEGIN:VEVENT',
    `UID:visit-${id}@fourneighbors`, `DTSTAMP:${f(new Date())}`, `DTSTART:${f(start)}`, `DTEND:${f(end)}`,
    `SUMMARY:${e(summary)}`, `LOCATION:${e(location)}`, `DESCRIPTION:${e(description)}`,
    'BEGIN:VALARM', 'TRIGGER:-PT1H', 'ACTION:DISPLAY', 'DESCRIPTION:Home visit in 1 hour', 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
}
