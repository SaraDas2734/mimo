import { apiFetch, API } from '../auth/api'
import { usePopup } from './popupContext'
import { ApiError, explainApiError } from '../apiErrors'

import { useEffect, useState } from 'react'
import {
  BookOpen,
  Download,
  Loader2,
  RefreshCw,
} from 'lucide-react'



type Subject = {
  id: string
  name: string
}

type Module = {
  index: number
  name: string
  topic_count: number
}

type Props = {
  subjects: Subject[]
}

// Converts a subject name into a safe PDF filename.
function safeFileName(name: string): string {
  return (
    name
      .trim()
      .replace(/[^a-zA-Z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '') || 'Subject'
  )
}

function getPdfFileName(
  subjectName: string,
  selectedModule: string,
  modules: Module[]
): string {
  const subject = safeFileName(subjectName)

  if (selectedModule === 'all') {
    return `${subject}_Complete_Study_Guide.pdf`
  }

  const index = Number(selectedModule)
  const module = modules.find((item) => item.index === index)

  const moduleName = module
    ? safeFileName(module.name)
    : `Module_${index + 1}`

  return `${subject}_${moduleName}_Study_Guide.pdf`
}

export default function SmartStudyGuide({
  subjects,
}: Props) {
  const showPopup = usePopup()
  const [subjectId, setSubjectId] = useState('')
  const [modules, setModules] = useState<Module[]>([])
  const [selectedModule, setSelectedModule] = useState('all')
  const [studyMode, setStudyMode] = useState<'quick' | 'detailed'>('detailed')
  const [loading, setLoading] = useState(false)
  const [generating, setGenerating] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  const selectedSubject = subjects.find(
    (subject) => subject.id === subjectId
  )

  const pdfFileName = getPdfFileName(
    selectedSubject?.name || 'Subject',
    selectedModule,
    modules
  ).replace(".pdf", `_${studyMode}.pdf`)

  useEffect(() => {
    setSubjectId((previous) =>
      subjects.some((subject) => subject.id === previous)
        ? previous
        : subjects[0]?.id || ''
    )
  }, [subjects])

  useEffect(() => {
    if (!subjectId) {
      setModules([])
      return
    }

    let cancelled = false

    async function loadModules() {
      setLoading(true)
      setError('')
      setMessage('')
      setModules([])
      setSelectedModule('all')

      try {
        const response = await apiFetch(
          `${API}/ai/study-guide/modules/${subjectId}`
        )

        const data = await response.json()

        if (!response.ok) {
          throw new Error(
            data.detail || 'Could not load modules'
          )
        }

        if (!cancelled) {
          setModules(data.modules || [])
        }
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof Error
              ? err.message
              : 'Could not load modules'
          )
        }
      } finally {
        if (!cancelled) {
          setLoading(false)
        }
      }
    }

    void loadModules()

    return () => {
      cancelled = true
    }
  }, [subjectId])

  async function generate(force = false) {
    if (!subjectId || generating || loading) return

    const subjectName = selectedSubject?.name || 'Subject'

    const downloadName = getPdfFileName(
      subjectName,
      selectedModule,
      modules
    ).replace(".pdf", `_${studyMode}.pdf`)

    setGenerating(true)
    setError('')

    setMessage(
      force
        ? 'Regenerating study guide using Gemini. This may take several minutes.'
        : 'Preparing your study guide PDF. Cached modules will be reused when available.'
    )

    try {
      const response = await apiFetch(
        `${API}/ai/study-guide/generate`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
         body: JSON.stringify({
  subject_id: subjectId,
  subject_name: selectedSubject?.name || 'Subject',
  module_index:
    selectedModule === 'all'
      ? null
      : Number(selectedModule),
  force,
  study_mode: studyMode,
}),
        }
      )

      if (!response.ok) {
        const data = await response.json().catch(
          () => ({})
        )

        throw new ApiError(response.status, data.detail, 'PDF generation failed')
      }

      const blob = await response.blob()

      if (blob.size === 0) {
        throw new Error('The generated PDF is empty.')
      }

      const url = URL.createObjectURL(blob)

      try {
        const link = document.createElement('a')
        link.href = url
        link.download = downloadName

        document.body.appendChild(link)
        link.click()
        link.remove()
      } finally {
        // Allow the browser to begin the download before cleanup.
        window.setTimeout(() => {
          URL.revokeObjectURL(url)
        }, 1000)
      }

      setMessage(
        `Your study guide is ready! Download: ${downloadName}`
      )
    } catch (err) {
      showPopup(explainApiError(err, 'Could not create your study guide'))
      setMessage('')
      setError(
        err instanceof Error
          ? err.message
          : 'Something went wrong'
      )
    } finally {
      setGenerating(false)
    }
  }

  return (
    <section className="dashboard">
      <div className="section-heading">
        <h2>Smart Study Guide</h2>

        <p>
          Generate detailed module-wise notes with
          examples, revision points and related
          questions from uploaded materials.
        </p>
      </div>

      <div
        className="mimo-result"
        style={{
          maxWidth: 760,
          padding: 24,
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            marginBottom: 20,
          }}
        >
          <BookOpen size={22} />

          <h3 style={{ margin: 0 }}>
            Generate Study Guide
          </h3>
        </div>

        <label
          htmlFor="study-guide-subject"
          style={{
            display: 'block',
            marginBottom: 8,
          }}
        >
          Select Subject
        </label>

        <select
          id="study-guide-subject"
          value={subjectId}
          onChange={(event) =>
            setSubjectId(event.target.value)
          }
          disabled={generating}
          style={{
            width: '100%',
            padding: 12,
            marginBottom: 20,
            borderRadius: 10,
          }}
        >
          {subjects.map((subject) => (
            <option
              key={subject.id}
              value={subject.id}
            >
              {subject.name}
            </option>
          ))}
        </select>

        <label
          htmlFor="study-guide-module"
          style={{
            display: 'block',
            marginBottom: 8,
          }}
        >
          Select PDF
        </label>

        <select
          id="study-guide-module"
          value={selectedModule}
          onChange={(event) =>
            setSelectedModule(event.target.value)
          }
          disabled={loading || generating}
          style={{
            width: '100%',
            padding: 12,
            marginBottom: 12,
            borderRadius: 10,
          }}
        >
          <option value="all">
            Complete Subject PDF
          </option>

          {modules.map((module) => (
            <option
              key={module.index}
              value={module.index}
            >
              {module.name} — {module.topic_count} topics
            </option>
          ))}
        </select>

        <label htmlFor="study-mode" style={{ display: 'block', marginTop: 16, marginBottom: 8 }}>Study mode</label>
        <select id="study-mode" value={studyMode} disabled={generating}
          onChange={event => setStudyMode(event.target.value as 'quick' | 'detailed')}
          style={{ width: '100%', padding: 12, borderRadius: 10 }}>
          <option value="quick">Quick Revision</option>
          <option value="detailed">Detailed Study</option>
        </select>
        <p style={{ fontSize: 12, opacity: 0.75 }}>
          {studyMode === 'quick' ? 'Every topic, with concise definitions, formulas and exam tips.' : 'Every topic, with thorough explanations and step-by-step examples.'}
        </p>

        {subjectId && !loading && modules.length > 0 && (
          <p
            style={{
              fontSize: 12,
              opacity: 0.75,
              marginBottom: 20,
              overflowWrap: 'anywhere',
            }}
          >
            PDF filename: <strong>{pdfFileName}</strong>
          </p>
        )}

        {loading && (
          <p>Loading syllabus modules...</p>
        )}

        {error && (
          <p
            role="alert"
            style={{
              color: '#c0392b',
              marginBottom: 16,
            }}
          >
            {error}
          </p>
        )}

        {message && (
          <p
            role="status"
            style={{
              marginBottom: 16,
              overflowWrap: 'anywhere',
            }}
          >
            {message}
          </p>
        )}

        <div
          style={{
            display: 'flex',
            gap: 12,
            flexWrap: 'wrap',
          }}
        >
          <button
            type="button"
            className="primary-btn"
            onClick={() => void generate(false)}
            disabled={
              generating ||
              loading ||
              !subjectId ||
              modules.length === 0
            }
          >
            {generating ? (
              <Loader2 size={16} />
            ) : (
              <Download size={16} />
            )}
            {' '}
            {generating
              ? 'Generating PDF...'
              : 'Generate & Download PDF'}
          </button>

          <button
            type="button"
            onClick={() => void generate(true)}
            disabled={
              generating ||
              loading ||
              !subjectId ||
              modules.length === 0
            }
          >
            <RefreshCw size={16} />
            {' '}Regenerate
          </button>
        </div>

        <p
          style={{
            fontSize: 12,
            opacity: 0.7,
            marginTop: 16,
          }}
        >
          First generation uses Gemini and may take
          several minutes. Completed modules are cached.
          Regenerate makes fresh AI requests.
        </p>
      </div>
    </section>
  )
}
