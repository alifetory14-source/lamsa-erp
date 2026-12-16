import { useState } from 'react'
import { UserPlus } from 'lucide-react'
import { sb, must, t, contractList, day, latin, lyd, nextCode, num, today } from '../lib'
import { useAuth } from '../auth'
import { Confirm, DataTable, Dialog, Failed, Field, Form, Loading, NumberInput, useLoad, useToast, type Column } from '../ui'
import { Jobs } from './Jobs'

type Salary = { employee_id: number; effective_from: string; monthly_salary: number }
type Assign = { id: number; employee_id: number; contract_id: number; site_id: number | null; from_date: string; to_date: string | null }
type Emp = { id: number; employee_no: string; full_name: string; job_code: string; phone: string | null; hire_date: string; end_date: string | null; notes: string | null; salaries: Salary[]; assigns: Assign[]; salary: number | null; current?: Assign }
type Contract = { id: number; contract_no: string; title: string; client_id: number; status: string }
type Ref = { jobs: { code: string; name_ar: string }[]; contracts: Contract[]; sites: { id: number; client_id: number; name: string }[] }

export function Employees() {
  const { can } = useAuth(); const edit = can('employees', 'can_edit'), seePay = can('payroll'), setPay = can('payroll', 'can_edit'); const toast = useToast(); const [open, setOpen] = useState<number | 'new' | null>(null); const [jobs, setJobs] = useState(false)
  const { data, error, reload } = useLoad(async () => {
    const [e, s, a, jobs, contracts, sites] = await Promise.all([sb.from('employees').select('*').order('employee_no').then(must), sb.from('employee_salaries').select('*').order('effective_from', { ascending: false }).then(must), sb.from('employee_assignments').select('*').order('from_date', { ascending: false }).then(must), sb.from('job_titles').select('*').order('name_ar').then(must), contractList(), sb.from('client_sites').select('id,client_id,name').then(must)])
    const now = today()
    return { ref: { jobs, contracts, sites } as Ref, list: (e as Emp[]).map(x => { const salaries = (s as Salary[]).filter(y => y.employee_id === x.id), assigns = (a as Assign[]).filter(y => y.employee_id === x.id)
      return { ...x, salaries, assigns, salary: Number((salaries.find(y => y.effective_from <= now) ?? salaries.at(-1))?.monthly_salary ?? 0) || null, current: assigns.find(y => !y.to_date || y.to_date >= now) } }) }
  }, [])
  if (error) return <Failed text={error} retry={reload} />
  if (!data) return <Loading />
  const { ref, list } = data; const cur = list.find(e => e.id === open); const working = (e: Emp) => !e.end_date || e.end_date >= today()
  const job = (c: string) => ref.jobs.find(j => j.code === c)?.name_ar ?? c
  const cols: Column<Emp>[] = [{ key: 'n', title: t('الاسم'), value: e => e.full_name, cell: e => <strong>{e.full_name}</strong> }, { key: 'no', title: t('الرقم الوظيفي'), value: e => e.employee_no }, { key: 'j', title: t('الوظيفة'), value: e => job(e.job_code) },
    ...(seePay ? [{ key: 's', title: t('الراتب (د.ل)'), numeric: true, value: (e: Emp) => e.salary ?? 0, cell: (e: Emp) => e.salary ? num(e.salary) : t('غير مسجل') }] : []),
    { key: 'c', title: t('العقد'), value: e => e.current ? place(ref, e.current) : t('بدون عقد') }, { key: 'h', title: t('المباشرة'), value: e => e.hire_date, cell: e => day(e.hire_date) }, { key: 'st', title: t('الحالة'), value: e => working(e) ? t('يعمل') : t('انتهت خدمته'), cell: e => <span className={working(e) ? 'tag ok' : 'tag off'}>{working(e) ? t('يعمل') : t('انتهت خدمته')}</span> },
    { key: 'a', title: t('إجراءات'), sort: false, value: () => '', cell: e => <button className="link" onClick={() => setOpen(e.id)}>{t('فتح الملف')}</button> }]
  const total = list.filter(working).reduce((a, e) => a + (e.salary ?? 0), 0)
  return <><div className="page-head"><h1>{t('الموظفون')}</h1>{edit && <button className="btn" onClick={() => setJobs(true)}>{t('الوظائف')}</button>}</div>{jobs && <Jobs onClose={() => { setJobs(false); reload() }} />}
    {list.length > 0 && <dl className="facts"><div><dt>{t('يعملون الآن')}</dt><dd>{num(list.filter(working).length)}</dd></div>{seePay && <div><dt>{t('إجمالي الرواتب الشهرية')}</dt><dd>{lyd(total)}</dd></div>}</dl>}
    <DataTable rows={list} rowKey={e => String(e.id)} columns={cols} placeholder={t('ابحث بالاسم أو الرقم الوظيفي')} empty={t('لا يوجد موظفون. ابدأ بإضافة أول موظف.')}
      filters={[{ label: t('كل الوظائف'), options: ref.jobs.map(j => [j.code, j.name_ar]), test: (e, v) => e.job_code === v }, { label: t('كل الحالات'), options: [['1', t('يعمل')], ['0', t('انتهت خدمته')]], test: (e, v) => working(e) === (v === '1') }]}
      action={edit && setPay && <button className="btn primary" onClick={() => setOpen('new')}><UserPlus size={18} />{t('إضافة موظف')}</button>} />
    {open === 'new' && <Dialog wide title={t('إضافة موظف')} onClose={() => setOpen(null)}><NewEmployee refs={ref} no={nextCode('E', list.map(e => e.employee_no))} onDone={() => { toast(t('أُضيف الموظف')); setOpen(null); reload() }} /></Dialog>}
    {cur && <Dialog wide title={cur.full_name} onClose={() => setOpen(null)}><File key={cur.id} e={cur} refs={ref} edit={edit} seePay={seePay} setPay={setPay} changed={m => { toast(m); reload() }} gone={() => { toast(t('حُذف الموظف')); setOpen(null); reload() }} /></Dialog>}</>
}
const place = (r: Ref, a: Assign) => { const c = r.contracts.find(x => x.id === a.contract_id); const s = r.sites.find(x => x.id === a.site_id); return [c ? `${c.contract_no}، ${c.title}` : t('عقد منتهٍ'), s?.name].filter(Boolean).join('، ') }
function Place({ refs, v, set }: { refs: Ref; v: { contract: string; site: string }; set: (v: { contract: string; site: string }) => void }) {
  const c = refs.contracts.find(x => String(x.id) === v.contract); const sites = refs.sites.filter(s => s.client_id === c?.client_id)
  return <><Field label={t('العقد الذي يعمل فيه')}>{id => <select id={id} value={v.contract} onChange={e => set({ contract: e.target.value, site: '' })}><option value="">{t('بدون عقد (إدارة الشركة)')}</option>{refs.contracts.filter(x => x.status === 'active').map(x => <option key={x.id} value={x.id}>{x.contract_no}، {x.title}</option>)}</select>}</Field>
    {sites.length > 0 && <Field label={t('الموقع')}>{id => <select id={id} value={v.site} onChange={e => set({ ...v, site: e.target.value })}><option value="">{t('كل المواقع')}</option>{sites.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select>}</Field>}</>
}
function NewEmployee({ refs, no, onDone }: { refs: Ref; no: string; onDone: () => void }) {
  const [v, set] = useState({ no, name: '', job: '', phone: '', hire: '', salary: '', notes: '', contract: '', site: '' })
  return <Form submit={t('إضافة موظف')} onSave={async () => { const { error } = await sb.rpc('add_employee', { p_no: v.no, p_name: v.name, p_job: v.job, p_phone: latin(v.phone), p_hire: v.hire, p_salary: Number(v.salary), p_contract: v.contract ? Number(v.contract) : null, p_site: v.site ? Number(v.site) : null, p_notes: v.notes || null }); if (error) throw error; onDone() }}>
    <div className="cols"><Field label={t('الاسم الكامل')}>{id => <input id={id} value={v.name} onChange={e => set({ ...v, name: e.target.value })} required />}</Field><Field label={t('الرقم الوظيفي')}>{id => <input id={id} dir="ltr" value={v.no} onChange={e => set({ ...v, no: e.target.value })} required />}</Field>
      <Field label={t('الوظيفة')}>{id => <select id={id} value={v.job} onChange={e => set({ ...v, job: e.target.value })} required><option value="">{t('اختر الوظيفة')}</option>{refs.jobs.map(j => <option key={j.code} value={j.code}>{j.name_ar}</option>)}</select>}</Field><Field label={t('الراتب الشهري (د.ل)')}>{id => <NumberInput id={id} value={v.salary} onChange={x => set({ ...v, salary: x })} />}</Field>
      <Field label={t('تاريخ بداية العمل')}>{id => <input id={id} type="date" value={v.hire} onChange={e => set({ ...v, hire: e.target.value })} required />}</Field><Field label={t('الهاتف')}>{id => <input id={id} dir="ltr" type="tel" value={v.phone} onChange={e => set({ ...v, phone: e.target.value })} />}</Field>
      <Place refs={refs} v={v} set={p => set({ ...v, ...p })} /></div><Field label={t('ملاحظات')}>{id => <textarea id={id} value={v.notes} onChange={e => set({ ...v, notes: e.target.value })} />}</Field></Form>
}
function File({ e, refs, edit, seePay, setPay, changed, gone }: { e: Emp; refs: Ref; edit: boolean; seePay: boolean; setPay: boolean; changed: (m: string) => void; gone: () => void }) {
  const [v, set] = useState({ employee_no: e.employee_no, full_name: e.full_name, job_code: e.job_code, phone: e.phone ?? '', notes: e.notes ?? '' }); const [part, setPart] = useState<'' | 'pay' | 'move' | 'end'>('')
  const ended = !!e.end_date; const back = <button type="button" className="btn" onClick={() => setPart('')}>{t('تراجع')}</button>; const ok = (m: string) => { setPart(''); changed(m) }
  return <><Form submit={t('حفظ البيانات')} disabled={!edit} onSave={async () => { const r = must(await sb.from('employees').update({ ...v, full_name: v.full_name.trim(), employee_no: v.employee_no.trim(), phone: latin(v.phone) || null, notes: v.notes || null }).eq('id', e.id).select('id')); if (!r.length) throw { code: '42501' }; changed(t('حُفظ التعديل')) }}>
    <div className="cols"><Field label={t('الاسم الكامل')}>{id => <input id={id} value={v.full_name} onChange={x => set({ ...v, full_name: x.target.value })} required />}</Field><Field label={t('الرقم الوظيفي')}>{id => <input id={id} dir="ltr" value={v.employee_no} onChange={x => set({ ...v, employee_no: x.target.value })} required />}</Field>
      <Field label={t('الوظيفة')}>{id => <select id={id} value={v.job_code} onChange={x => set({ ...v, job_code: x.target.value })}>{refs.jobs.map(j => <option key={j.code} value={j.code}>{j.name_ar}</option>)}</select>}</Field><Field label={t('الهاتف')}>{id => <input id={id} dir="ltr" type="tel" value={v.phone} onChange={x => set({ ...v, phone: x.target.value })} />}</Field></div>
    <Field label={t('ملاحظات')}>{id => <textarea id={id} value={v.notes} onChange={x => set({ ...v, notes: x.target.value })} />}</Field></Form>
    <p className="quiet" style={{ marginTop: 16 }}>{t('باشر العمل في')} {day(e.hire_date)}{e.end_date && `، ${t('وانتهت خدمته في')} ${day(e.end_date)}`}</p>
    {seePay && <><h3>{t('سجل الراتب')}</h3>{e.salaries.length > 0 && <div className="table-scroll"><table><thead><tr><th>{t('ابتداءً من')}</th><th className="n">{t('الراتب الشهري (د.ل)')}</th></tr></thead><tbody>{e.salaries.map(s => <tr key={s.effective_from}><td>{day(s.effective_from)}</td><td className="n">{num(s.monthly_salary)}</td></tr>)}</tbody></table></div>}
      {setPay && !ended && (part === 'pay' ? <PayForm e={e} back={back} onDone={() => ok(t('حُفظ الراتب'))} /> : <div className="actions"><button className="btn" onClick={() => setPart('pay')}>{t('تغيير الراتب')}</button></div>)}</>}
    <h3>{t('أماكن العمل')}</h3>{e.assigns.length ? <div className="table-scroll"><table><thead><tr><th>{t('العقد')}</th><th>{t('من')}</th><th>{t('إلى')}</th></tr></thead><tbody>{e.assigns.map(a => <tr key={a.id}><td>{place(refs, a)}</td><td className="nw">{day(a.from_date)}</td><td className="nw">{a.to_date ? day(a.to_date) : t('مستمر')}</td></tr>)}</tbody></table></div> : <p className="quiet">{t('غير موزّع على عقد.')}</p>}
    {edit && !ended && (part === 'move' ? <MoveForm e={e} refs={refs} back={back} onDone={() => ok(t('حُفظ النقل'))} /> : <div className="actions"><button className="btn" onClick={() => setPart('move')}>{e.current ? t('نقل إلى مكان آخر') : t('توزيع على عقد')}</button></div>)}
    {edit && !ended && (part === 'end' ? <EndForm e={e} back={back} onDone={() => ok(t('أُنهيت الخدمة'))} /> : <div className="actions"><button className="btn danger" onClick={() => setPart('end')}>{t('إنهاء الخدمة')}</button>{setPay && <Confirm label={t('حذف الملف')} ask={t('للملفات المدخلة بالخطأ فقط. الموظف الذي ترك العمل استعمل معه إنهاء الخدمة.')} run={async () => { const { error } = await sb.rpc('delete_employee', { p_emp: e.id }); if (error) throw error; gone() }} />}</div>)}</>
}
type Sub = { e: Emp; back: React.ReactNode; onDone: () => void }
function PayForm({ e, back, onDone }: Sub) {
  const [d, setD] = useState(`${today().slice(0, 7)}-01`); const [s, setS] = useState('')
  return <div className="inline"><Form submit={t('حفظ الراتب')} extra={back} onSave={async () => { if (d < e.hire_date) throw new Error(t('التاريخ قبل بداية العمل')); if (!(Number(s) > 0)) throw new Error(t('الراتب يجب أن يكون أكبر من صفر')); const { error } = await sb.from('employee_salaries').upsert({ employee_id: e.id, effective_from: d, monthly_salary: Number(s) }); if (error) throw error; onDone() }}><div className="inline-form"><Field label={t('الراتب الجديد (د.ل)')}>{id => <NumberInput id={id} value={s} onChange={setS} />}</Field><Field label={t('ابتداءً من')} hint={t('شهر التغيير يُحسب كله بالراتب الجديد')}>{id => <input id={id} type="date" min={e.hire_date} value={d} onChange={x => setD(x.target.value)} required />}</Field></div></Form></div>
}
function MoveForm({ e, refs, back, onDone }: Sub & { refs: Ref }) {
  const [p, setP] = useState({ contract: '', site: '' }); const [d, setD] = useState(today() < e.hire_date ? e.hire_date : today())
  return <div className="inline"><Form submit={t('حفظ النقل')} extra={back} onSave={async () => { const { error } = await sb.rpc('assign_employee', { p_emp: e.id, p_contract: p.contract ? Number(p.contract) : null, p_site: p.site ? Number(p.site) : null, p_from: d }); if (error) throw error; onDone() }}><div className="inline-form"><Place refs={refs} v={p} set={setP} /><Field label={t('ابتداءً من')}>{id => <input id={id} type="date" min={e.hire_date} value={d} onChange={x => setD(x.target.value)} required />}</Field></div></Form></div>
}
function EndForm({ e, back, onDone }: Sub) {
  const [d, setD] = useState(today() < e.hire_date ? e.hire_date : today())
  return <div className="inline"><p>{t('يبقى ملفه وسجل رواتبه محفوظاً، ويُحسب راتبه إلى هذا اليوم.')}</p><Form submit={t('تأكيد الإنهاء')} extra={back} onSave={async () => { const { error } = await sb.rpc('end_service', { p_emp: e.id, p_date: d }); if (error) throw error; onDone() }}><Field label={t('آخر يوم عمل')}>{id => <input id={id} type="date" min={e.hire_date} value={d} onChange={x => setD(x.target.value)} required />}</Field></Form></div>
}
