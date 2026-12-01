-- סער בפרויקט Supabase קיים (בלי לפתוח פרויקט חדש)
-- מריצים פעם אחת ב-Supabase: הפרויקט הקיים ← SQL Editor ← New query ← מדביקים ← Run.
-- 1. מחליפים את הסיסמה למטה בסיסמה אקראית ארוכה (אותיות ומספרים בלבד).
-- 2. אחרי ההרצה מגדירים ב-Vercel:
--    DB_SCHEMA=saar
--    DATABASE_URL=postgresql://saar_app.<PROJECT_REF>:<הסיסמה>@<POOLER_HOST>:6543/postgres
--    (את PROJECT_REF ו-POOLER_HOST מעתיקים מ: Connect ← Transaction pooler, ומחליפים רק את שם המשתמש והסיסמה)
--
-- מה זה עושה: משתמש ייעודי (saar_app) שמחזיק אזור נפרד (saar). כל הטבלאות של סער נוצרות שם,
-- והמשתמש לא מקבל הרשאה לטבלאות הקיימות שלך. הטבלאות שלך לא משתנות.

-- (בגרסאות Postgres חדשות אי אפשר "authorization saar_app" בלי חברות בתפקיד, לכן נותנים הרשאה לאזור)
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'saar_app') then
    create role saar_app with login password 'REPLACE_WITH_LONG_RANDOM_PASSWORD';
  end if;
end $$;
create schema if not exists saar;
grant usage, create on schema saar to saar_app;
alter role saar_app set search_path = saar;
