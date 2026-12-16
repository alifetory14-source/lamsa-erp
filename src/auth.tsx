import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import type { User } from '@supabase/supabase-js'
import { sb, must, errorText, type Perm, type Profile } from './lib'

type Level = 'can_view' | 'can_edit' | 'can_approve'
type Auth = {
  user: User | null; profile: Profile | null; roleName: string; company: string; ready: boolean; failed: string
  can: (module: string, level?: Level) => boolean; reload: () => Promise<void>; signOut: () => Promise<void>
}
const Ctx = createContext<Auth>(null!)
export const useAuth = () => useContext(Ctx)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [ready, setReady] = useState(false)
  const [failed, setFailed] = useState('')
  const [info, setInfo] = useState<{ profile: Profile | null; perms: Perm[]; roleName: string; company: string }>({ profile: null, perms: [], roleName: '', company: '' })

  const load = useCallback(async (u: User | null) => {
    setFailed('')
    if (!u) { setUser(null); setInfo({ profile: null, perms: [], roleName: '', company: '' }); setReady(true); return }
    try {
      const profile = (await sb.from('profiles').select('*').eq('id', u.id).maybeSingle().then(must)) as Profile | null
      const role = profile?.role_code ?? ''
      const [perms, roles, co] = await Promise.all([
        sb.from('role_permissions').select('*').eq('role_code', role).then(must),
        sb.from('roles').select('name_ar').eq('code', role).then(must),
        sb.from('company_settings').select('name').then(must),
      ])
      setInfo({ profile, perms: profile?.is_active ? perms : [], roleName: roles[0]?.name_ar ?? '', company: co[0]?.name ?? '' })
      setUser(u)
    } catch (e) { setUser(u); setFailed(errorText(e)) }
    setReady(true)
  }, [])

  useEffect(() => {
    let current = ''
    const { data } = sb.auth.onAuthStateChange((event, session) => {
      const id = session?.user.id ?? ''
      if (event === 'TOKEN_REFRESHED' || (event === 'SIGNED_IN' && id === current)) return
      current = id
      // خارج دالة الحدث حتى لا يتعلق العميل بانتظار نفسه
      setTimeout(() => void load(session?.user ?? null), 0)
    })
    return () => data.subscription.unsubscribe()
  }, [load])

  const can = (m: string, l: Level = 'can_view') => info.perms.some(p => p.module_code === m && p[l])
  const reload = async () => { const { data } = await sb.auth.getUser(); await load(data.user) }
  const signOut = async () => { await sb.auth.signOut({ scope: 'local' }) }
  return <Ctx.Provider value={{ user, ready, failed, ...info, can, reload, signOut }}>{children}</Ctx.Provider>
}
