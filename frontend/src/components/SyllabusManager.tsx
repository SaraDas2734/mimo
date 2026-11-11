import { apiFetch, API } from '../auth/api'
import { useErrorPopup } from './popupContext'
import { useEffect, useState } from 'react'
import { Plus, Save, Sparkles, Trash2, RotateCcw, AlertTriangle, ChevronRight, ChevronDown, CheckCircle2 } from 'lucide-react'

export type Topic = {
  name: string
  subtopics: string[]
}

export type Module = {
  name: string
  topics: Topic[]
}

type Props = {
  subjectId: string
  syllabusCount: number
  onSyllabusUpdated?: () => void
}



export default function SyllabusManager({
  subjectId,
  syllabusCount,
  onSyllabusUpdated,
}: Props) {
  const [modules, setModules] = useState<Module[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState(false)
  const [changed, setChanged] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  useErrorPopup(error, 'Your syllabus needs attention')
  const [showReextractModal, setShowReextractModal] = useState(false)
  const [expandedModules, setExpandedModules] = useState<Record<number, boolean>>({})

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    setMessage('')
    setModules([])
    setSaved(false)
    setChanged(false)

    apiFetch(`${API}/ai/syllabus/${subjectId}`)
      .then(async (response) => {
        if (!response.ok) throw new Error('Could not load syllabus')
        return response.json()
      })
      .then((data) => {
        if (cancelled) return
        const loadedMods = data.modules || []
        setModules(loadedMods)
        setSaved(Boolean(data.updated_at))
        // Expand all modules by default
        const exp: Record<number, boolean> = {}
        loadedMods.forEach((_: unknown, i: number) => {
          exp[i] = true
        })
        setExpandedModules(exp)
      })
      .catch((err) => {
        if (!cancelled) setError(err.message)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [subjectId])

  function update(next: Module[]) {
    setModules(next)
    setChanged(true)
    setMessage('')
  }

  function toggleModule(mi: number) {
    setExpandedModules((prev) => ({ ...prev, [mi]: !prev[mi] }))
  }

  async function performExtraction(force = false) {
    setBusy(true)
    setError('')
    setMessage('')
    setShowReextractModal(false)

    try {
      const url = `${API}/ai/syllabus/${subjectId}/extract${force ? '?force=true' : ''}`
      const response = await apiFetch(url, { method: 'POST' })
      const data = await response.json()

      if (!response.ok) {
        throw new Error(
          typeof data.detail === 'string' ? data.detail : 'Extraction failed'
        )
      }

      const extractedMods = data.modules || []
      setModules(extractedMods)
      setSaved(true)
      setChanged(false)
      setMessage('Syllabus extracted successfully! Review the hierarchy below.')
      
      const exp: Record<number, boolean> = {}
      extractedMods.forEach((_: unknown, i: number) => {
        exp[i] = true
      })
      setExpandedModules(exp)
      onSyllabusUpdated?.()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Extraction failed')
    } finally {
      setBusy(false)
    }
  }

  async function save() {
    setBusy(true)
    setError('')
    setMessage('')

    try {
      const response = await apiFetch(`${API}/ai/syllabus/${subjectId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ modules }),
      })

      const data = await response.json()

      if (!response.ok) {
        throw new Error(
          typeof data.detail === 'string' ? data.detail : 'Save failed'
        )
      }

      setModules(data.modules)
      setChanged(false)
      setSaved(true)
      setMessage('Syllabus saved successfully!')
      onSyllabusUpdated?.()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed')
    } finally {
      setBusy(false)
    }
  }

  if (loading) {
    return (
      <div className="syllabus-manager-loading">
        <p>Loading syllabus structure...</p>
      </div>
    )
  }

  const totalTopics = modules.reduce((acc, m) => acc + m.topics.length, 0)
  const totalSubtopics = modules.reduce(
    (acc, m) => acc + m.topics.reduce((ta, t) => ta + t.subtopics.length, 0),
    0
  )

  return (
    <div className="syllabus-manager">
      <div className="syllabus-header-row">
        <div>
          <h4>Extracted Syllabus Structure</h4>
          <p className="syllabus-subtitle">
            {saved
              ? `${modules.length} module${modules.length === 1 ? '' : 's'} · ${totalTopics} topic${totalTopics === 1 ? '' : 's'} · ${totalSubtopics} subtopic${totalSubtopics === 1 ? '' : 's'}`
              : 'Extract syllabus documents into modules and topics.'}
          </p>
        </div>

        <div className="syllabus-actions">
          {!saved && (
            <button
              type="button"
              className="primary-button"
              disabled={busy || syllabusCount === 0}
              onClick={() => performExtraction(false)}
            >
              <Sparkles size={16} />
              {busy ? 'Extracting with AI...' : 'Extract Syllabus'}
            </button>
          )}

          {saved && (
            <>
              <button
                type="button"
                className="syllabus-reextract-btn"
                disabled={busy || syllabusCount === 0}
                onClick={() => setShowReextractModal(true)}
                title="Re-extract syllabus from uploaded files"
              >
                <RotateCcw size={15} />
                Re-extract
              </button>

              <button
                type="button"
                className="primary-button"
                disabled={busy || !changed}
                onClick={save}
              >
                <Save size={16} />
                {busy ? 'Saving...' : changed ? 'Save Changes' : 'Saved'}
              </button>
            </>
          )}
        </div>
      </div>

      {syllabusCount === 0 && !saved && (
        <div className="syllabus-hint-box">
          <p>Please upload a syllabus file (PDF, DOCX, or TXT) above to enable AI structure extraction.</p>
        </div>
      )}

      {error && (
        <div className="ai-error" role="alert">
          <AlertTriangle size={16} />
          <span>{error}</span>
        </div>
      )}

      {message && (
        <div className="syllabus-success-banner" role="status">
          <CheckCircle2 size={16} />
          <span>{message}</span>
        </div>
      )}

      {/* Confirmation Modal for Re-extract */}
      {showReextractModal && (
        <div className="modal-overlay">
          <div className="delete-modal" role="alertdialog">
            <div className="delete-modal-icon" style={{ background: 'rgba(239, 68, 68, 0.12)', color: '#dc2626' }}>
              <AlertTriangle size={24} />
            </div>
            <h3>Re-extract Syllabus?</h3>
            <p>
              This will re-run AI extraction on your uploaded syllabus documents.
              <strong> Any manual edits you made will be overwritten.</strong>
            </p>
            <div className="delete-modal-actions">
              <button
                type="button"
                className="modal-cancel-button"
                onClick={() => setShowReextractModal(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="modal-delete-button"
                style={{ background: '#dc2626' }}
                onClick={() => performExtraction(true)}
              >
                Yes, Re-extract
              </button>
            </div>
          </div>
        </div>
      )}

      {saved && modules.length === 0 && (
        <div className="syllabus-empty">
          <p>No modules found in the syllabus. Click below to add a module manually.</p>
        </div>
      )}

      {/* Modules List */}
      <div className="syllabus-modules-container">
        {modules.map((module, mi) => {
          const isExpanded = expandedModules[mi] ?? true
          return (
            <div className="syllabus-module-card" key={mi}>
              <div className="syllabus-module-header">
                <button
                  type="button"
                  className="syllabus-toggle-btn"
                  onClick={() => toggleModule(mi)}
                  aria-label={isExpanded ? 'Collapse module' : 'Expand module'}
                >
                  {isExpanded ? <ChevronDown size={18} /> : <ChevronRight size={18} />}
                </button>

                <div className="syllabus-module-badge">Module {mi + 1}</div>

                <input
                  className="syllabus-module-title-input"
                  aria-label={`Module ${mi + 1} title`}
                  value={module.name}
                  placeholder={`Module ${mi + 1} title`}
                  onChange={(e) =>
                    update(
                      modules.map((m, i) =>
                        i === mi ? { ...m, name: e.target.value } : m
                      )
                    )
                  }
                />

                <span className="syllabus-pill">
                  {module.topics.length} topic{module.topics.length === 1 ? '' : 's'}
                </span>

                <button
                  type="button"
                  className="syllabus-delete-icon-btn"
                  aria-label="Delete module"
                  title="Delete module"
                  onClick={() => update(modules.filter((_, i) => i !== mi))}
                >
                  <Trash2 size={16} />
                </button>
              </div>

              {isExpanded && (
                <div className="syllabus-module-body">
                  {module.topics.map((topic, ti) => (
                    <div className="syllabus-topic-block" key={ti}>
                      <div className="syllabus-topic-header">
                        <span className="syllabus-topic-bullet">•</span>
                        <input
                          className="syllabus-topic-title-input"
                          aria-label={`Topic ${ti + 1}`}
                          value={topic.name}
                          placeholder="Topic name"
                          onChange={(e) =>
                            update(
                              modules.map((m, i) =>
                                i === mi
                                  ? {
                                      ...m,
                                      topics: m.topics.map((t, j) =>
                                        j === ti ? { ...t, name: e.target.value } : t
                                      ),
                                    }
                                  : m
                              )
                            )
                          }
                        />

                        <button
                          type="button"
                          className="syllabus-delete-icon-btn"
                          aria-label="Delete topic"
                          title="Delete topic"
                          onClick={() =>
                            update(
                              modules.map((m, i) =>
                                i === mi
                                  ? {
                                      ...m,
                                      topics: m.topics.filter((_, j) => j !== ti),
                                    }
                                  : m
                              )
                            )
                          }
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>

                      {/* Subtopics */}
                      <div className="syllabus-subtopics-list">
                        {topic.subtopics.map((subtopic, si) => (
                          <div className="syllabus-subtopic-row" key={si}>
                            <span className="syllabus-subtopic-dash">–</span>
                            <input
                              className="syllabus-subtopic-input"
                              aria-label={`Subtopic ${si + 1}`}
                              value={subtopic}
                              placeholder="Subtopic"
                              onChange={(e) =>
                                update(
                                  modules.map((m, i) =>
                                    i === mi
                                      ? {
                                          ...m,
                                          topics: m.topics.map((t, j) =>
                                            j === ti
                                              ? {
                                                  ...t,
                                                  subtopics: t.subtopics.map((s, k) =>
                                                    k === si ? e.target.value : s
                                                  ),
                                                }
                                              : t
                                          ),
                                        }
                                      : m
                                  )
                                )
                              }
                            />
                            <button
                              type="button"
                              className="syllabus-delete-icon-btn mini"
                              aria-label="Delete subtopic"
                              title="Delete subtopic"
                              onClick={() =>
                                update(
                                  modules.map((m, i) =>
                                    i === mi
                                      ? {
                                          ...m,
                                          topics: m.topics.map((t, j) =>
                                            j === ti
                                              ? {
                                                  ...t,
                                                  subtopics: t.subtopics.filter(
                                                    (_, k) => k !== si
                                                  ),
                                                }
                                              : t
                                          ),
                                        }
                                      : m
                                  )
                                )
                              }
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        ))}

                        <button
                          type="button"
                          className="syllabus-add-subtopic-btn"
                          onClick={() =>
                            update(
                              modules.map((m, i) =>
                                i === mi
                                  ? {
                                      ...m,
                                      topics: m.topics.map((t, j) =>
                                        j === ti
                                          ? {
                                              ...t,
                                              subtopics: [...t.subtopics, 'New subtopic'],
                                            }
                                          : t
                                      ),
                                    }
                                  : m
                              )
                            )
                          }
                        >
                          <Plus size={13} /> Add Subtopic
                        </button>
                      </div>
                    </div>
                  ))}

                  <button
                    type="button"
                    className="syllabus-add-topic-btn"
                    onClick={() =>
                      update(
                        modules.map((m, i) =>
                          i === mi
                            ? {
                                ...m,
                                topics: [...m.topics, { name: 'New topic', subtopics: [] }],
                              }
                            : m
                        )
                      )
                    }
                  >
                    <Plus size={14} /> Add Topic to Module {mi + 1}
                  </button>
                </div>
              )}
            </div>
          )
        })}

        {saved && (
          <button
            type="button"
            className="syllabus-add-module-btn"
            onClick={() =>
              update([
                ...modules,
                {
                  name: `Module ${modules.length + 1}`,
                  topics: [{ name: 'Introductory Concepts', subtopics: [] }],
                },
              ])
            }
          >
            <Plus size={16} /> Add New Module
          </button>
        )}
      </div>
    </div>
  )
}
