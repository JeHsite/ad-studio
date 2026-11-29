-- סכמת הסוכן. רצה גם על PGlite (פיתוח מקומי) וגם על Postgres אמיתי (Supabase / Neon).
-- כל ההרצות אידמפוטנטיות: אפשר להריץ שוב בכל עלייה.

create table if not exists businesses (
  id text primary key,
  name text not null,
  owner_phones text[] not null default '{}',     -- מספרים בפורמט בינלאומי בלי + (972501234567)
  profile jsonb not null default '{}'::jsonb,    -- תיק העסק: מה מוכרים, קהל, טון, מילים אסורות, הערות זיכרון
  meta jsonb not null default '{}'::jsonb,       -- ad_account_id, page_id, ig_user_id
  settings jsonb not null default '{}'::jsonb,   -- מגבלת תקציב, יום דוח שבועי וכו'
  last_inbound_at timestamptz,                   -- לחלון 24 השעות של וואטסאפ
  created_at timestamptz not null default now()
);

create table if not exists messages (
  id bigserial primary key,
  business_id text not null references businesses(id) on delete cascade,
  role text not null check (role in ('user', 'assistant', 'system')),
  text text not null,
  channel text not null default 'whatsapp',
  extra jsonb not null default '{}'::jsonb,      -- תמונה מצורפת, כפתורים
  created_at timestamptz not null default now()
);
alter table messages add column if not exists extra jsonb not null default '{}'::jsonb;
create index if not exists messages_business_idx on messages (business_id, id desc);

create table if not exists assets (
  id text primary key,
  business_id text not null references businesses(id) on delete cascade,
  kind text not null,                -- logo | photo | ad | upload
  mime text not null,
  data bytea not null,
  meta jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists assets_business_idx on assets (business_id, created_at desc);

-- כל פעולה שיוצאת החוצה (הפעלת קמפיין, פרסום פוסט, העלאת תקציב) מחכה כאן לאישור
create table if not exists pending_actions (
  id text primary key,
  business_id text not null references businesses(id) on delete cascade,
  type text not null,                -- campaign_launch | budget_change | post_publish
  payload jsonb not null,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'executed', 'failed', 'expired')),
  result jsonb,
  created_at timestamptz not null default now(),
  decided_at timestamptz
);
create index if not exists pending_business_idx on pending_actions (business_id, status);

create table if not exists campaigns (
  id text primary key,
  business_id text not null references businesses(id) on delete cascade,
  meta_campaign_id text,
  meta_adset_id text,
  name text not null,
  objective text not null,
  status text not null,              -- active | paused | demo
  daily_budget numeric not null,
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists leads (
  id text primary key,
  business_id text not null references businesses(id) on delete cascade,
  source text not null,
  data jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists leads_business_idx on leads (business_id, created_at desc);

create table if not exists tasks (
  id text primary key,
  business_id text not null references businesses(id) on delete cascade,
  text text not null,
  due_at timestamptz,
  status text not null default 'open' check (status in ('open', 'done', 'sent')),
  created_at timestamptz not null default now()
);
create index if not exists tasks_due_idx on tasks (status, due_at);

-- וואטסאפ שולח שוב webhooks שלא אושרו מהר: מסמנים הודעות שכבר טופלו
create table if not exists processed_events (
  id text primary key,
  created_at timestamptz not null default now()
);
