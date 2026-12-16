import { useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { sb, must, t, day, lyd, nextCode, num, today } from '../lib'
import { useAuth } from '../auth'
import { Confirm, DataTable, Dialog, Failed, Field, Form, Loading, NumberInput, useLoad, useToast } from '../ui'

type Staff = { contract_id: number; job_code: string; headcount: number; monthly_salary: number }
type Contract = { id: number; contract_no: string; client_id: number; title: string; start_date: string; end_date: string; monthly_value: number; payment_due_days: number; status: string; terminated_on: string | null; notes: string | null; days_left: number; effective_status: string; staff: Staff[]; client: string }
type Opt = { id: number; name: string; is_active: boolean }
type Job = { code: string; name_ar: string; cost_group: string }
const STATUS: Record<string, [string, string]> = { draft: ['مسودة', 'draft'], upcoming: ['لم يبدأ', 'draft'], active: ['سارٍ', 'ok'], expiring: ['يقترب من نهايته', 'warn'], expired: ['منتهٍ', 'off'], terminated: ['أُنهي مبكراً', 'off'], cancelled: ['ملغى', 'off'] }
const Tag = ({ s }: { s: string }) => <span className={`tag ${STATUS[s]?.[1]}`}>{t(STATUS[s]?.[0] ?? s)}</span>
const staffCost = (s: { headcount: number | string; monthly_salary: number | string }[]) => s.reduce((a, x) => a + Number(x.headcount || 0) * Number(x.monthly_salary || 0), 0)

export function Contracts() {
  const { can } = useAuth(); const edit = can('contracts', 'can_edit'), approve = can('contracts', 'can_approve'); const toast = useToast(); const [open, setOpen] = useState<{ id?: number; edit: boolean } | null>(null)
  const { data, error, reload } = useLoad(async () => {
    const [c, s, k, j] = await Promise.all([sb.from('v_contracts').select('*').order('end_date').then(must), sb.from('contract_staffing').select('*').then(must), sb.from('clients').select('id,name,is_active').order('name').then(must), sb.from('job_titles').select('*').then(must)])
    const name = new Map((k as Opt[]).map(x => [x.id, x.name]))
    return { list: (c as Contract[]).map(x => ({ ...x, client: name.get(x.client_id) ?? '', staff: (s as Staff[]).filter(y => y.contract_id === x.id) })), clients: k as Opt[], jobs: j as Job[] }
  }, [])
  if (error) return <Failed text={error} retry={reload} />
  if (!data) return <Loading />
  const cur = data.list.find(c => c.id === open?.id)
  const done = (m: string, next: typeof open = null) => { toast(m); reload(); setOpen(next) }
  return <><div className="page-head"><h1>{t('العقود')}</h1></div>
    <DataTable rows={data.list} rowKey={c => String(c.id)} placeholder={t('ابحث برقم العقد أو العميل')} empty={data.clients.length ? t('لا توجد عقود مسجلة.') : t('أضف العميل أولاً من قسم العملاء، ثم سجّل عقده هنا.')}
      filters={[{ label: t('كل الحالات'), options: Object.entries(STATUS).map(([k, v]) => [k, t(v[0])]), test: (c, v) => c.effective_status === v }]}
      columns={[{ key: 'no', title: t('رقم العقد'), value: c => c.contract_no, cell: c => <strong>{c.contract_no}</strong> }, { key: 'cl', title: t('العميل'), value: c => c.client }, { key: 'v', title: t('القيمة الشهرية (د.ل)'), numeric: true, value: c => Number(c.monthly_value), cell: c => num(c.monthly_value) },
        { key: 's', title: t('البداية'), value: c => c.start_date, cell: c => day(c.start_date) }, { key: 'e', title: t('النهاية'), value: c => c.end_date, cell: c => day(c.end_date) }, { key: 'd', title: t('الأيام المتبقية'), numeric: true, value: c => ['active', 'expiring'].includes(c.effective_status) ? c.days_left : -1, cell: c => ['active', 'expiring'].includes(c.effective_status) ? num(c.days_left) : '' },
        { key: 'st', title: t('الحالة'), value: c => t(STATUS[c.effective_status]?.[0] ?? ''), cell: c => <Tag s={c.effective_status} /> }, { key: 'a', title: t('إجراءات'), sort: false, value: () => '', cell: c => <button className="link" onClick={() => setOpen({ id: c.id, edit: false })}>{t('فتح')}</button> }]}
      action={edit && data.clients.length > 0 && <button className="btn primary" onClick={() => setOpen({ edit: true })}><Plus size={18} />{t('إضافة عقد')}</button>} />
    {open && (open.edit ? <Dialog wide title={cur ? `${t('تعديل العقد')} ${cur.contract_no}` : t('إضافة عقد')} onClose={() => setOpen(null)}><ContractForm init={cur} no={nextCode('CT', data.list.map(c => c.contract_no))} clients={data.clients} jobs={data.jobs} onDone={id => done(cur ? t('حُفظ التعديل') : t('حُفظ العقد كمسودة'), { id, edit: false })} /></Dialog>
      : cur && <Dialog wide title={`${t('عقد')} ${cur.contract_no}`} onClose={() => setOpen(null)}><Details c={cur} jobs={data.jobs} />
        <div className="actions">{cur.status === 'draft' && approve && <Confirm danger={false} label={t('تفعيل العقد')} ask={t('بعد التفعيل لا تتغير قيمة العقد ولا تواريخه. راجع الأرقام قبل التأكيد.')} run={async () => { const { error } = await sb.rpc('set_contract_status', { cid: cur.id, s: 'active' }); if (error) throw error; done(t('فُعّل العقد'), { id: cur.id, edit: false }) }} />}
          {cur.status === 'draft' && edit && <button className="btn" onClick={() => setOpen({ id: cur.id, edit: true })}>{t('تعديل')}</button>}
          {cur.status === 'draft' && edit && <Confirm label={t('حذف المسودة')} ask={t('يُحذف العقد نهائياً.')} run={async () => { const r = must(await sb.from('contracts').delete().eq('id', cur.id).select('id')); if (!r.length) throw { code: '42501' }; done(t('حُذفت المسودة')) }} />}</div>
        {cur.status === 'active' && approve && <Terminate c={cur} onDone={() => done(t('أُنهي العقد'), { id: cur.id, edit: false })} />}</Dialog>)}</>
}
function Details({ c, jobs }: { c: Contract; jobs: Job[] }) {
  const pay = staffCost(c.staff)
  return <><dl className="money"><div><dt>{t('العميل')}</dt><dd>{c.client}</dd></div><div><dt>{t('الخدمة')}</dt><dd>{c.title}</dd></div><div><dt>{t('الحالة')}</dt><dd><Tag s={c.effective_status} /></dd></div><div><dt>{t('المدة')}</dt><dd>{t('من')} {day(c.start_date)} {t('إلى')} {day(c.terminated_on ?? c.end_date)}</dd></div><div><dt>{t('السداد بعد الفاتورة')}</dt><dd>{num(c.payment_due_days)} {t('يوم')}</dd></div>{c.notes && <div><dt>{t('ملاحظات')}</dt><dd style={{ whiteSpace: 'normal' }}>{c.notes}</dd></div>}</dl>
    <h3>{t('العمالة المتفق عليها')}</h3>{c.staff.length ? <div className="table-scroll"><table><thead><tr><th>{t('الوظيفة')}</th><th className="n">{t('العدد')}</th><th className="n">{t('الراتب (د.ل)')}</th><th className="n">{t('الإجمالي (د.ل)')}</th></tr></thead><tbody>{c.staff.map(s => <tr key={s.job_code}><td>{jobs.find(j => j.code === s.job_code)?.name_ar}</td><td className="n">{num(s.headcount)}</td><td className="n">{num(s.monthly_salary)}</td><td className="n">{num(s.headcount * s.monthly_salary)}</td></tr>)}</tbody></table></div> : <p className="quiet">{t('لم تُسجل عمالة لهذا العقد.')}</p>}
    <Calc value={Number(c.monthly_value)} pay={pay} /></>
}
const Calc = ({ value, pay }: { value: number; pay: number }) => <div className="calc"><dl className="money"><div><dt>{t('القيمة الشهرية')}</dt><dd>{lyd(value)}</dd></div><div><dt>{t('رواتب عمالة العقد')}</dt><dd>{lyd(pay)}</dd></div><div className="total"><dt>{t('المتبقي قبل المواد والمصروفات وراتب المدير')}</dt><dd>{lyd(value - pay)}</dd></div></dl></div>
function Terminate({ c, onDone }: { c: Contract; onDone: () => void }) {
  const [on, setOn] = useState(false); const [d, setD] = useState(today() > c.end_date ? c.end_date : today() < c.start_date ? c.start_date : today())
  if (!on) return <div className="actions"><button className="btn danger" onClick={() => setOn(true)}>{t('إنهاء العقد مبكراً')}</button></div>
  return <div className="inline"><p>{t('يتوقف العقد في هذا التاريخ ولا يمكن إعادة تفعيله.')}</p><Form submit={t('تأكيد الإنهاء')} extra={<button type="button" className="btn" onClick={() => setOn(false)}>{t('تراجع')}</button>} onSave={async () => { const { error } = await sb.rpc('set_contract_status', { cid: c.id, s: 'terminated', d }); if (error) throw error; onDone() }}><Field label={t('آخر يوم عمل')}>{id => <input id={id} type="date" min={c.start_date} max={c.end_date} value={d} onChange={e => setD(e.target.value)} required />}</Field></Form></div>
}
function ContractForm({ init, no, clients, jobs, onDone }: { init?: Contract; no: string; clients: Opt[]; jobs: Job[]; onDone: (id: number) => void }) {
  const [v, set] = useState({ no: init?.contract_no ?? no, client: String(init?.client_id ?? ''), title: init?.title ?? t('خدمات نظافة وضيافة'), start: init?.start_date ?? '', end: init?.end_date ?? '', value: init ? String(Number(init.monthly_value)) : '', due: String(init?.payment_due_days ?? 30), notes: init?.notes ?? '' })
  const [staff, setStaff] = useState(init ? init.staff.map(s => ({ job_code: s.job_code, headcount: String(s.headcount), monthly_salary: String(Number(s.monthly_salary)) })) : [])
  const put = (i: number, p: Partial<typeof staff[0]>) => setStaff(staff.map((s, j) => j === i ? { ...s, ...p } : s))
  const start = (d: string) => { let end = v.end; if (d && !end) { const x = new Date(`${d}T00:00:00Z`); x.setUTCFullYear(x.getUTCFullYear() + 1); x.setUTCDate(x.getUTCDate() - 1); end = x.toISOString().slice(0, 10) } set({ ...v, start: d, end }) }
  const free = (code: string) => jobs.filter(j => j.cost_group !== 'manager' && (j.code === code || !staff.some(s => s.job_code === j.code)))
  return <Form submit={init ? t('حفظ التعديل') : t('حفظ كمسودة')} onSave={async () => {
    const { data, error } = await sb.rpc('save_contract', { p_id: init?.id ?? null, p_no: v.no, p_client: Number(v.client), p_title: v.title, p_start: v.start, p_end: v.end, p_value: Number(v.value), p_due: Number(v.due), p_notes: v.notes || null, p_staff: staff }); if (error) throw error; onDone(data as number) }}>
    <div className="cols"><Field label={t('العميل')}>{id => <select id={id} value={v.client} onChange={e => set({ ...v, client: e.target.value })} required><option value="">{t('اختر العميل')}</option>{clients.filter(c => c.is_active || c.id === init?.client_id).map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select>}</Field>
      <Field label={t('رقم العقد')}>{id => <input id={id} dir="ltr" value={v.no} onChange={e => set({ ...v, no: e.target.value })} required />}</Field>
      <Field label={t('تاريخ البداية')}>{id => <input id={id} type="date" value={v.start} onChange={e => start(e.target.value)} required />}</Field>
      <Field label={t('تاريخ النهاية')} hint={t('يُقترح بعد سنة من البداية، وتقدر تغيّره')}>{id => <input id={id} type="date" value={v.end} min={v.start} onChange={e => set({ ...v, end: e.target.value })} required />}</Field>
      <Field label={t('القيمة الشهرية (د.ل)')}>{id => <NumberInput id={id} value={v.value} onChange={x => set({ ...v, value: x })} />}</Field>
      <Field label={t('السداد بعد الفاتورة (يوم)')}>{id => <NumberInput id={id} decimals={0} value={v.due} onChange={x => set({ ...v, due: x })} />}</Field></div>
    <Field label={t('وصف الخدمة')}>{id => <input id={id} value={v.title} onChange={e => set({ ...v, title: e.target.value })} required />}</Field>
    <h3>{t('العمالة المتفق عليها')}</h3>{staff.length > 0 && <div className="staff-row labels"><span>{t('الوظيفة')}</span><span>{t('العدد')}</span><span>{t('الراتب (د.ل)')}</span><span /></div>}
    {staff.map((s, i) => <div className="staff-row" key={i}><select aria-label={t('الوظيفة')} value={s.job_code} onChange={e => put(i, { job_code: e.target.value })} required><option value="">{t('اختر')}</option>{free(s.job_code).map(j => <option key={j.code} value={j.code}>{j.name_ar}</option>)}</select><NumberInput decimals={0} label={t('العدد')} value={s.headcount} onChange={x => put(i, { headcount: x })} /><NumberInput label={t('الراتب')} value={s.monthly_salary} onChange={x => put(i, { monthly_salary: x })} /><button type="button" className="icon-btn" aria-label={t('حذف السطر')} onClick={() => setStaff(staff.filter((_, j) => j !== i))}><Trash2 size={18} /></button></div>)}
    {free('').length > 0 && <button type="button" className="btn" onClick={() => setStaff([...staff, { job_code: '', headcount: '1', monthly_salary: '' }])}><Plus size={18} />{t('إضافة وظيفة')}</button>}
    <Calc value={Number(v.value || 0)} pay={staffCost(staff)} />
    <Field label={t('ملاحظات')}>{id => <textarea id={id} value={v.notes} onChange={e => set({ ...v, notes: e.target.value })} />}</Field></Form>
}
