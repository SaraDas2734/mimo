import { AccountMenu } from './auth/AuthGate'
import { useAuth } from './auth/authContext'
import { accountJson } from './auth/api'
import { supabase } from './auth/supabase'
import SavedHistory from './components/SavedHistory'
import { apiFetch, API } from './auth/api'

import { useEffect, useState } from 'react'
import type { ComponentType } from 'react'

import {
  LayoutDashboard,
  BookOpen,
  BookOpenText,
  FileQuestion,
  CalendarDays,
  ClipboardList,
  FileCheck,
  Mic,
  MessageCircle,
  BarChart3,
  Settings,
  GraduationCap,
  Sparkles,
  ArrowRight,
} from 'lucide-react'

import './App.css'

import MyLibrary from './components/MyLibrary'
import type { Subject } from './components/MyLibrary'

import AITool from './components/AITool'
import StudyAnalytics from './components/StudyAnalytics'
import ExamManager from './components/ExamManager'
import type { Exam } from './components/ExamManager'
import SubjectiveTest from './components/SubjectiveTest'
import SmartStudyGuide from './components/smart_study_guide'

const AI_FEATURES = [
  'PYQ Analyzer',
  'Mock Exams',
  'Viva Coach',
  'Ask mimo',
] as const

type AIFeatureName = (typeof AI_FEATURES)[number]

const menuItems: {
  name: string
  icon: ComponentType<{ size?: number }>
}[] = [
  { name: 'Dashboard', icon: LayoutDashboard },
  { name: 'My Library', icon: BookOpen },
  { name: 'Smart Study Guide', icon: BookOpenText },
  { name: 'AI Notes', icon: BookOpenText },
  { name: 'PYQ Analyzer', icon: FileQuestion },
  { name: 'Study Planner', icon: CalendarDays },
  { name: 'Mock Exams', icon: ClipboardList },
  { name: 'Answer Evaluator', icon: FileCheck },
  { name: 'Viva Coach', icon: Mic },
  { name: 'Ask mimo', icon: MessageCircle },
  { name: 'Analytics', icon: BarChart3 },
  { name: 'Settings', icon: Settings },
]

function isAIFeature(name: string): name is AIFeatureName {
  return (AI_FEATURES as readonly string[]).includes(name)
}

function App() {
  const [activePage, setActivePage] = useState('Dashboard')

  const [selectedExamForTool, setSelectedExamForTool] =
    useState<Exam | null>(null)

  const [upcomingExamsCount, setUpcomingExamsCount] =
    useState<number>(0)

  const { user } = useAuth()
  const [subjects, setSubjects] = useState<Subject[]>([])
  const [cloudError, setCloudError] = useState('')
  const [workspaceReady, setWorkspaceReady] = useState(false)

  const [theme, setTheme] = useState(
    'lavender'
  )

  useEffect(() => {
    document.documentElement.setAttribute(
      'data-theme',
      theme
    )


  }, [theme])

  const [mode, setMode] = useState(
    'light'
  )

  useEffect(() => {
    document.documentElement.setAttribute(
      'data-mode',
      mode
    )


  }, [mode])


  useEffect(() => {
    let active = true
    Promise.all([
      accountJson('subjects'),
      supabase!.from('user_preferences').select('theme,mode').eq('user_id', user.id).maybeSingle(),
    ]).then(([savedSubjects, prefs]) => {
      if (!active) return
      if (prefs.error) throw prefs.error
      setSubjects(savedSubjects)
      setTheme(prefs.data?.theme || 'lavender')
      setMode(prefs.data?.mode || 'light')
      setWorkspaceReady(true)
    }).catch(() => { if (active) setCloudError('Could not load your study space. Check your connection and Supabase setup, then refresh.') })
    return () => { active = false }
  }, [user.id])

  useEffect(() => {
    apiFetch(`${API}/ai/exams`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data && Array.isArray(data.exams)) {
          const nowStr = new Date()
            .toISOString()
            .split('T')[0]

          const upcoming = data.exams.filter(
            (e: Exam) => e.date >= nowStr
          )

          setUpcomingExamsCount(upcoming.length)
        }
      })
      .catch(() => setUpcomingExamsCount(0))
  }, [activePage])

  async function addSubject(name: string) {
    try {
      const subject = await accountJson('subjects', { method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({ name }) })
      setSubjects(previous => [...previous, subject]); setCloudError('')
    } catch (error) { setCloudError(error instanceof Error ? error.message : 'Could not create subject.') }
  }

  async function deleteSubject(id: string) {
    try {
      await accountJson(`subjects/${id}`, { method: 'DELETE' })
      setSubjects(previous => previous.filter(subject => subject.id !== id)); setCloudError('')
    } catch (error) { setCloudError(error instanceof Error ? error.message : 'Could not delete subject.') }
  }

  useEffect(() => {
    if (!workspaceReady) return
    const timer = window.setTimeout(() => {
      supabase!.from('user_preferences').upsert({user_id: user.id, theme, mode, updated_at: new Date().toISOString()})
        .then(({error}) => { if (error) setCloudError('Appearance could not be saved. Please try again.') })
    }, 400)
    return () => window.clearTimeout(timer)
  }, [theme, mode, user.id, workspaceReady])

  return (
    <div className="app-layout">
      <aside className="sidebar">
        <h1 className="logo">mimo</h1>

        <p className="sidebar-label">
          YOUR STUDY SPACE
        </p>

        <nav className="navigation">
          {menuItems.map((item) => {
            const Icon = item.icon

            return (
              <button
                key={item.name}
                className={
                  activePage === item.name
                    ? 'nav-item active'
                    : 'nav-item'
                }
                onClick={() =>
                  setActivePage(item.name)
                }
              >
                <Icon size={19} />
                <span>{item.name}</span>
              </button>
            )
          })}
        </nav>

        <div className="sidebar-footer">
          <GraduationCap size={20} />
          <span>
            your little study sidekick.
          </span>
        </div>
      </aside>

      <main className="main-content">
        <header className="topbar">
          <span>My Workspace</span>
          <AccountMenu />
        </header>

        {cloudError && <div className="cloud-status" role="alert">{cloudError}</div>}
        {!workspaceReady ? <p role="status">Loading your study space?</p> : activePage === 'Dashboard' ? (
          <div className="dashboard">
            <section className="greeting">
              <p className="eyebrow">
                YOUR STUDY COMPANION
              </p>

              <h2>Welcome, {user.user_metadata.given_name || user.user_metadata.full_name || 'student'}!</h2>

              <p>
                Everything you need to study smarter,
                all in one place.
              </p>
            </section>

            <section className="stats-grid">
              <div
                className="stat-card cursor-pointer"
                onClick={() =>
                  setActivePage('My Library')
                }
                style={{ cursor: 'pointer' }}
              >
                <span>Subjects</span>
                <h3>{subjects.length}</h3>
                <p>Subjects in My Library</p>
              </div>

              <div
                className="stat-card cursor-pointer"
                onClick={() =>
                  setActivePage('Study Planner')
                }
                style={{ cursor: 'pointer' }}
              >
                <span>Upcoming Exams</span>
                <h3>{upcomingExamsCount}</h3>

                <p>
                  {upcomingExamsCount === 1
                    ? '1 exam scheduled'
                    : `${upcomingExamsCount} exams scheduled`}
                </p>
              </div>

              <div
                className="stat-card cursor-pointer"
                onClick={() =>
                  setActivePage('Analytics')
                }
                style={{ cursor: 'pointer' }}
              >
                <span>Study Analytics</span>
                <h3>Verified</h3>
                <p>Track coverage & scores</p>
              </div>
            </section>

            <div className="section-heading">
              <h3>Explore your study tools</h3>

              <p>
                Choose what you'd like to work on today.
              </p>
            </div>

            <section className="tools-grid">
              {[
                {
                  title: 'Smart Study Guide',
                  desc: 'Generate detailed module-wise PDFs with explanations and practice questions.',
                  icon: BookOpenText,
                },
                {
                  title: 'PYQ Analyzer',
                  desc: 'Discover important topics from past papers.',
                  icon: FileQuestion,
                },
                {
                  title: 'Study Planner',
                  desc: 'Plan your preparation around exams.',
                  icon: CalendarDays,
                },
                {
                  title: 'Mock Exams',
                  desc: 'Practice with custom exam patterns.',
                  icon: ClipboardList,
                },
                {
                  title: 'Subjective Test',
                  desc: 'Timed written exams with AI evaluation.',
                  icon: FileCheck,
                },
                {
                  title: 'Viva Coach',
                  desc: 'Interactive viva simulation & feedback.',
                  icon: Mic,
                },
              ].map((tool) => {
                const Icon = tool.icon

                return (
                  <button
                    key={tool.title}
                    className="tool-card"
                    onClick={() =>
                      setActivePage(tool.title)
                    }
                  >
                    <div className="tool-icon">
                      <Icon size={23} />
                    </div>

                    <h4>{tool.title}</h4>
                    <p>{tool.desc}</p>

                    <span className="tool-link">
                      Explore <ArrowRight size={16} />
                    </span>
                  </button>
                )
              })}
            </section>
          </div>

        ) : activePage === 'My Library' ? (
          <MyLibrary
            subjects={subjects}
            onAddSubject={addSubject}
            onDeleteSubject={deleteSubject}
          />

        ) : activePage === 'Smart Study Guide' ? (
          <SmartStudyGuide subjects={subjects} />

        ) : activePage === 'Study Planner' ? (
          <ExamManager
            subjects={subjects}
            onNavigateToMock={(exam) => {
              setSelectedExamForTool(exam)
              setActivePage('Mock Exams')
            }}
            onNavigateToSubjective={(exam) => {
              setSelectedExamForTool(exam)
              setActivePage('Subjective Test')
            }}
          />

        ) : activePage === 'Subjective Test' ? (
          <SubjectiveTest
            subjects={subjects}
            initialExam={selectedExamForTool}
          />

        ) : activePage === 'Answer Evaluator' ? (
          <><AITool feature="Answer Evaluator" subjects={subjects} /><SavedHistory kind="answer_evaluations" /></>
        ) : activePage === 'AI Notes' ? (
          <><AITool feature="AI Notes" subjects={subjects} /><SavedHistory kind="ai_notes" /></>
        ) : activePage === 'Analytics' ? (
          <StudyAnalytics subjects={subjects} />

        ) : activePage === 'Settings' ? (
          <section className="dashboard">
            <div className="section-heading">
              <h3>Appearance Settings</h3>

              <p>
                Personalize your mimo experience.
              </p>
            </div>

            <div className="stat-card">
              <h4>Color Palette</h4>

              <p>
                Choose your preferred color theme.
              </p>

              <div className="theme-options">
                {[
                  {
                    id: 'lavender',
                    name: 'Lavender Dreams',
                  },
                  {
                    id: 'matcha',
                    name: 'Matcha',
                  },
                  {
                    id: 'rose',
                    name: 'Rose',
                  },
                  {
                    id: 'default',
                    name: 'Default Purple',
                  },
                  {
                    id: 'peach',
                    name: 'Peach Latte',
                  },
                  {
                    id: 'midnight',
                    name: 'Midnight Focus',
                  },
                ].map((option) => (
                  <button
                    key={option.id}
                    className={
                      theme === option.id
                        ? 'theme-button selected'
                        : 'theme-button'
                    }
                    onClick={() =>
                      setTheme(option.id)
                    }
                  >
                    {option.name}
                  </button>
                ))}
              </div>

              <div className="mode-settings">
                <h4>Display Mode</h4>

                <p>
                  Choose between light and dark appearance.
                </p>

                <div className="theme-options">
                  <button
                    className={
                      mode === 'light'
                        ? 'theme-button selected'
                        : 'theme-button'
                    }
                    onClick={() =>
                      setMode('light')
                    }
                  >
                    Light Mode
                  </button>

                  <button
                    className={
                      mode === 'dark'
                        ? 'theme-button selected'
                        : 'theme-button'
                    }
                    onClick={() =>
                      setMode('dark')
                    }
                  >
                    Dark Mode
                  </button>
                </div>
              </div>
            </div>
          </section>

        ) : isAIFeature(activePage) ? (
          <><AITool
            key={activePage}
            feature={activePage}
            subjects={subjects}
            initialExam={
              activePage === 'Mock Exams'
                ? selectedExamForTool
                : null
            }
          /><SavedHistory key={activePage + '-history'} kind={activePage === 'Ask mimo' ? 'chat_history' : activePage === 'PYQ Analyzer' ? 'pyq_analyses' : activePage === 'Mock Exams' ? 'mock_exams' : 'viva_sessions'} /></>

        ) : (
          <section className="placeholder-page">
            <div className="placeholder-icon">
              <Sparkles size={30} />
            </div>

            <h2>{activePage}</h2>

            <p>
              We're building this part of mimo.
              Something exciting is coming!
            </p>
          </section>
        )}
      </main>
    </div>
  )
}

export default App
