import { createClient } from '@supabase/supabase-js'

export const sb = createClient(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_KEY)

// نصوص الواجهة بالعربية. عند إضافة الإنجليزية يُملأ هذا القاموس وتُغيَّر اللغة من مكان واحد.
const dictionary: Record<string, string> = {}
export const t = (ar: string) => dictionary[ar] ?? ar

const nf = new Intl.NumberFormat('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 3 })
export const num = (v: number | string | null | undefined) => { const s = nf.format(Number(v ?? 0)); return s.startsWith('-') ? `\u200E${s}` : s }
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
  if (/[؀-ۿ]/.test(m)) return m.replace(/\d+\.\d{3}\b/g, x => num(x)) // 50.000 تُقرأ خمسين ألفاً، فتُعرض 50
  if (/Invalid login credentials/i.test(m)) return t('اسم المستخدم أو كلمة المرور غير صحيحة')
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
// الدخول باسم مستخدم. النطاق .invalid محجوز دولياً ولا يستقبل بريداً، فلا يمكن لأحد طلب استعادة كلمة المرور بالبريد
const LOGIN_DOMAIN = '@user.lamsa-erp.invalid'
export const loginId = (name: string) => { const n = latin(name).toLowerCase(); return n.includes('@') ? n : n + LOGIN_DOMAIN }
export const userName = (email: string | null | undefined) => (email ?? '').replace(LOGIN_DOMAIN, '')
export async function rpc<T = unknown>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await sb.rpc(name, args)
  if (error) throw error
  return data as T
}
export const monthEnd = (ym: string) => { const [y, m] = ym.split('-').map(Number); return `${ym}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}` }
/** تاريخ افتراضي داخل الشهر المختار: اليوم إن كان فيه، وإلا آخر الشهر */
export const dateIn = (ym: string) => today().startsWith(ym) ? today() : monthEnd(ym)
export type ContractRef = { id: number; contract_no: string; title: string; client_id: number; client: string; status: string; start_date: string; last_date: string }
export const contractList = () => rpc<ContractRef[]>('contract_list')
export const contractName = (list: ContractRef[], id: number | null) => { const c = list.find(x => x.id === id); return c ? `${c.client}، ${c.contract_no}` : t('إدارة الشركة') }
export type Cash = { id: number; name: string; kind: string; balance: number }
export const cashList = async () => must(await sb.from('cash_accounts').select('id,name,kind').eq('is_active', true).order('id')) as Cash[]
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
