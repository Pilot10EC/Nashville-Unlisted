import pg from 'pg';

const url = process.env.DATABASE_URL;
// Keep SQL date columns as 'YYYY-MM-DD' strings (no timezone shifts).
pg.types.setTypeParser(1082, v => v);

export const pool = new pg.Pool({
  connectionString: url,
  // Render's internal URL (host without dots) needs no SSL; external URLs do.
  ssl: url && (/\.render\.com/.test(url) || process.env.PGSSL === 'require')
    ? { rejectUnauthorized: false }
    : false,
  max: 5,
});

export const q = (text, params) => pool.query(text, params);

export async function migrate() {
  await q(`
    create table if not exists sellers (
      id serial primary key,
      created_at timestamptz not null default now(),
      source text not null default 'form',
      address text not null,
      phone text,
      name text,
      email text,
      notes text,
      sms_consent boolean not null default false,
      estimate jsonb,
      status text not null default 'new',
      followups_sent int not null default 0,
      last_text_at timestamptz,
      replied_at timestamptz,
      opted_out boolean not null default false
    );
    create table if not exists seller_photos (
      id serial primary key,
      seller_id int not null references sellers(id) on delete cascade,
      mime text not null,
      data bytea not null
    );
    create table if not exists buyers (
      id serial primary key,
      created_at timestamptz not null default now(),
      name text,
      company text,
      email text not null,
      phone text,
      strategy text,
      max_price text,
      areas text,
      sms_consent boolean not null default false,
      opted_out boolean not null default false
    );
    create unique index if not exists buyers_email_uq on buyers (lower(email));
    create table if not exists deals (
      id serial primary key,
      created_at timestamptz not null default now(),
      address text not null,
      city text,
      facts jsonb not null default '{}',
      sheet jsonb,
      published boolean not null default false,
      sent_at timestamptz,
      sent_count int not null default 0
    );
    create table if not exists deal_photos (
      id serial primary key,
      deal_id int not null references deals(id) on delete cascade,
      mime text not null,
      data bytea not null
    );
    create table if not exists users (
      id serial primary key,
      created_at timestamptz not null default now(),
      name text not null,
      email text not null,
      pass_hash text not null
    );
    create unique index if not exists users_email_uq on users (lower(email));
    create table if not exists activities (
      id serial primary key,
      created_at timestamptz not null default now(),
      seller_id int references sellers(id) on delete cascade,
      buyer_id int references buyers(id) on delete cascade,
      user_name text,
      kind text not null,
      body text
    );
    create index if not exists activities_seller on activities (seller_id, created_at);
    create table if not exists settings (key text primary key, value text);
    alter table sellers add column if not exists next_followup_at timestamptz;
    alter table sellers add column if not exists last_contacted_at timestamptz;
    alter table sellers add column if not exists assigned_to text;
    alter table sellers add column if not exists motivation text;
    alter table sellers add column if not exists timeline text;
    alter table sellers add column if not exists asking_price text;
    alter table buyers add column if not exists notes text;
    create table if not exists messages (
      id serial primary key,
      created_at timestamptz not null default now(),
      direction text not null,
      phone text not null,
      body text,
      seller_id int references sellers(id) on delete set null
    );
    alter table messages add column if not exists sent_by text;
    create index if not exists messages_seller on messages (seller_id, created_at);
  `);
}
