import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase } from './supabase'
import './auth.css'
import { AuthContext, useAuth } from './authContext'

export function AuthGate({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [loading, setLoading] = useState(Boolean(supabase))
  const [signingIn, setSigningIn] = useState(false)
  const [error, setError] = useState(() => new URLSearchParams(window.location.search).get('error_description') || '')
  useEffect(() => {
    if (!supabase) return
    let active = true
    supabase.auth.getSession().then(({ data, error }) => {
      if (!active) return
      setSession(data.session); setLoading(false)
      if (error) setError('Sign-in could not be completed. Please try again.')
      if (data.session && window.location.pathname === '/auth/callback') window.history.replaceState({}, '', '/')
    }).catch(() => { if (active) { setLoading(false); setError('Could not restore your session.') } })
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, value) => {
      if (active) { setSession(value); setLoading(false) }
    })
    return () => { active = false; subscription.unsubscribe() }
  }, [])

  useEffect(() => {
    if (loading) return
    const target = session ? '/' : '/login'
    if (window.location.pathname !== target) window.history.replaceState({}, '', target)
  }, [loading, session])

  async function login() {
    if (!supabase) return
    setSigningIn(true); setError('')
    try {
      const { error } = await supabase.auth.signInWithOAuth({ provider: 'google', options: {
        redirectTo: `${window.location.origin}/auth/callback`, queryParams: { prompt: 'select_account' },
      } })
      if (error) throw error
    } catch { setError('Google sign-in failed. Please try again.'); setSigningIn(false) }
  }

  if (loading) return <main className="auth-screen"><p role="status">Opening your study space…</p></main>
  if (session) return <AuthContext.Provider value={session}><div key={session.user.id}>{children}</div></AuthContext.Provider>
  return <main className="auth-screen"><section className="auth-card">
    <div className="auth-wordmark">mimo</div>
    <h1>Your smarter way to study.</h1>
    <p>Welcome to your personal study space. Sign in to keep your subjects, notes, and progress together, wherever you learn.</p>
    <button className="google-login" onClick={login} aria-busy={signingIn} disabled={signingIn || !supabase}>
      <svg aria-hidden="true" width="20" height="20" viewBox="0 0 48 48"><path fill="#4285F4" d="M43.6 24.5c0-1.4-.1-2.8-.4-4.1H24v7.8h11a9.4 9.4 0 0 1-4.1 6.2v5h6.6c3.9-3.6 6.1-8.8 6.1-14.9Z"/><path fill="#34A853" d="M24 44c5.5 0 10.1-1.8 13.5-4.9l-6.6-5c-1.8 1.2-4.1 1.9-6.9 1.9-5.3 0-9.8-3.6-11.4-8.4H5.8v5.2A20.4 20.4 0 0 0 24 44Z"/><path fill="#FBBC05" d="M12.6 27.6a12 12 0 0 1 0-7.2v-5.2H5.8a20 20 0 0 0 0 17.6l6.8-5.2Z"/><path fill="#EA4335" d="M24 12c3 0 5.6 1 7.7 3l5.8-5.8A19.6 19.6 0 0 0 24 4 20.4 20.4 0 0 0 5.8 15.2l6.8 5.2C14.2 15.6 18.7 12 24 12Z"/></svg>
      {signingIn ? 'Connecting to Google…' : 'Continue with Google'}
    </button>
    {!supabase && <p role="status">Google sign-in is being set up. Configure the Supabase environment variables to continue.</p>}
    {error && <p className="auth-error" role="alert">{error}</p>}
    <small>Your own study space. Your progress, saved.</small>
  </section></main>
}

export function AccountMenu() {
  const { user } = useAuth()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const name = user.user_metadata.full_name || user.email || 'Student'
  async function logout() {
    setBusy(true); setError('')
    const { error } = await supabase!.auth.signOut()
    if (error) { setError('Could not log out. Please retry.'); setBusy(false) }
    else window.history.replaceState({}, '', '/login')
  }
  return <details className="account-menu"><summary>
    {user.user_metadata.avatar_url ? <img referrerPolicy="no-referrer" src={user.user_metadata.avatar_url} alt="" /> : <span className="avatar">{name[0]}</span>}
    <span>{name}</span>
  </summary><div className="account-popover"><strong>{name}</strong><p>{user.email}</p>
    <button onClick={logout} disabled={busy}>{busy ? 'Logging out…' : 'Logout'}</button>
    {error && <p role="alert">{error}</p>}
  </div></details>
}
