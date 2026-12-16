import { useState } from 'react'
import { loginId, sb, t } from '../lib'
import { useAuth } from '../auth'
import { Field, Form, Mark, Password } from '../ui'

const Shell = ({ children }: { children: React.ReactNode }) => <div className="gate"><div className="gate-brand"><Mark size={132} /><h1>{t('اللمسة المضيئة')}{' '}<br />{t('الأولى')}</h1><p>{t('خدمات النظافة والضيافة')}</p></div><main className="gate-form">{children}</main></div>

export function Login() {
  const [email, setEmail] = useState(''); const [password, setPassword] = useState('')
  return <Shell><h2>{t('تسجيل الدخول')}</h2>
    <Form submit={t('دخول')} onSave={async () => { const { error } = await sb.auth.signInWithPassword({ email: loginId(email), password }); if (error) throw error }}>
      <Field label={t('اسم المستخدم')}>{id => <input id={id} dir="ltr" autoCapitalize="none" autoCorrect="off" spellCheck={false} autoComplete="username" value={email} onChange={e => setEmail(e.target.value)} required />}</Field>
      <Field label={t('كلمة المرور')}>{id => <Password id={id} value={password} onChange={setPassword} auto="current-password" />}</Field>
    </Form><p className="quiet">{t('نسيت كلمة المرور؟ مدير النظام يعيّن لك واحدة جديدة.')}</p></Shell>
}

export function ChangePassword({ askCurrent, onDone }: { askCurrent: boolean; onDone: () => void }) {
  const { profile } = useAuth(); const [old, setOld] = useState(''); const [a, setA] = useState(''); const [b, setB] = useState('')
  return <Form submit={t('حفظ كلمة المرور')} onSave={async () => {
    if (a.length < 10) throw new Error(t('كلمة المرور لا تقل عن 10 خانات'))
    if (a !== b) throw new Error(t('كلمتا المرور غير متطابقتين'))
    if (askCurrent) { const { error } = await sb.auth.signInWithPassword({ email: profile!.email!, password: old }); if (error) throw new Error(t('كلمة المرور الحالية غير صحيحة')) }
    const { error } = await sb.auth.updateUser({ password: a, data: { must_change_password: false } }); if (error) throw error
    setOld(''); setA(''); setB(''); onDone()
  }}>
    {askCurrent && <Field label={t('كلمة المرور الحالية')}>{id => <Password id={id} value={old} onChange={setOld} auto="current-password" />}</Field>}
    <Field label={t('كلمة المرور الجديدة')} hint={t('10 خانات على الأقل')}>{id => <Password id={id} value={a} onChange={setA} auto="new-password" />}</Field>
    <Field label={t('أعد كتابتها')}>{id => <Password id={id} value={b} onChange={setB} auto="new-password" />}</Field>
  </Form>
}
export function FirstPassword() {
  const { reload, signOut } = useAuth()
  return <Shell><h2>{t('اختر كلمة مرور خاصة بك')}</h2><p className="quiet">{t('الكلمة الحالية مؤقتة، ويعرفها مدير النظام.')}</p><ChangePassword askCurrent={false} onDone={() => void reload()} /><button className="link" onClick={() => void signOut()}>{t('خروج')}</button></Shell>
}
export function Inactive({ text }: { text?: string }) {
  const { reload, signOut } = useAuth()
  return <Shell><h2>{text ? t('تعذر فتح النظام') : t('حسابك غير مفعّل')}</h2><p>{text || t('اطلب من مدير النظام تفعيل حسابك وتحديد دورك.')}</p><div className="form-actions"><button className="btn primary" onClick={() => void reload()}>{t('حاول من جديد')}</button><button className="btn" onClick={() => void signOut()}>{t('خروج')}</button></div></Shell>
}
