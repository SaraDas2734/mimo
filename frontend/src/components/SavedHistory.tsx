import { useEffect, useState } from 'react'
import { accountJson } from '../auth/api'

type SavedRecord = { id: string; created_at: string; data: { request?: Record<string, unknown>; response?: unknown } }

export default function SavedHistory({ kind }: { kind: string }) {
  const [records, setRecords] = useState<SavedRecord[]>([])
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  function reload() {
    setLoading(true); setError('')
    accountJson(`history/${kind}`).then(setRecords)
      .catch(() => setError('Could not load saved history. Please retry.'))
      .finally(() => setLoading(false))
  }
  useEffect(() => {
    let active = true
    accountJson(`history/${kind}`).then(data => { if (active) setRecords(data) })
      .catch(() => { if (active) setError('Could not load saved history. Please retry.') })
    return () => { active = false }
  }, [kind])
  function content(value: unknown): string {
    if (typeof value === 'string') return value
    if (!value || typeof value !== 'object') return String(value ?? '')
    if (Array.isArray(value)) return value.map(content).join('\n\n')
    return Object.entries(value).map(([key, item]) => `${key.replace(/_/g, ' ')}: ${content(item)}`).join('\n\n')
  }
  return <section className="stat-card" style={{ marginTop: 24 }}>
    <h3>Saved history</h3>
    <p>Your work is saved to your account after each successful request.</p>
    <button className="theme-button" onClick={reload} disabled={loading}>{loading ? 'Loading…' : 'Refresh history'}</button>
    {error && <p role="alert">{error}</p>}
    {!error && records.length === 0 && <p>Your saved work will appear here after your first session.</p>}
    {records.map(record => <details key={record.id} style={{ padding: '14px 0', borderBottom: '1px solid var(--border)' }}>
      <summary style={{ cursor: 'pointer' }}>{new Date(record.created_at).toLocaleString()}</summary>
      {Boolean(record.data.request?.instructions) && <p>{String(record.data.request?.instructions)}</p>}
      <div style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', lineHeight: 1.7 }}>{content(record.data.response)}</div>
    </details>)}
  </section>
}
