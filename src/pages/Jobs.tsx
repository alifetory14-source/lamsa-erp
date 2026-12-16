import { useState } from 'react'
import { sb, must, t } from '../lib'
import { Confirm, Dialog, Failed, Field, Form, Loading, useLoad, useToast } from '../ui'

type Job = { code: string; name_ar: string; cost_group: string }
const GROUPS: [string, string][] = [['cleaning_staff', 'عمال النظافة'], ['hospitality_staff', 'الضيافة'], ['admin_staff', 'الإدارة'], ['manager', 'مدير الشركة']]
/** قائمة الوظائف: يضيفها المستخدم بنفسه وتظهر في الموظفين والعقود */
export function Jobs({ onClose }: { onClose: () => void }) {
  const toast = useToast(); const [v, set] = useState({ name: '', g: '' })
  const { data, error, reload } = useLoad(async () => must(await sb.from('job_titles').select('*').order('name_ar')) as Job[], [])
  return <Dialog title={t('الوظائف')} onClose={onClose}>{error ? <Failed text={error} retry={reload} /> : !data ? <Loading /> : <>
    <div className="inline"><Form submit={t('إضافة وظيفة')} onSave={async () => { const n = Math.max(0, ...data.map(j => Number(/^J(\d+)$/.exec(j.code)?.[1] ?? 0))) + 1; must(await sb.from('job_titles').insert({ code: `J${n}`, name_ar: v.name.trim(), cost_group: v.g }).select('code')); set({ name: '', g: '' }); toast(t('أُضيفت الوظيفة')); reload() }}>
      <Field label={t('اسم الوظيفة')}>{id => <input id={id} value={v.name} onChange={e => set({ ...v, name: e.target.value })} required />}</Field><Field label={t('يُحسب راتبها ضمن')}>{id => <select id={id} value={v.g} onChange={e => set({ ...v, g: e.target.value })} required><option value="">{t('اختر')}</option>{GROUPS.map(([k, l]) => <option key={k} value={k}>{t(l)}</option>)}</select>}</Field></Form></div>
    {data.map(j => <div className="job" key={j.code} role="group" aria-label={j.name_ar}><div><strong>{j.name_ar}</strong><small>{t(GROUPS.find(g => g[0] === j.cost_group)?.[1] ?? '')}</small></div><Confirm label={t('حذف')} ask={`${t('حذف وظيفة')} ${j.name_ar}؟`} run={async () => { const { error } = await sb.from('job_titles').delete().eq('code', j.code); if (error) throw error.code === '23503' ? new Error(t('الوظيفة مستعملة في موظف أو عقد ولا يمكن حذفها')) : error; toast(t('حُذفت الوظيفة')); reload() }} /></div>)}</>}</Dialog>
}
