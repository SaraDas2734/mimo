import { supabase } from './supabase'
export const API = (import.meta.env.VITE_API_URL || (import.meta.env.PROD ? window.location.origin : 'http://localhost:8000')).replace(/\/$/, '')

export async function apiFetch(input: RequestInfo | URL, init?: RequestInit) {
  if (!supabase) throw new Error('Supabase is not configured. See AUTH_SETUP.md.')
  const { data: { session }, error } = await supabase.auth.getSession()
  if (error || !session) throw new Error('Please sign in again.')
  const headers = new Headers(input instanceof Request ? input.headers : undefined)
  new Headers(init?.headers).forEach((value, name) => headers.set(name, value))
  headers.set('Authorization', `Bearer ${session.access_token}`)
  return fetch(input, { ...init, headers })
}

export async function accountJson(path: string, init?: RequestInit) {
  const response = await apiFetch(`${API}/account/${path}`, init)
  if (!response.ok) {
    const body = await response.json().catch(() => ({}))
    throw new Error(body.detail || 'Could not save your changes. Please retry.')
  }
  return response.json()
}
