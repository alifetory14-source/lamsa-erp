------------------------------------------------------------ الصلاحيات
create function app.can(m text, a text default 'view') returns boolean language sql stable security definer set search_path=public,pg_temp as $$
  select exists(select 1 from profiles p join role_permissions r on r.role_code=p.role_code
   where p.id=auth.uid() and p.is_active and r.module_code=m
     and case a when 'view' then r.can_view when 'edit' then r.can_edit when 'approve' then r.can_approve else false end) $$;
create function app.need(m text, a text) returns void language plpgsql stable set search_path=public,pg_temp as $$
begin if not app.can(m,a) then raise exception 'ليس لديك صلاحية لهذه العملية' using errcode='42501'; end if; end $$;
create function app.open_date(d date) returns void language plpgsql stable security definer set search_path=public,pg_temp as $$
begin
  if d is null then raise exception 'التاريخ مطلوب'; end if;
  if exists(select 1 from company_settings where books_closed_until>=d) then raise exception 'الفترة المالية مقفلة في التاريخ %',d; end if;
end $$;
create function app.next_no(n text, y int) returns text language plpgsql security definer set search_path=public,pg_temp as $$
declare v int; begin
  insert into app.sequences values(n,y,1) on conflict(name,year) do update set last_no=app.sequences.last_no+1 returning last_no into v;
  return n||'-'||y||'-'||lpad(v::text,4,'0'); end $$;

create function app.new_user() returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin insert into profiles(id,full_name,email) values(new.id,coalesce(nullif(btrim(new.raw_user_meta_data->>'full_name'),''),new.email,'مستخدم جديد'),new.email); return new; end $$;
create trigger on_auth_user after insert on auth.users for each row execute function app.new_user();

create function app.keep_admin() returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
  perform pg_advisory_xact_lock(7701);
  if not exists(select 1 from profiles where role_code='admin' and is_active) and old.role_code='admin' and old.is_active
  then raise exception 'لا يمكن إزالة آخر مدير نظام'; end if; return null; end $$;
create trigger keep_admin after update or delete on profiles for each row execute function app.keep_admin();

create function app.keep_admin_perms() returns trigger language plpgsql as $$
begin if current_user in('authenticated','anon') and old.role_code='admin' then raise exception 'صلاحيات مدير النظام ثابتة'; end if;
  return case when tg_op='DELETE' then old else new end; end $$;
create trigger keep_admin_perms before update or delete on role_permissions for each row execute function app.keep_admin_perms();

------------------------------------------------------------ سجل التدقيق
create function app.audit() returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare o jsonb; n jsonb; r jsonb; begin
  if tg_op<>'INSERT' then o:=to_jsonb(old); end if; if tg_op<>'DELETE' then n:=to_jsonb(new); end if;
  if o=n then return null; end if; r:=coalesce(n,o);
  insert into audit_log(user_id,table_name,row_key,action,old_data,new_data)
  values(auth.uid(),tg_table_name,coalesce(r->>'id',r->>'code',concat_ws('/',r->>'employee_id',r->>'contract_id',r->>'role_code',r->>'module_code',r->>'job_code',r->>'work_date',r->>'effective_from',r->>'warehouse_id',r->>'item_id',r->>'payroll_item_id',r->>'advance_id')),tg_op,o,n);
  return null; end $$;
create function app.immutable() returns trigger language plpgsql as $$ begin raise exception 'هذا السجل لا يقبل التعديل أو الحذف'; end $$;
create trigger no_change before update or delete on audit_log for each row execute function app.immutable();
create trigger no_change before update or delete on cash_movements for each row execute function app.immutable();
create trigger no_change before update or delete on stock_movements for each row execute function app.immutable();

-- المستند المعتمد مقفول: المستخدم يعدّل المسودة فقط، وتغيير الحالة يتم عبر دوال الاعتماد.
create function app.lock_posted() returns trigger language plpgsql as $$
begin
  if current_user in('authenticated','anon') then
    if tg_op='INSERT' then
      if new.status<>'draft' then raise exception 'المستند الجديد يبدأ كمسودة'; end if;
    elsif old.status<>'draft' then raise exception 'المستند معتمد أو مقفل ولا يمكن تعديله أو حذفه';
    elsif tg_op='UPDATE' and new.status<>'draft' then raise exception 'استخدم زر الاعتماد لتغيير الحالة';
    end if;
  end if;
  return case when tg_op='DELETE' then old else new end; end $$;
do $$ declare t text; begin
  foreach t in array array['leave_requests','employee_advances','invoices','expenses','other_income','purchases'] loop
    execute format('create trigger lock_posted before insert or update or delete on %I for each row execute function app.lock_posted()',t); end loop; end $$;
create function app.lock_purchase_line() returns trigger language plpgsql as $$
declare pid bigint:=case when tg_op='DELETE' then old.purchase_id else new.purchase_id end; begin
  if current_user in('authenticated','anon') then
    if exists(select 1 from purchases where id in(pid,case when tg_op='UPDATE' then old.purchase_id else pid end) and status<>'draft') then raise exception 'أمر الشراء معتمد ولا يمكن تعديل بنوده'; end if;
    if tg_op<>'DELETE' and (new.received_qty<>0 or new.received_value<>0) then raise exception 'الاستلام يتم عبر دالة الاستلام فقط'; end if;
  end if; return case when tg_op='DELETE' then old else new end; end $$;
create trigger lock_line before insert or update or delete on purchase_lines for each row execute function app.lock_purchase_line();
-- الراتب والحضور والتسويات لا تتغير بعد اعتماد كشف شهرها
create function app.lock_payroll_input() returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare r jsonb; d date; begin
  foreach r in array case tg_op when 'INSERT' then array[to_jsonb(new)] when 'DELETE' then array[to_jsonb(old)] else array[to_jsonb(old),to_jsonb(new)] end loop
    d:=coalesce(r->>'work_date',r->>'month',r->>'effective_from')::date;
    if exists(select 1 from payroll_runs where status='approved' and case when tg_table_name='employee_salaries' then month+interval '1 month'>d else month=date_trunc('month',d)::date end)
       and (tg_table_name<>'employee_salaries' or exists(select 1 from payroll_items i join payroll_runs p on p.id=i.run_id where p.status='approved' and i.employee_id=(r->>'employee_id')::bigint and p.month+interval '1 month'>d))
    then raise exception 'كشف رواتب هذا الشهر معتمد'; end if; end loop;
  return case when tg_op='DELETE' then old else new end; end $$;
create trigger lock_in before insert or update or delete on attendance for each row execute function app.lock_payroll_input();
create trigger lock_in before insert or update or delete on payroll_adjustments for each row execute function app.lock_payroll_input();
create trigger lock_in before insert or update or delete on employee_salaries for each row execute function app.lock_payroll_input();

------------------------------------------------------------ النقدية
create function app.cash(acc bigint, d date, amt numeric, st text, sid bigint, rev boolean default false, n text default null) returns void
language plpgsql security definer set search_path=public,pg_temp as $$
declare b numeric; begin
  perform app.open_date(d);
  perform 1 from cash_accounts where id=acc and is_active for update;
  if not found then raise exception 'الخزينة أو الحساب غير موجود أو موقوف'; end if;
  select coalesce(sum(amount),0) into b from cash_movements where account_id=acc;
  if b+amt<0 then raise exception 'الرصيد غير كافٍ: المتاح % د.ل',b; end if;
  insert into cash_movements(account_id,move_date,amount,source_type,source_id,is_reversal,notes) values(acc,d,amt,st,sid,rev,n); end $$;
create function cash_opening(acc bigint, d date, amt numeric) returns void language plpgsql security definer set search_path=public,pg_temp as $$
begin perform app.need('finance','approve');
  if amt is null or amt<=0 then raise exception 'المبلغ يجب أن يكون أكبر من صفر'; end if;
  perform 1 from cash_accounts where id=acc for update;
  if exists(select 1 from cash_movements where account_id=acc and source_type='opening') then raise exception 'الرصيد الافتتاحي مسجل من قبل'; end if;
  perform app.cash(acc,d,amt,'opening',acc); end $$;
create function cash_transfer(a bigint,b bigint,d date,amt numeric) returns void language plpgsql security definer set search_path=public,pg_temp as $$
begin perform app.need('finance','approve');
  if a=b or amt is null or amt<=0 then raise exception 'بيانات التحويل غير صحيحة'; end if;
  perform 1 from cash_accounts where id in(a,b) order by id for update;
  perform app.cash(a,d,-amt,'transfer',b); perform app.cash(b,d,amt,'transfer',a); end $$;

------------------------------------------------------------ العقود والفواتير
create function set_contract_status(cid bigint, s text, d date default null) returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare c contracts; begin perform app.need('contracts','approve');
  select * into c from contracts where id=cid for update;
  if c.id is null then raise exception 'العقد غير موجود'; end if;
  if not((c.status='draft' and s in('active','cancelled')) or (c.status='active' and s='terminated')) then raise exception 'تغيير حالة العقد غير مسموح'; end if;
  update contracts set status=s, terminated_on=case when s='terminated' then d end where id=cid; end $$;
create function app.lock_contract() returns trigger language plpgsql as $$
begin if current_user in('authenticated','anon') then
   if tg_op='INSERT' then if new.status<>'draft' then raise exception 'العقد الجديد يبدأ كمسودة'; end if;
   elsif old.status<>'draft' then raise exception 'العقد مفعّل، التعديل يتم بملحق أو عقد جديد';
   elsif tg_op='UPDATE' and new.status<>'draft' then raise exception 'استخدم زر التفعيل'; end if; end if;
  return case when tg_op='DELETE' then old else new end; end $$;
create trigger lock_contract before insert or update or delete on contracts for each row execute function app.lock_contract();

create function generate_invoice(cid bigint, m date, issued date, ded numeric default 0, ded_reason text default null) returns bigint
language plpgsql security definer set search_path=public,pg_temp as $$
declare c contracts; mm date:=date_trunc('month',m)::date; me date; s date; e date; amt numeric; r bigint; begin
  perform app.need('invoices','edit');
  select * into c from contracts where id=cid for share;
  if c.id is null or c.status not in('active','terminated') then raise exception 'العقد غير مفعّل'; end if;
  me:=(mm+interval '1 month'-interval '1 day')::date;
  s:=greatest(mm,c.start_date); e:=least(me,coalesce(c.terminated_on,c.end_date));
  if s>e then raise exception 'الشهر خارج مدة العقد'; end if;
  -- الشهر الجزئي يُحسب بنسبة أيامه الفعلية
  amt:=round(c.monthly_value*(e-s+1)/(me-mm+1),3);
  insert into invoices(client_id,contract_id,period_month,issue_date,due_date,subtotal,deduction,deduction_reason,description)
  values(c.client_id,cid,mm,issued,issued+c.payment_due_days,amt,coalesce(ded,0),ded_reason,'خدمات نظافة وضيافة عن شهر '||to_char(mm,'MM/YYYY')||' — عقد '||c.contract_no) returning id into r;
  return r;
exception when unique_violation then raise exception 'توجد فاتورة لهذا العقد عن نفس الشهر'; end $$;
create function approve_invoice(iid bigint) returns text language plpgsql security definer set search_path=public,pg_temp as $$
declare i invoices; n text; begin perform app.need('invoices','approve');
  select * into i from invoices where id=iid for update;
  if i.id is null or i.status<>'draft' then raise exception 'الفاتورة ليست مسودة'; end if;
  perform app.open_date(i.period_month); perform app.open_date(i.issue_date);
  n:=app.next_no('INV',extract(year from i.issue_date)::int);
  update invoices set status='approved',invoice_no=n where id=iid; return n; end $$;
create function cancel_invoice(iid bigint, why text) returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare i invoices; begin perform app.need('invoices','approve');
  select * into i from invoices where id=iid for update;
  if i.id is null or i.status='cancelled' then raise exception 'الفاتورة غير قابلة للإلغاء'; end if;
  if coalesce(btrim(why),'')='' then raise exception 'سبب الإلغاء مطلوب'; end if;
  perform app.open_date(i.period_month);
  if exists(select 1 from client_payments where invoice_id=iid and voided_at is null) then raise exception 'على الفاتورة دفعات، ألغِ الدفعات أولاً'; end if;
  update invoices set status='cancelled',cancel_reason=why where id=iid; end $$;
create function receive_client_payment(iid bigint, acc bigint, d date, amt numeric, meth text, ref text default null) returns bigint
language plpgsql security definer set search_path=public,pg_temp as $$
declare i invoices; rest numeric; r bigint; begin perform app.need('invoices','approve');
  select * into i from invoices where id=iid for update;
  if i.id is null or i.status<>'approved' then raise exception 'الفاتورة غير معتمدة'; end if;
  select i.total-coalesce(sum(amount),0) into rest from client_payments where invoice_id=iid and voided_at is null;
  if amt>rest then raise exception 'المبلغ أكبر من المتبقي: % د.ل',rest; end if;
  insert into client_payments(invoice_id,account_id,pay_date,amount,method,reference) values(iid,acc,d,amt,meth,ref) returning id into r;
  perform app.cash(acc,d,amt,'client_payment',r); return r; end $$;
create function void_client_payment(pid bigint, d date, why text) returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare p client_payments; begin perform app.need('invoices','approve');
  select * into p from client_payments where id=pid for update;
  if p.id is null or p.voided_at is not null then raise exception 'الدفعة غير موجودة أو ملغاة'; end if;
  if coalesce(btrim(why),'')='' then raise exception 'سبب الإلغاء مطلوب'; end if;
  update client_payments set voided_at=now(),void_reason=why where id=pid;
  perform app.cash(p.account_id,d,-p.amount,'client_payment',pid,true,why); end $$;

------------------------------------------------------------ المصروفات والإيرادات الأخرى
create function approve_expense(eid bigint) returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare x expenses; begin perform app.need('finance','approve');
  select * into x from expenses where id=eid for update;
  if x.id is null or x.status<>'draft' then raise exception 'المصروف ليس مسودة'; end if;
  perform app.cash(x.account_id,x.expense_date,-x.amount,'expense',eid); update expenses set status='approved' where id=eid; end $$;
create function cancel_expense(eid bigint, why text) returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare x expenses; begin perform app.need('finance','approve');
  select * into x from expenses where id=eid for update;
  if x.id is null or x.status<>'approved' then raise exception 'المصروف غير معتمد'; end if;
  if coalesce(btrim(why),'')='' then raise exception 'سبب الإلغاء مطلوب'; end if;
  perform app.cash(x.account_id,x.expense_date,x.amount,'expense',eid,true,why); update expenses set status='cancelled',cancel_reason=why where id=eid; end $$;
create function approve_other_income(oid_ bigint) returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare x other_income; begin perform app.need('finance','approve');
  select * into x from other_income where id=oid_ for update;
  if x.id is null or x.status<>'draft' then raise exception 'الإيراد ليس مسودة'; end if;
  perform app.cash(x.account_id,x.income_date,x.amount,'other_income',oid_); update other_income set status='approved' where id=oid_; end $$;

------------------------------------------------------------ الإجازات والرواتب
create function decide_leave(lid bigint, ok boolean) returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare l leave_requests; begin perform app.need('attendance','approve');
  select * into l from leave_requests where id=lid for update;
  if l.id is null or l.status<>'draft' then raise exception 'الطلب ليس قيد الانتظار'; end if;
  if ok then insert into attendance(employee_id,work_date,status,notes)
    select l.employee_id,g::date,'leave','إجازة رقم '||lid from generate_series(l.from_date,l.to_date,interval '1 day') g
    on conflict(employee_id,work_date) do update set status='leave',check_in=null,check_out=null,late_minutes=0,notes=excluded.notes; end if;
  update leave_requests set status=case when ok then 'approved' else 'rejected' end,decided_by=auth.uid(),decided_at=now() where id=lid; end $$;
create function approve_advance(aid bigint) returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare a employee_advances; begin perform app.need('payroll','approve');
  select * into a from employee_advances where id=aid for update;
  if a.id is null or a.status<>'draft' then raise exception 'السلفة ليست مسودة'; end if;
  perform app.cash(a.account_id,a.advance_date,-a.amount,'advance',aid); update employee_advances set status='approved' where id=aid; end $$;

create function app.build_payroll(m date) returns bigint language plpgsql security definer set search_path=public,pg_temp as $$
declare mm date:=date_trunc('month',m)::date; me date; basis int; rid bigint; e record; a record;
  base numeric; earned numeric; days int; abs_d int; abs_amt numeric; adds numeric; deds numeric; avail numeric; take numeric; tot numeric; itm bigint; begin
  perform app.open_date(mm);
  me:=(mm+interval '1 month'-interval '1 day')::date;
  select payroll_days_basis into basis from company_settings;
  if basis is null then raise exception 'أدخل إعدادات الشركة أولاً'; end if;
  insert into payroll_runs(month) values(mm) on conflict(month) do nothing;
  select id into rid from payroll_runs where month=mm and status='draft' for update;
  if rid is null then raise exception 'كشف رواتب هذا الشهر معتمد'; end if;
  delete from payroll_items where run_id=rid;
  for e in select em.*,j.cost_group from employees em join job_titles j on j.code=em.job_code where hire_date<=me and (end_date is null or end_date>=mm) order by em.id loop
    select monthly_salary into base from employee_salaries where employee_id=e.id and effective_from<=me order by effective_from desc limit 1;
    if base is null then raise exception 'لا يوجد راتب مسجل للموظف %',e.full_name; end if;
    days:=least(me,coalesce(e.end_date,me))-greatest(mm,e.hire_date)+1;
    earned:=case when days=me-mm+1 then base else round(base*days/(me-mm+1),3) end;
    select count(*) into abs_d from attendance t where t.employee_id=e.id and t.work_date between greatest(mm,e.hire_date) and least(me,coalesce(e.end_date,me))
      and (t.status='absent' or (t.status='leave' and exists(select 1 from leave_requests l join leave_types y on y.code=l.leave_code where l.employee_id=e.id and l.status='approved' and not y.is_paid and t.work_date between l.from_date and l.to_date)));
    abs_amt:=case when abs_d>=days then earned else least(earned,round(base*abs_d/basis,3)) end;
    select coalesce(sum(amount) filter(where kind='addition'),0),coalesce(sum(amount) filter(where kind='deduction'),0) into adds,deds from payroll_adjustments where employee_id=e.id and month=mm;
    avail:=earned-abs_amt+adds-deds;
    if avail<0 then raise exception 'خصومات الموظف % أكبر من مستحقاته',e.full_name; end if;
    insert into payroll_items(run_id,employee_id,cost_group,contract_id,base_salary,earned_salary,absence_days,absence_deduction,additions,deductions)
    values(rid,e.id,e.cost_group,(select contract_id from employee_assignments where employee_id=e.id and from_date<=me and (to_date is null or to_date>=mm) order by from_date desc limit 1),base,earned,abs_d,abs_amt,adds,deds) returning id into itm;
    tot:=0;
    for a in select v.*,v.amount-coalesce((select sum(d.amount) from advance_deductions d where d.advance_id=v.id),0) as rest from employee_advances v where v.employee_id=e.id and v.status='approved' and v.advance_date<=me order by v.id loop
      take:=least(a.monthly_installment,a.rest,avail-tot);
      if take>0 then insert into advance_deductions values(itm,a.id,take); tot:=tot+take; end if; end loop;
    if tot>0 then update payroll_items set advance_deduction=tot where id=itm; end if;
  end loop;
  return rid; end $$;
create function generate_payroll(m date) returns bigint language plpgsql security definer set search_path=public,pg_temp as $$
begin perform app.need('payroll','edit'); return app.build_payroll(m); end $$;
-- الاعتماد يعيد الحساب ويرفض إذا تغيّر الحضور أو الراتب بعد آخر مراجعة للكشف
create function approve_payroll(rid bigint) returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare r payroll_runs; a text; b text; begin perform app.need('payroll','approve');
  select * into r from payroll_runs where id=rid for update;
  if r.id is null or r.status<>'draft' then raise exception 'الكشف ليس مسودة'; end if;
  select string_agg(concat_ws(':',employee_id,cost,net,contract_id),',' order by employee_id) into a from payroll_items where run_id=rid;
  if a is null then raise exception 'الكشف فارغ'; end if;
  perform app.build_payroll(r.month);
  select string_agg(concat_ws(':',employee_id,cost,net,contract_id),',' order by employee_id) into b from payroll_items where run_id=rid;
  if a is distinct from b then raise exception 'تغيّرت بيانات الكشف بعد إعداده، أعد الحساب وراجعه'; end if;
  update payroll_runs set status='approved',approved_by=auth.uid(),approved_at=now() where id=rid; end $$;
create function pay_salary(itm bigint, acc bigint, d date, amt numeric) returns bigint language plpgsql security definer set search_path=public,pg_temp as $$
declare i payroll_items; rest numeric; r bigint; begin perform app.need('payroll','approve');
  select * into i from payroll_items where id=itm for update;
  if i.id is null or not exists(select 1 from payroll_runs where id=i.run_id and status='approved') then raise exception 'كشف الرواتب غير معتمد'; end if;
  select i.net-coalesce(sum(amount),0) into rest from payroll_payments where payroll_item_id=itm and voided_at is null;
  if amt>rest then raise exception 'المبلغ أكبر من المستحق: % د.ل',rest; end if;
  insert into payroll_payments(payroll_item_id,account_id,pay_date,amount) values(itm,acc,d,amt) returning id into r;
  perform app.cash(acc,d,-amt,'payroll_payment',r); return r; end $$;

------------------------------------------------------------ المخزون
create function app.stock(w bigint, i bigint, d date, k text, q numeric, val numeric, c bigint, s bigint, src bigint, n text) returns numeric
language plpgsql security definer set search_path=public,pg_temp as $$
declare b stock_balances; v numeric; begin
  perform app.open_date(d);
  if q is null or q=0 then raise exception 'الكمية مطلوبة'; end if;
  insert into stock_balances values(w,i,0,0) on conflict do nothing;
  select * into b from stock_balances where warehouse_id=w and item_id=i for update;
  if b.qty+q<0 then raise exception 'الكمية غير متوفرة: الرصيد %',b.qty; end if;
  -- الصرف بمتوسط التكلفة المرجح، وآخر كمية تأخذ كامل القيمة المتبقية
  v:=case when q>0 then coalesce(val,round(b.value/nullif(b.qty,0)*q,3)) when b.qty+q=0 then -b.value else -round(b.value*(-q)/b.qty,3) end;
  if v is null then raise exception 'سعر الصنف مطلوب'; end if;
  update stock_balances set qty=qty+q,value=value+v where warehouse_id=w and item_id=i;
  insert into stock_movements(warehouse_id,item_id,move_date,kind,qty,value,balance_after,contract_id,site_id,source_id,notes) values(w,i,d,k,q,v,b.qty+q,c,s,src,n);
  return v; end $$;
create function stock_opening(w bigint,i bigint,d date,q numeric,price numeric) returns void language plpgsql security definer set search_path=public,pg_temp as $$
begin perform app.need('inventory','approve');
  if q is null or q<=0 or price is null or price<0 then raise exception 'الكمية والسعر غير صحيحين'; end if;
  perform app.stock(w,i,d,'opening',q,round(q*price,3),null,null,null,null); end $$;
create function issue_stock(w bigint,i bigint,d date,q numeric,c bigint default null,s bigint default null,n text default null) returns numeric language plpgsql security definer set search_path=public,pg_temp as $$
begin perform app.need('inventory','edit'); if q is null or q<=0 then raise exception 'الكمية يجب أن تكون أكبر من صفر'; end if;
  return -app.stock(w,i,d,'issue',-q,null,c,s,null,n); end $$;
create function return_stock(mid bigint,d date,q numeric,n text default null) returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare m stock_movements; done numeric; begin perform app.need('inventory','edit');
  select * into m from stock_movements where id=mid;
  if m.id is null or m.kind<>'issue' then raise exception 'إذن الصرف غير موجود'; end if;
  perform 1 from stock_balances where warehouse_id=m.warehouse_id and item_id=m.item_id for update;
  select coalesce(sum(qty),0) into done from stock_movements where kind='return' and source_id=mid;
  if q is null or q<=0 or q>-m.qty-done then raise exception 'الكمية المرتجعة أكبر من المصروفة'; end if;
  perform app.stock(m.warehouse_id,m.item_id,d,'return',q,round(m.value/m.qty*q,3),m.contract_id,m.site_id,mid,n); end $$;
create function count_stock(w bigint,i bigint,d date,counted numeric,why text) returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare b numeric; begin perform app.need('inventory','approve');
  if counted is null or counted<0 or coalesce(btrim(why),'')='' then raise exception 'الكمية والسبب مطلوبان'; end if;
  select qty into b from stock_balances where warehouse_id=w and item_id=i for update; b:=coalesce(b,0);
  if counted<>b then perform app.stock(w,i,d,'count_adjust',counted-b,null,null,null,null,why); end if; end $$;

create function approve_purchase(pid bigint) returns text language plpgsql security definer set search_path=public,pg_temp as $$
declare p purchases; n text; begin perform app.need('purchases','approve');
  select * into p from purchases where id=pid for update;
  if p.id is null or p.status<>'draft' then raise exception 'أمر الشراء ليس مسودة'; end if;
  if not exists(select 1 from purchase_lines where purchase_id=pid) then raise exception 'أمر الشراء بدون أصناف'; end if;
  n:=app.next_no('PO',extract(year from p.order_date)::int); update purchases set status='approved',purchase_no=n where id=pid; return n; end $$;
create function receive_purchase_line(lid bigint, d date, q numeric) returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare l purchase_lines; p purchases; v numeric; begin perform app.need('inventory','edit');
  select * into l from purchase_lines where id=lid for update; select * into p from purchases where id=l.purchase_id;
  if p.id is null or p.status<>'approved' then raise exception 'أمر الشراء غير معتمد'; end if;
  if q is null or q<=0 or l.received_qty+q>l.qty then raise exception 'الكمية المستلمة أكبر من المطلوبة'; end if;
  if d<p.order_date then raise exception 'تاريخ الاستلام قبل تاريخ الأمر'; end if;
  v:=round((l.received_qty+q)*l.unit_price,3)-l.received_value;
  perform app.stock(p.warehouse_id,l.item_id,d,'receipt',q,v,null,null,lid,p.purchase_no);
  update purchase_lines set received_qty=received_qty+q,received_value=received_value+v where id=lid; end $$;
create function pay_supplier(pid bigint, acc bigint, d date, amt numeric) returns bigint language plpgsql security definer set search_path=public,pg_temp as $$
declare rest numeric; r bigint; begin perform app.need('finance','approve');
  perform 1 from purchases where id=pid and status='approved' for update; if not found then raise exception 'أمر الشراء غير معتمد'; end if;
  select coalesce((select sum(received_value) from purchase_lines where purchase_id=pid),0)-coalesce((select sum(amount) from supplier_payments where purchase_id=pid and voided_at is null),0) into rest;
  if amt>rest then raise exception 'المبلغ أكبر من المستحق للمورد: % د.ل',rest; end if;
  insert into supplier_payments(purchase_id,account_id,pay_date,amount) values(pid,acc,d,amt) returning id into r;
  perform app.cash(acc,d,-amt,'supplier_payment',r); return r; end $$;

------------------------------------------------------------ التقارير
create function app.pl_lines(f date,t date) returns table(line text,contract_id bigint,amount numeric) language sql stable security definer set search_path=public,pg_temp as $$
  select 'revenue',contract_id,total from invoices where status='approved' and period_month between f and t
  union all select 'other_income',null,amount from other_income where status='approved' and income_date between f and t
  union all select case when i.cost_group='manager' then 'manager_salary' else 'staff_salaries' end,i.contract_id,i.cost from payroll_items i join payroll_runs r on r.id=i.run_id where r.status='approved' and r.month between f and t
  union all select c.pl_group,m.contract_id,-m.value from stock_movements m join items i on i.id=m.item_id join item_categories c on c.code=i.category_code where m.kind in('issue','return','count_adjust') and m.move_date between f and t
  union all select c.pl_group,e.contract_id,e.amount from expenses e join expense_categories c on c.code=e.category_code where e.status='approved' and e.expense_date between f and t $$;
create function report_profit_loss(f date,t date,cid bigint default null) returns table(line text,amount numeric) language plpgsql stable security definer set search_path=public,pg_temp as $$
begin perform app.need('reports','view');
  if f<>date_trunc('month',f)::date or t<>(date_trunc('month',t)+interval '1 month'-interval '1 day')::date or f>t then raise exception 'التقرير يكون بأشهر كاملة'; end if;
  return query with l as(select x.line l,x.amount a from app.pl_lines(f,t) x where cid is null or x.contract_id=cid),
   k(n,o) as(values('revenue',1),('other_income',2),('staff_salaries',3),('manager_salary',4),('cleaning_materials',5),('hospitality',6),('admin',7),('other',8))
   select z.n,z.v from(select k.n,k.o,coalesce(sum(l.a),0) v from k left join l on l.l=k.n group by 1,2
   union all select 'net_profit',9,coalesce(sum(case when l.l in('revenue','other_income') then l.a else -l.a end),0) from l) z order by z.o; end $$;
create function report_budget_vs_actual(m date) returns table(line text,budget numeric,reserve numeric,actual numeric) language plpgsql stable security definer set search_path=public,pg_temp as $$
declare mm date:=date_trunc('month',m)::date; begin perform app.need('reports','view');
  return query select k.n,coalesce((select sum(b.amount) from budget_lines b where b.month=mm and b.pl_line=k.n and not b.is_reserve),0),
    coalesce((select sum(b.amount) from budget_lines b where b.month=mm and b.pl_line=k.n and b.is_reserve),0),
    coalesce((select sum(x.amount) from app.pl_lines(mm,(mm+interval '1 month'-interval '1 day')::date) x where x.line=k.n),0)
  from(values('revenue'),('staff_salaries'),('manager_salary'),('cleaning_materials'),('hospitality'),('admin'),('other')) k(n); end $$;
create view v_invoices with(security_invoker=on) as select i.*,coalesce(p.paid,0) paid,case when i.status='approved' then i.total-coalesce(p.paid,0) else 0 end remaining,
  (i.status='approved' and i.total>coalesce(p.paid,0) and i.due_date<current_date) overdue
  from invoices i left join(select invoice_id,sum(amount) paid from client_payments where voided_at is null group by 1) p on p.invoice_id=i.id;
create view v_stock with(security_invoker=on) as select i.id item_id,i.code,i.name,i.category_code,i.unit,i.reorder_level,i.default_supplier_id,
  coalesce(b.qty,0) qty,coalesce(b.value,0) value,coalesce(m.opening,0) opening,coalesce(m.incoming,0) incoming,coalesce(m.issued,0) issued,coalesce(m.adjusted,0) adjusted,coalesce(b.qty,0)<=i.reorder_level needs_reorder
  from items i left join(select item_id,sum(qty) qty,sum(value) value from stock_balances group by 1) b on b.item_id=i.id
  left join(select item_id,sum(qty) filter(where kind='opening') opening,sum(qty) filter(where kind='receipt') incoming,-sum(qty) filter(where kind in('issue','return')) issued,sum(qty) filter(where kind='count_adjust') adjusted from stock_movements group by 1) m on m.item_id=i.id;
create view v_contracts with(security_invoker=on) as select c.*,c.end_date-current_date days_left,
  case when c.status<>'active' then c.status when current_date<c.start_date then 'upcoming' when current_date>c.end_date then 'expired'
   when c.end_date-current_date<=(select contract_alert_days from company_settings) then 'expiring' else 'active' end effective_status from contracts c;
create view v_cash with(security_invoker=on) as select a.id,a.name,a.kind,coalesce(sum(m.amount),0) balance from cash_accounts a left join cash_movements m on m.account_id=a.id group by a.id;
