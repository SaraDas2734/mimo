import { createContext, useContext } from 'react'
import type { Session } from '@supabase/supabase-js'

export const AuthContext = createContext<Session | null>(null)
export function useAuth() {
  const session = useContext(AuthContext)
  if (!session) throw new Error('Authentication is required')
  return session
}
