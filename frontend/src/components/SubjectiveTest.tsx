import { apiFetch, API } from '../auth/api'
import { usePopup, useErrorPopup } from './popupContext'
import { useEffect, useState, useRef } from 'react'
import {
  FileCheck,
  Clock,
  Upload,
  Sparkles,
  CheckCircle2,
  AlertTriangle,
  X,
  RotateCcw,
  BookOpen,
  ArrowRight,
  HelpCircle,
  FileText,
  History,
} from 'lucide-react'
import type { Subject } from './MyLibrary'
import type { Exam } from './ExamManager'
import MathMarkdown from './MathMarkdown'

type Question = {
  id: number
  question: string
  marks: number
  type: string
  topic?: string
  expected_key_points?: string[]
}

type QuestionPaper = {
  title: string
  total_marks: number
  duration_minutes: number
  difficulty: string
  questions: Question[]
}

type QuestionEvaluation = {
  question_id: number
  marks_obtained: number
  max_marks: number
  topic?: string
  correct_concepts?: string[]
  mistakes?: string[]
  missing_points?: string[]
  constructive_feedback?: string
  model_answer?: string
}

type EvaluationResult = {
  total_marks_obtained: number
  max_marks: number
  percentage: number
  overall_feedback: string
  question_evaluations: QuestionEvaluation[]
}

type AttemptRecord = {
  id: string
  subject_id: string
  date: string
  duration_seconds: number
  total_marks_obtained: number
  max_marks: number
  percentage: number
  topics_tested: string[]
  evaluation: EvaluationResult
  paper: QuestionPaper
}

type Props = {
  subjects: Subject[]
  initialExam?: Exam | null
}



export default function SubjectiveTest({ subjects, initialExam }: Props) {
  const showPopup = usePopup()
  const [selectedSubjectId, setSelectedSubjectId] = useState<string>(
    initialExam?.subject_id || subjects[0]?.id || ''
  )
  const [savedExams, setSavedExams] = useState<Exam[]>([])
  const [selectedExamId, setSelectedExamId] = useState<string>(initialExam?.id || '')

  // Syllabus topics for selected subject
  const [syllabusTopics, setSyllabusTopics] = useState<string[]>([])
  const [selectedTopics, setSelectedTopics] = useState<string[]>([])

  // Test setup parameters
  const [difficulty, setDifficulty] = useState<'Easy' | 'Medium' | 'Hard' | 'Mixed'>('Medium')
  const [totalMarks, setTotalMarks] = useState<number>(initialExam?.total_marks || 50)
  const [durationMinutes, setDurationMinutes] = useState<number>(initialExam?.duration_minutes || 60)
  const [questionCount, setQuestionCount] = useState<number>(initialExam?.question_count || 5)
  const [customInstructions, setCustomInstructions] = useState<string>(
    initialExam?.additional_instructions || ''
  )

  // Test states
  const [status, setStatus] = useState<'setup' | 'generating' | 'testing' | 'evaluating' | 'result'>('setup')
  const [error, setError] = useState('')
  useErrorPopup(error, 'Could not complete your test request')
  const [paper, setPaper] = useState<QuestionPaper | null>(null)

  // Timer state
  const [timeLeftSeconds, setTimeLeftSeconds] = useState<number>(0)
  const testStartTime = useRef(0)
  const timerRef = useRef<number | null>(null)

  // Student answer inputs
  const [typedAnswers, setTypedAnswers] = useState('')
  const [uploadedFiles, setUploadedFiles] = useState<File[]>([])
  const [filePreviews, setFilePreviews] = useState<string[]>([])

  // Evaluation outcome
  const [evaluation, setEvaluation] = useState<EvaluationResult | null>(null)

  // Past attempts
  const [showHistory, setShowHistory] = useState(false)
  const [pastAttempts, setPastAttempts] = useState<AttemptRecord[]>([])

  // Fetch saved exams and syllabus when subject changes
  useEffect(() => {
    if (!selectedSubjectId) return

    // Fetch exams
    apiFetch(`${API}/ai/subjects/${selectedSubjectId}/exams`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => setSavedExams(data?.exams || []))
      .catch(() => setSavedExams([]))

    // Fetch syllabus
    apiFetch(`${API}/ai/syllabus/${selectedSubjectId}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data && Array.isArray(data.modules)) {
          const tops: string[] = []
          data.modules.forEach((m: { topics?: { name?: string }[] }) => {
            ;(m.topics || []).forEach((t) => {
              if (t.name && !tops.includes(t.name)) tops.push(t.name)
            })
          })
          setSyllabusTopics(tops)
        } else {
          setSyllabusTopics([])
        }
      })
      .catch(() => setSyllabusTopics([]))

    // Fetch past attempts
    apiFetch(`${API}/ai/subjects/${selectedSubjectId}/subjective-attempts`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => setPastAttempts(data?.attempts || []))
      .catch(() => setPastAttempts([]))
  }, [selectedSubjectId])

  // When saved exam is selected, auto-fill parameters
  useEffect(() => {
    if (!selectedExamId) return
    const exam = savedExams.find((e) => e.id === selectedExamId)
    if (exam) {
      setTotalMarks(exam.total_marks || 50)
      setDurationMinutes(exam.duration_minutes || 60)
      setQuestionCount(exam.question_count || 5)
      setCustomInstructions(exam.marks_distribution || exam.additional_instructions || '')
      if (exam.resolved_topics && exam.resolved_topics.length > 0) {
        setSelectedTopics(exam.resolved_topics)
      }
    }
  }, [selectedExamId, savedExams])

  // Countdown timer using real timestamps
  useEffect(() => {
    if (status !== 'testing' || !paper) {
      if (timerRef.current) clearInterval(timerRef.current)
      return
    }

    const end = testStartTime.current + paper.duration_minutes * 60_000
    const updateTimer = () => {
      const remaining = Math.max(0, Math.ceil((end - Date.now()) / 1000))
      setTimeLeftSeconds(remaining)

      if (remaining <= 0) {
        if (timerRef.current) clearInterval(timerRef.current)
      }
    }
    timerRef.current = window.setInterval(updateTimer, 1000)
    updateTimer()

    return () => {
      if (timerRef.current) clearInterval(timerRef.current)
    }
  }, [status, paper])

  async function handleGeneratePaper() {
    if (!selectedSubjectId) {
      setError('Please select a subject first.')
      return
    }

    setStatus('generating')
    setError('')
    setPaper(null)

    try {
      const response = await apiFetch(`${API}/ai/subjective-test/generate-paper`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          subject_id: selectedSubjectId,
          exam_id: selectedExamId || null,
          topics: selectedTopics,
          difficulty,
          duration_minutes: Number(durationMinutes),
          total_marks: Number(totalMarks),
          question_count: Number(questionCount),
          instructions: customInstructions,
        }),
      })

      const data = await response.json()
      if (!response.ok) {
        throw new Error(data.detail || 'Failed to generate question paper')
      }

      testStartTime.current = Date.now()
      setTimeLeftSeconds(data.duration_minutes * 60)
      setPaper(data)
      setStatus('testing')
      setTypedAnswers('')
      setUploadedFiles([])
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Paper generation failed')
      setStatus('setup')
    }
  }

  useEffect(() => {
    const previews = uploadedFiles.map((file) =>
      /\.(png|jpe?g)$/i.test(file.name) ? URL.createObjectURL(file) : '',
    )
    setFilePreviews(previews)
    return () => previews.filter(Boolean).forEach((preview) => URL.revokeObjectURL(preview))
  }, [uploadedFiles])

  function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? [])
    e.target.value = ''
    if (files.length > 0) {
      const nextFiles = [...uploadedFiles, ...files]
      if (nextFiles.some((file) => !/\.(pdf|png|jpe?g)$/i.test(file.name))) {
        setError('Upload a PDF, PNG or JPG answer sheet.')
        return
      }
      if (nextFiles.length > 8 || (nextFiles.some((file) => /\.pdf$/i.test(file.name)) && nextFiles.length !== 1)) {
        setError('Upload one PDF or up to 8 answer sheet images.')
        return
      }
      if (nextFiles.reduce((total, file) => total + file.size, 0) > 10 * 1024 * 1024) {
        setError('Answer sheet files must be 10 MB total or less.')
        return
      }
      setError('')
      setUploadedFiles(nextFiles)
    }
  }

  function removeFile(index: number) {
    setUploadedFiles((prev) => prev.filter((_, i) => i !== index))
  }

  async function handleSubmitForEvaluation() {
    if (!paper) return
    if (!typedAnswers.trim() && uploadedFiles.length === 0) {
      showPopup({ title: 'Add your answers first', message: 'Type your answers or upload photos of your written answer sheets before submitting.', tone: 'warning' })
      return
    }

    setStatus('evaluating')
    setError('')

    const durationTaken = Math.max(1, Math.round((Date.now() - testStartTime.current) / 1000))

    const formData = new FormData()
    formData.append('subject_id', selectedSubjectId)
    formData.append('paper_json', JSON.stringify(paper))
    formData.append('text_answers', typedAnswers.trim())
    formData.append('duration_taken_seconds', String(durationTaken))

    uploadedFiles.forEach((file) => {
      formData.append('files', file)
    })

    try {
      const response = await apiFetch(`${API}/ai/subjective-test/evaluate`, {
        method: 'POST',
        body: formData,
      })

      const data = await response.json()
      if (!response.ok) {
        throw new Error(data.detail || 'Evaluation failed')
      }

      setEvaluation(data.evaluation)
      setStatus('result')

      // Refresh past attempts
      apiFetch(`${API}/ai/subjects/${selectedSubjectId}/subjective-attempts`)
        .then((res) => (res.ok ? res.json() : null))
        .then((d) => setPastAttempts(d?.attempts || []))
        .catch(() => {})
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Evaluation failed')
      setStatus('testing')
    }
  }

  function handleReset() {
    setStatus('setup')
    setPaper(null)
    setEvaluation(null)
    setTypedAnswers('')
    setUploadedFiles([])
    setFilePreviews([])
    setError('')
  }

  function formatTime(seconds: number) {
    const mins = Math.floor(seconds / 60)
    const secs = seconds % 60
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
  }

  return (
    <section className="subjective-test-page">
      {/* Header */}
      <div className="exam-manager-header">
        <div className="exam-manager-title-group">
          <div className="ai-tool-icon" style={{ background: '#ce789418', color: '#ce7894' }}>
            <FileCheck size={26} />
          </div>
          <div>
            <h2>Subjective Test</h2>
            <p className="ai-tool-subline">
              Timed written examinations with AI question paper generation, multi-page handwritten sheet evaluation, and detailed rubrics.
            </p>
          </div>
        </div>

        <button
          type="button"
          className="syllabus-reextract-btn"
          onClick={() => setShowHistory(!showHistory)}
        >
          <History size={16} />
          {showHistory ? 'Hide History' : `Past Attempts (${pastAttempts.length})`}
        </button>
      </div>

      {/* History Drawer */}
      {showHistory && (
        <div className="subjective-history-drawer">
          <div className="subjective-history-header">
            <h4>Past Subjective Test Attempts</h4>
            <button
              type="button"
              className="modal-close-btn"
              onClick={() => setShowHistory(false)}
            >
              <X size={16} />
            </button>
          </div>
          {pastAttempts.length === 0 ? (
            <p className="topic-empty-hint">No past subjective test attempts yet.</p>
          ) : (
            <div className="subjective-history-list">
              {pastAttempts.map((att, idx) => (
                <div className="subjective-history-card" key={idx}>
                  <div className="history-card-top">
                    <strong>{att.paper?.title || 'Subjective Exam'}</strong>
                    <span className="history-pct-badge">{att.percentage}%</span>
                  </div>
                  <div className="history-card-meta">
                    <span>
                      Score: {att.total_marks_obtained} / {att.max_marks} Marks
                    </span>
                    <span>Date: {new Date(att.date).toLocaleDateString()}</span>
                    <span>Duration: {Math.round(att.duration_seconds / 60)} mins</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {error && (
        <div className="ai-error" style={{ marginBottom: 20 }}>
          <AlertTriangle size={16} />
          <span>{error}</span>
        </div>
      )}

      {/* ── STEP 1: SETUP ── */}
      {status === 'setup' && (
        <div className="subjective-setup-container">
          <div className="ai-tool-panel">
            <h3 style={{ margin: '0 0 16px', color: 'var(--text)' }}>
              Configure Written Examination
            </h3>

            <div className="ai-form-group">
              <label className="ai-form-label">
                <BookOpen size={15} /> Select Subject
              </label>
              <select
                className="ai-select"
                value={selectedSubjectId}
                onChange={(e) => {
                  setSelectedSubjectId(e.target.value)
                  setSelectedExamId('')
                }}
              >
                {subjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>

            {/* Saved Exam Optional Link */}
            {savedExams.length > 0 && (
              <div className="ai-form-group">
                <label className="ai-form-label">
                  <FileText size={15} /> Match Saved Exam Scope & Pattern (optional)
                </label>
                <select
                  className="ai-select"
                  value={selectedExamId}
                  onChange={(e) => setSelectedExamId(e.target.value)}
                >
                  <option value="">— Custom General Test —</option>
                  {savedExams.map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.name} ({e.exam_type} · {e.date})
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Parameter controls */}
            <div className="mimo-two-fields" style={{ marginTop: 14 }}>
              <div className="ai-form-group">
                <label className="ai-form-label">Difficulty</label>
                <select
                  className="ai-select"
                  value={difficulty}
                  onChange={(e) => setDifficulty(e.target.value as any)}
                >
                  <option value="Easy">Easy</option>
                  <option value="Medium">Medium</option>
                  <option value="Hard">Hard</option>
                  <option value="Mixed">Mixed</option>
                </select>
              </div>

              <div className="ai-form-group">
                <label className="ai-form-label">Duration (Minutes)</label>
                <input
                  type="number"
                  className="ai-select"
                  min={10}
                  max={240}
                  value={durationMinutes}
                  onChange={(e) => setDurationMinutes(Number(e.target.value))}
                />
              </div>

              <div className="ai-form-group">
                <label className="ai-form-label">Total Marks</label>
                <input
                  type="number"
                  className="ai-select"
                  min={10}
                  max={200}
                  value={totalMarks}
                  onChange={(e) => setTotalMarks(Number(e.target.value))}
                />
              </div>

              <div className="ai-form-group">
                <label className="ai-form-label">Question Count</label>
                <input
                  type="number"
                  className="ai-select"
                  min={2}
                  max={20}
                  value={questionCount}
                  onChange={(e) => setQuestionCount(Number(e.target.value))}
                />
              </div>
            </div>

            {/* Topic scope picker */}
            {syllabusTopics.length > 0 && !selectedExamId && (
              <div className="ai-form-group" style={{ marginTop: 16 }}>
                <label className="ai-form-label">Specific Syllabus Topics (optional)</label>
                <div className="topic-checkboxes-grid" style={{ maxHeight: 180, overflowY: 'auto' }}>
                  {syllabusTopics.map((top, idx) => {
                    const isChecked = selectedTopics.includes(top)
                    return (
                      <label key={idx} className={`topic-checkbox-label ${isChecked ? 'selected' : ''}`}>
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() =>
                            setSelectedTopics((prev) =>
                              isChecked ? prev.filter((t) => t !== top) : [...prev, top]
                            )
                          }
                        />
                        <span>{top}</span>
                      </label>
                    )
                  })}
                </div>
              </div>
            )}

            <div className="ai-form-group" style={{ marginTop: 14 }}>
              <label className="ai-form-label">Special Pattern or Instructions</label>
              <textarea
                className="ai-textarea"
                rows={2}
                placeholder="e.g. Include 1 numerical problem, 2 descriptive questions"
                value={customInstructions}
                onChange={(e) => setCustomInstructions(e.target.value)}
              />
            </div>

            <button
              type="button"
              className="primary-button"
              onClick={handleGeneratePaper}
              style={{ marginTop: 20, width: '100%', justifyContent: 'center' }}
            >
              <Sparkles size={16} /> Generate Question Paper & Start Timer
            </button>
          </div>
        </div>
      )}

      {/* ── STEP 2: GENERATING ── */}
      {status === 'generating' && (
        <div className="ai-loading-state">
          <Sparkles size={36} className="spin ai-loader-icon" style={{ color: '#ce7894' }} />
          <h3>Generating Structured Question Paper...</h3>
          <p>Analyzing syllabus topics, balancing marks distribution, and formulating questions.</p>
        </div>
      )}

      {/* ── STEP 3: TESTING (TIMED EXAMINATION) ── */}
      {status === 'testing' && paper && (
        <div className="subjective-test-active">
          {/* Sticky Timer Bar */}
          <div className="test-timer-bar">
            <div className="test-timer-info">
              <span className="test-timer-badge">
                <Clock size={16} />
                <strong className={timeLeftSeconds <= 300 ? 'timer-urgent' : ''}>
                  {formatTime(timeLeftSeconds)}
                </strong>{' '}
                remaining
              </span>
              <span>Total Marks: {paper.total_marks}</span>
            </div>

            <button
              type="button"
              className="primary-button"
              onClick={handleSubmitForEvaluation}
            >
              Submit Test for Evaluation <ArrowRight size={16} />
            </button>
          </div>

          <div className="subjective-test-layout">
            {/* Question Paper */}
            <div className="subjective-questions-panel">
              <div className="questions-paper-header">
                <h3>{paper.title}</h3>
                <div className="paper-meta-row">
                  <span>Duration: {paper.duration_minutes} Minutes</span>
                  <span>Maximum Marks: {paper.total_marks}</span>
                  <span>Difficulty: {paper.difficulty}</span>
                </div>
              </div>

              <div className="questions-list">
                {paper.questions?.map((q, idx) => (
                  <div className="question-card" key={q.id || idx}>
                    <div className="question-card-header">
                      <span className="question-num-tag">Question {idx + 1}</span>
                      <span className="question-type-tag">{q.type}</span>
                      {q.topic && <span className="question-topic-tag">{q.topic}</span>}
                      <span className="question-marks-badge">[{q.marks} Marks]</span>
                    </div>

                    <div className="question-text mimo-markdown-answer"><MathMarkdown text={q.question} /></div>
                  </div>
                ))}
              </div>
            </div>

            {/* Answer submission */}
            <div className="subjective-submission-panel">
              <div className="submission-box-header">
                <h4>Evaluate this test</h4>
                <p>{timeLeftSeconds === 0
                  ? 'Time is up. Upload your written pages or submit the answers you already typed.'
                  : 'Upload your written answers or type them below to get a score and feedback.'} Your answers will be evaluated against this test’s questions automatically.</p>
              </div>

              {/* Upload multi-page photos */}
              <div className="answer-upload-zone">
                <label className="upload-dropzone">
                  <Upload size={24} />
                  <span>Upload Handwritten Answer Sheets</span>
                  <small>One PDF or up to 8 PNG or JPG images, 10 MB total</small>
                  <input
                    type="file"
                    multiple
                    accept=".png,.jpg,.jpeg,.pdf"
                    onChange={handleFileUpload}
                    style={{ display: 'none' }}
                  />
                </label>

                {uploadedFiles.length > 0 && (
                  <div className="uploaded-pages-grid">
                    {uploadedFiles.map((f, fi) => (
                      <div className="uploaded-page-thumb" key={fi}>
                        {filePreviews[fi] ? (
                          <img src={filePreviews[fi]} alt={`Page ${fi + 1}`} />
                        ) : (
                          <div className="pdf-thumb-placeholder">
                            <FileText size={20} />
                            <span>{f.name}</span>
                          </div>
                        )}
                        <span className="page-num-pill">Page {fi + 1}</span>
                        <button
                          type="button"
                          className="page-remove-btn"
                          onClick={() => removeFile(fi)}
                          title="Remove page"
                        >
                          <X size={13} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Typed answer text */}
              <div className="ai-form-group" style={{ marginTop: 14 }}>
                <label className="ai-form-label">Typed Answers / Notes (optional)</label>
                <textarea
                  className="ai-textarea"
                  rows={8}
                  placeholder="Type your answers here or add explanatory notes for your uploaded pages..."
                  value={typedAnswers}
                  readOnly={timeLeftSeconds === 0}
                  onChange={(e) => setTypedAnswers(e.target.value)}
                />
              </div>

              <button
                type="button"
                className="primary-button"
                onClick={handleSubmitForEvaluation}
                style={{ width: '100%', justifyContent: 'center', marginTop: 16 }}
              >
                Submit Answers for AI Evaluation
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── STEP 4: EVALUATING ── */}
      {status === 'evaluating' && (
        <div className="ai-loading-state">
          <Sparkles size={36} className="spin ai-loader-icon" style={{ color: '#ce7894' }} />
          <h3>Evaluating Answer Sheet with AI...</h3>
          <p>
            Matching answers to rubric, assessing conceptual correctness, calculating marks question-by-question, and generating constructive feedback.
          </p>
        </div>
      )}

      {/* ── STEP 5: EVALUATION RESULTS ── */}
      {status === 'result' && evaluation && (
        <div className="subjective-results-container">
          <div className="subjective-score-card">
            <div className="score-main-col">
              <span className="score-eyebrow">EXAMINATION EVALUATION RESULT</span>
              <h2>
                {evaluation.total_marks_obtained} / {evaluation.max_marks}
              </h2>
              <p className="score-percentage">{evaluation.percentage}% Overall Score</p>
              <div className="overall-feedback-text mimo-markdown-answer"><MathMarkdown text={evaluation.overall_feedback} /></div>
            </div>

            <button type="button" className="ai-reset-btn" onClick={handleReset}>
              <RotateCcw size={15} /> Retake or New Test
            </button>
          </div>

          <h3 style={{ margin: '28px 0 16px', color: 'var(--text)' }}>
            Question-by-Question Detailed Assessment
          </h3>

          <div className="evaluations-list">
            {evaluation.question_evaluations?.map((qEval, idx) => (
              <div className="evaluation-card" key={idx}>
                <div className="evaluation-card-header">
                  <div>
                    <h4>Question {qEval.question_id || idx + 1}</h4>
                    {qEval.topic && <span className="eval-topic-tag">{qEval.topic}</span>}
                  </div>
                  <div className="eval-marks-pill">
                    Score: <strong>{qEval.marks_obtained}</strong> / {qEval.max_marks}
                  </div>
                </div>

                {/* Correct concepts */}
                {qEval.correct_concepts && qEval.correct_concepts.length > 0 && (
                  <div className="eval-section correct">
                    <strong>
                      <CheckCircle2 size={15} /> Correct Points & Understanding:
                    </strong>
                    <ul>
                      {qEval.correct_concepts.map((pt, pi) => (
                        <li key={pi}><MathMarkdown text={pt} /></li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* Conceptual mistakes */}
                {qEval.mistakes && qEval.mistakes.length > 0 && (
                  <div className="eval-section mistakes">
                    <strong>
                      <AlertTriangle size={15} /> Conceptual Mistakes / Misconceptions:
                    </strong>
                    <ul>
                      {qEval.mistakes.map((m, mi) => (
                        <li key={mi}><MathMarkdown text={m} /></li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* Missing points */}
                {qEval.missing_points && qEval.missing_points.length > 0 && (
                  <div className="eval-section missing">
                    <strong>
                      <HelpCircle size={15} /> Missing Elements:
                    </strong>
                    <ul>
                      {qEval.missing_points.map((mp, mpi) => (
                        <li key={mpi}><MathMarkdown text={mp} /></li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* Feedback */}
                {qEval.constructive_feedback && (
                  <div className="eval-section feedback">
                    <strong>Constructive Feedback:</strong>
                    <MathMarkdown text={qEval.constructive_feedback} />
                  </div>
                )}

                {/* Model answer */}
                {qEval.model_answer && (
                  <div className="eval-section model">
                    <strong>Model Answer:</strong>
                    <MathMarkdown text={qEval.model_answer} />
                  </div>
                )}
              </div>
            ))}
          </div>

          <div style={{ marginTop: 28, display: 'flex', justifyContent: 'center' }}>
            <button type="button" className="primary-button" onClick={handleReset}>
              <RotateCcw size={16} /> Return to Examination Setup
            </button>
          </div>
        </div>
      )}
    </section>
  )
}
