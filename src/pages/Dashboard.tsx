import { useEffect, useState } from 'react'
import { sb, must, t, num, lyd, day, monthLabel, monthName, today } from '../lib'
import { Failed, Loading, useLoad } from '../ui'

type PL = Record<'revenue' | 'other_income' | 'staff_salaries' | 'manager_salary' | 'cleaning_materials' | 'hospitality' | 'admin' | 'other' | 'net_profit', number>
type Trend = { month: string; income: number; cost: number }
export type Dash = {
  month: string; pl?: PL; year?: PL; trend?: Trend[]; receivables?: { total: number; overdue: number; overdue_count: number }
  cash?: { name: string; balance: number }[]; payroll_due?: number; contracts?: { active: number; monthly: number }
  ending?: { no: string; client: string; end_date: string; days: number }[]; employees?: number
  low_stock?: { name: string; unit: string; qty: number; level: number }[]; tasks?: { today: number; late: number }; complaints?: number
  pending: Partial<Record<'invoices' | 'expenses' | 'payroll' | 'purchases' | 'leaves', number>>
}
const COSTS = [['staff_salaries', 'رواتب العاملين'], ['manager_salary', 'راتب المدير'], ['cleaning_materials', 'مواد النظافة'], ['hospitality', 'الضيافة'], ['admin', 'مصروفات إدارية'], ['other', 'مصروفات أخرى']] as const
const PENDING = { invoices: 'فواتير', expenses: 'مصروفات', payroll: 'كشوف رواتب', purchases: 'أوامر شراء', leaves: 'طلبات إجازة' } as const

function DinarPath({ pl, month }: { pl: PL; month: string }) {
  const income = pl.revenue + pl.other_income, net = pl.net_profit, cost = income - net
  const share = (v: number) => income > 0 ? `${(v / income * 100).toFixed(1).replace(/\.0$/, '')}%` : '—'
  const total = Math.max(income, cost)
  return <section className="path">
    <h2>{t('أين ذهب إيراد')} {monthLabel(month)}</h2>
    <div className="path-figs"><div><span>{t('الإيراد')}</span><strong>{lyd(income)}</strong></div><div><span>{t('التكلفة')}</span><strong>{lyd(cost)}</strong></div>
      <div className={net < 0 ? 'loss' : 'gain'}><span>{net < 0 ? t('خسارة') : t('صافي الربح')}</span><strong>{lyd(Math.abs(net))}</strong></div></div>
    <div className="path-bar" aria-hidden="true">{total > 0 && <>
      {COSTS.map(([k], i) => pl[k] > 0 && <i key={k} className={`c${i + 1}`} style={{ flexGrow: pl[k] / total }} />)}
      {net > 0 && <i className="light" style={{ flexGrow: net / total }} />}</>}</div>
    {total === 0 ? <p className="quiet">{t('لا توجد فواتير أو مصروفات معتمدة في هذا الشهر.')}</p> :
      <table className="path-key"><thead><tr><th>{t('البند')}</th><th className="n">{t('المبلغ (د.ل)')}</th><th className="n">{t('من الإيراد')}</th></tr></thead><tbody>
        {COSTS.map(([k, l], i) => <tr key={k}><td><b className={`dot c${i + 1}`} />{t(l)}</td><td className="n">{num(pl[k])}</td><td className="n">{share(pl[k])}</td></tr>)}
        <tr className="sum"><td>{net >= 0 ? <><b className="dot light" />{t('صافي الربح')}</> : t('خسارة')}</td><td className="n">{num(net)}</td><td className="n">{share(net)}</td></tr></tbody></table>}
  </section>
}

function TrendChart({ rows: all }: { rows: Trend[] }) {
  const [small, setSmall] = useState(() => matchMedia('(max-width:600px)').matches)
  useEffect(() => { const m = matchMedia('(max-width:600px)'); const f = () => setSmall(m.matches); m.addEventListener('change', f); return () => m.removeEventListener('change', f) }, [])
  const rows = small ? all.slice(-6) : all, title = small ? t('الإيراد والتكلفة، آخر 6 أشهر') : t('الإيراد والتكلفة، آخر 12 شهراً')
  const [on, setOn] = useState<number | null>(null); const [table, setTable] = useState(false)
  const W = small ? 360 : 720, H = 220, L = 64, B = 30, T = 12; const raw = Math.max(...rows.flatMap(r => [r.income, r.cost]))
  if (raw <= 0) return <section><h2>{title}</h2><p className="quiet">{t('يظهر الرسم بعد اعتماد أول فاتورة أو مصروف.')}</p></section>
  const pow = 10 ** Math.floor(Math.log10(raw)); const step = [0.25, 0.5, 1, 2, 2.5].map(x => x * pow).find(s => raw / s <= 4) ?? pow * 2.5; const top = Math.ceil(raw / step) * step
  const y = (v: number) => T + (H - T - B) * (1 - v / top), slot = (W - L) / rows.length, bw = 16
  const x = (i: number) => W - L - slot * (i + 1) // الأقدم يميناً
  const bar = (bx: number, v: number, c: string) => { const h = y(0) - y(v), r = Math.min(4, h); return v > 0 && <path className={c} d={`M${bx} ${y(0)}v${-(h - r)}q0 ${-r} ${r} ${-r}h${bw - 2 * r}q${r} 0 ${r} ${r}v${h - r}z`} /> }
  return <section className="trend"><div className="head"><h2>{title}</h2><button className="link" onClick={() => setTable(!table)}>{table ? t('عرض الرسم') : t('عرض كجدول')}</button></div>
    {table ? <table><thead><tr><th>{t('الشهر')}</th><th className="n">{t('الإيراد')}</th><th className="n">{t('التكلفة')}</th></tr></thead><tbody>{all.map(r => <tr key={r.month}><td>{monthLabel(r.month)}</td><td className="n">{num(r.income)}</td><td className="n">{num(r.cost)}</td></tr>)}</tbody></table> : <>
      <div className="legend"><span><b className="dot light" />{t('الإيراد')}</span><span><b className="dot c1" />{t('التكلفة')}</span></div>
      <div className="plot"><svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={t('أعمدة الإيراد والتكلفة لكل شهر')} onMouseLeave={() => setOn(null)}>
        {Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step).map(v => <g key={v}><line x1={0} x2={W - L} y1={y(v)} y2={y(v)} className="grid" /><text x={W} y={y(v) + 4} textAnchor="start" className="tick">{num(v)}</text></g>)}
        {rows.map((r, i) => { const cx = x(i) + slot / 2; return <g key={r.month}>{on === i && <rect x={x(i)} y={T} width={slot} height={H - T - B} className="hover" />}{bar(cx + 1, r.income, 'f-light')}{bar(cx - bw - 1, r.cost, 'f-c1')}
          <text x={cx} y={H - 10} textAnchor="middle" className="tick">{monthName(r.month)}</text><rect x={x(i)} y={0} width={slot} height={H} fill="transparent" tabIndex={0} aria-label={`${monthLabel(r.month)}: ${t('الإيراد')} ${num(r.income)}، ${t('التكلفة')} ${num(r.cost)}`} onMouseEnter={() => setOn(i)} onFocus={() => setOn(i)} onBlur={() => setOn(null)} onClick={() => setOn(i)} /></g> })}</svg></div>
      <p className="readout" aria-live="polite">{on !== null ? <><strong>{monthLabel(rows[on].month)}</strong><span>{t('الإيراد')} {num(rows[on].income)}</span><span>{t('التكلفة')} {num(rows[on].cost)}</span><span>{t('الصافي')} {num(rows[on].income - rows[on].cost)}</span></> : <span>{t('المس أي شهر لعرض أرقامه')}</span>}</p></>}
  </section>
}

export function alertsOf(d: Dash) {
  const alerts: [string, string][] = []
  Object.entries(d.pending).forEach(([k, n]) => n && alerts.push([t('بانتظار الاعتماد'), `${n} ${t(PENDING[k as keyof typeof PENDING])}`]))
  d.ending?.forEach(c => alerts.push([c.days < 0 ? t('عقد منتهٍ') : t('عقد يقترب من نهايته'), `${c.client}، ${t('عقد')} \u2068${c.no}\u2069، ${t('ينتهي')} \u2068${day(c.end_date)}\u2069`]))
  d.low_stock?.forEach(i => alerts.push([t('مخزون عند حد الطلب'), `${i.name}: ${num(i.qty)} ${i.unit}`]))
  if (d.tasks?.late) alerts.push([t('مهام متأخرة'), num(d.tasks.late)])
  if (d.complaints) alerts.push([t('شكاوى مفتوحة'), num(d.complaints)])
  return alerts
}

export function Dashboard() {
  const [month, setMonth] = useState(today().slice(0, 7))
  const { data: d, error, loading, reload } = useLoad(async () => must(await sb.rpc('dashboard', { m: `${month}-01` })) as Dash, [month])
  if (error) return <Failed text={error} retry={reload} />
  if (!d) return <Loading />
  const money: [string, number, string?][] = []
  if (d.receivables) { money.push([t('مستحق على العملاء'), d.receivables.total]); money.push([t('منه متأخر السداد'), d.receivables.overdue, d.receivables.overdue > 0 ? 'warn' : '']) }
  if (d.payroll_due !== undefined) money.push([t('رواتب معتمدة لم تُدفع'), d.payroll_due])
  d.cash?.forEach(c => money.push([c.name, c.balance]))
  const alerts = alertsOf(d)
  const facts: [string, string][] = []
  if (d.contracts) { facts.push([t('العقود السارية'), num(d.contracts.active)]); facts.push([t('قيمتها الشهرية'), lyd(d.contracts.monthly)]) }
  if (d.employees !== undefined) facts.push([t('الموظفون'), num(d.employees)])
  if (d.tasks) facts.push([t('مهام اليوم'), num(d.tasks.today)])
  return <div className={loading ? 'dash dim' : 'dash'}>
    <div className="page-head"><h1>{t('المؤشرات المالية')}</h1><label className="month">{t('الشهر')}<input type="month" value={month} min="2020-01" max="2099-12" onChange={e => e.target.value && setMonth(e.target.value)} /></label></div>
    {facts.length > 0 && <dl className="facts">{facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>}
    <div className="dash-grid"><div className="main-col">{d.pl && <DinarPath pl={d.pl} month={d.month} />}{d.trend && <TrendChart rows={d.trend} />}</div>
      <aside>
        <section><h2>{t('يحتاج انتباهك')}</h2>{alerts.length ? <ul className="alerts">{alerts.map(([k, v], i) => <li key={i}><strong>{k}</strong><span>{v}</span></li>)}</ul> : <p className="quiet">{t('لا يوجد شيء معلّق.')}</p>}</section>
        {money.length > 0 && <section><h2>{t('الموقف المالي الآن')}</h2><dl className="money">{money.map(([k, v, c]) => <div key={k} className={c}><dt>{k}</dt><dd>{lyd(v)}</dd></div>)}</dl></section>}
        {d.year && <section><h2>{t('سنة')} {d.month.slice(0, 4)}</h2><dl className="money"><div><dt>{t('الإيراد')}</dt><dd>{lyd(d.year.revenue + d.year.other_income)}</dd></div><div><dt>{t('التكلفة')}</dt><dd>{lyd(d.year.revenue + d.year.other_income - d.year.net_profit)}</dd></div><div className="total"><dt>{d.year.net_profit < 0 ? t('خسارة') : t('صافي الربح')}</dt><dd>{lyd(Math.abs(d.year.net_profit))}</dd></div></dl></section>}
      </aside></div></div>
}
