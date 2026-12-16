import { useMemo, useState } from 'react'
import { Pencil, Trash2, UserPlus } from 'lucide-react'
import { sb, must, errorText, t, dateTime, latin, manageUser, userName, type Perm, type Profile, type Role } from '../lib'
import { useAuth } from '../auth'
import { DataTable, Dialog, Failed, Field, Form, Loading, Password, useLoad, useToast, type Column } from '../ui'
import { ChangePassword } from './Access'

const roles = async () => must(await sb.from('roles').select('*').order('name_ar')) as Role[]
const RoleSelect = ({ id, list, value, onChange }: { id: string; list: Role[]; value: string; onChange: (v: string) => void }) => <select id={id} value={value} onChange={e => onChange(e.target.value)} required><option value="">{t('اختر الدور')}</option>{list.map(r => <option key={r.code} value={r.code}>{r.name_ar}</option>)}</select>

export function Users() {
  const { user, can } = useAuth(); const edit = can('settings', 'can_edit'); const toast = useToast()
  const { data, error, reload } = useLoad(async () => ({ list: must(await sb.from('profiles').select('*').order('created_at')) as Profile[], roles: await roles() }), [])
  const [open, setOpen] = useState<{ kind: 'new' } | { kind: 'edit' | 'delete'; p: Profile } | null>(null)
  if (error) return <Failed text={error} retry={reload} />
  if (!data) return <Loading />
  const roleName = (c: string | null) => data.roles.find(r => r.code === c)?.name_ar ?? t('بدون دور')
  const done = (m: string) => { setOpen(null); toast(m); reload() }
  const cols: Column<Profile>[] = [
    { key: 'name', title: t('الاسم'), value: p => p.full_name, cell: p => <strong>{p.full_name}</strong> },
    { key: 'email', title: t('اسم المستخدم'), value: p => userName(p.email), cell: p => <span dir="ltr">{userName(p.email)}</span> },
    { key: 'role', title: t('الدور'), value: p => roleName(p.role_code) },
    { key: 'state', title: t('الحالة'), value: p => p.is_active ? t('مفعّل') : t('موقوف'), cell: p => <span className={p.is_active ? 'tag ok' : 'tag off'}>{p.is_active ? t('مفعّل') : t('موقوف')}</span> },
    { key: 'at', title: t('تاريخ الإضافة'), value: p => p.created_at, cell: p => dateTime(p.created_at) },
    ...(edit ? [{ key: 'act', title: t('إجراءات'), sort: false, value: () => '', cell: (p: Profile) => <div className="row-btns"><button className="btn small" onClick={() => setOpen({ kind: 'edit', p })}><Pencil size={16} />{t('تعديل')}</button>{p.id !== user!.id && <button className="btn small danger" onClick={() => setOpen({ kind: 'delete', p })}><Trash2 size={16} />{t('حذف')}</button>}</div> }] : []),
  ]
  return <><div className="page-head"><h1>{t('المستخدمون')}</h1></div>
    <DataTable rows={data.list} columns={cols} rowKey={p => p.id} placeholder={t('ابحث باسم الموظف أو المستخدم')} empty={t('لا يوجد مستخدمون')}
      filters={[{ label: t('كل الأدوار'), options: data.roles.map(r => [r.code, r.name_ar]), test: (p, v) => p.role_code === v }, { label: t('كل الحالات'), options: [['1', t('مفعّل')], ['0', t('موقوف')]], test: (p, v) => p.is_active === (v === '1') }]}
      action={edit && <button className="btn primary" onClick={() => setOpen({ kind: 'new' })}><UserPlus size={18} />{t('إضافة مستخدم')}</button>} />
    {open?.kind === 'new' && <NewUser roles={data.roles} onClose={() => setOpen(null)} onDone={() => done(t('أُضيف المستخدم'))} />}
    {open?.kind === 'edit' && <EditUser p={open.p} self={open.p.id === user!.id} roles={data.roles} onClose={() => setOpen(null)} onDone={done} />}
    {open?.kind === 'delete' && <DeleteUser p={open.p} onClose={() => setOpen(null)} onDone={() => done(t('حُذف المستخدم'))} />}</>
}
function NewUser({ roles, onClose, onDone }: { roles: Role[]; onClose: () => void; onDone: () => void }) {
  const [v, set] = useState({ full_name: '', username: '', role_code: '', password: '' })
  return <Dialog title={t('إضافة مستخدم')} onClose={onClose}><Form submit={t('إضافة مستخدم')} onSave={async () => { await manageUser({ action: 'create', ...v, username: latin(v.username).toLowerCase() }); onDone() }}>
    <Field label={t('الاسم الكامل')}>{id => <input id={id} value={v.full_name} onChange={e => set({ ...v, full_name: e.target.value })} required />}</Field>
    <Field label={t('اسم المستخدم')} hint={t('يدخل به الموظف. حروف إنجليزية أو أرقام بدون مسافات، مثل salem أو salem2')}>{id => <input id={id} dir="ltr" autoCapitalize="none" autoCorrect="off" spellCheck={false} autoComplete="off" value={v.username} onChange={e => set({ ...v, username: e.target.value })} required />}</Field>
    <Field label={t('الدور')}>{id => <RoleSelect id={id} list={roles} value={v.role_code} onChange={x => set({ ...v, role_code: x })} />}</Field>
    <Field label={t('كلمة مرور مؤقتة')} hint={t('10 خانات على الأقل. النظام يطلب من الموظف تغييرها في أول دخول')}>{id => <Password id={id} value={v.password} onChange={x => set({ ...v, password: x })} auto="new-password" />}</Field></Form></Dialog>
}
function EditUser({ p, roles, self, onClose, onDone }: { p: Profile; roles: Role[]; self: boolean; onClose: () => void; onDone: (m: string) => void }) {
  const { reload } = useAuth(); const [v, set] = useState({ full_name: p.full_name, role_code: p.role_code ?? '', is_active: p.is_active }); const [name, setName] = useState(userName(p.email)); const [password, setPassword] = useState('')
  return <Dialog title={t('تعديل مستخدم')} onClose={onClose}><Form submit={t('حفظ التعديل')} onSave={async () => {
    const r = must(await sb.from('profiles').update({ ...v, full_name: v.full_name.trim() }).eq('id', p.id).select('id')); if (!r.length) throw { code: '42501' }
    const login = latin(name).toLowerCase(); if (login !== userName(p.email)) await manageUser({ action: 'rename', id: p.id, username: login })
    if (password) await manageUser({ action: 'reset_password', id: p.id, password })
    if (self) await reload(); onDone(t('حُفظ التعديل')) }}>
    <Field label={t('الاسم الكامل')}>{id => <input id={id} value={v.full_name} onChange={e => set({ ...v, full_name: e.target.value })} required />}</Field>
    <Field label={t('اسم المستخدم')} hint={t('يدخل به. حروف إنجليزية أو أرقام بدون مسافات')}>{id => <input id={id} dir="ltr" autoCapitalize="none" autoCorrect="off" spellCheck={false} autoComplete="off" value={name} onChange={e => setName(e.target.value)} required />}</Field>
    {self ? <p className="quiet">{t('كلمة مرورك تغيّرها من صفحة «حسابي».')}</p> : <Field label={t('كلمة مرور جديدة')} hint={t('اتركها فارغة إذا لا تريد تغييرها. 10 خانات على الأقل، ويُطلب منه تغييرها عند الدخول')}>{id => <Password id={id} value={password} onChange={setPassword} auto="new-password" optional />}</Field>}
    <Field label={t('الدور')}>{id => <RoleSelect id={id} list={roles} value={v.role_code} onChange={x => set({ ...v, role_code: x })} />}</Field>
    <label className="check"><input type="checkbox" checked={v.is_active} onChange={e => set({ ...v, is_active: e.target.checked })} />{t('الحساب مفعّل')}</label><p className="quiet">{t('الحساب الموقوف لا يرى أي بيانات، ويبقى سجله محفوظاً.')}</p></Form></Dialog>
}
function DeleteUser({ p, onClose, onDone }: { p: Profile; onClose: () => void; onDone: () => void }) {
  const [busy, setBusy] = useState(false); const [err, setErr] = useState('')
  const run = async () => { setBusy(true); setErr(''); try { await manageUser({ action: 'delete', id: p.id }); onDone() } catch (e) { setErr(errorText(e)); setBusy(false) } }
  return <Dialog title={t('حذف مستخدم')} onClose={onClose}><p>{t('يُحذف حساب')} <strong>{p.full_name}</strong> (<span dir="ltr">{userName(p.email)}</span>) {t('ولا يمكنه الدخول بعدها. عملياته السابقة تبقى في سجل التدقيق.')}</p>{err && <p className="form-error" role="alert">{err}</p>}
    <div className="actions"><button type="button" className="btn danger solid" disabled={busy} onClick={run}>{t('حذف المستخدم')}</button><button type="button" className="btn" disabled={busy} onClick={onClose}>{t('تراجع')}</button></div></Dialog>
}

export function Permissions() {
  const edit = useAuth().can('settings', 'can_edit'); const toast = useToast(); const [role, setRole] = useState('manager'); const [draft, setDraft] = useState<Record<string, Perm>>({})
  const { data, error, reload } = useLoad(async () => ({ roles: await roles(), modules: must(await sb.from('modules').select('*').order('name_ar')) as Role[], perms: must(await sb.from('role_permissions').select('*')) as Perm[] }), [])
  if (error) return <Failed text={error} retry={reload} />
  if (!data) return <Loading />
  const of = (m: string): Perm => draft[m] ?? data.perms.find(p => p.role_code === role && p.module_code === m) ?? { role_code: role, module_code: m, can_view: false, can_edit: false, can_approve: false }
  const fixed = role === 'admin' || !edit
  const toggle = (m: string, k: 'can_view' | 'can_edit' | 'can_approve') => { const p = { ...of(m), [k]: !of(m)[k] }; if (k === 'can_view' && !p.can_view) p.can_edit = p.can_approve = false; if (p.can_edit || p.can_approve) p.can_view = true; setDraft({ ...draft, [m]: p }) }
  const levels = [['can_view', t('اطلاع')], ['can_edit', t('إدخال وتعديل')], ['can_approve', t('اعتماد')]] as const
  return <><div className="page-head"><h1>{t('الأدوار والصلاحيات')}</h1><label className="month">{t('الدور')}<select value={role} onChange={e => { setRole(e.target.value); setDraft({}) }}>{data.roles.map(r => <option key={r.code} value={r.code}>{r.name_ar}</option>)}</select></label></div>
    {role === 'admin' && <p className="note">{t('مدير النظام لديه كل الصلاحيات، وهي ثابتة حتى لا يُقفل النظام على الجميع.')}</p>}
    <Form submit={t('حفظ الصلاحيات')} disabled={fixed} idle={!Object.keys(draft).length} onSave={async () => { must(await sb.from('role_permissions').upsert(Object.values(draft)).select('role_code')); setDraft({}); toast(t('حُفظت الصلاحيات')); reload() }}>
      <div className="table-box matrix"><table><thead><tr><th>{t('القسم')}</th>{levels.map(([, l]) => <th key={l}>{l}</th>)}</tr></thead><tbody>{data.modules.map(m => <tr key={m.code}><th scope="row">{m.name_ar}</th>{levels.map(([k, l]) => <td key={k}><label className="cell-check"><input type="checkbox" disabled={fixed} checked={of(m.code)[k]} onChange={() => toggle(m.code, k)} aria-label={`${m.name_ar}: ${l}`} /></label></td>)}</tr>)}</tbody></table></div></Form></>
}

type Company = { name: string; phone: string | null; address: string | null; commercial_register: string | null; payroll_days_basis: number; contract_alert_days: number; books_closed_until: string | null }
export function CompanySettings() {
  const { can, reload: refresh } = useAuth(); const { data, error, reload } = useLoad(async () => must(await sb.from('company_settings').select('*').single()) as Company, [])
  if (error) return <Failed text={error} retry={reload} />
  if (!data) return <Loading />
  return <><div className="page-head"><h1>{t('إعدادات الشركة')}</h1></div><CompanyForm init={data} edit={can('settings', 'can_edit')} after={refresh} /></>
}
function CompanyForm({ init, edit, after }: { init: Company; edit: boolean; after: () => Promise<void> }) {
  const toast = useToast(); const [v, set] = useState(init); const text = (k: 'phone' | 'address' | 'commercial_register') => ({ value: v[k] ?? '', onChange: (e: React.ChangeEvent<HTMLInputElement>) => set({ ...v, [k]: e.target.value || null }) })
  return <div className="sheet"><Form submit={t('حفظ الإعدادات')} disabled={!edit} onSave={async () => {
    const r = must(await sb.from('company_settings').update({ name: v.name.trim(), phone: v.phone, address: v.address, commercial_register: v.commercial_register, payroll_days_basis: v.payroll_days_basis, contract_alert_days: v.contract_alert_days, books_closed_until: v.books_closed_until }).eq('id', true).select('id')); if (!r.length) throw { code: '42501' }
    toast(t('حُفظت الإعدادات')); await after() }}>
    <h2>{t('بيانات الشركة')}</h2><p className="quiet">{t('تظهر في الفواتير والتقارير المطبوعة.')}</p>
    <div className="cols"><Field label={t('اسم الشركة')}>{id => <input id={id} value={v.name} onChange={e => set({ ...v, name: e.target.value })} required />}</Field>
      <Field label={t('الهاتف')}>{id => <input id={id} dir="ltr" type="tel" {...text('phone')} />}</Field><Field label={t('العنوان')}>{id => <input id={id} {...text('address')} />}</Field><Field label={t('رقم السجل التجاري')}>{id => <input id={id} dir="ltr" {...text('commercial_register')} />}</Field></div>
    <h2>{t('قواعد الحساب')}</h2>
    <div className="cols"><Field label={t('أيام الشهر في خصم الغياب')} hint={t('الراتب ÷ هذا الرقم = خصم اليوم الواحد')}>{id => <input id={id} type="number" min={26} max={31} value={v.payroll_days_basis || ''} onChange={e => set({ ...v, payroll_days_basis: Number(e.target.value) })} required />}</Field>
      <Field label={t('التنبيه قبل نهاية العقد (يوم)')}>{id => <input id={id} type="number" min={1} max={365} value={v.contract_alert_days || ''} onChange={e => set({ ...v, contract_alert_days: Number(e.target.value) })} required />}</Field>
      <Field label={t('الحسابات مقفلة حتى تاريخ')} hint={t('لا تُقبل أي حركة مالية في هذا التاريخ أو قبله. اتركه فارغاً إذا لم يوجد شهر مقفل')}>{id => <input id={id} type="date" value={v.books_closed_until ?? ''} onChange={e => set({ ...v, books_closed_until: e.target.value || null })} />}</Field></div></Form></div>
}

type Log = { id: number; at: string; user_id: string | null; table_name: string; row_key: string | null; action: string; old_data: Record<string, unknown> | null; new_data: Record<string, unknown> | null }
const TABLES: Record<string, string> = { profiles: 'المستخدمون', role_permissions: 'الصلاحيات', company_settings: 'إعدادات الشركة', clients: 'العملاء', client_sites: 'مواقع العملاء', contracts: 'العقود', contract_staffing: 'عمالة العقد', job_titles: 'الوظائف', employees: 'الموظفون', employee_salaries: 'الرواتب الأساسية', employee_assignments: 'توزيع الموظفين', employee_documents: 'مستندات الموظفين', attendance: 'الحضور', leave_types: 'أنواع الإجازات', leave_requests: 'طلبات الإجازة', employee_advances: 'السلف', payroll_adjustments: 'مكافآت وخصومات', payroll_runs: 'كشوف الرواتب', payroll_items: 'بنود الرواتب', advance_deductions: 'أقساط السلف', payroll_payments: 'دفع الرواتب', invoices: 'الفواتير', client_payments: 'دفعات العملاء', cash_accounts: 'الخزائن والحسابات', cash_movements: 'حركة النقدية', other_income: 'إيرادات أخرى', expense_categories: 'بنود المصروفات', expenses: 'المصروفات', budget_lines: 'الميزانية', suppliers: 'الموردون', item_categories: 'تصنيفات الأصناف', items: 'الأصناف', warehouses: 'المخازن', stock_balances: 'أرصدة المخزون', stock_movements: 'حركة المخزون', purchases: 'المشتريات', purchase_lines: 'بنود الشراء', supplier_payments: 'دفعات الموردين', contract_allowances: 'الكميات المقررة', tasks: 'المهام', complaints: 'الشكاوى', roles: 'الأدوار', modules: 'الأقسام' }
const ACTIONS: Record<string, string> = { INSERT: 'إضافة', UPDATE: 'تعديل', DELETE: 'حذف', RESET_PASSWORD: 'تغيير كلمة مرور' }
const FIELDS: Record<string, string> = { full_name: 'الاسم', name: 'الاسم', email: 'اسم المستخدم أو البريد', role_code: 'الدور', is_active: 'مفعّل', can_view: 'اطلاع', can_edit: 'إدخال وتعديل', can_approve: 'اعتماد', module_code: 'القسم', phone: 'الهاتف', address: 'العنوان', commercial_register: 'السجل التجاري', payroll_days_basis: 'أيام خصم الغياب', contract_alert_days: 'أيام تنبيه العقد', books_closed_until: 'مقفلة حتى', status: 'الحالة', amount: 'المبلغ', notes: 'ملاحظات', created_at: 'تاريخ الإضافة', code: 'الكود', contact_person: 'الشخص المسؤول', contract_no: 'رقم العقد', client_id: 'رقم العميل', title: 'العنوان أو الوصف', start_date: 'البداية', end_date: 'النهاية', monthly_value: 'القيمة الشهرية', payment_due_days: 'أيام السداد', terminated_on: 'تاريخ الإنهاء', employee_no: 'الرقم الوظيفي', job_code: 'الوظيفة', hire_date: 'بداية العمل', headcount: 'العدد', monthly_salary: 'الراتب', effective_from: 'ابتداءً من', employee_id: 'رقم ملف الموظف', contract_id: 'رقم ملف العقد', site_id: 'رقم الموقع', from_date: 'من', to_date: 'إلى', user_id: 'حساب المستخدم', invoice_no: 'رقم الفاتورة', period_month: 'عن شهر', issue_date: 'تاريخ الفاتورة', due_date: 'موعد السداد', subtotal: 'القيمة', deduction: 'الخصم', deduction_reason: 'سبب الخصم', total: 'الإجمالي', description: 'البيان', cancel_reason: 'سبب الإلغاء', account_id: 'رقم الحساب', expense_date: 'التاريخ', category_code: 'البند', receipt_no: 'رقم الإيصال', month: 'الشهر', work_date: 'اليوم', late_minutes: 'دقائق التأخير', check_in: 'الدخول', check_out: 'الخروج', qty: 'الكمية', value: 'القيمة', unit: 'الوحدة', unit_price: 'سعر الوحدة', reorder_level: 'حد إعادة الشراء', monthly_qty: 'الكمية المقررة', item_id: 'رقم المادة', supplier_id: 'رقم المورد', net: 'الصافي', reason: 'السبب', kind: 'النوع', move_date: 'التاريخ', pay_date: 'تاريخ الدفع', balance_after: 'الرصيد بعدها' }
const val = (x: unknown) => x === null || x === undefined || x === '' ? t('فارغ') : x === true ? t('نعم') : x === false ? t('لا') : String(x)
export function Audit() {
  const [from, setFrom] = useState(''); const [to, setTo] = useState(''); const [view, setView] = useState<Log | null>(null)
  const { data, error, reload } = useLoad(async () => {
    let q = sb.from('audit_log').select('*').not('user_id', 'is', null).order('id', { ascending: false }).limit(1000)
    if (from) q = q.gte('at', `${from}T00:00:00+02:00`); if (to) q = q.lte('at', `${to}T23:59:59.999+02:00`)
    const [logs, users, gone] = await Promise.all([q.then(must), sb.from('profiles').select('id,full_name').then(must), sb.from('audit_log').select('row_key,old_data').eq('table_name', 'profiles').eq('action', 'DELETE').then(must)])
    return { logs: logs as Log[], users: new Map([...gone.map(g => [g.row_key as string, `${g.old_data?.full_name} (${t('محذوف')})`] as [string, string]), ...users.map(u => [u.id as string, u.full_name as string] as [string, string])]) }
  }, [from, to])
  const tables = useMemo(() => [...new Set(data?.logs.map(l => l.table_name))].map(x => [x, TABLES[x] ?? x] as [string, string]), [data])
  if (error) return <Failed text={error} retry={reload} />
  if (!data) return <Loading />
  const who = (l: Log) => data.users.get(l.user_id ?? '') ?? t('مستخدم آخر')
  const changes = (l: Log) => Object.keys({ ...l.old_data, ...l.new_data }).filter(k => JSON.stringify(l.old_data?.[k] ?? null) !== JSON.stringify(l.new_data?.[k] ?? null) && k !== 'id')
  return <><div className="page-head"><h1>{t('سجل التدقيق')}</h1><div className="range"><label className="month">{t('من')}<input type="date" value={from} max={to || undefined} onChange={e => setFrom(e.target.value)} /></label><label className="month">{t('إلى')}<input type="date" value={to} min={from || undefined} onChange={e => setTo(e.target.value)} /></label></div></div>
    {data.logs.length === 1000 && <p className="note">{t('يعرض آخر 1000 عملية. حدد فترة لرؤية الأقدم.')}</p>}
    <DataTable rows={data.logs} rowKey={l => String(l.id)} placeholder={t('ابحث في السجل')} empty={t('لا توجد عمليات في هذه الفترة')}
      filters={[{ label: t('كل الأقسام'), options: tables, test: (l, v) => l.table_name === v }, { label: t('كل العمليات'), options: Object.entries(ACTIONS), test: (l, v) => l.action === v }]}
      columns={[{ key: 'at', title: t('الوقت'), value: l => l.id, cell: l => dateTime(l.at) }, { key: 'who', title: t('المستخدم'), value: who }, { key: 'act', title: t('العملية'), value: l => ACTIONS[l.action] ?? l.action }, { key: 'tbl', title: t('القسم'), value: l => TABLES[l.table_name] ?? l.table_name },
        { key: 'what', title: t('السجل'), value: l => { const r = l.new_data ?? l.old_data; return String(r?.full_name ?? r?.name ?? r?.contract_no ?? r?.title ?? (l.table_name === 'role_permissions' ? l.row_key?.split('/')[0] : undefined) ?? data.users.get(l.row_key ?? '') ?? l.row_key ?? '') } }, { key: 'd', title: t('التفاصيل'), sort: false, value: () => '', cell: l => l.old_data || l.new_data ? <button className="link" onClick={() => setView(l)}>{t('عرض')}</button> : null }]} />
    {view && <Dialog title={`${ACTIONS[view.action] ?? view.action}: ${TABLES[view.table_name] ?? view.table_name}`} onClose={() => setView(null)}><p className="quiet">{who(view)}، {dateTime(view.at)}</p><div className="table-scroll"><table><thead><tr><th>{t('الحقل')}</th>{view.old_data && <th>{t('قبل')}</th>}{view.new_data && <th>{t('بعد')}</th>}</tr></thead><tbody>{changes(view).map(k => <tr key={k}><td>{FIELDS[k] ?? k}</td>{view.old_data && <td>{val(view.old_data[k])}</td>}{view.new_data && <td>{val(view.new_data[k])}</td>}</tr>)}</tbody></table></div></Dialog>}</>
}
export function Account() {
  const { profile, roleName } = useAuth(); const toast = useToast()
  return <><div className="page-head"><h1>{t('حسابي')}</h1></div><div className="sheet narrow"><dl className="money"><div><dt>{t('الاسم')}</dt><dd>{profile?.full_name}</dd></div><div><dt>{t('اسم المستخدم')}</dt><dd dir="ltr">{userName(profile?.email)}</dd></div><div><dt>{t('الدور')}</dt><dd>{roleName}</dd></div></dl><h2>{t('تغيير كلمة المرور')}</h2><ChangePassword askCurrent onDone={() => toast(t('تغيّرت كلمة المرور'))} /></div></>
}
