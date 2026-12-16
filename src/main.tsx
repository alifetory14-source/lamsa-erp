import { useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import { HashRouter, NavLink, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { Building2, ChartColumn, FileText, Handshake, House, IdCard, KeyRound, LogOut, ScrollText, UserRound, UsersRound } from 'lucide-react'
import '@fontsource/ibm-plex-sans-arabic/400.css'; import '@fontsource/ibm-plex-sans-arabic/500.css'; import '@fontsource/ibm-plex-sans-arabic/700.css'; import '@fontsource/alexandria/600.css'
import './styles.css'
import { AuthProvider, useAuth } from './auth'
import { t } from './lib'
import { Loading, Mark, ToastProvider } from './ui'
import { FirstPassword, Inactive, Login } from './pages/Access'
import { Dashboard } from './pages/Dashboard'
import { Clients } from './pages/Clients'
import { Contracts } from './pages/Contracts'
import { Employees } from './pages/Employees'
import { Home } from './pages/Home'
import { Account, Audit, CompanySettings, Permissions, Users } from './pages/Admin'

// كل قسم جديد يُضاف هنا مع صلاحيته، ولا يظهر في القائمة قبل اكتماله
const NAV = [
  { path: '/finance', title: 'المؤشرات المالية', icon: ChartColumn, tone: '#0083A8', el: <Dashboard />, group: 'المالية' },
  { path: '/clients', title: 'العملاء', icon: Handshake, tone: '#A8641B', el: <Clients />, group: 'العمل', module: 'clients' },
  { path: '/contracts', title: 'العقود', icon: FileText, tone: '#2E7D6B', el: <Contracts />, group: 'العمل', module: 'contracts' },
  { path: '/employees', title: 'الموظفون', icon: IdCard, tone: '#3D6FB6', el: <Employees />, group: 'العمل', module: 'employees' },
  { path: '/users', title: 'المستخدمون', icon: UsersRound, tone: '#4E8F3A', el: <Users />, group: 'النظام', module: 'settings' },
  { path: '/permissions', title: 'الأدوار والصلاحيات', icon: KeyRound, tone: '#5B62C4', el: <Permissions />, group: 'النظام', module: 'settings' },
  { path: '/company', title: 'إعدادات الشركة', icon: Building2, tone: '#C4553B', el: <CompanySettings />, group: 'النظام', module: 'settings' },
  { path: '/audit', title: 'سجل التدقيق', icon: ScrollText, tone: '#A44A8E', el: <Audit />, group: 'النظام', module: 'audit' },
]
function App() {
  const { ready, user, profile, failed, can, roleName, company, signOut } = useAuth(); const loc = useLocation()
  useEffect(() => { window.scrollTo(0, 0) }, [loc.pathname])
  if (!ready) return <div className="full"><Loading /></div>
  if (!user) return <Login />
  if (failed) return <Inactive text={failed} />
  if (!profile?.is_active) return <Inactive />
  if (user.user_metadata?.must_change_password) return <FirstPassword />
  const items = NAV.filter(n => !n.module || can(n.module)); const groups = [...new Set(items.map(n => n.group))]
  const home = loc.pathname === '/', here = items.find(n => n.path === loc.pathname)?.title ?? 'حسابي'
  const apps = [...items, { path: '/account', title: 'حسابي', icon: UserRound, tone: '#8A6A12' }]
  return <div className={home ? 'shell at-home' : 'shell'}><a className="skip" href="#main" onClick={e => { e.preventDefault(); document.getElementById('main')?.focus() }}>{t('إلى المحتوى')}</a>
    <header className="top"><NavLink className="icon-btn" to="/" aria-label={t('الرئيسية')}><House size={22} /></NavLink><span>{t(here)}</span><Mark size={30} /></header>
    <aside className="side"><div className="brand"><Mark size={44} /><strong>{company}</strong></div>
      <nav aria-label={t('الأقسام')}><NavLink to="/" end><House size={19} aria-hidden="true" />{t('الرئيسية')}</NavLink>{groups.map(g => <div key={g}>{g && <h2>{t(g)}</h2>}{items.filter(n => n.group === g).map(n => <NavLink key={n.path} to={n.path} end><n.icon size={19} aria-hidden="true" />{t(n.title)}</NavLink>)}</div>)}</nav>
      <div className="me"><NavLink to="/account"><UserRound size={19} aria-hidden="true" /><span>{profile.full_name}<small>{roleName}</small></span></NavLink><button className="icon-btn" onClick={() => void signOut()} aria-label={t('خروج')} title={t('خروج')}><LogOut size={19} /></button></div></aside>
    {home && <button className="home-out icon-btn" onClick={() => void signOut()} aria-label={t('خروج')}><LogOut size={20} /></button>}
    <main id="main" tabIndex={-1}><Routes><Route path="/" element={<Home apps={apps} />} />{items.map(n => <Route key={n.path} path={n.path} element={n.el} />)}<Route path="/account" element={<Account />} /><Route path="*" element={<Navigate to="/" replace />} /></Routes></main></div>
}
createRoot(document.getElementById('root')!).render(<HashRouter><ToastProvider><AuthProvider><App /></AuthProvider></ToastProvider></HashRouter>)
