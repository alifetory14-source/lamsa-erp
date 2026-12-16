import { useState } from 'react'
import { Plus } from 'lucide-react'
import { sb, must, t, nextCode, num } from '../lib'
import { useAuth } from '../auth'
import { Confirm, DataTable, Dialog, Failed, Field, Form, Loading, useLoad, useToast } from '../ui'

type Site = { id: number; client_id: number; name: string; address: string | null }
type Client = { id: number; code: string; name: string; contact_person: string | null; phone: string | null; email: string | null; address: string | null; notes: string | null; is_active: boolean; client_sites: Site[] }
export function Clients() {
  const edit = useAuth().can('clients', 'can_edit'); const toast = useToast(); const [open, setOpen] = useState<number | 'new' | null>(null)
  const { data, error, reload } = useLoad(async () => must(await sb.from('clients').select('*,client_sites(*)').order('name')) as Client[], [])
  if (error) return <Failed text={error} retry={reload} />
  if (!data) return <Loading />
  const cur = data.find(c => c.id === open)
  return <><div className="page-head"><h1>{t('العملاء')}</h1></div>
    <DataTable rows={data} rowKey={c => String(c.id)} placeholder={t('ابحث بالاسم أو الهاتف')} empty={t('لا يوجد عملاء. ابدأ بإضافة المؤسسة المتعاقد معها.')}
      filters={[{ label: t('كل الحالات'), options: [['1', t('نشط')], ['0', t('موقوف')]], test: (c, v) => c.is_active === (v === '1') }]}
      columns={[{ key: 'name', title: t('المؤسسة'), value: c => c.name, cell: c => <strong>{c.name}</strong> }, { key: 'code', title: t('الكود'), value: c => c.code }, { key: 'who', title: t('المسؤول'), value: c => c.contact_person ?? '' }, { key: 'phone', title: t('الهاتف'), value: c => c.phone ?? '', cell: c => <span dir="ltr">{c.phone}</span> },
        { key: 'sites', title: t('المواقع'), value: c => c.client_sites.length, cell: c => num(c.client_sites.length) }, { key: 'st', title: t('الحالة'), value: c => c.is_active ? t('نشط') : t('موقوف'), cell: c => <span className={c.is_active ? 'tag ok' : 'tag off'}>{c.is_active ? t('نشط') : t('موقوف')}</span> },
        { key: 'a', title: t('إجراءات'), sort: false, value: () => '', cell: c => <button className="link" onClick={() => setOpen(c.id)}>{edit ? t('فتح وتعديل') : t('فتح')}</button> }]}
      action={edit && <button className="btn primary" onClick={() => setOpen('new')}><Plus size={18} />{t('إضافة عميل')}</button>} />
    {(open === 'new' || cur) && <Dialog wide title={cur?.name ?? t('إضافة عميل')} onClose={() => setOpen(null)}>
      <ClientForm key={cur?.id ?? 'new'} init={cur} code={nextCode('C', data.map(c => c.code))} edit={edit} onDone={id => { toast(cur ? t('حُفظ التعديل') : t('أُضيف العميل')); reload(); setOpen(cur ? null : id) }} />
      {cur && <Sites c={cur} edit={edit} changed={reload} />}
      {cur && edit && <div className="actions"><Confirm label={t('حذف العميل')} ask={t('يُحذف العميل ومواقعه نهائياً. لا يمكن حذف عميل له عقد.')} run={async () => {
        if (must(await sb.from('contracts').select('id').eq('client_id', cur.id).limit(1)).length) throw new Error(t('للعميل عقود مسجلة. أوقفه بدلاً من حذفه.'))
        must(await sb.from('client_sites').delete().eq('client_id', cur.id).select('id')); must(await sb.from('clients').delete().eq('id', cur.id).select('id')); toast(t('حُذف العميل')); setOpen(null); reload() }} /></div>}</Dialog>}</>
}
function ClientForm({ init, code, edit, onDone }: { init?: Client; code: string; edit: boolean; onDone: (id: number) => void }) {
  const [v, set] = useState({ code: init?.code ?? code, name: init?.name ?? '', contact_person: init?.contact_person ?? '', phone: init?.phone ?? '', email: init?.email ?? '', address: init?.address ?? '', notes: init?.notes ?? '', is_active: init?.is_active ?? true })
  const f = (k: 'code' | 'name' | 'contact_person' | 'phone' | 'email' | 'address') => ({ value: v[k], onChange: (e: React.ChangeEvent<HTMLInputElement>) => set({ ...v, [k]: e.target.value }) })
  return <Form submit={init ? t('حفظ التعديل') : t('إضافة عميل')} disabled={!edit} onSave={async () => {
    const row = { ...v, code: v.code.trim(), name: v.name.trim(), contact_person: v.contact_person || null, phone: v.phone || null, email: v.email || null, address: v.address || null, notes: v.notes || null }
    const r = must(await (init ? sb.from('clients').update(row).eq('id', init.id) : sb.from('clients').insert(row)).select('id')); if (!r.length) throw { code: '42501' }; onDone(r[0].id) }}>
    <div className="cols"><Field label={t('اسم المؤسسة')}>{id => <input id={id} {...f('name')} required />}</Field><Field label={t('الكود')}>{id => <input id={id} dir="ltr" {...f('code')} required />}</Field>
      <Field label={t('الشخص المسؤول')}>{id => <input id={id} {...f('contact_person')} />}</Field><Field label={t('الهاتف')}>{id => <input id={id} dir="ltr" type="tel" {...f('phone')} />}</Field>
      <Field label={t('البريد')}>{id => <input id={id} dir="ltr" type="email" {...f('email')} />}</Field><Field label={t('العنوان')}>{id => <input id={id} {...f('address')} />}</Field></div>
    <Field label={t('ملاحظات')}>{id => <textarea id={id} value={v.notes} onChange={e => set({ ...v, notes: e.target.value })} />}</Field>
    {init && <label className="check"><input type="checkbox" checked={v.is_active} onChange={e => set({ ...v, is_active: e.target.checked })} />{t('عميل نشط')}</label>}</Form>
}
function Sites({ c, edit, changed }: { c: Client; edit: boolean; changed: () => void }) {
  const [name, setName] = useState(''); const [address, setAddress] = useState('')
  return <><h3>{t('مواقع العمل')}</h3>{c.client_sites.length ? <div className="table-scroll"><table><tbody>{c.client_sites.map(s => <tr key={s.id}><td><strong>{s.name}</strong></td><td>{s.address}</td><td className="n">{edit && <Confirm label={t('حذف الموقع')} ask={`${t('حذف')} ${s.name}؟`} run={async () => { must(await sb.from('client_sites').delete().eq('id', s.id).select('id')); changed() }} />}</td></tr>)}</tbody></table></div> : <p className="quiet">{t('أضف المباني أو الفروع إذا كان العمل في أكثر من مكان.')}</p>}
    {edit && <div className="inline"><Form submit={t('إضافة موقع')} onSave={async () => { must(await sb.from('client_sites').insert({ client_id: c.id, name: name.trim(), address: address || null }).select('id')); setName(''); setAddress(''); changed() }}><div className="inline-form"><Field label={t('اسم الموقع')}>{id => <input id={id} value={name} onChange={e => setName(e.target.value)} required />}</Field><Field label={t('عنوان الموقع')}>{id => <input id={id} value={address} onChange={e => setAddress(e.target.value)} />}</Field></div></Form></div>}</>
}
