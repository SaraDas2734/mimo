import { apiFetch, API } from '../auth/api'
import { useErrorPopup } from './popupContext'

import { useEffect, useState } from 'react'
import {
  Target,
  ClipboardList,
  FileCheck,
  Mic,
  BookOpen,
  AlertCircle,
  CheckCircle2,
} from 'lucide-react'

import type { Subject } from './MyLibrary'

type SubjectOverview = {
  subject_id: string
  has_syllabus: boolean
  total_topics: number
  content_covered_topics: number
  content_coverage_pct: number | null
  practiced_topics: number
  practice_coverage_pct: number | null
  unpracticed_topics: string[]
  uncovered_topics: string[]
  material_count: number
  mock_count: number
  subjective_count: number
  viva_count: number
}

type WeakTopic = { topic: string; score_pct: number; questions: number }
type WeakTopicData = {
  assessed_count: number
  unassessed_count: number
  weak: WeakTopic[]
  needs_practice: WeakTopic[]
  strong: WeakTopic[]
}

type RealAnalyticsData = {
  has_syllabus_anywhere: boolean
  total_syllabus_topics: number
  content_coverage_pct: number | null
  practice_coverage_pct: number | null
  content_covered_count: number
  practiced_topics_count: number
  mock_stats: {
    attempts: number
    avg_pct: number | null
  }
  subjective_stats: {
    attempts: number
    avg_pct: number | null
  }
  viva_stats: {
    attempts: number
    avg_pct: number | null
  }
  recent_attempts: {
    type: string
    subject_id: string
    date: string
    score: string
    percentage: number
  }[]
  subjects: SubjectOverview[]
}

type SyllabusResponse = {
  modules?: {
    topics?: {
      name?: string
    }[]
  }[]
}

type Props = {
  subjects: Subject[]
}



const emptyStats = {
  attempts: 0,
  avg_pct: null,
}

export default function StudyAnalytics({ subjects }: Props) {
  const [data, setData] = useState<RealAnalyticsData | null>(null)
  const [weakBySubject, setWeakBySubject] = useState<Record<string, WeakTopicData>>({})
  const [syllabusBySubject, setSyllabusBySubject] =
    useState<Record<string, number>>({})
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  useErrorPopup(error, 'Could not load study analytics')

  useEffect(() => {
    let cancelled = false

    async function loadAnalytics() {
      setLoading(true)
      setError('')

      try {
        const analyticsRequest = apiFetch(
          `${API}/ai/analytics/real-overview`
        )

        const syllabusRequests = subjects.map(async (subject) => {
          try {
            const response = await apiFetch(
              `${API}/ai/syllabus/${subject.id}`
            )

            if (!response.ok) {
              return {
                subjectId: subject.id,
                topicCount: 0,
              }
            }

            const syllabus: SyllabusResponse = await response.json()

            const uniqueTopics = new Set<string>()

            for (const module of syllabus.modules || []) {
              for (const topic of module.topics || []) {
                if (topic.name?.trim()) {
                  uniqueTopics.add(
                    topic.name.trim().toLowerCase()
                  )
                }
              }
            }

            return {
              subjectId: subject.id,
              topicCount: uniqueTopics.size,
            }
          } catch {
            return {
              subjectId: subject.id,
              topicCount: 0,
            }
          }
        })

        const weakResults = await Promise.all(subjects.map(async (subject) => {
          try {
            const response = await apiFetch(`${API}/ai/analytics/weak-topics/${subject.id}`)
            if (!response.ok) return null
            return { id: subject.id, data: (await response.json()) as WeakTopicData }
          } catch { return null }
        }))
        const [analyticsResponse, syllabusResults] =
          await Promise.all([
            analyticsRequest,
            Promise.all(syllabusRequests),
          ])

        if (!analyticsResponse.ok) {
          throw new Error(
            'Could not load analytics data'
          )
        }

        const analyticsData: RealAnalyticsData =
          await analyticsResponse.json()

        const syllabusCounts: Record<string, number> = {}

        for (const item of syllabusResults) {
          syllabusCounts[item.subjectId] = item.topicCount
        }

        if (!cancelled) {
          setWeakBySubject(Object.fromEntries(weakResults.filter((x): x is { id: string; data: WeakTopicData } => x !== null).map(x => [x.id, x.data])))
          setData(analyticsData)
          setSyllabusBySubject(syllabusCounts)
        }
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof Error
              ? err.message
              : 'Could not load analytics'
          )
        }
      } finally {
        if (!cancelled) {
          setLoading(false)
        }
      }
    }

    void loadAnalytics()

    return () => {
      cancelled = true
    }
  }, [subjects])

  if (loading) {
    return (
      <section className="dashboard mimo-analytics">
        <p>Loading study analytics...</p>
      </section>
    )
  }

  const subjectRows = subjects.map((subject) => {
    const overview = data?.subjects?.find(
      (item) => item.subject_id === subject.id
    )

    const parsedTopicCount =
      syllabusBySubject[subject.id] || 0

    const backendTopicCount =
      overview?.total_topics || 0

    const totalTopics =
      backendTopicCount > 0
        ? backendTopicCount
        : parsedTopicCount

    const hasSyllabus =
      totalTopics > 0

    const backendCoverageAvailable =
      Boolean(
        overview?.has_syllabus &&
        backendTopicCount > 0
      )

    const totalAttempts =
      (overview?.mock_count || 0) +
      (overview?.subjective_count || 0) +
      (overview?.viva_count || 0)

    return {
      subject,
      overview,
      totalTopics,
      hasSyllabus,
      backendCoverageAvailable,
      totalAttempts,
    }
  })

  const detectedTotalTopics = subjectRows.reduce(
    (sum, row) => sum + row.totalTopics,
    0
  )

  const hasAnySyllabus =
    subjectRows.some((row) => row.hasSyllabus) ||
    Boolean(data?.has_syllabus_anywhere)

  const backendCoverageReady =
    Boolean(
      data?.has_syllabus_anywhere &&
      data.content_coverage_pct != null &&
      data.total_syllabus_topics > 0
    )

  const backendPracticeReady =
    Boolean(
      data?.has_syllabus_anywhere &&
      data.practice_coverage_pct != null &&
      data.total_syllabus_topics > 0
    )

  const mockStats = data?.mock_stats || emptyStats
  const subjectiveStats = data?.subjective_stats || emptyStats
  const vivaStats = data?.viva_stats || emptyStats

  const hasAnyPractice =
    mockStats.attempts +
      subjectiveStats.attempts +
      vivaStats.attempts >
    0

  return (
    <section className="dashboard mimo-analytics">
      <div className="section-heading">
        <h2>Study Analytics</h2>
        <p>
          Derived exclusively from your actual syllabus
          coverage, uploaded materials, and verified
          practice attempts.
        </p>
      </div>

      {error && (
        <div
          className="ai-error"
          style={{ marginBottom: 20 }}
        >
          <AlertCircle size={16} />
          <span>{error}</span>
        </div>
      )}

      {/* PRIMARY METRICS */}

      <div className="analytics-primary-grid">

        {/* CONTENT COVERAGE */}

        <div className="analytics-metric-card">
          <div className="metric-header">
            <div className="metric-icon content">
              <BookOpen size={22} />
            </div>

            <div>
              <span className="metric-tag">
                METRIC A
              </span>
              <h3>Content Coverage</h3>
            </div>
          </div>

          <div className="metric-val-row">
            {backendCoverageReady ? (
              <>
                <span className="metric-large-pct">
                  {data!.content_coverage_pct}%
                </span>

                <span className="metric-ratio">
                  {data!.content_covered_count} /{' '}
                  {data!.total_syllabus_topics}{' '}
                  topics covered
                </span>
              </>
            ) : hasAnySyllabus ? (
              <span className="metric-empty-msg">
                Syllabus detected (
                {detectedTotalTopics ||
                  data?.total_syllabus_topics ||
                  0}{' '}
                topics). Content coverage is not
                calculated yet.
              </span>
            ) : (
              <span className="metric-empty-msg">
                No parsed syllabus found.
                Upload a syllabus to track coverage.
              </span>
            )}
          </div>

          <p className="metric-formula-hint">
            Unique syllabus topics mapped to at least
            one Study Material or PYQ.
          </p>
        </div>

        {/* PRACTICE COVERAGE */}

        <div className="analytics-metric-card">
          <div className="metric-header">
            <div className="metric-icon practice">
              <Target size={22} />
            </div>

            <div>
              <span className="metric-tag">
                METRIC B
              </span>
              <h3>Practice Coverage</h3>
            </div>
          </div>

          <div className="metric-val-row">
            {backendPracticeReady ? (
              <>
                <span className="metric-large-pct">
                  {data!.practice_coverage_pct}%
                </span>

                <span className="metric-ratio">
                  {data!.practiced_topics_count} /{' '}
                  {data!.total_syllabus_topics}{' '}
                  topics practiced
                </span>
              </>
            ) : hasAnySyllabus ? (
              <span className="metric-empty-msg">
                Syllabus detected. Practice coverage
                is not calculated yet.
              </span>
            ) : (
              <span className="metric-empty-msg">
                No parsed syllabus found.
                Upload a syllabus to track practice.
              </span>
            )}
          </div>

          <p className="metric-formula-hint">
            Unique topics practiced through Mock Exams,
            Subjective Tests, or Viva Coach.
          </p>
        </div>
      </div>

      {/* PRACTICE STATS */}

      <div
        className="stats-grid"
        style={{ marginTop: 20 }}
      >
        <div className="stat-card">
          <span
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 6,
            }}
          >
            <ClipboardList size={16} />
            Mock Exams
          </span>

          <h3>{mockStats.attempts} attempts</h3>

          <p>
            {mockStats.avg_pct != null
              ? `Average Score: ${mockStats.avg_pct}%`
              : 'No mock exams taken yet'}
          </p>
        </div>

        <div className="stat-card">
          <span
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 6,
            }}
          >
            <FileCheck size={16} />
            Subjective Tests
          </span>

          <h3>
            {subjectiveStats.attempts} evaluated
          </h3>

          <p>
            {subjectiveStats.avg_pct != null
              ? `Average Score: ${subjectiveStats.avg_pct}%`
              : 'No written tests submitted yet'}
          </p>
        </div>

        <div className="stat-card">
          <span
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 6,
            }}
          >
            <Mic size={16} />
            Viva Coach
          </span>

          <h3>{vivaStats.attempts} sessions</h3>

          <p>
            {vivaStats.avg_pct != null
              ? `Average Score: ${vivaStats.avg_pct}%`
              : 'No viva sessions completed yet'}
          </p>
        </div>
      </div>

      {/* SUBJECT BREAKDOWN */}

      <div
        className="mimo-result"
        style={{ marginTop: 24 }}
      >
        <h3>
          Subject Coverage & Practice Breakdown
        </h3>

        {subjects.length === 0 ? (
          <p className="topic-empty-hint">
            Add subjects in My Library to start
            tracking coverage.
          </p>
        ) : (
          <div className="analytics-subject-table">
            <div className="table-header-row">
              <span>Subject</span>
              <span>Content Coverage</span>
              <span>Practice Coverage</span>
              <span>Files</span>
              <span>Total Attempts</span>
            </div>

            {subjectRows.map((row) => {
              const {
                subject,
                overview,
                totalTopics,
                hasSyllabus,
                backendCoverageAvailable,
                totalAttempts,
              } = row

              return (
                <div
                  className="table-data-row"
                  key={subject.id}
                >
                  <strong>{subject.name}</strong>

                  {/* CONTENT COVERAGE */}

                  <span>
                    {!hasSyllabus ? (
                      <small className="text-muted">
                        No parsed syllabus found
                      </small>
                    ) : backendCoverageAvailable &&
                      overview?.content_coverage_pct != null ? (
                      <span className="table-pct-chip content">
                        {overview.content_coverage_pct}% (
                        {overview.content_covered_topics}/
                        {totalTopics})
                      </span>
                    ) : (
                      <small className="text-muted">
                        Syllabus detected (
                        {totalTopics} topics).
                        Coverage pending.
                      </small>
                    )}
                  </span>

                  {/* PRACTICE COVERAGE */}

                  <span>
                    {!hasSyllabus ? (
                      <small className="text-muted">
                        —
                      </small>
                    ) : backendCoverageAvailable &&
                      overview?.practice_coverage_pct != null ? (
                      <span className="table-pct-chip practice">
                        {overview.practice_coverage_pct}% (
                        {overview.practiced_topics}/
                        {totalTopics})
                      </span>
                    ) : (
                      <small className="text-muted">
                        {totalAttempts === 0
                          ? 'No practice yet'
                          : 'Coverage pending'}
                      </small>
                    )}
                  </span>

                  {/* FILES */}

                  <span>
                    {overview?.material_count || 0}{' '}
                    files
                  </span>

                  {/* ATTEMPTS */}

                  <span>
                    {totalAttempts}{' '}
                    test{totalAttempts === 1 ? '' : 's'}
                  </span>
                </div>
              )
            })}
          </div>
        )}
      </div>

      {/* SUBJECT-WISE WEAK TOPICS */}
      <div className="mimo-result" style={{ marginTop: 24 }}>
        <h3>Subject-wise Topic Performance</h3>
        {subjects.map(subject => {
          const info = weakBySubject[subject.id]
          return <div key={subject.id} style={{ marginTop: 18, paddingTop: 12, borderTop: '1px solid var(--border, #ddd)' }}>
            <h4>{subject.name}</h4>
            {!info ? <p>Topic analysis unavailable. Check that the backend is running.</p> : <>
              <p style={{ fontSize: 13 }}>{info.assessed_count} topics assessed · {info.unassessed_count} not assessed</p>
              {([['weak', 'Weak (below 50%)'], ['needs_practice', 'Needs Practice (50–74%)'], ['strong', 'Strong (75%+)']] as const).map(([key, label]) => <div key={key} style={{ marginTop: 12 }}>
                <strong>{label}</strong>
                {info[key].length ? <ul style={{ paddingLeft: 22, marginTop: 6 }}>
                  {info[key].map(t => <li key={t.topic}>{t.topic} — {t.score_pct}% ({t.questions} evaluated question{t.questions === 1 ? '' : 's'})</li>)}
                </ul> : <p style={{ fontSize: 13, opacity: .7 }}>No topics in this category yet.</p>}
              </div>)}
            </>}
          </div>
        })}
      </div>

      {/* RECENT PRACTICE ACTIVITY */}

      <div
        className="mimo-result"
        style={{ marginTop: 24 }}
      >
        <h3>Recent Practice Activity</h3>

        {!hasAnyPractice ? (
          <div className="analytics-empty-practice">
            <CheckCircle2
              size={32}
              style={{ opacity: 0.3 }}
            />

            <p>No practice attempts yet.</p>

            <small>
              Practice with Mock Exams,
              Subjective Tests, or Viva Coach
              to record verified performance.
            </small>
          </div>
        ) : (
          <div className="analytics-activity-list">
            {(data?.recent_attempts || []).map(
              (att, i) => {
                const subName =
                  subjects.find(
                    (s) => s.id === att.subject_id
                  )?.name || 'Subject'

                return (
                  <div
                    className="analytics-activity-row"
                    key={i}
                  >
                    <div className="activity-left">
                      <span className="activity-type-badge">
                        {att.type}
                      </span>

                      <strong>{subName}</strong>

                      <span className="activity-date">
                        {att.date
                          ? new Date(
                              att.date
                            ).toLocaleDateString()
                          : ''}
                      </span>
                    </div>

                    <div className="activity-right">
                      <span className="activity-score-raw">
                        {att.score}
                      </span>

                      <span className="activity-score-pct">
                        {att.percentage}%
                      </span>
                    </div>
                  </div>
                )
              }
            )}
          </div>
        )}
      </div>
    </section>
  )
}
