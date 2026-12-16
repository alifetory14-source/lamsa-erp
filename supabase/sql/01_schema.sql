-- شركة اللمسة المضيئة الأولى — مخطط قاعدة البيانات (المرحلة الأولى)
-- المبالغ بالدينار الليبي numeric(14,3) (ثلاث خانات: الدرهم)، والكميات numeric(14,3).
create extension if not exists btree_gist with schema extensions;
set local search_path=public,extensions;
create schema app;
grant usage on schema app to authenticated;

------------------------------------------------------------ الإعدادات والمستخدمون
create table company_settings(
  id boolean primary key default true check(id),
  name text not null check(btrim(name)<>''),
  currency text not null default 'LYD',
  phone text, address text, commercial_register text,
  payroll_days_basis int not null default 30 check(payroll_days_basis between 26 and 31),
  contract_alert_days int not null default 60 check(contract_alert_days between 1 and 365),
  books_closed_until date
);
create table roles(code text primary key, name_ar text not null);
create table modules(code text primary key, name_ar text not null);
create table role_permissions(
  role_code text references roles on delete cascade,
  module_code text references modules on delete cascade,
  can_view boolean not null default false, can_edit boolean not null default false, can_approve boolean not null default false,
  primary key(role_code,module_code),
  check(can_view or not(can_edit or can_approve))
);
create table profiles(
  id uuid primary key references auth.users on delete restrict,
  full_name text not null check(btrim(full_name)<>''), email text, role_code text references roles,
  is_active boolean not null default false, created_at timestamptz not null default now()
);

------------------------------------------------------------ العملاء والعقود
create table clients(
  id bigint generated always as identity primary key, code text not null unique,
  name text not null unique check(btrim(name)<>''), contact_person text, phone text, email text, address text,
  is_active boolean not null default true, notes text, created_at timestamptz not null default now()
);
create table client_sites(
  id bigint generated always as identity primary key, client_id bigint not null references clients,
  name text not null, address text, unique(client_id,name), unique(id,client_id)
);
create table contracts(
  id bigint generated always as identity primary key, contract_no text not null unique,
  client_id bigint not null references clients, title text not null,
  start_date date not null, end_date date not null, monthly_value numeric(14,3) not null check(monthly_value>0),
  payment_due_days int not null default 30 check(payment_due_days>=0),
  status text not null default 'draft' check(status in('draft','active','terminated','cancelled')),
  terminated_on date, notes text, created_at timestamptz not null default now(),
  check(end_date>start_date), check(terminated_on is null or terminated_on between start_date and end_date),
  check((status='terminated')=(terminated_on is not null)), unique(id,client_id)
);

------------------------------------------------------------ الموظفون
create table job_titles(
  code text primary key, name_ar text not null unique,
  cost_group text not null check(cost_group in('cleaning_staff','hospitality_staff','manager','admin_staff'))
);
create table contract_staffing(
  contract_id bigint references contracts on delete cascade, job_code text references job_titles,
  headcount int not null check(headcount>0), monthly_salary numeric(14,3) not null check(monthly_salary>0),
  primary key(contract_id,job_code)
);
create table employees(
  id bigint generated always as identity primary key, employee_no text not null unique,
  full_name text not null check(btrim(full_name)<>''), job_code text not null references job_titles,
  phone text check(phone ~ '^\+?[0-9 ]{7,16}$'), hire_date date not null, end_date date,
  user_id uuid unique references profiles, notes text, created_at timestamptz not null default now(),
  check(end_date>=hire_date)
);
create table employee_salaries( -- كل تغيير راتب سطر جديد، والقديم يبقى
  employee_id bigint references employees, effective_from date, monthly_salary numeric(14,3) not null check(monthly_salary>0),
  primary key(employee_id,effective_from)
);
create table employee_assignments(
  id bigint generated always as identity primary key, employee_id bigint not null references employees,
  contract_id bigint not null references contracts, site_id bigint references client_sites,
  from_date date not null, to_date date, check(to_date>=from_date),
  exclude using gist(employee_id with =, daterange(from_date,to_date,'[]') with &&)
);
create table employee_documents(
  id bigint generated always as identity primary key, employee_id bigint not null references employees,
  title text not null, storage_path text not null unique, expires_on date, created_at timestamptz not null default now()
);

------------------------------------------------------------ الحضور والإجازات
create table attendance(
  employee_id bigint references employees, work_date date, 
  status text not null check(status in('present','absent','leave','holiday')),
  check_in time, check_out time, late_minutes int not null default 0 check(late_minutes>=0), notes text,
  primary key(employee_id,work_date), check(status='present' or (check_in is null and check_out is null))
);
create table leave_types(code text primary key, name_ar text not null, is_paid boolean not null, annual_days int check(annual_days>0));
create table leave_requests(
  id bigint generated always as identity primary key, employee_id bigint not null references employees,
  leave_code text not null references leave_types, from_date date not null, to_date date not null, reason text,
  status text not null default 'draft' check(status in('draft','approved','rejected','cancelled')),
  decided_by uuid references profiles, decided_at timestamptz, check(to_date>=from_date),
  exclude using gist(employee_id with =, daterange(from_date,to_date,'[]') with &&) where(status in('draft','approved'))
);

------------------------------------------------------------ الخزينة والمصرف
create table cash_accounts(
  id bigint generated always as identity primary key, name text not null unique,
  kind text not null check(kind in('cash','bank')), is_active boolean not null default true
);
create table cash_movements( -- دفتر لا يُعدَّل ولا يُحذف؛ التصحيح بحركة عكسية
  id bigint generated always as identity primary key, account_id bigint not null references cash_accounts,
  move_date date not null, amount numeric(14,3) not null check(amount<>0),
  source_type text not null check(source_type in('opening','client_payment','expense','payroll_payment','supplier_payment','advance','other_income','transfer')),
  source_id bigint, is_reversal boolean not null default false, notes text,
  created_by uuid default auth.uid(), created_at timestamptz not null default now()
);
create index on cash_movements(account_id,move_date);
create index on cash_movements(source_type,source_id);

------------------------------------------------------------ الرواتب
create table employee_advances(
  id bigint generated always as identity primary key, employee_id bigint not null references employees,
  account_id bigint not null references cash_accounts, advance_date date not null,
  amount numeric(14,3) not null check(amount>0), monthly_installment numeric(14,3) not null check(monthly_installment>0),
  status text not null default 'draft' check(status in('draft','approved','cancelled')), notes text, check(monthly_installment<=amount)
);
create table payroll_adjustments(
  id bigint generated always as identity primary key, employee_id bigint not null references employees,
  month date not null check(extract(day from month)=1), kind text not null check(kind in('addition','deduction')),
  amount numeric(14,3) not null check(amount>0), reason text not null check(btrim(reason)<>'')
);
create table payroll_runs(
  id bigint generated always as identity primary key, month date not null unique check(extract(day from month)=1),
  status text not null default 'draft' check(status in('draft','approved')),
  approved_by uuid references profiles, approved_at timestamptz
);
create table payroll_items(
  id bigint generated always as identity primary key, run_id bigint not null references payroll_runs on delete cascade,
  employee_id bigint not null references employees, cost_group text not null, contract_id bigint references contracts,
  base_salary numeric(14,3) not null check(base_salary>0), earned_salary numeric(14,3) not null check(earned_salary>=0),
  absence_days int not null default 0 check(absence_days>=0), absence_deduction numeric(14,3) not null default 0 check(absence_deduction>=0),
  additions numeric(14,3) not null default 0 check(additions>=0), deductions numeric(14,3) not null default 0 check(deductions>=0),
  advance_deduction numeric(14,3) not null default 0 check(advance_deduction>=0),
  cost numeric(14,3) generated always as(earned_salary-absence_deduction+additions-deductions) stored,
  net numeric(14,3) generated always as(earned_salary-absence_deduction+additions-deductions-advance_deduction) stored,
  unique(run_id,employee_id), check(earned_salary-absence_deduction+additions-deductions-advance_deduction>=0)
);
create table advance_deductions(
  payroll_item_id bigint references payroll_items on delete cascade, advance_id bigint references employee_advances,
  amount numeric(14,3) not null check(amount>0), primary key(payroll_item_id,advance_id)
);
create table payroll_payments(
  id bigint generated always as identity primary key, payroll_item_id bigint not null references payroll_items,
  account_id bigint not null references cash_accounts, pay_date date not null, amount numeric(14,3) not null check(amount>0),
  voided_at timestamptz
);

------------------------------------------------------------ الفواتير والتحصيل
create table invoices(
  id bigint generated always as identity primary key, invoice_no text unique, client_id bigint not null references clients,
  contract_id bigint, period_month date not null check(extract(day from period_month)=1),
  issue_date date not null, due_date date not null, subtotal numeric(14,3) not null check(subtotal>0),
  deduction numeric(14,3) not null default 0 check(deduction>=0), deduction_reason text,
  total numeric(14,3) generated always as(subtotal-deduction) stored, description text not null,
  status text not null default 'draft' check(status in('draft','approved','cancelled')), cancel_reason text,
  check(deduction<subtotal), check(deduction=0 or coalesce(btrim(deduction_reason),'')<>''), check(due_date>=issue_date),
  check(status<>'approved' or invoice_no is not null),
  foreign key(contract_id,client_id) references contracts(id,client_id)
);
create unique index invoices_one_per_month on invoices(contract_id,period_month) where status<>'cancelled';
create table client_payments(
  id bigint generated always as identity primary key, invoice_id bigint not null references invoices,
  account_id bigint not null references cash_accounts, pay_date date not null, amount numeric(14,3) not null check(amount>0),
  method text not null check(method in('cash','cheque','transfer')), reference text, voided_at timestamptz, void_reason text
);
create table other_income(
  id bigint generated always as identity primary key, account_id bigint not null references cash_accounts,
  income_date date not null, amount numeric(14,3) not null check(amount>0), description text not null,
  status text not null default 'draft' check(status in('draft','approved','cancelled'))
);

------------------------------------------------------------ المصروفات والميزانية
create table expense_categories(
  code text primary key, name_ar text not null unique, 
  pl_group text not null check(pl_group in('cleaning_materials','hospitality','admin','other'))
);
create table expenses(
  id bigint generated always as identity primary key, category_code text not null references expense_categories,
  contract_id bigint references contracts, account_id bigint not null references cash_accounts,
  expense_date date not null, amount numeric(14,3) not null check(amount>0),
  description text not null check(btrim(description)<>''), receipt_no text, attachment_path text,
  status text not null default 'draft' check(status in('draft','approved','cancelled')), cancel_reason text
);
create table budget_lines( -- تقديري فقط: لا يدخل في حساب الربح الفعلي أبداً
  id bigint generated always as identity primary key, month date not null check(extract(day from month)=1),
  contract_id bigint references contracts,
  pl_line text not null check(pl_line in('revenue','staff_salaries','manager_salary','cleaning_materials','hospitality','admin','other')),
  amount numeric(14,3) not null check(amount>=0), is_reserve boolean not null default false, notes text,
  check(not(is_reserve and pl_line='revenue')), unique nulls not distinct(month,contract_id,pl_line,is_reserve)
);

------------------------------------------------------------ المخزون والمشتريات
create table suppliers(
  id bigint generated always as identity primary key, code text not null unique, name text not null unique,
  phone text, address text, is_active boolean not null default true, notes text
);
create table item_categories(code text primary key, name_ar text not null unique, pl_group text not null check(pl_group in('cleaning_materials','hospitality','admin','other')));
create table items(
  id bigint generated always as identity primary key, code text not null unique, name text not null unique,
  category_code text not null references item_categories, unit text not null, reorder_level numeric(14,3) not null default 0 check(reorder_level>=0),
  default_supplier_id bigint references suppliers, is_active boolean not null default true
);
create table warehouses(id bigint generated always as identity primary key, name text not null unique, is_active boolean not null default true);
create table stock_balances(
  warehouse_id bigint references warehouses, item_id bigint references items,
  qty numeric(14,3) not null default 0 check(qty>=0), value numeric(14,3) not null default 0 check(value>=0),
  primary key(warehouse_id,item_id), check(qty>0 or value=0)
);
create table stock_movements( -- دفتر لا يُعدَّل ولا يُحذف
  id bigint generated always as identity primary key, warehouse_id bigint not null references warehouses, item_id bigint not null references items,
  move_date date not null, kind text not null check(kind in('opening','receipt','issue','return','count_adjust')),
  qty numeric(14,3) not null check(qty<>0), value numeric(14,3) not null,
  balance_after numeric(14,3) not null check(balance_after>=0),
  contract_id bigint references contracts, site_id bigint references client_sites,
  source_id bigint, notes text, created_by uuid default auth.uid(), created_at timestamptz not null default now(),
  check(sign(qty)=sign(value) or value=0)
);
create index on stock_movements(item_id,move_date);
create unique index one_opening on stock_movements(warehouse_id,item_id) where kind='opening';
create table purchases(
  id bigint generated always as identity primary key, purchase_no text unique, supplier_id bigint not null references suppliers,
  warehouse_id bigint not null references warehouses, order_date date not null, supplier_invoice_no text,
  status text not null default 'draft' check(status in('draft','approved','cancelled')), notes text,
  unique(supplier_id,supplier_invoice_no)
);
create table purchase_lines(
  id bigint generated always as identity primary key, purchase_id bigint not null references purchases on delete cascade,
  item_id bigint not null references items, qty numeric(14,3) not null check(qty>0), unit_price numeric(14,3) not null check(unit_price>=0),
  received_qty numeric(14,3) not null default 0, received_value numeric(14,3) not null default 0,
  unique(purchase_id,item_id), check(received_qty between 0 and qty)
);
create table supplier_payments(
  id bigint generated always as identity primary key, purchase_id bigint not null references purchases,
  account_id bigint not null references cash_accounts, pay_date date not null, amount numeric(14,3) not null check(amount>0), voided_at timestamptz
);

------------------------------------------------------------ المهام والشكاوى
create table tasks(
  id bigint generated always as identity primary key, title text not null check(btrim(title)<>''), details text,
  contract_id bigint references contracts, site_id bigint references client_sites, employee_id bigint references employees,
  due_date date not null, priority text not null default 'normal' check(priority in('low','normal','high')),
  status text not null default 'open' check(status in('open','in_progress','done','cancelled')), completed_at timestamptz,
  check((status='done')=(completed_at is not null))
);
create table complaints(
  id bigint generated always as identity primary key, client_id bigint not null references clients, site_id bigint references client_sites,
  employee_id bigint references employees, received_on date not null, subject text not null, details text,
  severity text not null default 'normal' check(severity in('low','normal','high')),
  status text not null default 'open' check(status in('open','in_progress','resolved')), resolution text, resolved_on date,
  check((status='resolved')=(resolved_on is not null)), check(status<>'resolved' or coalesce(btrim(resolution),'')<>'')
);

------------------------------------------------------------ التدقيق والترقيم
create table audit_log(
  id bigint generated always as identity primary key, at timestamptz not null default now(), user_id uuid,
  table_name text not null, row_key text, action text not null, old_data jsonb, new_data jsonb
);
create index on audit_log(table_name,row_key); create index on audit_log(at);
create table app.sequences(name text, year int, last_no int not null, primary key(name,year));
