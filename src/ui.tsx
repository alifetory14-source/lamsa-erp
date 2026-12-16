import { createContext, useContext, useEffect, useId, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { ArrowDown, ArrowUp, ChevronsUpDown, Eye, EyeOff, Search, X } from 'lucide-react'
import { errorText, latin, num, t } from './lib'
import logo from './assets/logo.webp'
import emblem from './assets/emblem.webp'
export { logo as logoUrl }

export const Logo = () => <img src={logo} width={993} height={654} alt={t('اللمسة المضيئة للتنظيف والتعقيم')} />
export const Emblem = () => <img src={emblem} alt="" />

const ToastCtx = createContext<(m: string, bad?: boolean) => void>(() => {})
export const useToast = () => useContext(ToastCtx)
export function ToastProvider({ children }: { children: ReactNode }) {
  const [msg, setMsg] = useState<{ m: string; bad?: boolean } | null>(null)
  const timer = useRef(0)
  const show = (m: string, bad?: boolean) => { setMsg({ m, bad }); clearTimeout(timer.current); timer.current = window.setTimeout(() => setMsg(null), 4500) }
  return <ToastCtx.Provider value={show}>{children}<div className="toast-zone" role="status" aria-live="polite">{msg && <div className={`toast ${msg.bad ? 'bad' : ''}`}>{msg.m}</div>}</div></ToastCtx.Provider>
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: (id: string) => ReactNode }) {
  const id = useId()
  return <div className="field"><label htmlFor={id}>{label}</label>{children(id)}{hint && <small>{hint}</small>}</div>
}
export function Password({ id, value, onChange, auto, optional }: { optional?: boolean; id: string; value: string; onChange: (v: string) => void; auto: string }) {
  const [show, setShow] = useState(false)
  return <div className="pass"><input id={id} dir="ltr" type={show ? 'text' : 'password'} value={value} onChange={e => onChange(e.target.value)} autoComplete={auto} required={!optional} />
    <button type="button" className="icon-btn" onClick={() => setShow(!show)} aria-label={show ? t('إخفاء كلمة المرور') : t('إظهار كلمة المرور')}>{show ? <EyeOff size={18} /> : <Eye size={18} />}</button></div>
}

/** مبلغ أو عدد: يحفظ رقماً لاتينياً مهما كانت لوحة المفاتيح */
export function NumberInput({ id, value, onChange, decimals = 3, label, required = true }: { id?: string; value: string; onChange: (v: string) => void; decimals?: number; label?: string; required?: boolean }) {
  const ok = new RegExp(decimals ? `^\\d{0,10}(\\.\\d{0,${decimals}})?$` : '^\\d{0,6}$')
  return <input id={id} dir="ltr" inputMode={decimals ? 'decimal' : 'numeric'} value={value} aria-label={label} required={required} onChange={e => { const v = latin(e.target.value); if (ok.test(v)) onChange(v) }} />
}
/** زر عملية لا رجعة فيها: يطلب التأكيد في مكانه */
export function Confirm({ label, ask, run, danger = true }: { label: string; ask: string; run: () => Promise<void>; danger?: boolean }) {
  const [open, setOpen] = useState(false); const [busy, setBusy] = useState(false); const [err, setErr] = useState('')
  if (!open) return <button type="button" className={danger ? 'btn danger' : 'btn primary'} onClick={() => setOpen(true)}>{label}</button>
  return <div className="confirm" role="group" aria-label={label}><p>{ask}</p>{err && <p className="form-error" role="alert">{err}</p>}<div><button type="button" className={danger ? 'btn danger solid' : 'btn primary'} disabled={busy} onClick={async () => { setBusy(true); setErr(''); try { await run() } catch (e) { setErr(errorText(e)); setBusy(false) } }}>{label}</button><button type="button" className="btn" disabled={busy} onClick={() => { setOpen(false); setErr('') }}>{t('تراجع')}</button></div></div>
}

export function Tabs({ items, value, onChange }: { items: [string, string][]; value: string; onChange: (v: string) => void }) {
  return items.length < 2 ? null : <div className="tabs" role="tablist">{items.map(([k, l]) => <button key={k} role="tab" aria-selected={k === value} onClick={() => onChange(k)}>{l}</button>)}</div>
}
export function MonthPick({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return <label className="month">{t('الشهر')}<input type="month" value={value} min="2020-01" max="2099-12" onChange={e => /^\d{4}-\d{2}$/.test(e.target.value) && onChange(e.target.value)} /></label>
}
/** زر يفتح سبب الإلغاء وتاريخه ثم ينفذ */
export function Undo({ label, ask, run, date }: { label: string; ask: string; run: (why: string, date: string) => Promise<void>; date?: string }) {
  const [open, setOpen] = useState(false); const [why, setWhy] = useState(''); const [d, setD] = useState(date ?? '')
  if (!open) return <button type="button" className="link bad" onClick={() => setOpen(true)}>{label}</button>
  return <div className="inline undo"><p>{ask}</p><Form submit={label} extra={<button type="button" className="btn" onClick={() => setOpen(false)}>{t('تراجع')}</button>} onSave={() => run(why, d)}><div className="inline-form"><Field label={t('السبب')}>{id => <input id={id} value={why} onChange={e => setWhy(e.target.value)} required />}</Field>{date !== undefined && <Field label={t('تاريخ الإلغاء')}>{id => <input id={id} type="date" value={d} onChange={e => setD(e.target.value)} required />}</Field>}</div></Form></div>
}

/** نموذج يتولى حالة الحفظ ورسالة الخطأ */
export function Form({ onSave, submit, children, extra, disabled, idle, plain }: { plain?: boolean; onSave: () => Promise<void>; submit: string; children: ReactNode; extra?: ReactNode; disabled?: boolean; idle?: boolean }) {
  const [busy, setBusy] = useState(false); const [err, setErr] = useState('')
  async function go(e: FormEvent) {
    e.preventDefault(); if (busy) return
    setBusy(true); setErr('')
    try { await onSave() } catch (x) { setErr(errorText(x)) } finally { setBusy(false) }
  }
  return <form onSubmit={go}><fieldset disabled={busy || disabled}>{children}</fieldset>{err && <p className="form-error" role="alert">{err}</p>}
    <div className="form-actions"><button className={plain ? 'btn' : 'btn primary'} disabled={busy || disabled || idle}>{busy ? t('لحظة…') : submit}</button>{extra}</div></form>
}

export function Dialog({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { const d = ref.current!; if (!d.open) d.showModal(); return () => d.close() }, [])
  return <dialog ref={ref} className={wide ? 'wide' : undefined} aria-label={title} onCancel={e => { e.preventDefault(); onClose() }}>
    <header><h2>{title}</h2><button type="button" className="icon-btn" onClick={onClose} aria-label={t('إغلاق')}><X size={20} /></button></header>{children}</dialog>
}

export function Loading() { return <div className="state" role="status"><span className="spin" />{t('جارٍ التحميل…')}</div> }
export function Failed({ text, retry }: { text: string; retry: () => void }) { return <div className="state"><p>{text}</p><button className="btn" onClick={retry}>{t('حاول من جديد')}</button></div> }

export function useLoad<T>(fn: () => Promise<T>, deps: unknown[]) {
  const [s, set] = useState<{ data?: T; error?: string; loading: boolean }>({ loading: true }); const [n, setN] = useState(0)
  useEffect(() => { let live = true; set(p => ({ ...p, error: undefined, loading: true })); fn().then(data => live && set({ data, loading: false }), e => live && set({ error: errorText(e), loading: false })); return () => { live = false } }, [...deps, n]) // eslint-disable-line
  return { ...s, reload: () => setN(x => x + 1) }
}

export type Column<T> = { key: string; title: string; value: (r: T) => string | number; cell?: (r: T) => ReactNode; numeric?: boolean; sort?: boolean }
export type Filter<T> = { label: string; options: [string, string][]; test: (r: T, v: string) => boolean }
/** جدول موحد: بحث وفرز وتصفية وترقيم صفحات. على الهاتف يتحول كل صف إلى بطاقة */
export function DataTable<T>({ rows, columns, rowKey, filters = [], placeholder, empty, action, pageSize = 25 }:
  { rows: T[]; columns: Column<T>[]; rowKey: (r: T) => string; filters?: Filter<T>[]; placeholder: string; empty: string; action?: ReactNode; pageSize?: number }) {
  const [q, setQ] = useState(''); const [f, setF] = useState<string[]>(filters.map(() => '')); const [page, setPage] = useState(0)
  const [sort, setSort] = useState<{ key: string; dir: 1 | -1 } | null>(null)
  const norm = (s: string) => s.toLowerCase().replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/[ً-ْ]/g, '')
  const shown = useMemo(() => {
    const words = norm(q).split(/\s+/).filter(Boolean)
    let r = rows.filter(x => { const hay = norm(columns.map(c => c.value(x)).join(' ')); return words.every(w => hay.includes(w)) && filters.every((ft, i) => !f[i] || ft.test(x, f[i])) })
    const c = sort && columns.find(c => c.key === sort.key)
    if (c) r = [...r].sort((a, b) => { const x = c.value(a), y = c.value(b); return (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'ar', { numeric: true })) * sort!.dir })
    return r
  }, [rows, q, f, sort, columns, filters])
  const pages = Math.max(1, Math.ceil(shown.length / pageSize)); const p = Math.min(page, pages - 1)
  return <section className="table-box">
    <div className="table-tools">
      <div className="search"><Search size={18} aria-hidden="true" /><input type="search" value={q} onChange={e => { setQ(e.target.value); setPage(0) }} placeholder={placeholder} aria-label={placeholder} /></div>
      {filters.map((ft, i) => <select key={ft.label} aria-label={ft.label} value={f[i]} onChange={e => { setF(f.map((v, j) => j === i ? e.target.value : v)); setPage(0) }}><option value="">{ft.label}</option>{ft.options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>)}
      {action}
    </div>
    {shown.length === 0 ? <p className="state">{rows.length ? t('لا توجد نتائج مطابقة للبحث') : empty}</p> :
      <div className="table-scroll"><table><thead><tr>{columns.map(c => <th key={c.key} className={c.numeric ? 'n' : ''} aria-sort={sort?.key === c.key ? (sort.dir === 1 ? 'ascending' : 'descending') : undefined}>
        {c.sort === false ? <span>{c.title}</span> : <button onClick={() => setSort(sort?.key === c.key ? (sort.dir === 1 ? { key: c.key, dir: -1 } : null) : { key: c.key, dir: 1 })}>{c.title}{sort?.key !== c.key ? <ChevronsUpDown size={14} /> : sort.dir === 1 ? <ArrowUp size={14} /> : <ArrowDown size={14} />}</button>}</th>)}</tr></thead>
        <tbody>{shown.slice(p * pageSize, (p + 1) * pageSize).map(r => <tr key={rowKey(r)}>{columns.map(c => <td key={c.key} data-label={c.title} className={c.numeric ? 'n' : ''}>{c.cell ? c.cell(r) : c.value(r)}</td>)}</tr>)}</tbody></table></div>}
    <footer><span>{num(shown.length)} {t('سجل')}</span>{pages > 1 && <nav aria-label={t('الصفحات')}><button className="btn" disabled={p === 0} onClick={() => setPage(p - 1)}>{t('السابق')}</button><span>{p + 1} {t('من')} {pages}</span><button className="btn" disabled={p >= pages - 1} onClick={() => setPage(p + 1)}>{t('التالي')}</button></nav>}</footer>
  </section>
}
