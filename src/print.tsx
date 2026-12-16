import { useEffect, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Logo, logoUrl } from './ui'
import { sb, must, t } from './lib'
import { useLoad } from './ui'

/** نموذج رسمي للطباعة أو الحفظ PDF من نافذة الطباعة */
export function PrintDoc({ title, number, children, onClose, signs }: { title: string; number?: string; children: ReactNode; onClose: () => void; signs: string[] }) {
  const { data: co } = useLoad(async () => must(await sb.from('company_settings').select('name,phone,address,commercial_register').single()), [])
  useEffect(() => {
    if (!co) return
    const main = document.getElementById('root')!, old = document.title; main.classList.add('print-hide'); document.title = [title, number].filter(Boolean).join(' ')
    const end = () => onClose(); addEventListener('afterprint', end, { once: true }); let i = 0; const img = new Image(); img.src = logoUrl; void img.decode().catch(() => undefined).then(() => { i = window.setTimeout(() => window.print(), 250) })
    return () => { clearTimeout(i); removeEventListener('afterprint', end); main.classList.remove('print-hide'); document.title = old }
  }, [co]) // eslint-disable-line
  if (!co) return null
  return createPortal(<div className="print-only doc"><header><div><h1>{co.name}</h1><p>{[co.address, co.phone, co.commercial_register && `${t('سجل تجاري')} ${co.commercial_register}`].filter(Boolean).join('، ')}</p></div><Logo /></header><h2>{title} {number}</h2>{children}<div className="sign">{signs.map(s => <span key={s}>{s}: ....................</span>)}</div></div>, document.body)
}
