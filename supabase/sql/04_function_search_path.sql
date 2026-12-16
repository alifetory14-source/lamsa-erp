-- تثبيت مسار البحث للدوال الخمس التي نبّه عليها فحص Supabase
alter function app.keep_admin_perms() set search_path=public,pg_temp;
alter function app.immutable() set search_path=public,pg_temp;
alter function app.lock_posted() set search_path=public,pg_temp;
alter function app.lock_purchase_line() set search_path=public,pg_temp;
alter function app.lock_contract() set search_path=public,pg_temp;
