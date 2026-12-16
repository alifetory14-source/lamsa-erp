-- المرحلتان الرابعة والخامسة: دورة الرواتب والفواتير والمصروفات والمواد
-- الكمية الشهرية المقررة لكل عقد من كل مادة، لمقارنتها بالاستهلاك الفعلي
create table contract_allowances(
  contract_id bigint references contracts on delete cascade, item_id bigint references items on delete cascade,
  monthly_qty numeric(14,3) not null check(monthly_qty>0), primary key(contract_id,item_id)
);
alter table contract_allowances enable row level security;
revoke all on contract_allowances from anon,authenticated;
grant select,insert,update,delete on contract_allowances to authenticated;
create policy p_view on contract_allowances for select to authenticated using((select app.can('inventory')));
create policy p_ins on contract_allowances for insert to authenticated with check((select app.can('inventory','edit')));
create policy p_upd on contract_allowances for update to authenticated using((select app.can('inventory','edit'))) with check((select app.can('inventory','edit')));
create policy p_del on contract_allowances for delete to authenticated using((select app.can('inventory','edit')));
create trigger audit after insert or update or delete on contract_allowances for each row execute function app.audit();

create view v_consumption with(security_invoker=on) as
  select date_trunc('month',move_date)::date as month,contract_id,item_id,-sum(qty) qty,-sum(value) value from stock_movements where kind in('issue','return') group by 1,2,3;
create view v_item_usage with(security_invoker=on) as
  select item_id,-sum(qty) used_30 from stock_movements where kind in('issue','return') and move_date>current_date-30 group by 1;
revoke all on v_consumption,v_item_usage from anon,authenticated; grant select on v_consumption,v_item_usage to authenticated;

-- أسماء كل العقود المفعّلة والمنتهية لعرضها في الشاشات، بدون قيمتها
create function contract_list() returns table(id bigint,contract_no text,title text,client_id bigint,client text,status text,start_date date,last_date date) language sql stable security definer set search_path=public,pg_temp as $$
 select c.id,c.contract_no,c.title,c.client_id,k.name,c.status,c.start_date,coalesce(c.terminated_on,c.end_date) from contracts c join clients k on k.id=c.client_id
 where c.status in('active','terminated') and (app.can('contracts') or app.can('inventory') or app.can('employees') or app.can('tasks') or app.can('finance') or app.can('invoices') or app.can('payroll')) order by c.status,c.contract_no $$;

------------------------------------------------------------ تصحيح الأخطاء بحركة عكسية
create function void_salary_payment(pid bigint,d date,why text) returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare p payroll_payments; begin perform app.need('payroll','approve');
  select * into p from payroll_payments where id=pid for update;
  if p.id is null or p.voided_at is not null then raise exception 'الدفعة غير موجودة أو ملغاة'; end if;
  if coalesce(btrim(why),'')='' then raise exception 'سبب الإلغاء مطلوب'; end if;
  update payroll_payments set voided_at=now() where id=pid;
  perform app.cash(p.account_id,d,p.amount,'payroll_payment',pid,true,why); end $$;
create function void_supplier_payment(pid bigint,d date,why text) returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare p supplier_payments; begin perform app.need('finance','approve');
  select * into p from supplier_payments where id=pid for update;
  if p.id is null or p.voided_at is not null then raise exception 'الدفعة غير موجودة أو ملغاة'; end if;
  if coalesce(btrim(why),'')='' then raise exception 'سبب الإلغاء مطلوب'; end if;
  update supplier_payments set voided_at=now() where id=pid;
  perform app.cash(p.account_id,d,p.amount,'supplier_payment',pid,true,why); end $$;
create function cancel_purchase(pid bigint) returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare p purchases; begin perform app.need('purchases','approve');
  select * into p from purchases where id=pid for update;
  if p.id is null or p.status<>'approved' then raise exception 'أمر الشراء غير معتمد'; end if;
  if exists(select 1 from purchase_lines where purchase_id=pid and received_qty>0) then raise exception 'استُلمت مواد من هذا الأمر ولا يمكن إلغاؤه'; end if;
  update purchases set status='cancelled' where id=pid; end $$;
create function reopen_payroll(rid bigint) returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare r payroll_runs; begin perform app.need('payroll','approve');
  select * into r from payroll_runs where id=rid for update;
  if r.id is null or r.status<>'approved' then raise exception 'الكشف غير معتمد'; end if;
  perform app.open_date(r.month);
  if exists(select 1 from payroll_payments p join payroll_items i on i.id=p.payroll_item_id where i.run_id=rid and p.voided_at is null) then raise exception 'دُفعت رواتب من هذا الكشف، ألغِ الدفعات أولاً'; end if;
  if exists(select 1 from payroll_runs where month>r.month and status='approved') then raise exception 'يوجد كشف معتمد لشهر لاحق'; end if;
  -- الدفعات الملغاة تبقى في دفتر النقدية وسجل التدقيق، وتُزال من الكشف ليُعاد حسابه
  delete from payroll_payments p using payroll_items i where i.id=p.payroll_item_id and i.run_id=rid;
  update payroll_runs set status='draft',approved_by=null,approved_at=null where id=rid; end $$;
create function cancel_advance(aid bigint,d date,why text) returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare a employee_advances; begin perform app.need('payroll','approve');
  select * into a from employee_advances where id=aid for update;
  if a.id is null or a.status<>'approved' then raise exception 'السلفة غير معتمدة'; end if;
  if coalesce(btrim(why),'')='' then raise exception 'سبب الإلغاء مطلوب'; end if;
  if exists(select 1 from advance_deductions x join payroll_items i on i.id=x.payroll_item_id join payroll_runs r on r.id=i.run_id where x.advance_id=aid and r.status='approved') then raise exception 'خُصمت أقساط من هذه السلفة ولا يمكن إلغاؤها'; end if;
  delete from payroll_runs r where status='draft' and exists(select 1 from advance_deductions x join payroll_items i on i.id=x.payroll_item_id where x.advance_id=aid and i.run_id=r.id);
  update employee_advances set status='cancelled' where id=aid;
  perform app.cash(a.account_id,d,a.amount,'advance',aid,true,why); end $$;
create function cancel_leave(lid bigint) returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare l leave_requests; begin perform app.need('attendance','approve');
  select * into l from leave_requests where id=lid for update;
  if l.id is null or l.status<>'approved' then raise exception 'الإجازة غير معتمدة'; end if;
  delete from attendance where employee_id=l.employee_id and status='leave' and work_date between l.from_date and l.to_date;
  update leave_requests set status='cancelled',decided_by=auth.uid(),decided_at=now() where id=lid; end $$;

------------------------------------------------------------ عمليات مجمعة (بصلاحيات المستخدم، وكلها تنجح أو تُلغى معاً)
create function pay_all_salaries(p_run bigint,p_acc bigint,p_date date) returns int language plpgsql security invoker set search_path=public,pg_temp as $$
declare x record; n int:=0; begin
  for x in select i.id,i.net-coalesce((select sum(amount) from payroll_payments p where p.payroll_item_id=i.id and voided_at is null),0) rest from payroll_items i where i.run_id=p_run order by i.id loop
    if x.rest>0 then perform pay_salary(x.id,p_acc,p_date,x.rest); n:=n+1; end if; end loop;
  if n=0 then raise exception 'كل رواتب هذا الكشف مدفوعة'; end if; return n; end $$;
create function save_purchase(p_id bigint,p_supplier bigint,p_wh bigint,p_date date,p_inv text,p_notes text,p_lines jsonb) returns bigint language plpgsql security invoker set search_path=public,pg_temp as $$
declare r bigint; begin
  if coalesce(jsonb_array_length(p_lines),0)=0 then raise exception 'أضف مادة واحدة على الأقل'; end if;
  if p_id is null then insert into purchases(supplier_id,warehouse_id,order_date,supplier_invoice_no,notes) values(p_supplier,p_wh,p_date,nullif(btrim(p_inv),''),p_notes) returning id into r;
  else update purchases set supplier_id=p_supplier,warehouse_id=p_wh,order_date=p_date,supplier_invoice_no=nullif(btrim(p_inv),''),notes=p_notes where id=p_id returning id into r;
    if r is null then raise exception 'ليس لديك صلاحية لهذه العملية' using errcode='42501'; end if;
    delete from purchase_lines where purchase_id=r; end if;
  insert into purchase_lines(purchase_id,item_id,qty,unit_price) select r,(x->>'item_id')::bigint,(x->>'qty')::numeric,(x->>'unit_price')::numeric from jsonb_array_elements(p_lines) x;
  return r;
exception when unique_violation then raise exception 'فاتورة هذا المورد مسجلة من قبل، أو تكررت نفس المادة'; end $$;
create function receive_purchase(p_id bigint,p_date date) returns void language plpgsql security invoker set search_path=public,pg_temp as $$
declare l record; n int:=0; begin
  if (select status from purchases where id=p_id)='draft' then perform approve_purchase(p_id); end if;
  for l in select id,qty-received_qty rest from purchase_lines where purchase_id=p_id and received_qty<qty order by item_id loop perform receive_purchase_line(l.id,p_date,l.rest); n:=n+1; end loop;
  if n=0 then raise exception 'كل مواد هذا الأمر مستلمة'; end if; end $$;
create function issue_many(p_wh bigint,p_date date,p_contract bigint,p_site bigint,p_notes text,p_lines jsonb) returns numeric language plpgsql security invoker set search_path=public,pg_temp as $$
declare x record; v numeric:=0; begin
  if coalesce(jsonb_array_length(p_lines),0)=0 then raise exception 'أضف مادة واحدة على الأقل'; end if;
  for x in select (e->>'item_id')::bigint i,sum((e->>'qty')::numeric) q from jsonb_array_elements(p_lines) e group by 1 order by 1 loop v:=v+issue_stock(p_wh,x.i,p_date,x.q,p_contract,p_site,p_notes); end loop;
  return v; end $$;
do $$ declare f regprocedure; begin
 for f in select oid::regprocedure from pg_proc where pronamespace='public'::regnamespace and proname in('contract_list','void_salary_payment','void_supplier_payment','cancel_purchase','reopen_payroll','cancel_advance','cancel_leave','pay_all_salaries','save_purchase','receive_purchase','issue_many') loop
  execute format('revoke execute on function %s from public,anon',f); execute format('grant execute on function %s to authenticated',f); end loop; end $$;
