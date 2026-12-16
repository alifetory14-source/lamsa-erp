-- حذف ملف مستخدم. سجل التدقيق يحتفظ باسمه وعملياته.
create function delete_user_profile(p_id uuid) returns void language plpgsql security definer set search_path=public,pg_temp as $$
begin
  perform app.need('settings','edit');
  if p_id=auth.uid() then raise exception 'لا يمكنك حذف حسابك وأنت داخل به'; end if;
  update employees set user_id=null where user_id=p_id;
  delete from profiles where id=p_id;
  if not found then raise exception 'المستخدم غير موجود'; end if;
exception when foreign_key_violation then raise exception 'اعتمد هذا المستخدم رواتب أو إجازات، أوقف حسابه بدلاً من حذفه'; end $$;
revoke execute on function delete_user_profile(uuid) from public,anon;
grant execute on function delete_user_profile(uuid) to authenticated;
