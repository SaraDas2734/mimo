import { apiFetch, API } from '../auth/api'


import { useEffect, useRef, useState } from 'react'
import {
  BookOpen,
  ClipboardList,
  Plus,
  Trash2,
  ArrowLeft,
  ListTree,
  CheckCircle2,
  PieChart,
  HelpCircle,
} from 'lucide-react'
import UploadMaterial from './UploadMaterial'
import MaterialsList from './MaterialsList'
import SyllabusManager from './SyllabusManager'

export type Subject = {
  id: string
  name: string
}

type CoverageData = {
  has_syllabus: boolean
  total_topics: number
  covered_topics: number
  study_covered_topics: number
  pyq_covered_topics: number
  content_coverage_pct: number
  uncovered_topics: string[]
  module_breakdown: {
    name: string
    total_topics: number
    covered_topics: number
    coverage_pct: number
    topics: {
      name: string
      covered_by_study: boolean
      covered_by_pyq: boolean
      covered: boolean
    }[]
  }[]
}

type MyLibraryProps = {
  subjects: Subject[]
  onAddSubject: (name: string) => void
  onDeleteSubject: (id: string) => void
}

function MyLibrary({
  subjects,
  onAddSubject,
  onDeleteSubject,
}: MyLibraryProps) {
  const [subjectName, setSubjectName] = useState('')
  const [showForm, setShowForm] = useState(false)
  
const [selectedSubjectId, setSelectedSubjectId] =
  useState<string | null>(null)

  
const [subjectToDelete, setSubjectToDelete] =
  useState<Subject | null>(null)
  
const cancelButtonRef = useRef<HTMLButtonElement>(null)



const selectedSubject = subjects.find(
  (subject) => subject.id === selectedSubjectId
)
  const [materialsRefreshKey, setMaterialsRefreshKey] = useState(0)
  const [coverage, setCoverage] = useState<CoverageData | null>(null)
  const [showCoverageDetails, setShowCoverageDetails] = useState(false)
  const [counts, setCounts] = useState<
  Record<string, {
    study: number
    pyq: number
    syllabus: number
  } | null>
>({})

  // Fetch coverage for selected subject
  useEffect(() => {
    if (!selectedSubjectId) {
      setCoverage(null)
      return
    }

    let cancelled = false
    apiFetch(`${API}/ai/syllabus/${selectedSubjectId}/coverage`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled && data) setCoverage(data)
      })
      .catch(() => {
        if (!cancelled) setCoverage(null)
      })

    return () => {
      cancelled = true
    }
  }, [selectedSubjectId, materialsRefreshKey])
  useEffect(() => {
    let cancelled = false
    Promise.all(subjects.map(async (subject) => {
      try {
        const response = await apiFetch(`${API}/subjects/${subject.id}/materials`)
        if (!response.ok) throw new Error('Fetch failed')
        const data = await response.json()
        const materials: { category?: string }[] = data.materials || []

return [
  subject.id,
  {
    study: materials.filter(
      m => !m.category || m.category === 'study'
    ).length,

    pyq: materials.filter(
      m => m.category === 'pyq'
    ).length,

    syllabus: materials.filter(
      m => m.category === 'syllabus'
    ).length,
  },
] as const
      } catch { return [subject.id, null] as const }
    })).then(entries => { if (!cancelled) setCounts(Object.fromEntries(entries)) })
    return () => { cancelled = true }
  }, [subjects, materialsRefreshKey, selectedSubjectId])
useEffect(() => {
  if (!subjectToDelete) return

  const previousFocus = document.activeElement as HTMLElement | null

  cancelButtonRef.current?.focus()

  function handleKeyDown(event: KeyboardEvent) {
    if (event.key === 'Escape') {
      setSubjectToDelete(null)
    }

    if (event.key === 'Tab') {
      const buttons = Array.from(document.querySelectorAll<HTMLButtonElement>('.delete-modal button'))

      if (buttons.length === 0) return

      const first = buttons[0]
      const last = buttons[buttons.length - 1]

      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }
  }

  document.addEventListener('keydown', handleKeyDown)

  return () => {
    document.removeEventListener('keydown', handleKeyDown)
    previousFocus?.focus()
  }
}, [subjectToDelete])


  function handleAddSubject() {
    const name = subjectName.trim()

    if (!name) return

    onAddSubject(name)
    setSubjectName('')
    setShowForm(false)
  }
  
if (selectedSubject) {
  return (
    <section className="dashboard">
      <button
        className="library-back-button"
        onClick={() => setSelectedSubjectId(null)}
      >
        <ArrowLeft size={18} />
        Back to My Library
      </button>

      <div className="subject-details-header">
        <div className="subject-details-icon">
          <BookOpen size={28} />
        </div>

        <div>
          <h2>{selectedSubject.name}</h2>
          <p>Manage your study materials, syllabus hierarchy, and topic coverage.</p>
        </div>
      </div>

      {/* TOPIC COVERAGE CARD */}
      <div className="coverage-card">
        <div className="coverage-card-header">
          <div className="coverage-card-title">
            <PieChart size={20} />
            <div>
              <h3>Content Coverage</h3>
              <p>Syllabus topics supported by at least one Study Material or PYQ.</p>
            </div>
          </div>

          {coverage?.has_syllabus && (
            <div className="coverage-pct-badge">
              {coverage.content_coverage_pct}%
            </div>
          )}
        </div>

        {coverage?.has_syllabus ? (
          <div className="coverage-card-body">
            <div className="coverage-progress-track">
              <div
                className="coverage-progress-fill"
                style={{ width: `${Math.min(100, coverage.content_coverage_pct)}%` }}
              />
            </div>

            <div className="coverage-stats-row">
              <div className="coverage-stat-item">
                <span className="coverage-stat-label">Total Topics</span>
                <span className="coverage-stat-val">{coverage.total_topics}</span>
              </div>
              <div className="coverage-stat-item">
                <span className="coverage-stat-label">Covered Topics</span>
                <span className="coverage-stat-val">{coverage.covered_topics}</span>
              </div>
              <div className="coverage-stat-item">
                <span className="coverage-stat-label">In Study Materials</span>
                <span className="coverage-stat-val">{coverage.study_covered_topics}</span>
              </div>
              <div className="coverage-stat-item">
                <span className="coverage-stat-label">In PYQs</span>
                <span className="coverage-stat-val">{coverage.pyq_covered_topics}</span>
              </div>
              <div className="coverage-stat-item">
                <span className="coverage-stat-label">Topics Without Materials</span>
                <span className="coverage-stat-val">{coverage.uncovered_topics.length}</span>
              </div>
            </div>

            <button
              type="button"
              className="coverage-toggle-btn"
              onClick={() => setShowCoverageDetails(!showCoverageDetails)}
            >
              {showCoverageDetails ? 'Hide Module Breakdown' : 'Show Module-wise Breakdown'}
            </button>

            {showCoverageDetails && (
              <div className="coverage-breakdown-container">
                {coverage.module_breakdown.map((mod, mi) => (
                  <div className="coverage-module-item" key={mi}>
                    <div className="coverage-module-top">
                      <strong>{mod.name}</strong>
                      <span>
                        {mod.covered_topics} / {mod.total_topics} covered ({mod.coverage_pct}%)
                      </span>
                    </div>
                    <div className="coverage-topics-list">
                      {mod.topics.map((t, ti) => (
                        <span
                          key={ti}
                          className={`coverage-topic-chip ${t.covered ? 'covered' : 'missing'}`}
                        >
                          {t.covered ? <CheckCircle2 size={12} /> : <HelpCircle size={12} />}
                          <span>{t.name}</span>
                          {t.covered_by_study && <small>Study</small>}
                          {t.covered_by_pyq && <small>PYQ</small>}
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div className="coverage-empty-hint">
            <p>Upload and extract a syllabus below to track real topic coverage across your study materials.</p>
          </div>
        )}
      </div>

<div className="mimo-library-sections">
  <div className="mimo-library-section">
  <div className="mimo-library-section-heading">
    <ListTree size={22} />

    <div>
      <h3>Syllabus</h3>
      <p>
        Upload your complete subject syllabus to organize
        modules, topics and track coverage.
      </p>
    </div>
  </div>

  <UploadMaterial
    category="syllabus"
    subjectId={selectedSubject.id}
    onUploadSuccess={() =>
      setMaterialsRefreshKey(k => k + 1)
    }
  />

  <MaterialsList
    category="syllabus"
    subjectId={selectedSubject.id}
    refreshKey={materialsRefreshKey}
    onChanged={() =>
      setMaterialsRefreshKey(k => k + 1)
    }
  />
  <SyllabusManager
  subjectId={selectedSubject.id}
  syllabusCount={counts[selectedSubject.id]?.syllabus ?? 0}
  onSyllabusUpdated={() => setMaterialsRefreshKey(k => k + 1)}
/>
</div>
  <div className="mimo-library-section">
    <div className="mimo-library-section-heading"><BookOpen size={22} /><div><h3>Study Materials</h3><p>Lecture slides, notes, books and reference files</p></div></div>
    <UploadMaterial category="study" subjectId={selectedSubject.id} onUploadSuccess={() => setMaterialsRefreshKey(k => k + 1)} />
    <MaterialsList category="study" subjectId={selectedSubject.id} refreshKey={materialsRefreshKey} onChanged={() => setMaterialsRefreshKey(k => k + 1)} />
  </div>
  <div className="mimo-library-section">
    <div className="mimo-library-section-heading"><ClipboardList size={22} /><div><h3>PYQs & Assignments</h3><p>Previous-year papers, assignments and practice sheets</p></div></div>
    <UploadMaterial category="pyq" subjectId={selectedSubject.id} onUploadSuccess={() => setMaterialsRefreshKey(k => k + 1)} />
    <MaterialsList category="pyq" subjectId={selectedSubject.id} refreshKey={materialsRefreshKey} onChanged={() => setMaterialsRefreshKey(k => k + 1)} />
  </div>
</div>

    </section>
  )
}


  return (
    <section className="dashboard">
      <div className="library-header">
        <div>
          <h2>My Library</h2>
          <p>Organize your subjects and study materials.</p>
        </div>

        <button
          className="primary-button"
          onClick={() => setShowForm(!showForm)}
        >
          <Plus size={18} />
          Add Subject
        </button>
      </div>

      {showForm && (
        <form
          className="add-subject-form"
          onSubmit={(event) => {
            event.preventDefault()
            handleAddSubject()
          }}
        >
          <input
            type="text"
            placeholder="Enter subject name"
            value={subjectName}
            onChange={(event) =>
              setSubjectName(event.target.value)
            }
            maxLength={80}
          />

          <button className="primary-button" type="submit">
            Create Subject
          </button>
        </form>
      )}

      {subjects.length === 0 ? (
        <div className="library-empty">
          <BookOpen size={38} />
          <h3>Your library is empty</h3>
          <p>
            Add your first subject to start organizing
            your study materials.
          </p>
        </div>
      ) : (
        <div className="subjects-grid">
          {subjects.map((subject) => (
           
<div
  className="subject-card"
  key={subject.id}
  role="button"
  tabIndex={0}
  onClick={() => setSelectedSubjectId(subject.id)}
  onKeyDown={(event) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      setSelectedSubjectId(subject.id)
    }
  }}
>

              <div className="subject-icon">
                <BookOpen size={24} />
              </div>

              <h3>{subject.name}</h3>
              <div className="mimo-library-card-counts">
                <span>
  <ListTree size={14} />
  {counts[subject.id] == null
    ? '—'
    : counts[subject.id]?.syllabus}{' '}
  syllabus file(s)
</span>
  <span><BookOpen size={14}/> {counts[subject.id] == null ? '—' : counts[subject.id]?.study} study material{counts[subject.id]?.study === 1 ? '' : 's'}</span>
  <span><ClipboardList size={14}/> {counts[subject.id] == null ? '—' : counts[subject.id]?.pyq} PYQs / assignments</span>
</div>

             
<button
  className="delete-subject"
  aria-label={`Delete ${subject.name}`}
  
onClick={(event) => {
  event.stopPropagation()
  setSubjectToDelete(subject)
}}
>
  <Trash2 size={18} />
</button>

            </div>
          ))}
        </div>
      )}
      
{subjectToDelete && (
  <div className="modal-overlay">
    <div
      className="delete-modal"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="delete-modal-title"
      aria-describedby="delete-modal-description"
    >
      <div className="delete-modal-icon">
        <Trash2 size={22} />
      </div>

      <h3 id="delete-modal-title">
        Delete subject?
      </h3>

      <p id="delete-modal-description">
        Are you sure you want to delete
        <strong> "{subjectToDelete.name}"</strong>?
        This action cannot be undone.
      </p>

      <div className="delete-modal-actions">
        <button
        ref={cancelButtonRef}
          className="modal-cancel-button"
          onClick={() => setSubjectToDelete(null)}
        >
          Cancel
        </button>

        <button
          className="modal-delete-button"
          onClick={() => {
            onDeleteSubject(subjectToDelete.id)
            setSubjectToDelete(null)
          }}
        >
          Delete Subject
        </button>
      </div>
    </div>
  </div>
)}

    </section>
  )
}

export default MyLibrary
