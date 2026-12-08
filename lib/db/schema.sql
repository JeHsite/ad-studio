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

-- ===== שדרוג: מעקב עלויות =====
create table if not exists usage_events (
  id bigserial primary key,
  business_id text not null references businesses(id) on delete cascade,
  kind text not null,                 -- agent_turn | image | transcribe | video
  model text,
  input_tokens integer not null default 0,
  output_tokens integer not null default 0,
  cache_read_tokens integer not null default 0,
  cache_write_tokens integer not null default 0,
  web_searches integer not null default 0,
  cost_usd numeric(10,5) not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists usage_business_idx on usage_events (business_id, created_at);

-- ===== שדרוג: מעקב עד הסגירה =====
alter table leads add column if not exists status text not null default 'new';   -- new | open | won | lost
alter table leads add column if not exists deal_value numeric;
alter table leads add column if not exists closed_at timestamptz;
alter table leads add column if not exists followup_sent_at timestamptz;
alter table leads add column if not exists capi_sent boolean not null default false;

-- ===== שדרוג: לוח תוכן =====
create table if not exists scheduled_posts (
  id text primary key,
  business_id text not null references businesses(id) on delete cascade,
  scheduled_for date not null,
  text text not null,
  asset_id text,
  platforms text[] not null default '{facebook}',
  status text not null default 'draft' check (status in ('draft', 'approved', 'published', 'failed', 'cancelled')),
  result jsonb,
  created_at timestamptz not null default now()
);
create index if not exists scheduled_posts_due_idx on scheduled_posts (status, scheduled_for);

-- ===== אמינות =====
create table if not exists app_meta (key text primary key, value text not null);

-- סטטוסי ביניים לתפיסה אטומית בקרון (מונע שליחה/פרסום כפולים) וסימון כשלים
alter table tasks drop constraint if exists tasks_status_check;
alter table tasks add constraint tasks_status_check check (status in ('open', 'sending', 'sent', 'done', 'failed'));
alter table tasks add column if not exists attempts integer not null default 0;
alter table scheduled_posts drop constraint if exists scheduled_posts_status_check;
alter table scheduled_posts add constraint scheduled_posts_status_check check (status in ('draft', 'approved', 'publishing', 'published', 'failed', 'cancelled'));

-- נעילה לכל עסק שעובדת בין שרתים (במקום נעילה בזיכרון של מופע אחד)
create table if not exists business_locks (
  business_id text primary key,
  locked_until timestamptz not null,
  holder text not null
);

-- יומן פעילות: מה הסוכנת עשתה בפועל (לדוח השבועי ולדף הלקוח)
create table if not exists activity (
  id bigserial primary key,
  business_id text not null references businesses(id) on delete cascade,
  kind text not null,                 -- ad | video | post | pause | campaign | lead_forwarded
  meta jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists activity_business_idx on activity (business_id, created_at);

-- עורך הווידאו: פרויקט = רשימת סצנות (spec) + היסטוריה לביטול + תוצאת הרינדור + בדיקת איכות + ביצועים
create table if not exists video_projects (
  id text primary key,
  business_id text not null references businesses(id) on delete cascade,
  title text not null,
  status text not null default 'draft',   -- draft | rendering | ready | approved | failed
  spec jsonb not null,
  history jsonb not null default '[]'::jsonb,
  reference jsonb,                         -- ניתוח סרטון ההשראה
  idea text,
  output_asset_id text,
  poster_asset_id text,
  qa jsonb,                                -- בדיקת האיכות האחרונה
  perf jsonb,                              -- ביצועים בקמפיינים (נמדד אוטומטית)
  variant_of text,                         -- גרסת פתיח חלופית של פרויקט אחר
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists video_projects_business_idx on video_projects (business_id, updated_at desc);

-- העלאה בחלקים מהדשבורד (Vercel מגביל בקשה ל-4.5MB): החלקים מצטרפים כאן, ובסוף נקלטים כנכס
create table if not exists uploads (
  id text primary key,
  business_id text not null references businesses(id) on delete cascade,
  filename text,
  mime text not null,
  size integer not null,
  data bytea not null default ''::bytea,
  created_at timestamptz not null default now()
);

-- משתמשים: כניסה עם אימייל וסיסמה (scrypt). בעל החשבון (owner) מזמין את שאר הצוות
create table if not exists users (
  id text primary key,
  email text not null unique,
  name text not null,
  password_hash text not null,
  role text not null default 'staff',        -- owner | staff | client
  created_at timestamptz not null default now(),
  last_login_at timestamptz
);

-- קישורים חד-פעמיים: איפוס סיסמה והזמנה לצוות. נשמר רק ה-hash של הקישור
create table if not exists auth_tokens (
  id text primary key,
  kind text not null,                       -- reset | invite
  user_id text references users(id) on delete cascade,
  email text,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);
-- בעלי עסקים: נכנסים עם אימייל וסיסמה ורואים רק את העסק שלהם (role = client)
alter table users add column if not exists business_id text references businesses(id) on delete cascade;
alter table auth_tokens add column if not exists business_id text references businesses(id) on delete cascade;


-- הגבלת ניסיונות (כניסה, שחזור, הרשמה) לפי IP / אימייל
create table if not exists auth_attempts (
  key text primary key,
  n integer not null default 0,
  first_at timestamptz not null default now()
);

-- יומן פעולות: מי שינה מה ומתי (לפני/אחרי). לא נמחק עם המשתמש, כדי שההיסטוריה תישאר
create table if not exists audit_log (
  id bigserial primary key,
  at timestamptz not null default now(),
  actor text not null,
  actor_id text,
  business_id text,
  action text not null,
  details jsonb not null default '{}'
);
create index if not exists audit_log_at_idx on audit_log (at desc);
create index if not exists audit_log_biz_idx on audit_log (business_id, at desc);

-- מדריך השימוש: מתי המשתמש ראה אותו (ריק = הכניסה הבאה פותחת את המדריך)
alter table users add column if not exists guide_seen_at timestamptz;

-- ארגונים (בסיס למוצר רב-סוכנויות): היום יש ארגון אחד, הסוכנות שלך, וכל הנתונים שייכים אליו.
-- ביום שסער נמכר לסוכנויות אחרות, מדליקים מתגים ומוסיפים מסכים, בלי להעביר נתונים.
create table if not exists organizations (
  id text primary key,
  name text not null,
  plan text not null default 'internal',     -- internal = בלי הגבלות ובלי מסך תשלום
  branding jsonb not null default '{}',      -- שם הסוכן, לוגו וצבעים לכל ארגון (בהמשך)
  created_at timestamptz not null default now()
);
insert into organizations (id, name) values ('org_main', 'הסוכנות') on conflict (id) do nothing;
alter table businesses add column if not exists organization_id text not null default 'org_main' references organizations(id);
alter table users add column if not exists organization_id text not null default 'org_main' references organizations(id);
alter table audit_log add column if not exists organization_id text not null default 'org_main';
create index if not exists businesses_org_idx on businesses (organization_id);
create index if not exists users_org_idx on users (organization_id);

-- מתגי מוצר ברמת המערכת. כבויים עד שמחליטים להפוך את סער למוצר שנמכר
create table if not exists feature_flags (
  key text primary key,
  enabled boolean not null default false,
  note text
);
insert into feature_flags (key, enabled, note) values
  ('open_signup', false, 'הרשמה פתוחה לכל סוכנות. כבוי = כניסה בהזמנה בלבד'),
  ('billing', false, 'מסך מנוי וסליקה'),
  ('multi_org', false, 'יצירת ארגונים נוספים'),
  ('client_portal', false, 'כניסה של בעלי העסקים לפורטל משלהם')
on conflict (key) do nothing;

-- קטלוג המוצרים של כל עסק (סריקה מלאה של האתר). search = טקסט מנורמל לחיפוש בעברית
create table if not exists products (
  id text primary key,
  business_id text not null references businesses(id) on delete cascade,
  url text not null,
  name text not null,
  price numeric,
  sale_price numeric,
  currency text,
  description text,
  images jsonb not null default '[]',
  category text,
  sku text,
  in_stock boolean,
  source text not null default 'sitemap',
  search text not null default '',
  updated_at timestamptz not null default now(),
  unique (business_id, url)
);
create index if not exists products_biz_idx on products (business_id, name);

-- תיקון נתונים (3.12.2026): ב-postgres.js 4 ערכי JSON שנשלחו כטקסט נשמרו "במרכאות", ועדכונים של
-- profile/meta/settings הצטברו כרשימה במקום להתמזג. מחזירים לאובייקטים. בטוח להריץ שוב: נוגע רק בשורות פגומות
do $$
declare
  c record;
  r record;
  acc jsonb;
  el jsonb;
begin
  for c in select table_name::text as t, column_name::text as col from information_schema.columns
            where table_schema = current_schema() and data_type = 'jsonb' loop
    begin
      execute format(
        'update %I set %I = (%I #>> ''{}'')::jsonb where jsonb_typeof(%I) = ''string'' and left(ltrim(%I #>> ''{}''), 1) in (''{'', ''['')',
        c.t, c.col, c.col, c.col, c.col);
    exception when others then
      raise notice 'json repair skipped %.%: %', c.t, c.col, sqlerrm;
    end;
  end loop;
  for c in select unnest(array['profile', 'meta', 'settings']) as col loop
    for r in execute format('select id, %I as v from businesses where jsonb_typeof(%I) = ''array''', c.col, c.col) loop
      acc := '{}'::jsonb;
      for el in select value from jsonb_array_elements(r.v) loop
        if jsonb_typeof(el) = 'string' then
          begin
            el := (el #>> '{}')::jsonb;
          exception when others then
            el := null;
          end;
        end if;
        if el is not null and jsonb_typeof(el) = 'object' then
          acc := acc || el;
        end if;
      end loop;
      execute format('update businesses set %I = $1 where id = $2', c.col) using acc, r.id;
    end loop;
  end loop;
end $$;
