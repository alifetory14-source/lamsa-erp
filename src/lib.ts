import { createClient } from '@supabase/supabase-js'

export const sb = createClient(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_KEY)

// نصوص الواجهة بالعربية. عند إضافة الإنجليزية يُملأ هذا القاموس وتُغيَّر اللغة من مكان واحد.
const dictionary: Record<string, string> = {}
export const t = (ar: string) => dictionary[ar] ?? ar

const nf = new Intl.NumberFormat('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 3 })
export const num = (v: number | string | null | undefined) => nf.format(Number(v ?? 0))
export const lyd = (v: number | string | null | undefined) => `${num(v)} ${t('د.ل')}`
const MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر']
export const monthName = (iso: string) => MONTHS[Number(iso.slice(5, 7)) - 1]
export const monthLabel = (iso: string) => `${monthName(iso)} ${iso.slice(0, 4)}`
export const day = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`
const tz = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Tripoli', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })
export const dateTime = (iso: string) => `\u2066${tz.format(new Date(iso)).replace(',', '')}\u2069`
export const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Tripoli' }).format(new Date())

// رسائل القاعدة المكتوبة بالعربية تظهر كما هي، والباقي يُترجم
export function errorText(e: unknown): string {
  const x = e as { message?: string; code?: string }
  const m = x?.message ?? ''
  if (/[؀-ۿ]/.test(m)) return m
  if (/Invalid login credentials/i.test(m)) return t('البريد أو كلمة المرور غير صحيحة')
  if (x?.code === '23505') return t('القيمة مسجلة من قبل')
  if (x?.code === '23503') return t('لا يمكن الحذف، السجل مرتبط ببيانات أخرى')
  if (x?.code === '23514') return t('قيمة غير مقبولة في أحد الحقول')
  if (x?.code === '42501') return t('ليس لديك صلاحية لهذه العملية')
  if (/rate limit/i.test(m)) return t('محاولات كثيرة، انتظر قليلاً ثم حاول من جديد')
  if (/different from the old/i.test(m)) return t('كلمة المرور الجديدة نفس القديمة')
  if (/fetch|network/i.test(m)) return t('تعذر الاتصال بالخادم، تحقق من الإنترنت')
  return t('تعذر تنفيذ العملية، حاول من جديد')
}
export function must<T>(r: { data: T; error: unknown }): NonNullable<T> {
  if (r.error) throw r.error
  return r.data as NonNullable<T>
}
export async function manageUser(body: Record<string, string>) {
  const { data, error } = await sb.functions.invoke('admin-users', { body })
  if (error) {
    const j = await (error as { context?: Response }).context?.json?.().catch(() => null)
    throw new Error(j?.error ?? error.message)
  }
  return data
}
const AR = '٠١٢٣٤٥٦٧٨٩'
/** يقبل الأرقام العربية والفواصل كما تكتبها لوحة مفاتيح الهاتف */
export const latin = (s: string) => s.replace(/[٠-٩]/g, d => String(AR.indexOf(d))).replace(/٫/g, '.').replace(/[,٬،\s]/g, '')
export function nextCode(prefix: string, used: string[]) {
  const n = Math.max(0, ...used.map(u => u.startsWith(`${prefix}-`) ? Number(u.slice(prefix.length + 1)) || 0 : 0))
  return `${prefix}-${String(n + 1).padStart(3, '0')}`
}
export type Role = { code: string; name_ar: string }
export type Perm = { role_code: string; module_code: string; can_view: boolean; can_edit: boolean; can_approve: boolean }
export type Profile = { id: string; full_name: string; email: string | null; role_code: string | null; is_active: boolean; created_at: string }
