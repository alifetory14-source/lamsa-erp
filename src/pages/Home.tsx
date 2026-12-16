import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import type { LucideIcon } from 'lucide-react'
import { sb, must, t, lyd, num, monthName, today } from '../lib'
import { useAuth } from '../auth'
import { useLoad } from '../ui'
import { alertsOf, type Dash } from './Dashboard'

export type AppIcon = { path: string; title: string; icon: LucideIcon; tone: string }
const clock = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Tripoli', hour: '2-digit', minute: '2-digit' })
const weekday = new Intl.DateTimeFormat('ar', { timeZone: 'Africa/Tripoli', weekday: 'long' })

/** شاشة رئيسية على شكل شاشة الهاتف: ساعة، ملخص، ثم أيقونات الأقسام */
export function Home({ apps }: { apps: AppIcon[] }) {
  const { profile } = useAuth(); const [now, setNow] = useState(() => new Date())
  useEffect(() => { const i = setInterval(() => setNow(new Date()), 5000); return () => clearInterval(i) }, [])
  const iso = today()
  const { data: d, error, reload } = useLoad(async () => must(await sb.rpc('dashboard', { m: `${iso.slice(0, 7)}-01` })) as Dash, [iso.slice(0, 7)])
  const alerts = d ? alertsOf(d).length : 0; const net = d?.pl?.net_profit ?? 0
  return <div className="home">
    <svg className="home-mark" viewBox="0 0 64 64" aria-hidden="true"><path d="M10 48C22 48 41 41 51 20" fill="none" strokeWidth="7" strokeLinecap="round" /><circle cx="51" cy="19" r="7.5" /></svg>
    <h1 className="sr">{t('لوحة التحكم')}</h1>
    <header><time dir="ltr">{clock.format(now)}</time><p>{weekday.format(now)} {Number(iso.slice(8))} {monthName(iso)}</p><p className="hello">{t('مرحباً')} {profile?.full_name}</p></header>
    {error ? <div className="widgets"><button className="widget" onClick={reload}><span>{error}</span><strong>{t('حاول من جديد')}</strong></button></div> : d && <div className="widgets">
      {d.pl && <Link className="widget" to="/finance"><span>{net < 0 ? t('خسارة') : t('صافي ربح')} {monthName(iso)}</span><strong className={net < 0 ? 'neg' : 'pos'}>{lyd(Math.abs(net))}</strong></Link>}
      <Link className="widget" to="/finance"><span>{t('يحتاج انتباهك')}</span><strong>{alerts ? num(alerts) : t('لا شيء')}</strong></Link></div>}
    <nav className="apps" aria-label={t('التطبيقات')}>{apps.map(a => <Link key={a.path} to={a.path}><i style={{ background: a.tone }}><a.icon size={30} strokeWidth={1.8} aria-hidden="true" /></i><span>{t(a.title)}</span></Link>)}</nav>
  </div>
}
