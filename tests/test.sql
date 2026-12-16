-- بيانات اختبار وهمية داخل معاملة واحدة تُلغى بالكامل في النهاية (ROLLBACK)
\set ON_ERROR_STOP 1
begin;
create temp table res(n int generated always as identity,name text,ok boolean,info text); grant all on res to authenticated;
create function pg_temp.eq(nm text,a anyelement,b anyelement) returns void language sql as $$ insert into res(name,ok,info) values(nm,a is not distinct from b,format('got %s / want %s',a,b)) $$;
create function pg_temp.fails(nm text,q text,pat text) returns void language plpgsql as $$ declare m text; begin
 begin execute q; exception when others then m:=sqlerrm; end; insert into res(name,ok,info) values(nm,coalesce(m ~ pat,false),coalesce(m,'NO ERROR')); end $$;
create function pg_temp.login(r text) returns void language plpgsql as $$ begin perform set_config('request.jwt.claim.sub',(select id::text from public.profiles where full_name='t_'||r),true); end $$;
alter function pg_temp.login(text) security definer;
insert into auth.users(email,raw_user_meta_data) select r||'@t',jsonb_build_object('full_name','t_'||r) from unnest(array['admin','manager','accountant','hr','storekeeper','supervisor','auditor','nobody']) r;
select pg_temp.eq('المستخدم الجديد غير مفعّل وبلا دور',(select count(*) from profiles where is_active or role_code is not null),0::bigint);
update profiles set role_code=substr(full_name,3),is_active=true where full_name<>'t_nobody';
set local role authenticated;

select pg_temp.login('nobody');
select pg_temp.fails('غير المفعّل لا يفتح لوحة التحكم',$$select dashboard('2026-01-01')$$,'غير مفعّل');
select pg_temp.eq('مستخدم غير مفعّل لا يرى الإعدادات',(select count(*) from company_settings),0::bigint);
select pg_temp.fails('مستخدم غير مفعّل لا يضيف عميلاً',$$insert into clients(code,name) values('X','X')$$,'row-level');
select pg_temp.fails('لا يرقّي نفسه',$$do $q$ declare c int; begin update profiles set role_code='admin',is_active=true; get diagnostics c=row_count; if c=0 then raise exception 'no rows'; end if; end $q$ $$,'no rows');

select pg_temp.login('manager');
insert into clients(code,name) values('C1','عميل اختبار'); insert into clients(code,name) values('C2','عميل ثان');
select pg_temp.fails('اسم عميل مكرر مرفوض',$$insert into clients(code,name) values('C3','عميل ثان')$$,'duplicate');
update clients set phone='0910000000' where code='C2'; select pg_temp.eq('تعديل عميل',(select phone from clients where code='C2'),'0910000000');
select pg_temp.eq('بحث عن عميل',(select count(*) from clients where name like '%اختبار%'),1::bigint);
delete from clients where code='C2'; select pg_temp.eq('حذف عميل غير مستخدم',(select count(*) from clients),1::bigint);
insert into contracts(contract_no,client_id,title,start_date,end_date,monthly_value) select 'K1',id,'عقد اختبار','2026-01-01','2026-12-31',30000 from clients;
select pg_temp.fails('تاريخ نهاية قبل البداية مرفوض',$$insert into contracts(contract_no,client_id,title,start_date,end_date,monthly_value) select 'K2',id,'x','2026-02-01','2026-01-01',1 from clients$$,'check');
select pg_temp.fails('لا تفعيل بدون الزر',$$update contracts set status='active'$$,'التفعيل');
select set_contract_status((select id from contracts),'active');
select pg_temp.fails('العقد المفعّل مقفول',$$update contracts set monthly_value=1$$,'مفعّل');
select pg_temp.fails('حذف عميل له عقد مرفوض',$$delete from clients$$,'foreign key');
insert into employees(employee_no,full_name,job_code,hire_date) values('E1','ن1','CLN','2026-01-01'),('E2','ن2','CLN','2026-01-01'),('E3','ن3','CLN','2026-01-01'),('E4','ن4','CLN','2026-01-01'),('E5','ض','HSP','2026-01-01'),('E6','م','MGR','2026-01-01');
insert into employee_salaries select id,'2026-01-01',case job_code when 'CLN' then 1500 when 'HSP' then 1800 else 6000 end from employees;
insert into employee_assignments(employee_id,contract_id,from_date) select e.id,c.id,'2026-01-01' from employees e,contracts c where job_code<>'MGR';
select pg_temp.fails('رقم وظيفي مكرر',$$insert into employees(employee_no,full_name,job_code,hire_date) values('E1','z','CLN','2026-01-01')$$,'duplicate');
select pg_temp.fails('تكليف موظف بعقدين في نفس الفترة',$$insert into employee_assignments(employee_id,contract_id,from_date) select min(employee_id),min(contract_id),'2026-02-01' from employee_assignments$$,'exclusion');

-- الفواتير
select generate_invoice((select id from contracts),'2026-01-15','2026-01-31');
select pg_temp.fails('فاتورة ثانية لنفس الشهر',$$select generate_invoice((select id from contracts),'2026-01-01','2026-01-31')$$,'نفس الشهر');
select pg_temp.fails('فاتورة خارج مدة العقد',$$select generate_invoice((select id from contracts),'2027-01-01','2027-01-31')$$,'خارج');
select pg_temp.eq('المسودة لا تدخل الإيراد',(select amount from report_profit_loss('2026-01-01','2026-01-31') where line='revenue'),0::numeric);
select pg_temp.fails('خصم على فاتورة بدون سبب',$$update invoices set deduction=5$$,'check');
select approve_invoice((select id from invoices));
select pg_temp.fails('الفاتورة المعتمدة لا تُعدّل',$$update invoices set subtotal=5$$,'معتمد');
select pg_temp.fails('الفاتورة المعتمدة لا تُحذف',$$delete from invoices$$,'معتمد');
select receive_client_payment((select id from invoices),(select id from cash_accounts where kind='bank'),'2026-01-31',20000,'transfer','T1');
select pg_temp.eq('المتبقي على العميل',(select remaining from v_invoices),10000::numeric);
select pg_temp.fails('دفعة أكبر من المتبقي',$$select receive_client_payment((select id from invoices),(select id from cash_accounts where kind='bank'),'2026-01-31',10000.001,'transfer')$$,'أكبر');
select pg_temp.fails('دفعة سالبة',$$select receive_client_payment((select id from invoices),(select id from cash_accounts where kind='bank'),'2026-01-31',-5,'transfer')$$,'check|كاف');
select pg_temp.fails('إلغاء فاتورة عليها دفعات',$$select cancel_invoice((select id from invoices),'x')$$,'دفعات');
select receive_client_payment((select id from invoices),(select id from cash_accounts where kind='cash'),'2026-01-31',1000,'cash');
select void_client_payment((select max(id) from client_payments),'2026-01-31','خطأ');
select pg_temp.eq('إلغاء الدفعة يرجّع المتبقي',(select remaining from v_invoices),10000::numeric);
select pg_temp.eq('وإلغاؤها يرجّع الخزينة',(select balance from v_cash where kind='cash'),0::numeric);
select pg_temp.fails('حذف حركة نقدية',$$delete from cash_movements$$,'permission');

-- المخزون
insert into suppliers(code,name) values('S1','مورد');
insert into items(code,name,category_code,unit,reorder_level) values('I1','منظف','CLEAN','لتر',5),('I2','قهوة','HOSP','كجم',1);
select stock_opening((select id from warehouses),(select id from items where code='I1'),'2026-01-01',10,10);
select pg_temp.fails('رصيد افتتاحي مرتين',$$select stock_opening((select id from warehouses),(select id from items where code='I1'),'2026-01-01',10,10)$$,'duplicate');
insert into purchases(supplier_id,warehouse_id,order_date) select s.id,w.id,'2026-01-05' from suppliers s,warehouses w;
insert into purchase_lines(purchase_id,item_id,qty,unit_price) select p.id,i.id,case code when 'I1' then 10 else 3 end,case code when 'I1' then 20 else 33.333 end from purchases p,items i;
select pg_temp.fails('استلام قبل الاعتماد',$$select receive_purchase_line((select min(id) from purchase_lines),'2026-01-06',1)$$,'غير معتمد');
select approve_purchase((select id from purchases));
select pg_temp.fails('تعديل بنود أمر معتمد',$$update purchase_lines set unit_price=1$$,'معتمد');
select receive_purchase_line(id,'2026-01-06',qty) from purchase_lines;
select pg_temp.fails('استلام أكثر من المطلوب',$$select receive_purchase_line((select min(id) from purchase_lines),'2026-01-06',1)$$,'أكبر');
select pg_temp.eq('المشتريات ما هيش مصروف قبل الصرف',(select amount from report_profit_loss('2026-01-01','2026-01-31') where line='cleaning_materials'),0::numeric);
select pg_temp.eq('متوسط التكلفة: 4 × 15',issue_stock((select id from warehouses),(select id from items where code='I1'),'2026-01-10',4,(select id from contracts)),60::numeric);
select pg_temp.fails('صرف أكثر من الرصيد',$$select issue_stock((select id from warehouses),(select id from items where code='I1'),'2026-01-10',17)$$,'غير متوفرة');
select return_stock((select max(id) from stock_movements where kind='issue'),'2026-01-11',1);
select pg_temp.fails('إرجاع أكثر من المصروف',$$select return_stock((select max(id) from stock_movements where kind='issue'),'2026-01-11',3.5)$$,'أكبر');
select pg_temp.eq('تكلفة النظافة بعد المرتجع',(select amount from report_profit_loss('2026-01-01','2026-01-31') where line='cleaning_materials'),45::numeric);
select issue_stock((select id from warehouses),(select id from items where code='I2'),'2026-01-12',1), issue_stock((select id from warehouses),(select id from items where code='I2'),'2026-01-12',1), issue_stock((select id from warehouses),(select id from items where code='I2'),'2026-01-12',1);
select pg_temp.eq('لا بقايا قيمة بعد تصفير الصنف',(select value from v_stock where code='I2'),0::numeric);
select pg_temp.eq('تنبيه إعادة الطلب',(select needs_reorder from v_stock where code='I2'),true);
select pg_temp.eq('الرصيد = افتتاحي+وارد−منصرف',(select opening+incoming-issued+adjusted=qty and qty=17 from v_stock where code='I1'),true);
select count_stock((select id from warehouses),(select id from items where code='I1'),'2026-01-31',16,'جرد');
select pg_temp.eq('الجرد يسجل الفرق تكلفة',(select amount from report_profit_loss('2026-01-01','2026-01-31') where line='cleaning_materials'),60::numeric);
select pg_temp.fails('دفع للمورد أكثر من المستحق',$$select pay_supplier((select id from purchases),(select id from cash_accounts where kind='bank'),'2026-01-20',300)$$,'أكبر');
select pay_supplier((select id from purchases),(select id from cash_accounts where kind='bank'),'2026-01-31',200);

-- الميزانية والمصروفات
insert into budget_lines(month,pl_line,amount,is_reserve) values('2026-01-01','admin',500,false),('2026-01-01','other',2000,true);
select pg_temp.eq('الاحتياطي لا يدخل المصروف الفعلي',(select row(reserve,actual)::text from report_budget_vs_actual('2026-01-01') where line='other'),'(2000.000,0)');
insert into expenses(category_code,account_id,expense_date,amount,description) select 'COMM',id,'2026-01-31',100,'إنترنت' from cash_accounts where kind='bank';
select pg_temp.eq('مصروف غير معتمد لا يُحسب',(select amount from report_profit_loss('2026-01-01','2026-01-31') where line='admin'),0::numeric);
select approve_expense((select id from expenses));
select pg_temp.eq('مصروف معتمد يُحسب',(select amount from report_profit_loss('2026-01-01','2026-01-31') where line='admin'),100::numeric);

-- الرواتب
select generate_payroll('2026-01-01');
select pg_temp.eq('كشف العقد الحالي = 13,800',(select sum(net) from payroll_items),13800::numeric);
insert into attendance(employee_id,work_date,status) select id,'2026-01-10','absent' from employees where employee_no='E1';
select pg_temp.fails('اعتماد كشف تغيّرت بياناته',$$select approve_payroll((select id from payroll_runs))$$,'تغيّرت');
select pg_temp.fails('حضور مكرر لنفس اليوم',$$insert into attendance(employee_id,work_date,status) select id,'2026-01-10','present' from employees where employee_no='E1'$$,'duplicate');
insert into employee_advances(employee_id,account_id,advance_date,amount,monthly_installment) select e.id,a.id,'2026-01-31',500,200 from employees e,cash_accounts a where employee_no='E2' and kind='bank';
select approve_advance((select id from employee_advances));
insert into payroll_adjustments(employee_id,month,kind,amount,reason) select id,'2026-01-01','addition',150,'مكافأة' from employees where employee_no='E3';
insert into leave_requests(employee_id,leave_code,from_date,to_date) select id,'UNPAID','2026-01-20','2026-01-21' from employees where employee_no='E4';
insert into leave_requests(employee_id,leave_code,from_date,to_date) select id,'ANNUAL','2026-01-20','2026-01-21' from employees where employee_no='E5';
select pg_temp.fails('إجازتان متداخلتان',$$insert into leave_requests(employee_id,leave_code,from_date,to_date) select id,'SICK','2026-01-21','2026-01-22' from employees where employee_no='E4'$$,'exclusion');
select decide_leave(id,true) from leave_requests;
select generate_payroll('2026-01-01');
select pg_temp.eq('خصم يوم غياب = 50',(select net from payroll_items i join employees e on e.id=employee_id where employee_no='E1'),1450::numeric);
select pg_temp.eq('قسط السلفة ينقص الصافي لا التكلفة',(select row(cost,net)::text from payroll_items i join employees e on e.id=employee_id where employee_no='E2'),'(1500.000,1300.000)');
select pg_temp.eq('المكافأة تُضاف',(select net from payroll_items i join employees e on e.id=employee_id where employee_no='E3'),1650::numeric);
select pg_temp.eq('إجازة بدون راتب يومين = خصم 100',(select net from payroll_items i join employees e on e.id=employee_id where employee_no='E4'),1400::numeric);
select pg_temp.eq('إجازة مدفوعة بلا خصم',(select net from payroll_items i join employees e on e.id=employee_id where employee_no='E5'),1800::numeric);
select approve_payroll((select id from payroll_runs));
select pg_temp.fails('تغيير الحضور بعد الاعتماد',$$update attendance set status='present' where status='absent'$$,'معتمد');
select pg_temp.fails('تغيير الراتب بأثر رجعي',$$update employee_salaries set monthly_salary=9$$,'معتمد');
select pg_temp.fails('إعادة حساب كشف معتمد',$$select generate_payroll('2026-01-01')$$,'معتمد');
select pg_temp.fails('دفع راتب أكبر من المستحق',$$select pay_salary((select min(id) from payroll_items),(select id from cash_accounts where kind='bank'),'2026-01-31',5000)$$,'أكبر');
select pay_salary(id,(select id from cash_accounts where kind='bank'),'2026-01-31',net) from payroll_items;
select pg_temp.eq('رصيد المصرف مطابق',(select balance from v_cash where kind='bank'),(20000-200-100-500-13600)::numeric);
select pg_temp.eq('صافي الربح = 30000−13800−60−99.999−100',(select amount from report_profit_loss('2026-01-01','2026-01-31') where line='net_profit'),15940.001::numeric);
select pg_temp.eq('ربح العقد لا يشمل راتب المدير',(select amount from report_profit_loss('2026-01-01','2026-01-31',(select id from contracts)) where line='manager_salary'),0::numeric);
select cancel_expense((select id from expenses),'خطأ إدخال');
select pg_temp.eq('إلغاء المصروف يرجّع الربح',(select amount from report_profit_loss('2026-01-01','2026-01-31') where line='net_profit'),16040.001::numeric);
select pg_temp.fails('صرف أكبر من رصيد الخزينة',$$select cash_transfer((select id from cash_accounts where kind='cash'),(select id from cash_accounts where kind='bank'),'2026-01-31',1)$$,'كاف');
select pg_temp.fails('المدير لا يعدل إعدادات النظام',$$insert into roles values('z','z')$$,'permission');
-- شهر جزئي عند الإنهاء المبكر
select set_contract_status((select id from contracts),'terminated','2026-02-14');
select generate_invoice((select id from contracts),'2026-02-01','2026-02-14');
select pg_temp.eq('فاتورة نصف شهر بعد إنهاء العقد',(select subtotal from invoices where period_month='2026-02-01'),15000::numeric);
insert into tasks(title,due_date) values('مهمة','2026-01-01'); update tasks set status='done',completed_at=now();
select pg_temp.fails('إغلاق شكوى بدون حل',$$insert into complaints(client_id,received_on,subject,status,resolved_on) select id,'2026-01-01','x','resolved','2026-01-02' from clients$$,'check');

-- الأدوار
select pg_temp.eq('لوحة التحكم: ربح يناير',(select (dashboard('2026-01-20')->'pl'->>'net_profit')::numeric),16040.001::numeric);
select pg_temp.eq('لوحة التحكم: 12 شهراً',(select jsonb_array_length(dashboard('2026-01-20')->'trend')),12);
select pg_temp.eq('لوحة التحكم: المستحق على العميل',(select (dashboard('2026-01-20')->'receivables'->>'total')::numeric),10000::numeric);
select pg_temp.login('storekeeper');
select pg_temp.eq('لوحة أمين المخزن بلا أرقام مالية',(select dashboard('2026-01-20') ?| array['pl','cash','receivables','payroll_due','contracts']),false);
select pg_temp.eq('لوحة أمين المخزن فيها نواقص المخزون',(select dashboard('2026-01-20') ? 'low_stock'),true);
select pg_temp.eq('أمين المخزن لا يرى الرواتب',(select count(*) from employee_salaries)+(select count(*) from payroll_items),0::bigint);
select pg_temp.eq('أمين المخزن لا يرى قيمة العقود',(select count(*) from contracts),0::bigint);
select pg_temp.fails('أمين المخزن لا يرى الأرباح',$$select * from report_profit_loss('2026-01-01','2026-01-31')$$,'صلاحية');
select pg_temp.fails('أمين المخزن لا يعتمد الشراء',$$select approve_purchase(1)$$,'صلاحية');
select pg_temp.login('supervisor');
select pg_temp.eq('المشرف يرى أسماء الموظفين فقط دون الرواتب',(select (select count(*) from employees)=6 and (select count(*) from employee_salaries)=0),true);
select pg_temp.fails('المشرف لا يعتمد الإجازة',$$select decide_leave(1,true)$$,'صلاحية');
select pg_temp.login('accountant');
select pg_temp.fails('المحاسب لا يعتمد الرواتب',$$select approve_payroll(1)$$,'صلاحية');
select pg_temp.login('auditor');
select pg_temp.fails('المراجع لا يضيف',$$insert into clients(code,name) values('q','q')$$,'row-level');
select pg_temp.eq('المراجع يرى سجل التدقيق',(select count(*)>50 from audit_log),true);
select pg_temp.fails('لا أحد يعدل سجل التدقيق',$$delete from audit_log$$,'permission');
select pg_temp.login('admin');
select pg_temp.fails('صلاحيات مدير النظام ثابتة',$$update role_permissions set can_edit=false where role_code='admin'$$,'ثابتة');
select pg_temp.fails('تغيير بريد مستخدم من الجدول ممنوع',$$update profiles set email='x'$$,'permission');
update role_permissions set can_edit=false where role_code='supervisor' and module_code='tasks';
select pg_temp.eq('تعديل صلاحية دور',(select can_edit from role_permissions where role_code='supervisor' and module_code='tasks'),false);
select pg_temp.fails('لا يمكن إيقاف آخر مدير نظام',$$update profiles set is_active=false where role_code='admin'$$,'آخر مدير');
update company_settings set books_closed_until='2026-01-31';
select pg_temp.fails('الفترة المقفلة',$$select cash_opening((select id from cash_accounts where kind='cash'),'2026-01-15',5)$$,'مقفلة');
reset role;
select pg_temp.fails('حتى مالك القاعدة لا يمسح التدقيق',$$delete from audit_log$$,'لا يقبل');
select pg_temp.eq('كل الجداول عليها حماية الصفوف',(select count(*) from pg_tables where schemaname='public' and not rowsecurity),0::bigint);
select pg_temp.eq('الزائر بدون دخول لا يصل لأي جدول',(select count(*) from information_schema.role_table_grants where grantee='anon' and table_schema='public'),0::bigint);
select pg_temp.eq('الزائر لا ينفذ أي دالة',(select count(*) from pg_proc where pronamespace in('public'::regnamespace,'app'::regnamespace) and prosecdef and has_function_privilege('anon',oid,'execute')),0::bigint);
\pset format unaligned
select n,name,info from res where not ok;
select count(*) total,count(*) filter(where ok) passed from res;
rollback;
select (select count(*) from clients)+(select count(*) from employees)+(select count(*) from invoices)+(select count(*) from audit_log) leftover, (select count(*) from pg_tables where schemaname='public') tables;
