import { apiFetch, API } from '../auth/api'
import { usePopup, useErrorPopup } from './popupContext'
import { ApiError, explainApiError } from '../apiErrors'
import { useEffect, useState } from 'react'
import {
  CalendarDays,
  Plus,
  Clock,
  BookOpen,
  Sparkles,
  Trash2,
  Edit3,
  CheckCircle2,
  ClipboardList,
  FileCheck,
  ListOrdered,
  X,
} from 'lucide-react'
import type { Subject } from './MyLibrary'

export type Exam = {
  id: string
  subject_id: string
  name: string
  exam_type: string
  date: string
  time?: string
  scope_type: string
  selected_modules: string[]
  selected_topics: string[]
  resolved_topics: string[]
  total_marks: number
  duration_minutes: number
  question_count: number
  question_types: string[]
  marks_distribution: string
  additional_instructions: string
  created_at?: string
}

type StudyPlanDay = {
  day_number: number
  date_label: string
  focus_topics: string[]
  activities: string[]
  milestone: string
}

type StudyPlanData = {
  exam_name: string
  total_days: number
  daily_hours: number
  overview: string
  days: StudyPlanDay[]
  revision_checklist: string[]
}

type Props = {
  subjects: Subject[]
  onNavigateToMock?: (exam: Exam) => void
  onNavigateToSubjective?: (exam: Exam) => void
}



export default function ExamManager({
  subjects,
  onNavigateToMock,
  onNavigateToSubjective,
}: Props) {
  const showPopup = usePopup()
  const [exams, setExams] = useState<Exam[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  useErrorPopup(error, 'Could not load your exams')
  const [activeTab, setActiveTab] = useState<'upcoming' | 'past' | 'all'>('upcoming')

  // Create/Edit Modal
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [editingExam, setEditingExam] = useState<Exam | null>(null)
  const [examToDelete, setExamToDelete] = useState<Exam | null>(null)
  const [savingExam, setSavingExam] = useState(false)

  // Success state after saving
  const [lastSavedExam, setLastSavedExam] = useState<Exam | null>(null)

  // Form State
  const [formSubjectId, setFormSubjectId] = useState('')
  const [formName, setFormName] = useState('')
  const [formType, setFormType] = useState('Midterm')
  const [formDate, setFormDate] = useState('')
  const [formTime, setFormTime] = useState('')
  const [formScopeType, setFormScopeType] = useState<'all' | 'modules' | 'topics'>('all')
  const [formModules, setFormModules] = useState<string[]>([])
  const [formTopics, setFormTopics] = useState<string[]>([])
  const [formMarks, setFormMarks] = useState(100)
  const [formDuration, setFormDuration] = useState(180)
  const [formCount, setFormCount] = useState(10)
  const [formTypes, setFormTypes] = useState<string[]>(['Short Answer', 'Long Answer'])
  const [formDistribution, setFormDistribution] = useState('')
  const [formInstructions, setFormInstructions] = useState('')

  // Syllabus info for selected subject
  const [syllabusModules, setSyllabusModules] = useState<{ name: string; topics: string[] }[]>([])
  const [loadingSyllabus, setLoadingSyllabus] = useState(false)

  // Study Plan Modal
  const [selectedExamForPlan, setSelectedExamForPlan] = useState<Exam | null>(null)
  const [studyPlan, setStudyPlan] = useState<StudyPlanData | null>(null)
  const [loadingPlan, setLoadingPlan] = useState(false)
  const [generatingPlan, setGeneratingPlan] = useState(false)
  const [planHours, setPlanHours] = useState(3.0)
  const [planFocus, setPlanFocus] = useState('')
  const [planRevisionDays, setPlanRevisionDays] = useState(2)

  // Fetch all exams
  function fetchExams() {
    setLoading(true)
    setError('')
    apiFetch(`${API}/ai/exams`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        setExams(data?.exams || [])
      })
      .catch(() => setError('Could not load exams. Ensure backend is running.'))
      .finally(() => setLoading(false))
  }

  useEffect(() => {
    fetchExams()
  }, [])

  // When subject changes in form, fetch its syllabus
  useEffect(() => {
    if (!formSubjectId) {
      setSyllabusModules([])
      return
    }
    setLoadingSyllabus(true)
    apiFetch(`${API}/ai/syllabus/${formSubjectId}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data && Array.isArray(data.modules)) {
          const parsed = data.modules.map(
            (m: { name?: string; topics?: { name?: string }[] }) => ({
              name: m.name || 'Module',
              topics: (m.topics || []).map((t) => t.name || '').filter(Boolean),
            })
          )
          setSyllabusModules(parsed)
        } else {
          setSyllabusModules([])
        }
      })
      .catch(() => setSyllabusModules([]))
      .finally(() => setLoadingSyllabus(false))
  }, [formSubjectId])

  function openCreateModal() {
    setEditingExam(null)
    setFormSubjectId(subjects[0]?.id || '')
    setFormName('')
    setFormType('Midterm')
    const today = new Date().toISOString().split('T')[0]
    setFormDate(today)
    setFormTime('10:00')
    setFormScopeType('all')
    setFormModules([])
    setFormTopics([])
    setFormMarks(100)
    setFormDuration(180)
    setFormCount(10)
    setFormTypes(['Short Answer', 'Long Answer'])
    setFormDistribution('Section A: 5 Short (20m), Section B: 5 Long (80m)')
    setFormInstructions('')
    setIsModalOpen(true)
  }

  function openEditModal(exam: Exam) {
    setEditingExam(exam)
    setFormSubjectId(exam.subject_id)
    setFormName(exam.name)
    setFormType(exam.exam_type)
    setFormDate(exam.date)
    setFormTime(exam.time || '')
    setFormScopeType((exam.scope_type as 'all' | 'modules' | 'topics') || 'all')
    setFormModules(exam.selected_modules || [])
    setFormTopics(exam.selected_topics || [])
    setFormMarks(exam.total_marks || 100)
    setFormDuration(exam.duration_minutes || 180)
    setFormCount(exam.question_count || 10)
    setFormTypes(exam.question_types || ['Short Answer', 'Long Answer'])
    setFormDistribution(exam.marks_distribution || '')
    setFormInstructions(exam.additional_instructions || '')
    setIsModalOpen(true)
  }

  async function handleSaveExam(e: React.FormEvent) {
    e.preventDefault()
    if (!formName.trim() || !formSubjectId || !formDate) {
      showPopup({ title: 'A few details are missing', message: 'Please fill in the exam name, subject, and date.', tone: 'warning' })
      return
    }

    setSavingExam(true)
    const payload = {
      name: formName.trim(),
      exam_type: formType,
      date: formDate,
      time: formTime,
      scope_type: formScopeType,
      selected_modules: formModules,
      selected_topics: formTopics,
      total_marks: Number(formMarks),
      duration_minutes: Number(formDuration),
      question_count: Number(formCount),
      question_types: formTypes,
      marks_distribution: formDistribution,
      additional_instructions: formInstructions,
    }

    try {
      const url = editingExam
        ? `${API}/ai/subjects/${formSubjectId}/exams/${editingExam.id}`
        : `${API}/ai/subjects/${formSubjectId}/exams`
      const method = editingExam ? 'PUT' : 'POST'

      const response = await apiFetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })

      if (!response.ok) {
        const err = await response.json()
        throw new Error(err.detail || 'Could not save exam')
      }

      const saved = await response.json()
      setIsModalOpen(false)
      setLastSavedExam(saved)
      fetchExams()
    } catch (err) {
      showPopup(explainApiError(err, 'Could not save your exam'))
    } finally {
      setSavingExam(false)
    }
  }

  async function handleDeleteExam(exam: Exam) {
    try {
      const response = await apiFetch(
        `${API}/ai/subjects/${exam.subject_id}/exams/${exam.id}`,
        { method: 'DELETE' }
      )
      if (!response.ok) throw new Error('Delete failed')
      setExamToDelete(null)
      fetchExams()
    } catch {
      showPopup({ title: 'Could not delete this exam', message: 'The exam is still in your list. Please try again.', tone: 'error' })
    }
  }

  // Load study plan for exam
  function openStudyPlanModal(exam: Exam) {
    setSelectedExamForPlan(exam)
    setStudyPlan(null)
    setLoadingPlan(true)
    setPlanRevisionDays(previous => Math.min(previous, Math.max(0, getDaysRemaining(exam.date) - 1)))

    apiFetch(`${API}/ai/subjects/${exam.subject_id}/exams/${exam.id}/study-plan?utc_offset_minutes=${-new Date().getTimezoneOffset()}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data && data.has_plan && data.plan) {
          setStudyPlan(data.plan)
        } else {
          setStudyPlan(null)
          if (data?.needs_regeneration) showPopup({ title: 'Your schedule needs updated dates', message: data.message, tone: 'info' })
        }
      })
      .catch(() => setStudyPlan(null))
      .finally(() => setLoadingPlan(false))
  }

  async function handleGeneratePlan() {
    if (!selectedExamForPlan || generatingPlan) return
    setGeneratingPlan(true)

    try {
      const response = await apiFetch(
        `${API}/ai/subjects/${selectedExamForPlan.subject_id}/exams/${selectedExamForPlan.id}/study-plan`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            daily_hours: Number(planHours),
            focus_areas: planFocus.trim(),
            revision_days: Number(planRevisionDays),
            utc_offset_minutes: -new Date().getTimezoneOffset(),
          }),
        }
      )
      const data = await response.json()
      if (!response.ok) throw new ApiError(response.status, data.detail, 'Could not generate your study schedule.')
      setStudyPlan(data.plan)
    } catch (err) {
      showPopup({ ...explainApiError(err, 'Could not create your study schedule'), action: { label: 'Try again', onClick: () => { void handleGeneratePlan() } } })
    } finally {
      setGeneratingPlan(false)
    }
  }

  function getDaysRemaining(dateStr: string) {
    const today = new Date()
    today.setHours(0, 0, 0, 0)
    const examDate = new Date(`${dateStr}T00:00:00`)
    examDate.setHours(0, 0, 0, 0)
    const diffTime = Date.UTC(examDate.getFullYear(), examDate.getMonth(), examDate.getDate()) - Date.UTC(today.getFullYear(), today.getMonth(), today.getDate())
    const diffDays = Math.round(diffTime / (1000 * 60 * 60 * 24))
    return diffDays
  }

  const nowStr = new Date().toISOString().split('T')[0]
  const upcomingExams = exams.filter((e) => e.date >= nowStr)
  const pastExams = exams.filter((e) => e.date < nowStr)
  const displayedExams =
    activeTab === 'upcoming' ? upcomingExams : activeTab === 'past' ? pastExams : exams

  return (
    <section className="exam-manager-page">
      {/* Page Header */}
      <div className="exam-manager-header">
        <div className="exam-manager-title-group">
          <div className="ai-tool-icon" style={{ background: '#648a6618', color: '#648a66' }}>
            <CalendarDays size={26} />
          </div>
          <div>
            <h2>Study Planner & Exam Management</h2>
            <p className="ai-tool-subline">
              Schedule exams, automatically map syllabus scopes, and generate personalized study schedules.
            </p>
          </div>
        </div>

        <button type="button" className="primary-button" onClick={openCreateModal}>
          <Plus size={17} /> Schedule New Exam
        </button>
      </div>

      {/* Success banner after creating/editing */}
      {lastSavedExam && (
        <div className="exam-success-callout">
          <div className="exam-callout-icon">
            <CheckCircle2 size={24} />
          </div>
          <div className="exam-callout-content">
            <h4>"{lastSavedExam.name}" scheduled successfully!</h4>
            <p>Ready to practice for this exam? Jump straight into preparation:</p>
            <div className="exam-callout-actions">
              <button
                type="button"
                className="exam-action-btn mock"
                onClick={() => {
                  onNavigateToMock?.(lastSavedExam)
                  setLastSavedExam(null)
                }}
              >
                <ClipboardList size={15} /> Generate Mock Exam
              </button>
              <button
                type="button"
                className="exam-action-btn subjective"
                onClick={() => {
                  onNavigateToSubjective?.(lastSavedExam)
                  setLastSavedExam(null)
                }}
              >
                <FileCheck size={15} /> Start Subjective Test
              </button>
              <button
                type="button"
                className="exam-action-btn plan"
                onClick={() => {
                  openStudyPlanModal(lastSavedExam)
                  setLastSavedExam(null)
                }}
              >
                <CalendarDays size={15} /> View Study Plan
              </button>
              <button
                type="button"
                className="exam-action-btn dismiss"
                onClick={() => setLastSavedExam(null)}
              >
                Dismiss
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Filter Tabs */}
      <div className="exam-tabs-row">
        <button
          type="button"
          className={`exam-tab-btn ${activeTab === 'upcoming' ? 'active' : ''}`}
          onClick={() => setActiveTab('upcoming')}
        >
          Upcoming ({upcomingExams.length})
        </button>
        <button
          type="button"
          className={`exam-tab-btn ${activeTab === 'past' ? 'active' : ''}`}
          onClick={() => setActiveTab('past')}
        >
          Past ({pastExams.length})
        </button>
        <button
          type="button"
          className={`exam-tab-btn ${activeTab === 'all' ? 'active' : ''}`}
          onClick={() => setActiveTab('all')}
        >
          All Exams ({exams.length})
        </button>
      </div>

      {loading && <p>Loading your exams...</p>}
      {error && <div className="ai-error">{error}</div>}

      {/* Exams Grid */}
      {!loading && displayedExams.length === 0 ? (
        <div className="ai-empty-state">
          <CalendarDays size={40} className="ai-empty-icon" style={{ color: '#648a66' }} />
          <h3>No {activeTab} exams found</h3>
          <p>
            Schedule your midterms, finals, or practice tests to auto-resolve topics and generate custom study plans.
          </p>
          <button type="button" className="primary-button" onClick={openCreateModal} style={{ marginTop: 12 }}>
            <Plus size={16} /> Schedule First Exam
          </button>
        </div>
      ) : (
        <div className="exams-grid">
          {displayedExams.map((exam) => {
            const subject = subjects.find((s) => s.id === exam.subject_id)
            const daysLeft = getDaysRemaining(exam.date)
            const isPast = daysLeft < 0

            return (
              <div className={`exam-card ${isPast ? 'past' : ''}`} key={exam.id}>
                <div className="exam-card-top">
                  <div className="exam-type-badge">{exam.exam_type}</div>
                  <div className={`exam-countdown-badge ${daysLeft <= 2 && !isPast ? 'urgent' : ''}`}>
                    {daysLeft === 0
                      ? 'Today!'
                      : daysLeft === 1
                      ? 'Tomorrow!'
                      : daysLeft > 1
                      ? `In ${daysLeft} days`
                      : 'Completed'}
                  </div>
                </div>

                <h3 className="exam-card-title">{exam.name}</h3>

                <div className="exam-card-meta">
                  <span>
                    <BookOpen size={14} /> {subject?.name || 'Subject'}
                  </span>
                  <span>
                    <CalendarDays size={14} /> {exam.date} {exam.time && `at ${exam.time}`}
                  </span>
                  <span>
                    <Clock size={14} /> {exam.duration_minutes} mins · {exam.total_marks} Marks
                  </span>
                </div>

                <div className="exam-scope-overview">
                  <strong>Syllabus Scope:</strong>{' '}
                  {exam.scope_type === 'all'
                    ? 'Complete Subject Syllabus'
                    : exam.scope_type === 'modules'
                    ? `${exam.selected_modules.length} Module(s)`
                    : `${exam.selected_topics.length} Topic(s)`}
                  {exam.resolved_topics && exam.resolved_topics.length > 0 && (
                    <span className="exam-resolved-count">
                      ({exam.resolved_topics.length} topics included)
                    </span>
                  )}
                </div>

                {exam.marks_distribution && (
                  <p className="exam-pattern-hint">{exam.marks_distribution}</p>
                )}

                {/* Actions */}
                <div className="exam-card-actions">
                  <button
                    type="button"
                    className="exam-action-btn plan"
                    onClick={() => openStudyPlanModal(exam)}
                    title="Generate and view day-by-day study schedule"
                  >
                    <CalendarDays size={14} />
                    <span>Study Plan</span>
                  </button>

                  <button
                    type="button"
                    className="exam-action-btn mock"
                    onClick={() => onNavigateToMock?.(exam)}
                    title="Generate MCQs tailored to this exam"
                  >
                    <ClipboardList size={14} />
                    <span>Mock Exam</span>
                  </button>

                  <button
                    type="button"
                    className="exam-action-btn subjective"
                    onClick={() => onNavigateToSubjective?.(exam)}
                    title="Take a written test matching this exam pattern"
                  >
                    <FileCheck size={14} />
                    <span>Subjective</span>
                  </button>

                  <button
                    type="button"
                    className="exam-icon-btn"
                    onClick={() => openEditModal(exam)}
                    title="Edit exam"
                  >
                    <Edit3 size={15} />
                  </button>

                  <button
                    type="button"
                    className="exam-icon-btn delete"
                    onClick={() => setExamToDelete(exam)}
                    title="Delete exam"
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {/* Delete Exam Confirmation Modal */}
      {examToDelete && (
        <div className="modal-overlay">
          <div className="delete-modal" role="alertdialog">
            <div className="delete-modal-icon">
              <Trash2 size={24} />
            </div>
            <h3>Delete Exam?</h3>
            <p>
              Are you sure you want to delete <strong>"{examToDelete.name}"</strong>?
              This will also remove its associated study plan.
            </p>
            <div className="delete-modal-actions">
              <button
                type="button"
                className="modal-cancel-button"
                onClick={() => setExamToDelete(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="modal-delete-button"
                onClick={() => handleDeleteExam(examToDelete)}
              >
                Delete Exam
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Create / Edit Exam Modal */}
      {isModalOpen && (
        <div className="modal-overlay">
          <div className="exam-modal-container" role="dialog" aria-modal="true">
            <div className="exam-modal-header">
              <h3>{editingExam ? 'Edit Exam' : 'Schedule New Exam'}</h3>
              <button
                type="button"
                className="modal-close-btn"
                onClick={() => setIsModalOpen(false)}
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSaveExam} className="exam-form">
              <div className="exam-form-grid">
                {/* Subject */}
                <div className="ai-form-group">
                  <label className="ai-form-label">Subject</label>
                  <select
                    className="ai-select"
                    value={formSubjectId}
                    onChange={(e) => setFormSubjectId(e.target.value)}
                    required
                  >
                    {subjects.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Exam Name */}
                <div className="ai-form-group">
                  <label className="ai-form-label">Exam Name</label>
                  <input
                    type="text"
                    className="ai-select"
                    placeholder="e.g. Endterm Final Exam"
                    value={formName}
                    onChange={(e) => setFormName(e.target.value)}
                    required
                  />
                </div>

                {/* Exam Type */}
                <div className="ai-form-group">
                  <label className="ai-form-label">Exam Type</label>
                  <select
                    className="ai-select"
                    value={formType}
                    onChange={(e) => setFormType(e.target.value)}
                  >
                    <option value="Midterm">Midterm</option>
                    <option value="Endterm">Endterm</option>
                    <option value="Supplementary">Supplementary</option>
                    <option value="Quiz / Unit Test">Quiz / Unit Test</option>
                    <option value="Custom">Custom</option>
                  </select>
                </div>

                {/* Date & Time */}
                <div className="ai-form-group">
                  <label className="ai-form-label">Exam Date</label>
                  <input
                    type="date"
                    className="ai-select"
                    value={formDate}
                    onChange={(e) => setFormDate(e.target.value)}
                    required
                  />
                </div>

                <div className="ai-form-group">
                  <label className="ai-form-label">Start Time (optional)</label>
                  <input
                    type="time"
                    className="ai-select"
                    value={formTime}
                    onChange={(e) => setFormTime(e.target.value)}
                  />
                </div>

                {/* Total Marks & Duration */}
                <div className="ai-form-group">
                  <label className="ai-form-label">Total Marks</label>
                  <input
                    type="number"
                    className="ai-select"
                    min={5}
                    max={500}
                    value={formMarks}
                    onChange={(e) => setFormMarks(Number(e.target.value))}
                  />
                </div>

                <div className="ai-form-group">
                  <label className="ai-form-label">Duration (Minutes)</label>
                  <input
                    type="number"
                    className="ai-select"
                    min={15}
                    max={480}
                    value={formDuration}
                    onChange={(e) => setFormDuration(Number(e.target.value))}
                  />
                </div>

                <div className="ai-form-group">
                  <label className="ai-form-label">Estimated Question Count</label>
                  <input
                    type="number"
                    className="ai-select"
                    min={1}
                    max={100}
                    value={formCount}
                    onChange={(e) => setFormCount(Number(e.target.value))}
                  />
                </div>
              </div>

              {/* Syllabus Scope Resolution */}
              <div className="exam-scope-section">
                <label className="ai-form-label">Syllabus Scope</label>
                <div className="exam-scope-radios">
                  <label className="exam-radio-label">
                    <input
                      type="radio"
                      name="scopeType"
                      checked={formScopeType === 'all'}
                      onChange={() => setFormScopeType('all')}
                    />
                    <span>Complete Syllabus (All Modules)</span>
                  </label>
                  <label className="exam-radio-label">
                    <input
                      type="radio"
                      name="scopeType"
                      checked={formScopeType === 'modules'}
                      onChange={() => setFormScopeType('modules')}
                    />
                    <span>Select Specific Modules (auto-resolves all topics)</span>
                  </label>
                  <label className="exam-radio-label">
                    <input
                      type="radio"
                      name="scopeType"
                      checked={formScopeType === 'topics'}
                      onChange={() => setFormScopeType('topics')}
                    />
                    <span>Select Individual Topics</span>
                  </label>
                </div>

                {/* Module selection */}
                {formScopeType === 'modules' && (
                  <div className="exam-scope-selection-box">
                    {loadingSyllabus ? (
                      <p>Loading syllabus modules...</p>
                    ) : syllabusModules.length === 0 ? (
                      <p className="topic-empty-hint">
                        No syllabus structure extracted for this subject yet. Upload and extract a syllabus in My Library.
                      </p>
                    ) : (
                      syllabusModules.map((mod, idx) => {
                        const isChecked = formModules.includes(mod.name)
                        return (
                          <label key={idx} className={`topic-checkbox-label ${isChecked ? 'selected' : ''}`}>
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={() =>
                                setFormModules((prev) =>
                                  isChecked ? prev.filter((m) => m !== mod.name) : [...prev, mod.name]
                                )
                              }
                            />
                            <span>
                              <strong>{mod.name}</strong> ({mod.topics.length} topics)
                            </span>
                          </label>
                        )
                      })
                    )}
                  </div>
                )}

                {/* Individual topic selection */}
                {formScopeType === 'topics' && (
                  <div className="exam-scope-selection-box">
                    {syllabusModules.map((mod, mi) => (
                      <div key={mi} style={{ marginBottom: 10 }}>
                        <h5 style={{ margin: '4px 0 8px', color: 'var(--text)' }}>{mod.name}</h5>
                        <div className="topic-checkboxes-grid">
                          {mod.topics.map((tName, ti) => {
                            const isChecked = formTopics.includes(tName)
                            return (
                              <label key={ti} className={`topic-checkbox-label ${isChecked ? 'selected' : ''}`}>
                                <input
                                  type="checkbox"
                                  checked={isChecked}
                                  onChange={() =>
                                    setFormTopics((prev) =>
                                      isChecked ? prev.filter((t) => t !== tName) : [...prev, tName]
                                    )
                                  }
                                />
                                <span>{tName}</span>
                              </label>
                            )
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Marks distribution & Instructions */}
              <div className="ai-form-group">
                <label className="ai-form-label">Marks Distribution Pattern (optional)</label>
                <input
                  type="text"
                  className="ai-select"
                  placeholder="e.g. 5 MCQs (10m), 4 Short (20m), 2 Long (20m)"
                  value={formDistribution}
                  onChange={(e) => setFormDistribution(e.target.value)}
                />
              </div>

              <div className="ai-form-group">
                <label className="ai-form-label">Additional Instructions</label>
                <textarea
                  className="ai-textarea"
                  rows={2}
                  placeholder="e.g. Focus on Chapter 3 numericals and algorithm proofs"
                  value={formInstructions}
                  onChange={(e) => setFormInstructions(e.target.value)}
                />
              </div>

              <div className="exam-modal-footer">
                <button
                  type="button"
                  className="modal-cancel-button"
                  onClick={() => setIsModalOpen(false)}
                >
                  Cancel
                </button>
                <button type="submit" className="primary-button" disabled={savingExam}>
                  {savingExam ? 'Saving...' : editingExam ? 'Update Exam' : 'Save Exam'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Study Plan Drawer / Modal */}
      {selectedExamForPlan && (
        <div className="modal-overlay">
          <div className="study-plan-modal" role="dialog" aria-modal="true">
            <div className="study-plan-header">
              <div>
                <h3>Personalized Study Schedule</h3>
                <p>
                  Exam: <strong>{selectedExamForPlan.name}</strong> · Target: {selectedExamForPlan.date}
                </p>
              </div>
              <button
                type="button"
                className="modal-close-btn"
                onClick={() => setSelectedExamForPlan(null)}
              >
                <X size={18} />
              </button>
            </div>

            <div className="study-plan-body">
              <p style={{ color: 'var(--text-muted)', marginBottom: 14 }}>
                {Math.max(0, getDaysRemaining(selectedExamForPlan.date))} study days available before the exam. The exam day is excluded; revision fits within these days.
              </p>
              {/* Generation Controls */}
              <div className="study-plan-controls-bar">
                <div className="study-plan-control-item">
                  <label>Available Daily Hours:</label>
                  <input
                    type="number"
                    step="0.5"
                    min="1"
                    max="16"
                    value={planHours}
                    onChange={(e) => setPlanHours(Number(e.target.value))}
                  />
                </div>

                <div className="study-plan-control-item">
                  <label>Revision Days:</label>
                  <input
                    type="number"
                    min="0"
                    max={Math.max(0, getDaysRemaining(selectedExamForPlan.date) - 1)}
                    value={planRevisionDays}
                    onChange={(e) => setPlanRevisionDays(Math.max(0, Math.min(Number(e.target.value), getDaysRemaining(selectedExamForPlan.date) - 1)))}
                  />
                </div>

                <div className="study-plan-control-item grow">
                  <label>Focus Areas / Weak Topics:</label>
                  <input
                    type="text"
                    placeholder="e.g. Numerical problems, Graph traversals"
                    value={planFocus}
                    onChange={(e) => setPlanFocus(e.target.value)}
                  />
                </div>

                <button
                  type="button"
                  className="primary-button"
                  disabled={generatingPlan || getDaysRemaining(selectedExamForPlan.date) <= 0}
                  onClick={handleGeneratePlan}
                  style={{ alignSelf: 'flex-end', minHeight: 38 }}
                >
                  <Sparkles size={16} />
                  {generatingPlan ? 'Generating Plan...' : studyPlan ? 'Regenerate Plan' : 'Generate Study Plan'}
                </button>
              </div>

              {loadingPlan && <p>Loading saved study plan...</p>}

              {!loadingPlan && !studyPlan && !generatingPlan && (
                <div className="ai-empty-state" style={{ minHeight: 220 }}>
                  <CalendarDays size={32} style={{ color: '#648a66' }} />
                  <h4>No study schedule generated yet</h4>
                  <p>
                    Click "Generate Study Plan" to build a realistic daily study and revision roadmap leading up to {selectedExamForPlan.date}.
                  </p>
                </div>
              )}

              {studyPlan && (
                <div className="study-plan-schedule">
                  <div className="study-plan-overview-card">
                    <h4>Strategy Overview</h4>
                    <p>{studyPlan.overview}</p>
                  </div>

                  {/* Days Timeline */}
                  <div className="study-plan-timeline">
                    {studyPlan.days?.map((day, di) => (
                      <div className="study-plan-day-card" key={di}>
                        <div className="study-plan-day-header">
                          <span className="study-plan-day-num">{day.date_label || `Day ${day.day_number}`}</span>
                          <span className="study-plan-milestone">{day.milestone}</span>
                        </div>

                        <div className="study-plan-focus-tags">
                          {day.focus_topics?.map((topic, ti) => (
                            <span className="material-topic-tag" key={ti}>
                              {topic}
                            </span>
                          ))}
                        </div>

                        <ul className="study-plan-activities">
                          {day.activities?.map((act, ai) => (
                            <li key={ai}>{act}</li>
                          ))}
                        </ul>
                      </div>
                    ))}
                  </div>

                  {/* Revision Checklist */}
                  {studyPlan.revision_checklist && studyPlan.revision_checklist.length > 0 && (
                    <div className="study-plan-checklist-card">
                      <h4>
                        <ListOrdered size={16} /> Final Revision Checklist
                      </h4>
                      <ul>
                        {studyPlan.revision_checklist.map((item, ii) => (
                          <li key={ii}>{item}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="study-plan-footer">
              <button
                type="button"
                className="modal-cancel-button"
                onClick={() => setSelectedExamForPlan(null)}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  )
}
