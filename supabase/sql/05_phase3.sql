-- المرحلة الثالثة: عمليات العقود والموظفين في خطوة واحدة (كلها تنجح أو كلها تُلغى).
-- تعمل بصلاحيات المستخدم نفسه، فتبقى حماية الصفوف سارية.
create function save_contract(p_id bigint,p_no text,p_client bigint,p_title text,p_start date,p_end date,p_value numeric,p_due int,p_notes text,p_staff jsonb) returns bigint
language plpgsql security invoker set search_path=public,pg_temp as $$
declare r bigint; begin
  if p_end<=p_start then raise exception 'تاريخ نهاية العقد يجب أن يكون بعد بدايته'; end if;
  if p_value is null or p_value<=0 then raise exception 'القيمة الشهرية يجب أن تكون أكبر من صفر'; end if;
  if p_id is null then
    insert into contracts(contract_no,client_id,title,start_date,end_date,monthly_value,payment_due_days,notes) values(btrim(p_no),p_client,btrim(p_title),p_start,p_end,p_value,p_due,p_notes) returning id into r;
  else
    update contracts set contract_no=btrim(p_no),client_id=p_client,title=btrim(p_title),start_date=p_start,end_date=p_end,monthly_value=p_value,payment_due_days=p_due,notes=p_notes where id=p_id returning id into r;
    if r is null then raise exception 'ليس لديك صلاحية لهذه العملية' using errcode='42501'; end if;
    delete from contract_staffing where contract_id=r;
  end if;
  insert into contract_staffing(contract_id,job_code,headcount,monthly_salary)
    select r,x->>'job_code',(x->>'headcount')::int,(x->>'monthly_salary')::numeric from jsonb_array_elements(coalesce(p_staff,'[]')) x;
  return r;
exception when unique_violation then raise exception 'رقم العقد مسجل من قبل، أو تكررت نفس الوظيفة في العمالة'; end $$;

create function add_employee(p_no text,p_name text,p_job text,p_phone text,p_hire date,p_salary numeric,p_contract bigint,p_site bigint,p_notes text) returns bigint
language plpgsql security invoker set search_path=public,pg_temp as $$
declare r bigint; begin
  if p_salary is null or p_salary<=0 then raise exception 'الراتب يجب أن يكون أكبر من صفر'; end if;
  insert into employees(employee_no,full_name,job_code,phone,hire_date,notes) values(btrim(p_no),btrim(p_name),p_job,nullif(btrim(p_phone),''),p_hire,p_notes) returning id into r;
  insert into employee_salaries values(r,p_hire,p_salary);
  if p_contract is not null then insert into employee_assignments(employee_id,contract_id,site_id,from_date) values(r,p_contract,p_site,p_hire); end if;
  return r;
exception when unique_violation then raise exception 'الرقم الوظيفي مسجل من قبل'; end $$;

-- نقل الموظف: يقفل التوزيع الحالي في اليوم السابق ويفتح الجديد
create function assign_employee(p_emp bigint,p_contract bigint,p_site bigint,p_from date) returns void
language plpgsql security invoker set search_path=public,pg_temp as $$
declare e employees; begin
  select * into e from employees where id=p_emp for update;
  if e.id is null then raise exception 'ليس لديك صلاحية لهذه العملية' using errcode='42501'; end if;
  if p_from<e.hire_date or p_from>coalesce(e.end_date,p_from) then raise exception 'التاريخ خارج مدة عمل الموظف'; end if;
  if exists(select 1 from employee_assignments where employee_id=p_emp and from_date>=p_from) then raise exception 'يوجد توزيع مسجل في هذا التاريخ أو بعده'; end if;
  update employee_assignments set to_date=p_from-1 where employee_id=p_emp and (to_date is null or to_date>=p_from);
  if p_contract is not null then insert into employee_assignments(employee_id,contract_id,site_id,from_date) values(p_emp,p_contract,p_site,p_from); end if; end $$;

create function end_service(p_emp bigint,p_date date) returns void
language plpgsql security invoker set search_path=public,pg_temp as $$
declare e employees; begin
  select * into e from employees where id=p_emp for update;
  if e.id is null then raise exception 'ليس لديك صلاحية لهذه العملية' using errcode='42501'; end if;
  if p_date<e.hire_date then raise exception 'تاريخ الإنهاء قبل تاريخ المباشرة'; end if;
  if exists(select 1 from employee_assignments where employee_id=p_emp and from_date>p_date) then raise exception 'يوجد توزيع يبدأ بعد هذا التاريخ'; end if;
  if exists(select 1 from payroll_items i join payroll_runs r on r.id=i.run_id where r.status='approved' and i.employee_id=p_emp and r.month+interval '1 month'>p_date+1) then raise exception 'كشف رواتب هذا الشهر معتمد'; end if;
  update employee_assignments set to_date=p_date where employee_id=p_emp and (to_date is null or to_date>p_date);
  update employees set end_date=p_date where id=p_emp; end $$;
-- حذف موظف أُدخل بالخطأ: يُرفض تلقائياً إذا كان له حضور أو رواتب أو سلف
create function delete_employee(p_emp bigint) returns void
language plpgsql security invoker set search_path=public,pg_temp as $$
begin
  delete from employee_assignments where employee_id=p_emp; delete from employee_salaries where employee_id=p_emp;
  delete from employees where id=p_emp;
  if not found then raise exception 'ليس لديك صلاحية لهذه العملية' using errcode='42501'; end if;
exception when foreign_key_violation then raise exception 'للموظف سجلات مرتبطة (حضور أو رواتب)، استعمل إنهاء الخدمة'; end $$;
revoke execute on function save_contract(bigint,text,bigint,text,date,date,numeric,int,text,jsonb),add_employee(text,text,text,text,date,numeric,bigint,bigint,text),assign_employee(bigint,bigint,bigint,date),end_service(bigint,date),delete_employee(bigint) from public,anon;
grant execute on function save_contract(bigint,text,bigint,text,date,date,numeric,int,text,jsonb),add_employee(text,text,text,text,date,numeric,bigint,bigint,text),assign_employee(bigint,bigint,bigint,date),end_service(bigint,date),delete_employee(bigint) to authenticated;
