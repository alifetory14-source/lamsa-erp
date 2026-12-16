import { useEffect, useState } from 'react'
import { Plus } from 'lucide-react'
import { sb, must, t, errorText, rpc, day, monthEnd, num, today } from '../lib'
import { useAuth } from '../auth'
import { DataTable, Dialog, Failed, Field, Form, Loading, MonthPick, Tabs, useLoad, useToast } from '../ui'

type Emp = { id: number; full_name: string; employee_no: string; job_code: string; hire_date: string; end_date: string | null }
type Mark = { employee_id: number; work_date: string; status: string; late_minutes: number; notes: string | null }
const ST: [string, string][] = [['present', 'حاضر'], ['absent', 'غائب'], ['holiday', 'عطلة']]
const emps = async () => must(await sb.from('employees').select('id,full_name,employee_no,job_code,hire_date,end_date').order('full_name')) as Emp[]
const worksOn = (e: Emp, d: string) => e.hire_date <= d && (!e.end_date || e.end_date >= d)

export function Attendance() {
  const [tab, setTab] = useState('day')
  return <><div className="page-head"><h1>{t('الحضور والإجازات')}</h1></div><Tabs value={tab} onChange={setTab} items={[['day', t('حضور اليوم')], ['month', t('ملخص الشهر')], ['leave', t('الإجازات')]]} />{tab === 'day' ? <Day /> : tab === 'month' ? <Month /> : <Leaves />}</>
}
function Day() {
  const edit = useAuth().can('attendance', 'can_edit'); const toast = useToast(); const [d, setD] = useState(today()); const [v, set] = useState<Record<number, { status: string; late: string }>>({})
  const { data, error, loading, reload } = useLoad(async () => { const [list, marks] = await Promise.all([emps(), sb.from('attendance').select('*').eq('work_date', d).then(must)]); return { d, list: list.filter(e => worksOn(e, d)), marks: marks as Mark[] } }, [d])
  useEffect(() => { if (data) set(Object.fromEntries(data.marks.map(m => [m.employee_id, { status: m.status, late: String(m.late_minutes || '') }]))) }, [data])
  if (error) return <Failed text={error} retry={reload} />
  if (!data) return <Loading />
  const left = data.list.filter(e => !v[e.id]).length
  return <><div className="steps"><label className="month">{t('اليوم')}<input type="date" value={d} max={today()} onChange={e => e.target.value && setD(e.target.value)} /></label>{edit && left > 0 && <button className="btn" onClick={() => set({ ...Object.fromEntries(data.list.map(e => [e.id, { status: 'present', late: '' }])), ...v })}>{t('الباقي كلهم حاضرون')}</button>}</div>
    {!data.list.length ? <div className="panel"><p className="state">{t('لا يوجد موظفون يعملون في هذا اليوم. أضفهم من قسم الموظفين.')}</p></div> :
      <div className={loading ? 'panel dim' : 'panel'}><Form submit={t('حفظ الحضور')} disabled={!edit || loading} onSave={async () => {
        const rows = data.list.filter(e => v[e.id] && v[e.id].status !== 'leave').map(e => ({ employee_id: e.id, work_date: data.d, status: v[e.id].status, late_minutes: v[e.id].status === 'present' ? Number(v[e.id].late || 0) : 0 }))
        if (!rows.length) throw new Error(t('حدد حالة موظف واحد على الأقل')); must(await sb.from('attendance').upsert(rows).select('employee_id')); toast(t('حُفظ الحضور')); reload() }}>
        {data.list.map(e => { const m = v[e.id]; return <div className="dayrow" key={e.id} role="group" aria-label={e.full_name}><strong>{e.full_name}</strong>{m?.status === 'leave' ? <span className="tag warn">{t('في إجازة معتمدة')}</span> : <div className="seg">{ST.map(([k, l]) => <button type="button" key={k} className={k === 'absent' ? 'no' : ''} aria-pressed={m?.status === k} onClick={() => set({ ...v, [e.id]: { status: k, late: m?.late ?? '' } })}>{t(l)}</button>)}</div>}<div>{m?.status === 'present' && <input dir="ltr" inputMode="numeric" placeholder={t('تأخير (دقيقة)')} aria-label={`${t('دقائق تأخير')} ${e.full_name}`} value={m.late} onChange={x => /^\d{0,3}$/.test(x.target.value) && set({ ...v, [e.id]: { ...m, late: x.target.value } })} />}</div></div> })}
        <p className="quiet">{left ? `${num(left)} ${t('بدون تسجيل')}` : t('كل الموظفين مسجلون')}. {t('الغياب يُخصم من الراتب تلقائياً، والتأخير للمتابعة فقط.')}</p></Form></div>}</>
}
function Month() {
  const [m, setM] = useState(today().slice(0, 7)); const { data, error, reload } = useLoad(async () => { const [list, marks] = await Promise.all([emps(), sb.from('attendance').select('*').gte('work_date', `${m}-01`).lte('work_date', monthEnd(m)).limit(5000).then(must)]); return list.filter(e => e.hire_date <= monthEnd(m) && (!e.end_date || e.end_date >= `${m}-01`)).map(e => { const x = (marks as Mark[]).filter(k => k.employee_id === e.id); const c = (s: string) => x.filter(k => k.status === s).length; return { ...e, present: c('present'), absent: c('absent'), leave: c('leave'), holiday: c('holiday'), late: x.reduce((a, k) => a + k.late_minutes, 0) } }) }, [m])
  if (error) return <Failed text={error} retry={reload} />
  if (!data) return <Loading />
  const n = (k: 'present' | 'absent' | 'leave' | 'holiday' | 'late', title: string) => ({ key: k, title: t(title), numeric: true, value: (e: typeof data[0]) => e[k], cell: (e: typeof data[0]) => num(e[k]) })
  return <><div className="steps"><MonthPick value={m} onChange={setM} /></div><DataTable rows={data} rowKey={e => String(e.id)} placeholder={t('ابحث باسم الموظف')} empty={t('لا يوجد موظفون في هذا الشهر.')} columns={[{ key: 'n', title: t('الموظف'), value: e => e.full_name, cell: e => <strong>{e.full_name}</strong> }, n('present', 'أيام الحضور'), n('absent', 'أيام الغياب'), n('leave', 'أيام الإجازة'), n('holiday', 'العطل'), n('late', 'دقائق التأخير')]} /></>
}
type Leave = { id: number; employee_id: number; leave_code: string; from_date: string; to_date: string; reason: string | null; status: string }
const LS: Record<string, [string, string]> = { draft: ['بانتظار الرد', 'warn'], approved: ['معتمدة', 'ok'], rejected: ['مرفوضة', 'off'], cancelled: ['ملغاة', 'off'] }
function Leaves() {
  const { can } = useAuth(); const edit = can('attendance', 'can_edit'), ok = can('attendance', 'can_approve'); const toast = useToast(); const [open, setOpen] = useState(false); const [v, set] = useState({ e: '', k: '', a: '', b: '', r: '' }); const [err, setErr] = useState('')
  const { data, error, reload } = useLoad(async () => { const [list, types, rows] = await Promise.all([emps(), sb.from('leave_types').select('*').then(must), sb.from('leave_requests').select('*').order('from_date', { ascending: false }).then(must)]); return { list, types: types as { code: string; name_ar: string; is_paid: boolean }[], rows: rows as Leave[] } }, [])
  if (error) return <Failed text={error} retry={reload} />
  if (!data) return <Loading />
  const name = (l: Leave) => data.list.find(e => e.id === l.employee_id)?.full_name ?? ''; const days = (l: Leave) => (Date.parse(l.to_date) - Date.parse(l.from_date)) / 864e5 + 1
  const act = async (f: () => Promise<unknown>, m: string) => { setErr(''); try { await f(); toast(m); reload() } catch (x) { setErr(errorText(x)) } }
  return <>{err && <p className="form-error" role="alert">{err}</p>}<DataTable rows={data.rows} rowKey={l => String(l.id)} placeholder={t('ابحث باسم الموظف')} empty={t('لا توجد إجازات مسجلة.')} filters={[{ label: t('كل الحالات'), options: Object.entries(LS).map(([k, x]) => [k, t(x[0])]), test: (l, x) => l.status === x }]}
    columns={[{ key: 'n', title: t('الموظف'), value: name, cell: l => <strong>{name(l)}</strong> }, { key: 'k', title: t('النوع'), value: l => data.types.find(x => x.code === l.leave_code)?.name_ar ?? '' }, { key: 'a', title: t('من'), value: l => l.from_date, cell: l => day(l.from_date) }, { key: 'b', title: t('إلى'), value: l => l.to_date, cell: l => day(l.to_date) }, { key: 'd', title: t('الأيام'), numeric: true, value: days }, { key: 's', title: t('الحالة'), value: l => t(LS[l.status][0]), cell: l => <span className={`tag ${LS[l.status][1]}`}>{t(LS[l.status][0])}</span> },
      { key: 'x', title: t('إجراءات'), sort: false, value: () => '', cell: l => <span className="row-actions">{ok && l.status === 'draft' && <><button className="link" onClick={() => act(() => rpc('decide_leave', { lid: l.id, ok: true }), t('اعتُمدت الإجازة'))}>{t('اعتماد')}</button><button className="link bad" onClick={() => act(() => rpc('decide_leave', { lid: l.id, ok: false }), t('رُفضت الإجازة'))}>{t('رفض')}</button></>}{ok && l.status === 'approved' && <button className="link bad" onClick={() => act(() => rpc('cancel_leave', { lid: l.id }), t('أُلغيت الإجازة'))}>{t('إلغاء الإجازة')}</button>}</span> }]}
    action={edit && <button className="btn primary" onClick={() => setOpen(true)}><Plus size={18} />{t('إضافة إجازة')}</button>} />
    {open && <Dialog title={t('إضافة إجازة')} onClose={() => setOpen(false)}><Form submit={t('إضافة إجازة')} onSave={async () => { if (v.b < v.a) throw new Error(t('تاريخ النهاية قبل البداية')); const { error } = await sb.from('leave_requests').insert({ employee_id: Number(v.e), leave_code: v.k, from_date: v.a, to_date: v.b, reason: v.r || null }); if (error) throw error.code === '23P01' ? new Error(t('للموظف إجازة أخرى في نفس الأيام')) : error; setOpen(false); set({ e: '', k: '', a: '', b: '', r: '' }); toast(t('أُضيفت الإجازة')); reload() }}>
      <Field label={t('الموظف')}>{id => <select id={id} value={v.e} onChange={x => set({ ...v, e: x.target.value })} required><option value="">{t('اختر الموظف')}</option>{data.list.filter(e => worksOn(e, today())).map(e => <option key={e.id} value={e.id}>{e.full_name}</option>)}</select>}</Field>
      <Field label={t('نوع الإجازة')}>{id => <select id={id} value={v.k} onChange={x => set({ ...v, k: x.target.value })} required><option value="">{t('اختر')}</option>{data.types.map(x => <option key={x.code} value={x.code}>{x.name_ar}{x.is_paid ? '' : ` (${t('تُخصم من الراتب')})`}</option>)}</select>}</Field>
      <div className="cols"><Field label={t('من')}>{id => <input id={id} type="date" value={v.a} onChange={x => set({ ...v, a: x.target.value })} required />}</Field><Field label={t('إلى')}>{id => <input id={id} type="date" min={v.a} value={v.b} onChange={x => set({ ...v, b: x.target.value })} required />}</Field></div><Field label={t('السبب')}>{id => <input id={id} value={v.r} onChange={x => set({ ...v, r: x.target.value })} />}</Field></Form></Dialog>}</>
}
