------------------------------------------------------------ حماية الصفوف: كل جدول مربوط بقسم
insert into modules values('clients','المؤسسات والعملاء'),('contracts','العقود'),('employees','الموظفون'),('attendance','الحضور والإجازات'),('payroll','الرواتب'),
('inventory','المخازن'),('purchases','المشتريات والموردون'),('finance','المصروفات والإيرادات'),('invoices','الفواتير والمدفوعات'),('tasks','المهام'),('complaints','الشكاوى'),
('reports','التقارير'),('audit','سجل التدقيق'),('settings','الإعدادات والمستخدمون');
insert into roles values('admin','مدير النظام'),('manager','مدير الشركة'),('accountant','محاسب'),('hr','شؤون الموظفين'),('storekeeper','أمين المخزن'),('supervisor','مشرف موقع'),('auditor','مراجع (اطلاع فقط)');
insert into role_permissions select 'admin',code,true,true,true from modules;
insert into role_permissions select 'manager',code,true,code not in('audit','settings'),code not in('audit','settings') from modules;
insert into role_permissions select 'auditor',code,true,false,false from modules where code<>'settings';
insert into role_permissions values
('accountant','clients',true,true,false),('accountant','contracts',true,true,false),('accountant','employees',true,false,false),('accountant','payroll',true,true,false),
('accountant','invoices',true,true,true),('accountant','finance',true,true,false),('accountant','purchases',true,true,false),('accountant','inventory',true,false,false),('accountant','reports',true,false,false),
('hr','employees',true,true,true),('hr','attendance',true,true,true),('hr','payroll',true,true,false),('hr','tasks',true,true,false),
('storekeeper','inventory',true,true,false),('storekeeper','purchases',true,true,false),
('supervisor','attendance',true,true,false),('supervisor','tasks',true,true,false),('supervisor','complaints',true,true,false);

do $$ declare x text[]; w text; begin
 foreach x slice 1 in array array[
  -- جدول، قسم، نوع الكتابة (rw مباشر / ro عبر الدوال فقط)
  ['company_settings','settings','up'],['roles','settings','ro'],['modules','settings','ro'],['role_permissions','settings','rw'],['profiles','settings','up'],
  ['clients','clients','rw'],['client_sites','clients','rw'],['contracts','contracts','rw'],['contract_staffing','contracts','rw'],['job_titles','employees','rw'],
  ['employees','employees','rw'],['employee_salaries','payroll','rw'],['employee_assignments','employees','rw'],['employee_documents','employees','rw'],
  ['attendance','attendance','rw'],['leave_types','attendance','rw'],['leave_requests','attendance','rw'],
  ['employee_advances','payroll','rw'],['payroll_adjustments','payroll','rw'],['payroll_runs','payroll','ro'],['payroll_items','payroll','ro'],['advance_deductions','payroll','ro'],['payroll_payments','payroll','ro'],
  ['invoices','invoices','rw'],['client_payments','invoices','ro'],['cash_accounts','finance','rw'],['cash_movements','finance','ro'],['other_income','finance','rw'],
  ['expense_categories','finance','rw'],['expenses','finance','rw'],['budget_lines','finance','rw'],
  ['suppliers','purchases','rw'],['item_categories','inventory','rw'],['items','inventory','rw'],['warehouses','inventory','rw'],['stock_balances','inventory','ro'],['stock_movements','inventory','ro'],
  ['purchases','purchases','rw'],['purchase_lines','purchases','rw'],['supplier_payments','purchases','ro'],
  ['tasks','tasks','rw'],['complaints','complaints','rw'],['audit_log','audit','ro']] loop
  execute format('alter table %I enable row level security',x[1]);
  execute format('revoke all on %I from anon,authenticated',x[1]);
  execute format('grant select on %I to authenticated',x[1]);
  execute format('create policy p_view on %I for select to authenticated using((select app.can(%L)))',x[1],x[2]);
  if x[3]='rw' then
    execute format('grant insert,update,delete on %I to authenticated',x[1]);
    execute format('create policy p_ins on %I for insert to authenticated with check((select app.can(%L,''edit'')))',x[1],x[2]);
    execute format('create policy p_upd on %I for update to authenticated using((select app.can(%L,''edit''))) with check((select app.can(%L,''edit'')))',x[1],x[2],x[2]);
    execute format('create policy p_del on %I for delete to authenticated using((select app.can(%L,''edit'')))',x[1],x[2]);
  elsif x[3]='up' then
    execute format('grant update on %I to authenticated',x[1]);
    execute format('create policy p_upd on %I for update to authenticated using((select app.can(%L,''edit''))) with check((select app.can(%L,''edit'')))',x[1],x[2],x[2]);
  end if;
  if x[1]<>'audit_log' then execute format('create trigger audit after insert or update or delete on %I for each row execute function app.audit()',x[1]); end if;
 end loop; end $$;
revoke update on profiles from authenticated; grant update(full_name,role_code,is_active) on profiles to authenticated;
-- جداول مرجعية تحتاجها شاشات أقسام أخرى (أسماء فقط، بلا مبالغ)
create policy p_self on profiles for select to authenticated using(id=(select auth.uid()));
create policy p_ref on company_settings for select to authenticated using((select exists(select 1 from profiles where id=auth.uid() and is_active)));
create policy p_ref on roles for select to authenticated using(true);
create policy p_ref on modules for select to authenticated using(true);
create policy p_mine on role_permissions for select to authenticated using(role_code=(select role_code from profiles where id=auth.uid() and is_active));
create policy p_ref on client_sites for select to authenticated using((select app.can('tasks') or app.can('complaints') or app.can('inventory') or app.can('employees')));
create policy p_ref on clients for select to authenticated using((select app.can('complaints') or app.can('tasks') or app.can('contracts') or app.can('invoices')));
create policy p_ref on employees for select to authenticated using((select app.can('attendance') or app.can('tasks') or app.can('payroll') or app.can('complaints')));
create policy p_ref on job_titles for select to authenticated using((select app.can('attendance') or app.can('payroll') or app.can('contracts')));
create policy p_ref on items for select to authenticated using((select app.can('purchases')));
create policy p_ref on warehouses for select to authenticated using((select app.can('purchases')));
create policy p_ref on suppliers for select to authenticated using((select app.can('inventory')));
create policy p_ref on cash_accounts for select to authenticated using((select app.can('invoices') or app.can('payroll')));
-- لوحة التحكم: كل جزء يظهر فقط لمن له صلاحية قسمه
create function dashboard(m date) returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
declare mm date:=date_trunc('month',m)::date; me date:=(date_trunc('month',m)+interval '1 month'-interval '1 day')::date; r jsonb:=jsonb_build_object('month',date_trunc('month',m)::date); today date:=(now() at time zone 'Africa/Tripoli')::date; begin
 if not exists(select 1 from profiles where id=auth.uid() and is_active) then raise exception 'الحساب غير مفعّل' using errcode='42501'; end if;
 if app.can('reports') then r:=r||jsonb_build_object(
  'pl',(select jsonb_object_agg(line,amount) from report_profit_loss(mm,me)),
  'year',(select jsonb_object_agg(line,amount) from report_profit_loss(date_trunc('year',mm)::date,(date_trunc('year',mm)+interval '1 year'-interval '1 day')::date)),
  'trend',(select jsonb_agg(jsonb_build_object('month',g::date,'income',t.inc,'cost',t.cost) order by g) from generate_series(mm-interval '11 months',mm,interval '1 month') g
    cross join lateral(select coalesce(sum(x.amount) filter(where x.line in('revenue','other_income')),0) inc,coalesce(sum(x.amount) filter(where x.line not in('revenue','other_income')),0) cost from app.pl_lines(g::date,(g+interval '1 month'-interval '1 day')::date) x) t)); end if;
 if app.can('invoices') then r:=r||jsonb_build_object('receivables',(select jsonb_build_object('total',coalesce(sum(i.total-coalesce(p.s,0)),0),'overdue',coalesce(sum(i.total-coalesce(p.s,0)) filter(where i.due_date<today),0),'overdue_count',count(*) filter(where i.due_date<today and i.total>coalesce(p.s,0)))
    from invoices i left join lateral(select sum(amount) s from client_payments where invoice_id=i.id and voided_at is null) p on true where i.status='approved')); end if;
 if app.can('finance') then r:=r||jsonb_build_object('cash',(select jsonb_agg(jsonb_build_object('name',a.name,'balance',coalesce((select sum(amount) from cash_movements where account_id=a.id),0)) order by a.id) from cash_accounts a where a.is_active)); end if;
 if app.can('payroll') then r:=r||jsonb_build_object('payroll_due',(select coalesce(sum(i.net-coalesce((select sum(amount) from payroll_payments p where p.payroll_item_id=i.id and p.voided_at is null),0)),0) from payroll_items i join payroll_runs x on x.id=i.run_id where x.status='approved')); end if;
 if app.can('contracts') then r:=r||jsonb_build_object('contracts',(select jsonb_build_object('active',count(*),'monthly',coalesce(sum(monthly_value),0)) from contracts where status='active' and today between start_date and end_date),
   'ending',(select coalesce(jsonb_agg(jsonb_build_object('no',c.contract_no,'client',k.name,'end_date',c.end_date,'days',c.end_date-today) order by c.end_date),'[]') from contracts c join clients k on k.id=c.client_id where c.status='active' and c.end_date-today<=(select contract_alert_days from company_settings))); end if;
 if app.can('employees') then r:=r||jsonb_build_object('employees',(select count(*) from employees where hire_date<=today and (end_date is null or end_date>=today))); end if;
 if app.can('inventory') then r:=r||jsonb_build_object('low_stock',(select coalesce(jsonb_agg(jsonb_build_object('name',i.name,'unit',i.unit,'qty',q.q,'level',i.reorder_level) order by i.name),'[]') from items i cross join lateral(select coalesce(sum(qty),0) q from stock_balances where item_id=i.id) q where i.is_active and q.q<=i.reorder_level)); end if;
 if app.can('tasks') then r:=r||jsonb_build_object('tasks',(select jsonb_build_object('today',count(*) filter(where due_date=today),'late',count(*) filter(where due_date<today)) from tasks where status in('open','in_progress'))); end if;
 if app.can('complaints') then r:=r||jsonb_build_object('complaints',(select count(*) from complaints where status<>'resolved')); end if;
 r:=r||jsonb_build_object('pending',jsonb_strip_nulls(jsonb_build_object(
  'invoices',case when app.can('invoices','approve') then (select count(*) from invoices where status='draft') end,
  'expenses',case when app.can('finance','approve') then (select count(*) from expenses where status='draft') end,
  'payroll',case when app.can('payroll','approve') then (select count(*) from payroll_runs where status='draft') end,
  'purchases',case when app.can('purchases','approve') then (select count(*) from purchases where status='draft') end,
  'leaves',case when app.can('attendance','approve') then (select count(*) from leave_requests where status='draft') end)));
 return r; end $$;
-- أسماء العقود دون قيمتها لمن يصرف المواد أو يوزع الموظفين والمهام
create function contract_names() returns table(id bigint,contract_no text,title text,client_id bigint) language sql stable security definer set search_path=public,pg_temp as $$
 select c.id,c.contract_no,c.title,c.client_id from contracts c where c.status='active' and (app.can('contracts') or app.can('inventory') or app.can('employees') or app.can('tasks') or app.can('finance')) $$;

revoke all on v_invoices,v_stock,v_contracts,v_cash from anon,authenticated; grant select on v_invoices,v_stock,v_contracts,v_cash to authenticated;
revoke execute on all functions in schema app from public,anon,authenticated;
grant execute on function app.can(text,text) to authenticated;
do $$ declare f regprocedure; begin
 for f in select p.oid::regprocedure from pg_proc p where p.pronamespace='public'::regnamespace and p.prosecdef loop
  execute format('revoke execute on function %s from public,anon',f);
  execute format('grant execute on function %s to authenticated',f); end loop; end $$;

------------------------------------------------------------ بيانات مرجعية (قوائم ثابتة، ليست بيانات تشغيل)
insert into company_settings(name) values('شركة اللمسة المضيئة الأولى');
insert into job_titles values('CLN','عامل نظافة','cleaning_staff'),('HSP','موظف ضيافة','hospitality_staff'),('MGR','مدير الشركة','manager'),('ADM','موظف إداري','admin_staff');
insert into item_categories values('CLEAN','مواد نظافة','cleaning_materials'),('HOSP','قهوة وشاي وضيافة','hospitality'),('OFFICE','قرطاسية ومواد إدارية','admin');
insert into expense_categories values('CLEAN_DIRECT','مواد نظافة صُرفت مباشرة','cleaning_materials'),('HOSP_DIRECT','ضيافة صُرفت مباشرة','hospitality'),('TRANSPORT','نقل ومواصلات','admin'),('RENT','إيجار','admin'),('COMM','اتصالات وإنترنت','admin'),('UNIFORM','زي عمل ومعدات سلامة','admin'),('MAINT','صيانة معدات','admin'),('GOV','رسوم واشتراكات حكومية','admin'),('OTHER','مصروفات أخرى','other');
insert into leave_types values('UNPAID','إجازة بدون راتب',false,null),('ANNUAL','إجازة سنوية',true,null),('SICK','إجازة مرضية',true,null);
insert into warehouses(name) values('المخزن الرئيسي');
insert into cash_accounts(name,kind) values('الخزينة','cash'),('المصرف','bank');
