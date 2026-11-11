import { apiFetch, API } from '../auth/api'
import { usePopup, useErrorPopup } from './popupContext'
import { ApiError, explainApiError } from '../apiErrors'
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import "katex/dist/katex.min.css";
import { useEffect, useRef, useState } from 'react'
import {
  Sparkles,
  Loader2,
  BookOpen,
  Send,
  RotateCcw,
  CheckCircle2,
  AlertTriangle,
  Mic,
  MicOff,
  Volume2,
  VolumeX,
  Award,
} from 'lucide-react'

import type { Subject } from './MyLibrary'
import type { Exam } from './ExamManager'
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

type Feature =
  | 'AI Notes'
  | 'PYQ Analyzer'
  | 'Study Planner'
  | 'Mock Exams'
  | 'Answer Evaluator'
  | 'Viva Coach'
  | 'Ask mimo'

type Props = {
  feature: Feature
  subjects: Subject[]
  initialExam?: Exam | null
}

type Question = {
  question: string
  options: string[]
  correct_index: number
  explanation: string
  topic?: string
}

type VivaTurn = {
  question: string
  answer: string
  score?: number
  feedback?: string
  model_answer?: string
}

type VivaSummary = {
  overall_score?: number
  max_score?: number
  percentage?: number
  summary?: string
  strengths?: string[]
  areas_to_improve?: string[]
}


const COUNTS = [5, 10, 15, 20, 30]

function VivaText({ text }: { text?: string }) {
  const formatted = (text || '')
    .replace(/\\\[([\s\S]*?)\\\]/g, (_, math: string) => `\n$$\n${math}\n$$\n`)
    .replace(/\\\(([\s\S]*?)\\\)/g, (_, math: string) => `$${math}$`)
  return <ReactMarkdown remarkPlugins={[remarkGfm, remarkMath]} rehypePlugins={[[rehypeKatex, { throwOnError: false }]]}>{formatted}</ReactMarkdown>
}

const descriptions: Record<Feature, string> = {
  'AI Notes': 'Create organized revision notes from your Library materials.',
  'PYQ Analyzer': 'Analyze previous-year papers stored in your Library.',
  'Study Planner': 'Build a study schedule using your subjects and exam timeline.',
  'Mock Exams': 'Practice MCQs based on your uploaded study material.',
  'Answer Evaluator': 'Upload a handwritten or typed answer sheet as a PDF or image.',
  'Viva Coach': 'Practice interactive viva examinations with mimo.',
  'Ask mimo': 'Ask questions about your uploaded study material.',
}

// ==========================================
// MOCK EXAM QUIZ
// ==========================================

// Display standard mathematical symbols without changing saved quiz data.
function formatMathSymbols(value: string): string {
  return value
    .replace(/\bempty\s*set\b/gi, '∅')
    .replace(/\bepsilon\b/gi, 'ε')
    .replace(/\bsigma\b/gi, 'Σ')
    .replace(/\bdelta\b/gi, 'δ')
    .replace(/\bintersection\b/gi, '∩')
    .replace(/\bunion\b/gi, '∪')
}

function Quiz({
  questions,
  subjectId,
  selectedTopics,
}: {
  questions: Question[]
  subjectId: string
  selectedTopics: string[]
}) {
  const [selected, setSelected] = useState<Record<number, number>>({})
  const [submitted, setSubmitted] = useState(false)
  const [saveError, setSaveError] = useState('')
  useErrorPopup(saveError, 'Could not save your test result')

  const score = questions.filter(
    (q, i) => selected[i] === q.correct_index
  ).length

  const pct = questions.length
    ? Math.round((score / questions.length) * 100)
    : 0

  async function submit() {
    if (submitted) return
    setSubmitted(true)
    setSaveError('')

    const gradedQuestions = questions.map((q, i) => ({
      ...q,
      topic: q.topic || (selectedTopics.length === 1 ? selectedTopics[0] : ''),
      selected_index: selected[i],
      is_correct: selected[i] === q.correct_index,
    }))

    if (subjectId) {
      try {
        const saveResponse = await apiFetch(`${API}/ai/mock-exams/save-attempt`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            subject_id: subjectId,
            score,
            total: questions.length,
            topics: selectedTopics,
            duration_seconds: 0,
            questions: gradedQuestions,
          }),
        })
        if (!saveResponse.ok) throw new Error('Save failed')
      } catch {
        setSaveError('Your score is visible, but it could not be saved to Analytics. Check the backend and retry the quiz.')
      }
    }
  }

  return (
    <div className="mimo-quiz">
      {submitted && (
        <div className={`quiz-score-banner ${pct >= 60 ? 'pass' : 'fail'}`}>
          <div className="quiz-score-icon">
            {pct >= 60 ? (
              <CheckCircle2 size={24} />
            ) : (
              <AlertTriangle size={24} />
            )}
          </div>

          <div>
            <strong>
              Score: {score} / {questions.length} ({pct}%)
            </strong>
            <span>
              {pct === 100
                ? ' — Perfect score!'
                : pct >= 60
                ? ' — Good job! Review the explanations.'
                : ' — Review your notes and retry.'}
            </span>
          </div>
        </div>
      )}

      {saveError && <p className="ai-error" role="alert">{saveError}</p>}
      {questions.map((q, i) => (
        <div className="mimo-question" key={i}>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
            }}
          >
            <h3 style={{ margin: 0 }}>
              {i + 1}. {formatMathSymbols(q.question)}
            </h3>

            {q.topic && (
              <span className="material-topic-tag">{q.topic}</span>
            )}
          </div>

          <div className="mimo-options">
            {q.options.map((option, j) => {
              const isSelected = selected[i] === j
              const isCorrect = submitted && q.correct_index === j
              const isWrong =
                submitted && isSelected && q.correct_index !== j

              return (
                <button
                  type="button"
                  key={j}
                  disabled={submitted}
                  className={`mimo-option ${
                    isSelected ? 'selected' : ''
                  } ${
                    isCorrect ? 'correct' : isWrong ? 'wrong' : ''
                  }`}
                  onClick={() =>
                    setSelected((prev) => ({ ...prev, [i]: j }))
                  }
                >
                  <span>{String.fromCharCode(65 + j)}.</span>{' '}
                  {formatMathSymbols(option)}
                </button>
              )
            })}
          </div>

          {submitted && (
            <p className="mimo-explanation">
              <strong>
                Correct answer: {String.fromCharCode(65 + q.correct_index)}.
              </strong>{' '}
              {formatMathSymbols(q.explanation)}
            </p>
          )}
        </div>
      ))}

      {!submitted ? (
        <button
          className="primary-button"
          disabled={Object.keys(selected).length !== questions.length}
          onClick={submit}
        >
          Submit answers ({Object.keys(selected).length}/{questions.length})
        </button>
      ) : (
        <button
          className="primary-button"
          onClick={() => {
            setSubmitted(false)
            setSelected({})
          }}
        >
          <RotateCcw size={16} />
          Retry Quiz
        </button>
      )}
    </div>
  )
}

// ==========================================
// MAIN AI TOOL COMPONENT
// ==========================================

export default function AITool({
  feature,
  subjects,
  initialExam,
}: Props) {
  const [subjectId, setSubjectId] = useState(
    initialExam?.subject_id || subjects[0]?.id || ''
  )

  const [count, setCount] = useState(
    initialExam?.question_count || 10
  )

  const [question, setQuestion] = useState('')
  const [examDate, setExamDate] = useState(initialExam?.date || '')
  const [hours, setHours] = useState('3')
  const [difficulty, setDifficulty] = useState('Medium')
  const [answerFile, setAnswerFile] = useState<File | null>(null)

  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const showPopup = usePopup()
  const [result, setResult] = useState('')
  const [quiz, setQuiz] = useState<Question[] | null>(null)

  const [syllabusTopics, setSyllabusTopics] = useState<string[]>([])
  const [selectedTopics, setSelectedTopics] = useState<string[]>(
    initialExam?.resolved_topics || []
  )

  const [savedExams, setSavedExams] = useState<Exam[]>([])
  const [selectedExamId, setSelectedExamId] = useState<string>(
    initialExam?.id || ''
  )

  // ==========================================
  // VIVA STATE
  // ==========================================

  const [vivaMode, setVivaMode] = useState<'interactive' | 'static'>(
    'interactive'
  )

  const [vivaActive, setVivaActive] = useState(false)
  const [vivaLoading, setVivaLoading] = useState(false)
  const [currentVivaQuestion, setCurrentVivaQuestion] = useState('')
  const [vivaQuestionNum, setVivaQuestionNum] = useState(1)
  const [vivaTotalQuestions, setVivaTotalQuestions] = useState(5)
  const [vivaStudentAnswer, setVivaStudentAnswer] = useState('')
  const [vivaHistory, setVivaHistory] = useState<VivaTurn[]>([])
  const [vivaSummary, setVivaSummary] = useState<VivaSummary | null>(null)

  // ==========================================
  // ELEVENLABS VOICE STATE
  // ==========================================

  const [voiceEnabled, setVoiceEnabled] = useState(false)
  const [voiceLoading, setVoiceLoading] = useState(false)
  const [voicePlaying, setVoicePlaying] = useState(false)
  const [vivaVoiceText, setVivaVoiceText] = useState('')
  const [vivaVoiceLanguage, setVivaVoiceLanguage] = useState('en')
  const [vivaVoiceMixed, setVivaVoiceMixed] = useState(false)
  const [voiceReplayAttempt, setVoiceReplayAttempt] = useState(0)

  const audioRef = useRef<HTMLAudioElement | null>(null)
  const audioUrlRef = useRef<string | null>(null)

  // ==========================================
  // MEDIARECORDER STATE
  // ==========================================

  const [isListening, setIsListening] = useState(false)
  const [isTranscribing, setIsTranscribing] = useState(false)
  const [micSupported, setMicSupported] = useState(false)

  const recorderRef = useRef<MediaRecorder | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const chunksRef = useRef<Blob[]>([])
  const transcriptionRef = useRef<AbortController | null>(null)
  const sessionRef = useRef(0)
  const recordingRef = useRef(false)
  const startingRef = useRef(false)

  useEffect(() => {
  setMicSupported(
    typeof navigator.mediaDevices?.getUserMedia === 'function' &&
    typeof MediaRecorder !== 'undefined'
  )
}, [])
  function releaseMicrophone() {
    streamRef.current?.getTracks().forEach((track) => track.stop())
    streamRef.current = null
  }

  function cancelRecording() {
    sessionRef.current += 1
    recordingRef.current = false
    startingRef.current = false

    transcriptionRef.current?.abort()
    transcriptionRef.current = null

    const recorder = recorderRef.current
    recorderRef.current = null

    if (recorder && recorder.state !== 'inactive') {
      recorder.onstop = null
      recorder.stop()
    }

    releaseMicrophone()
    chunksRef.current = []

    setIsListening(false)
    setIsTranscribing(false)
  }

  // ==========================================
  // SEND RECORDED AUDIO TO GEMINI
  // ==========================================

  async function transcribeRecording(blob: Blob, sessionId: number) {
    if (sessionId !== sessionRef.current) return

    if (!blob.size) {
      setError('No audio was recorded. Please try again.')
      return
    }

    if (blob.size > 15 * 1024 * 1024) {
      setError('Recording is too large. Please record a shorter answer.')
      return
    }

    setIsTranscribing(true)
    setError('')

    const controller = new AbortController()
    transcriptionRef.current = controller

    try {
      const mimeType = blob.type.split(';')[0]

      const extension =
        mimeType === 'audio/mp4'
          ? 'mp4'
          : mimeType === 'audio/ogg'
          ? 'ogg'
          : 'webm'

      const form = new FormData()

      form.append(
        'file',
        blob,
        `viva-answer.${extension}`
      )

      const response = await apiFetch(`${API}/ai/transcribe`, {
        method: 'POST',
        body: form,
        signal: controller.signal,
      })

      const data = await response.json()

      if (!response.ok) {
        throw new Error(
          typeof data.detail === 'string'
            ? data.detail
            : `Transcription failed (${response.status})`
        )
      }

      if (sessionId !== sessionRef.current) return

      const transcript = String(data.transcript || '').trim()

      if (!transcript) {
        throw new Error(
          'No speech was detected. Please try recording again.'
        )
      }

      setVivaStudentAnswer((previous) =>
        [previous.trim(), transcript].filter(Boolean).join(' ')
      )
    } catch (err) {
      if (
        !controller.signal.aborted &&
        sessionId === sessionRef.current
      ) {
        setError(
          err instanceof Error
            ? err.message
            : 'Could not transcribe your answer.'
        )
      }
    } finally {
      if (transcriptionRef.current === controller) {
        transcriptionRef.current = null
      }

      if (sessionId === sessionRef.current) {
        setIsTranscribing(false)
      }
    }
  }

  // ==========================================
  // START RECORDING
  // ==========================================

  async function startListening() {
    if (
      recordingRef.current ||
      startingRef.current ||
      isTranscribing
    ) {
      return
    }

    if (vivaLoading || voiceLoading || voicePlaying) {
      setError('Wait until mimo finishes speaking before recording.')
      return
    }

    if (!micSupported) {
      setError('Microphone recording is unavailable in this browser.')
      return
    }

    const sessionId = ++sessionRef.current
    startingRef.current = true
    setError('')

    let stream: MediaStream | null = null

    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
      })

      if (sessionId !== sessionRef.current) {
        stream.getTracks().forEach((track) => track.stop())
        return
      }

      streamRef.current = stream
      chunksRef.current = []

      const preferredTypes = [
        'audio/webm;codecs=opus',
        'audio/webm',
        'audio/mp4',
        'audio/ogg',
      ]

      const supportedType = preferredTypes.find((type) =>
  MediaRecorder.isTypeSupported(type)
)

      const recorder = supportedType
        ? new MediaRecorder(stream, { mimeType: supportedType })
        : new MediaRecorder(stream)

      recorderRef.current = recorder

      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) {
          chunksRef.current.push(event.data)
        }
      }

      recorder.onerror = () => {
        if (sessionId === sessionRef.current) {
          setError('Recording failed. Please try again.')
          cancelRecording()
        }
      }

      recorder.onstop = () => {
        const blob = new Blob(chunksRef.current, {
          type: recorder.mimeType || 'audio/webm',
        })

        chunksRef.current = []
        recorderRef.current = null
        recordingRef.current = false

        releaseMicrophone()

        if (sessionId === sessionRef.current) {
          setIsListening(false)
          void transcribeRecording(blob, sessionId)
        }
      }

      recorder.start()

      recordingRef.current = true
      setIsListening(true)
    } catch (err) {
      stream?.getTracks().forEach((track) => track.stop())

      if (sessionId === sessionRef.current) {
        setError(
          err instanceof Error
            ? `Microphone error: ${err.message}`
            : 'Could not start recording.'
        )
        setIsListening(false)
      }
    } finally {
      if (sessionId === sessionRef.current) {
        startingRef.current = false
      }
    }
  }

  // ==========================================
  // STOP RECORDING
  // ==========================================

  function stopListening() {
    const recorder = recorderRef.current

    if (recorder && recorder.state === 'recording') {
      recorder.stop()
    }
  }

  // ==========================================
  // ELEVENLABS VOICE PLAYBACK
  // ==========================================

  useEffect(() => {
    const controller = new AbortController()

    function cleanupAudio() {
      if (audioRef.current) {
        audioRef.current.pause()
        audioRef.current.removeAttribute('src')
        audioRef.current.load()
        audioRef.current = null
      }

      if (audioUrlRef.current) {
        URL.revokeObjectURL(audioUrlRef.current)
        audioUrlRef.current = null
      }
    }

    if (
      voiceEnabled &&
      feature === 'Viva Coach' &&
      vivaVoiceText.trim()
    ) {
      async function playMimoVoice() {
        setVoiceLoading(true)
        setVoicePlaying(false)

        try {
          const response = await apiFetch(`${API}/ai/voice`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              text: vivaVoiceText,
              language_code: vivaVoiceLanguage,
              mixed_language: vivaVoiceMixed,
            }),
            signal: controller.signal,
          })

          if (!response.ok) {
            const failure = await response.json().catch(() => null)
            throw new Error(typeof failure?.detail === 'string'
              ? failure.detail : `Voice request failed (${response.status})`)
          }

          const blob = await response.blob()

          if (controller.signal.aborted) return

          const url = URL.createObjectURL(blob)
          audioUrlRef.current = url

          const audio = new Audio(url)
          audioRef.current = audio

          audio.onended = () => {
            setVoicePlaying(false)
            cleanupAudio()
          }

          audio.onerror = () => {
            setVoicePlaying(false)
            cleanupAudio()
            setError('The browser could not decode the voice audio. Click Replay voice to retry.')
          }

          setVoiceLoading(false)
          setVoicePlaying(true)

          await audio.play()
        } catch (err) {
          if (controller.signal.aborted) return

          console.error('mimo ElevenLabs error:', err)
          cleanupAudio()
          setError(err instanceof DOMException && err.name === 'NotAllowedError'
            ? 'Your browser blocked automatic voice playback. Click Replay voice to retry.'
            : err instanceof Error ? `Could not play mimo voice: ${err.message}`
            : 'Could not play mimo voice. Click Replay voice to retry.')

          setVoiceLoading(false)
          setVoicePlaying(false)
        }
      }

      void playMimoVoice()
    }

    return () => {
      controller.abort()
      cleanupAudio()
      setVoiceLoading(false)
      setVoicePlaying(false)
    }
  }, [vivaVoiceText, vivaVoiceLanguage, vivaVoiceMixed, voiceEnabled, feature, voiceReplayAttempt])

  // ==========================================
  // CLEANUP RECORDING ON UNMOUNT
  // ==========================================

  useEffect(() => {
    return () => {
      sessionRef.current += 1

      const recorder = recorderRef.current

      if (recorder && recorder.state !== 'inactive') {
        recorder.onstop = null
        recorder.stop()
      }

      streamRef.current?.getTracks().forEach((track) => track.stop())
      transcriptionRef.current?.abort()
    }
  }, [])

  // ==========================================
  // FETCH SYLLABUS AND SAVED EXAMS
  // ==========================================

  useEffect(() => {
    if (!subjectId) return

    apiFetch(`${API}/ai/syllabus/${subjectId}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data && Array.isArray(data.modules)) {
          const topics: string[] = []

          data.modules.forEach(
            (m: { topics?: { name?: string }[] }) => {
              ;(m.topics || []).forEach((t) => {
                if (t.name && !topics.includes(t.name)) {
                  topics.push(t.name)
                }
              })
            }
          )

          setSyllabusTopics(topics)
        } else {
          setSyllabusTopics([])
        }
      })
      .catch(() => setSyllabusTopics([]))

    apiFetch(`${API}/ai/subjects/${subjectId}/exams`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => setSavedExams(data?.exams || []))
      .catch(() => setSavedExams([]))
  }, [subjectId])

  useEffect(() => {
    if (!selectedExamId) return

    const exam = savedExams.find((e) => e.id === selectedExamId)

    if (!exam) return

    if (exam.resolved_topics && exam.resolved_topics.length > 0) {
      setSelectedTopics(exam.resolved_topics)
    }

    if (exam.question_count) {
      const closest = COUNTS.reduce((prev, curr) =>
        Math.abs(curr - exam.question_count) <
        Math.abs(prev - exam.question_count)
          ? curr
          : prev
      )

      setCount(closest)
    }
  }, [selectedExamId, savedExams])

  // ==========================================
  // START INTERACTIVE VIVA
  // ==========================================

  async function startInteractiveViva() {
    if (!subjectId) {
      setError('Select a subject first.')
      return
    }

    cancelRecording()

    setVivaLoading(true)
    setError('')
    setVivaHistory([])
    setVivaVoiceText('')
    setVivaSummary(null)
    setVivaStudentAnswer('')

    try {
      const response = await apiFetch(`${API}/ai/viva/start`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          subject_id: subjectId,
          topics: selectedTopics,
          difficulty,
        }),
      })

      const data = await response.json()

      if (!response.ok) {
        throw new Error(data.detail || 'Could not start viva')
      }

      setCurrentVivaQuestion(data.question)
      setVivaVoiceLanguage('en')
      setVivaVoiceMixed(false)
      setVivaVoiceText(typeof data.speech_text === 'string' && data.speech_text.trim()
        ? data.speech_text : data.question)
      setVivaQuestionNum(data.question_number || 1)
      setVivaTotalQuestions(data.total_questions || 5)
      setVivaActive(true)
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Viva start failed'
      )
    } finally {
      setVivaLoading(false)
    }
  }

  // ==========================================
  // SUBMIT VIVA ANSWER
  // ==========================================

  async function submitVivaAnswer() {
    if (isListening || isTranscribing) {
      setError('Finish recording and transcription first.')
      return
    }

    const studentAnswer = vivaStudentAnswer.trim()

    if (!studentAnswer) {
      setError('Please speak or type your answer before submitting.')
      return
    }

    setVivaLoading(true)
    setError('')

    try {
      const response = await apiFetch(`${API}/ai/viva/respond`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          subject_id: subjectId,
          question_history: vivaHistory.map((h) => ({
            question: h.question,
            answer: h.answer,
            feedback: h.feedback || '',
          })),
          latest_answer: studentAnswer,
          language_code: vivaVoiceLanguage,
          mixed_language: vivaVoiceMixed,
          current_question_index: vivaQuestionNum,
          total_questions: vivaTotalQuestions,
        }),
      })

      const data = await response.json()

      if (!response.ok) {
        throw new Error(data.detail || 'Viva response failed')
      }

      const evalInfo = data.evaluation || {}
      setVivaVoiceLanguage(data.language_code || vivaVoiceLanguage)
      setVivaVoiceMixed(data.mixed_language === true)
      setVivaVoiceText(typeof data.speech_text === 'string' && data.speech_text.trim()
        ? data.speech_text : [
        evalInfo.model_answer || '',
        !data.is_finished && data.next_question?.question
          ? data.next_question.question : '',
      ].filter(Boolean).join('\n\n'))

      const updatedTurn: VivaTurn = {
        question: currentVivaQuestion,
        answer: studentAnswer,
        score: evalInfo.score,
        feedback: evalInfo.feedback,
        model_answer: evalInfo.model_answer,
      }

      setVivaHistory((prev) => [...prev, updatedTurn])
      setVivaStudentAnswer('')

      if (data.is_finished) {
        cancelRecording()
        setVivaActive(false)
        setVivaSummary(data.final_summary)
      } else if (data.next_question) {
        setCurrentVivaQuestion(data.next_question.question)
        setVivaQuestionNum(data.next_question.question_number)
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Failed to evaluate answer'
      )
    } finally {
      setVivaLoading(false)
    }
  }

  // ==========================================
  // STANDARD AI GENERATION
  // ==========================================

  const needsSubject =
    feature !== 'Answer Evaluator' &&
    feature !== 'Ask mimo'

  async function generate(event: React.FormEvent) {
    event.preventDefault()

    if (needsSubject && !subjectId) {
      setError('Select a subject from My Library first.')
      return
    }

    if (
      feature === 'Answer Evaluator' &&
      (!answerFile || !question.trim())
    ) {
      setError('Enter the question and upload your answer sheet.')
      return
    }

    if (feature === 'Ask mimo' && !question.trim()) {
      setError('Type a question first.')
      return
    }

    if (feature === 'Study Planner' && !examDate) {
      setError('Choose your exam date.')
      return
    }

    setError('')
    setLoading(true)
    setResult('')
    setQuiz(null)

    try {
      let response: Response

      if (feature === 'Answer Evaluator') {
        const form = new FormData()

        form.append('file', answerFile!)
        form.append('question', question)
        form.append('subject_id', subjectId)

        response = await apiFetch(`${API}/ai/evaluate-upload`, {
          method: 'POST',
          body: form,
        })
      } else {
        const instructions =
          feature === 'Ask mimo'
            ? question
            : feature === 'Study Planner'
            ? `Exam date: ${examDate}. Available study time: ${hours} hours per day. Make a realistic day-by-day plan.`
            : feature === 'Mock Exams'
            ? `Difficulty: ${difficulty}. Topics: ${JSON.stringify(
                selectedTopics.length > 0
                  ? selectedTopics
                  : 'General syllabus'
              )}.`
            : feature === 'PYQ Analyzer'
            ? 'Analyze actual previous-year questions in the uploaded documents. Do not invent frequencies.'
            : 'Use the selected subject materials as your primary source.'

        response = await apiFetch(`${API}/ai/generate`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            feature,
            subject_id: subjectId || null,
            instructions,
            study_text: '',
            question_count: count,
          }),
        })
      }

      const data = await response.json()

      if (!response.ok) {
        throw new ApiError(response.status, data.detail, `Request failed (${response.status})`)
      }

      if (feature === 'Mock Exams') {
        if (!Array.isArray(data.quiz)) {
          throw new Error('The server did not return a valid quiz.')
        }

        setQuiz(data.quiz)
      } else {
        if (typeof data.result !== 'string') {
          throw new Error('The server returned no text.')
        }

        setResult(data.result)
      }
    } catch (err) {
      showPopup(explainApiError(err, 'Could not complete your request'))
      setError(
        err instanceof Error
          ? err.message
          : 'Could not connect to mimo backend.'
      )
    } finally {
      setLoading(false)
    }
  }

  // ==========================================
  // RENDER
  // ==========================================

  return (
    <section className="ai-tool-page mimo-feature">
      <div className="ai-tool-header">
        <div className="ai-tool-icon">
          <Sparkles size={26} />
        </div>

        <div>
          <h2 className="ai-tool-title">{feature}</h2>
          <p className="ai-tool-subline">{descriptions[feature]}</p>
        </div>
      </div>

      {/* VIVA MODE SWITCH */}

      {feature === 'Viva Coach' && (
        <div className="viva-mode-toggle-row">
          <button
            type="button"
            className={`viva-mode-btn ${
              vivaMode === 'interactive' ? 'active' : ''
            }`}
            onClick={() => {
              cancelRecording()
              setVivaMode('interactive')
            }}
          >
            <Mic size={15} />
            Interactive Viva Simulation
          </button>

          <button
            type="button"
            className={`viva-mode-btn ${
              vivaMode === 'static' ? 'active' : ''
            }`}
            onClick={() => {
              cancelRecording()
              setVivaMode('static')
              setVivaActive(false)
            }}
          >
            Generate Viva Questions List
          </button>
        </div>
      )}

      {/* INTERACTIVE VIVA */}

      {feature === 'Viva Coach' && vivaMode === 'interactive' ? (
        <div className="viva-session-container">

          {/* START SCREEN */}

          {!vivaActive && !vivaSummary && (
            <div className="ai-tool-panel">
              <h3
                style={{
                  margin: '0 0 16px',
                  color: 'var(--text)',
                }}
              >
                Start Interactive Viva Session
              </h3>

              <div className="ai-form-group">
                <label className="ai-form-label">
                  <BookOpen size={16} />
                  Subject
                </label>

                <select
                  className="ai-select"
                  value={subjectId}
                  onChange={(e) => setSubjectId(e.target.value)}
                >
                  <option value="">Select subject</option>

                  {subjects.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>

              <div
                className="ai-form-group"
                style={{ marginTop: 12 }}
              >
                <label className="ai-form-label">
                  Difficulty
                </label>

                <select
                  className="ai-select"
                  value={difficulty}
                  onChange={(e) => setDifficulty(e.target.value)}
                >
                  <option value="Easy">
                    Easy (Fundamentals & Definitions)
                  </option>

                  <option value="Medium">
                    Medium (Application & Concepts)
                  </option>

                  <option value="Hard">
                    Hard (Deep edge cases & Complex systems)
                  </option>
                </select>
              </div>

              {syllabusTopics.length > 0 && (
                <div
                  className="ai-form-group"
                  style={{ marginTop: 12 }}
                >
                  <label className="ai-form-label">
                    Focus Topics (optional)
                  </label>

                  <div
                    className="topic-checkboxes-grid"
                    style={{
                      maxHeight: 150,
                      overflowY: 'auto',
                    }}
                  >
                    {syllabusTopics.map((top, idx) => {
                      const checked = selectedTopics.includes(top)

                      return (
                        <label
                          key={idx}
                          className={`topic-checkbox-label ${
                            checked ? 'selected' : ''
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setSelectedTopics((prev) =>
                                checked
                                  ? prev.filter((t) => t !== top)
                                  : [...prev, top]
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

              {error && (
                <p className="ai-error">{error}</p>
              )}

              <button
                type="button"
                className="primary-button"
                disabled={vivaLoading || !subjectId}
                onClick={startInteractiveViva}
                style={{
                  marginTop: 18,
                  width: '100%',
                  justifyContent: 'center',
                }}
              >
                {vivaLoading ? (
                  <Loader2 className="spin" size={17} />
                ) : (
                  <Mic size={17} />
                )}

                {vivaLoading
                  ? 'Starting viva session...'
                  : 'Begin Viva Session'}
              </button>
            </div>
          )}

          {/* ACTIVE VIVA */}

          {vivaActive && (
            <div className="viva-active-box">
              <div className="viva-progress-header">
                <span className="viva-badge">
                  Question {vivaQuestionNum} of {vivaTotalQuestions}
                </span>

                <span>
                  Subject:{' '}
                  {subjects.find((s) => s.id === subjectId)?.name}
                </span>
              </div>

              {/* ELEVENLABS VOICE CONTROL */}

              <div
                style={{
                  marginBottom: 20,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 12,
                  flexWrap: 'wrap',
                }}
              >
                <button
                  type="button"
                  className="primary-button"
                  disabled={isListening || isTranscribing}
                  onClick={() => {
                    setError('')
                    setVoiceEnabled((prev) => !prev)
                  }}
                >
                  {voiceEnabled ? (
                    <VolumeX size={17} />
                  ) : (
                    <Volume2 size={17} />
                  )}

                  {voiceEnabled
                    ? 'Disable mimo Voice'
                    : 'Enable mimo Voice'}
                </button>

                {voiceEnabled && (
                  <button type="button" className="primary-button"
                    disabled={isListening || isTranscribing || voiceLoading || voicePlaying}
                    onClick={() => { setError(''); setVoiceReplayAttempt((attempt) => attempt + 1) }}>
                    <Volume2 size={17} /> Replay voice
                  </button>
                )}

                {voiceEnabled && (
                  <span
                    style={{
                      fontSize: 13,
                      opacity: 0.8,
                    }}
                  >
                    {voiceLoading
                      ? 'Preparing mimo voice...'
                      : voicePlaying
                      ? 'mimo is speaking...'
                      : 'Voice enabled'}
                  </span>
                )}
              </div>

              {/* EXAMINER QUESTION */}

              <div className="viva-question-balloon">
                <div className="viva-balloon-avatar">
                  mimo
                </div>

                <div className="viva-balloon-content">
                  <VivaText text={currentVivaQuestion} />
                </div>
              </div>

              {/* PREVIOUS ANSWERS */}

              {vivaHistory.length > 0 && (
                <div className="viva-history-timeline">
                  {vivaHistory.map((turn, idx) => (
                    <div className="viva-past-turn" key={idx}>
                      <div className="turn-student-answer">
                        <strong>Your Answer:</strong>{' '}
                        <VivaText text={turn.answer} />
                      </div>

                      <div className="turn-eval-feedback">
                        <div className="eval-score-badge">
                          Score:{' '}
                          <strong>{turn.score}</strong> / 10
                        </div>

                        <VivaText text={turn.feedback} />

                        {turn.model_answer && (
                          <div>
                            <strong>Model answer:</strong>{' '}
                            <VivaText text={turn.model_answer} />
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* STUDENT ANSWER */}

              <div className="viva-student-input-box">
                <label className="ai-form-label">
                  Your Verbal / Written Answer
                </label>

                {/* MICROPHONE BUTTON */}

                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 12,
                    marginBottom: 14,
                    flexWrap: 'wrap',
                  }}
                >
                  <button
                    type="button"
                    className="primary-button"
                    disabled={
                      !micSupported ||
                      vivaLoading ||
                      isTranscribing ||
                      (voiceLoading && !isListening) ||
                      (voicePlaying && !isListening)
                    }
                    onClick={() => {
                      if (isListening) {
                        stopListening()
                      } else {
                        void startListening()
                      }
                    }}
                    style={{
                      background: isListening
                        ? '#d9534f'
                        : undefined,
                    }}
                  >
                    {isTranscribing ? (
                      <Loader2 className="spin" size={17} />
                    ) : isListening ? (
                      <MicOff size={17} />
                    ) : (
                      <Mic size={17} />
                    )}

                    {isTranscribing
                      ? 'Transcribing...'
                      : isListening
                      ? 'Stop & Transcribe'
                      : 'Start Recording'}
                  </button>

                  <span
                    style={{
                      fontSize: 13,
                      opacity: 0.75,
                    }}
                  >
                    {!micSupported
                      ? 'Microphone recording unavailable'
                      : isTranscribing
                      ? 'Gemini is transcribing your answer...'
                      : isListening
                      ? 'Recording your answer...'
                      : voicePlaying
                      ? 'Wait for mimo to finish speaking'
                      : 'Click to record your viva answer'}
                  </span>
                </div>

                {/* RECORDING STATUS */}

                {isListening && (
                  <div
                    style={{
                      padding: 12,
                      marginBottom: 12,
                      borderRadius: 10,
                      background:
                        'var(--surface, rgba(128,128,128,0.08))',
                      fontSize: 13,
                    }}
                  >
                    <strong>Recording in progress...</strong>

                    <p
                      style={{
                        margin: '6px 0 0',
                        opacity: 0.75,
                      }}
                    >
                      Speak clearly, then click Stop & Transcribe.
                    </p>
                  </div>
                )}

                {isTranscribing && (
                  <p className="ai-form-hint">
                    Processing your recording with Gemini...
                  </p>
                )}

                {/* ANSWER TEXTAREA */}

                <textarea
                  className="ai-textarea"
                  rows={4}
                  placeholder="Record your answer or type it here..."
                  value={vivaStudentAnswer}
                  onChange={(e) =>
                    setVivaStudentAnswer(e.target.value)
                  }
                  disabled={
                    vivaLoading ||
                    isListening ||
                    isTranscribing
                  }
                />

                <p className="ai-form-hint">
                  Your recording is sent to Gemini for transcription.
                  Review the generated text before submitting.
                </p>

                {error && (
                  <p className="ai-error" role="alert">
                    {error}
                  </p>
                )}

                <div className="viva-actions-row">
                  <button
                    type="button"
                    className="primary-button"
                    disabled={
                      vivaLoading ||
                      isListening ||
                      isTranscribing ||
                      !vivaStudentAnswer.trim()
                    }
                    onClick={submitVivaAnswer}
                  >
                    {vivaLoading ? (
                      <Loader2 className="spin" size={16} />
                    ) : (
                      <Send size={16} />
                    )}

                    {vivaLoading
                      ? 'Evaluating...'
                      : 'Submit Answer to Examiner'}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* FINAL VIVA SUMMARY */}

          {vivaSummary && (
            <div className="viva-summary-card">
              <button type="button" className="primary-button" onClick={() => setVoiceEnabled((prev) => !prev)}>
                {voiceEnabled ? 'Disable mimo Voice' : 'Enable mimo Voice'}
              </button>
              {voiceEnabled && (
                <button type="button" className="primary-button"
                  disabled={voiceLoading || voicePlaying}
                  onClick={() => { setError(''); setVoiceReplayAttempt((attempt) => attempt + 1) }}>
                  <Volume2 size={17} /> Replay voice
                </button>
              )}
              {vivaHistory.at(-1)?.model_answer && (
                <div className="turn-eval-feedback">
                  <strong>Final model answer:</strong>
                  <VivaText text={vivaHistory.at(-1)?.model_answer} />
                </div>
              )}
              <div className="viva-summary-header">
                <Award
                  size={32}
                  style={{ color: '#173b70' }}
                />

                <div>
                  <h3>Viva Examination Concluded</h3>

                  <p>
                    Overall Score:{' '}
                    <strong>{vivaSummary.overall_score}</strong>{' '}
                    / {vivaSummary.max_score}{' '}
                    ({vivaSummary.percentage}%)
                  </p>
                </div>
              </div>

              <div className="viva-summary-text">
                <VivaText text={vivaSummary.summary} />
              </div>

              {vivaSummary.strengths && (
                <div className="eval-section correct">
                  <strong>Identified Strengths:</strong>

                  <ul>
                    {vivaSummary.strengths.map((s, i) => (
                      <li key={i}>{s}</li>
                    ))}
                  </ul>
                </div>
              )}

              {vivaSummary.areas_to_improve && (
                <div
                  className="eval-section missing"
                  style={{ marginTop: 10 }}
                >
                  <strong>
                    Areas to Polish Before Final Exam:
                  </strong>

                  <ul>
                    {vivaSummary.areas_to_improve.map((a, i) => (
                      <li key={i}>{a}</li>
                    ))}
                  </ul>
                </div>
              )}

              <button
                type="button"
                className="primary-button"
                onClick={() => {
                  cancelRecording()
                  setVivaSummary(null)
                  setVivaVoiceText('')
                  setVivaActive(false)
                  setVivaStudentAnswer('')
                  setVivaHistory([])
                  setError('')
                }}
                style={{ marginTop: 20 }}
              >
                <RotateCcw size={16} />
                Start Another Session
              </button>
            </div>
          )}
        </div>
      ) : feature === 'Mock Exams' && quiz ? (
        <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 16 }}>
          <button
            type="button"
            className="primary-button"
            onClick={() => {
              setQuiz(null)
              setResult('')
              setError('')
              window.scrollTo({ top: 0, behavior: 'smooth' })
            }}
          >
            <RotateCcw size={16} />
            New Mock Exam
          </button>
        </div>
      ) : (

        /* ==========================================
           STANDARD AI TOOL FORM
           ========================================== */

        <div className="ai-tool-panel">
          <form
            className="ai-tool-form"
            onSubmit={generate}
          >

            {/* SUBJECT */}

            <div className="ai-form-group">
              <label
                className="ai-form-label"
                htmlFor="mimo-subject"
              >
                <BookOpen size={16} />
                Subject {needsSubject ? '' : '(optional)'}
              </label>

              <select
                className="ai-select"
                id="mimo-subject"
                value={subjectId}
                onChange={(e) => setSubjectId(e.target.value)}
              >
                <option value="">Select subject</option>

                {subjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>

              {subjects.length === 0 && (
                <p className="ai-form-hint">
                  Create a subject and upload files in My Library first.
                </p>
              )}
            </div>

            {/* MOCK EXAMS */}

            {feature === 'Mock Exams' && (
              <>
                {savedExams.length > 0 && (
                  <div className="ai-form-group">
                    <label className="ai-form-label">
                      Saved Exam Scope (optional)
                    </label>

                    <select
                      className="ai-select"
                      value={selectedExamId}
                      onChange={(e) =>
                        setSelectedExamId(e.target.value)
                      }
                    >
                      <option value="">
                        — General Practice —
                      </option>

                      {savedExams.map((e) => (
                        <option key={e.id} value={e.id}>
                          {e.name} ({e.exam_type})
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="ai-form-group">
                  <span className="ai-form-label">
                    Number of questions
                  </span>

                  <div className="mimo-count-options">
                    {COUNTS.map((n) => (
                      <button
                        type="button"
                        key={n}
                        aria-pressed={count === n}
                        className={`mimo-count-option ${
                          count === n ? 'active' : ''
                        }`}
                        onClick={() => setCount(n)}
                      >
                        {n}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="ai-form-group">
                  <label
                    className="ai-form-label"
                    htmlFor="mimo-difficulty"
                  >
                    Difficulty
                  </label>

                  <select
                    id="mimo-difficulty"
                    className="ai-select"
                    value={difficulty}
                    onChange={(e) => setDifficulty(e.target.value)}
                  >
                    <option>Easy</option>
                    <option>Medium</option>
                    <option>Hard</option>
                  </select>
                </div>
              </>
            )}

            {/* STUDY PLANNER */}

            {feature === 'Study Planner' && (
              <div className="mimo-two-fields">
                <div className="ai-form-group">
                  <label
                    className="ai-form-label"
                    htmlFor="mimo-exam-date"
                  >
                    Exam date
                  </label>

                  <input
                    id="mimo-exam-date"
                    className="mimo-input"
                    type="date"
                    value={examDate}
                    min={new Date().toISOString().slice(0, 10)}
                    onChange={(e) => setExamDate(e.target.value)}
                  />
                </div>

                <div className="ai-form-group">
                  <label
                    className="ai-form-label"
                    htmlFor="mimo-hours"
                  >
                    Hours available daily
                  </label>

                  <select
                    id="mimo-hours"
                    className="ai-select"
                    value={hours}
                    onChange={(e) => setHours(e.target.value)}
                  >
                    {[1, 2, 3, 4, 5, 6, 7, 8].map((h) => (
                      <option key={h} value={h}>
                        {h} hour{h > 1 ? 's' : ''}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}

            {/* ASK MIMO / ANSWER EVALUATOR */}

            {(feature === 'Answer Evaluator' ||
              feature === 'Ask mimo') && (
              <div className="ai-form-group">
                <label
                  className="ai-form-label"
                  htmlFor="mimo-question"
                >
                  {feature === 'Answer Evaluator'
                    ? 'Question to evaluate'
                    : 'Your question'}
                </label>

                <textarea
                  className="ai-textarea"
                  id="mimo-question"
                  rows={3}
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                  placeholder={
                    feature === 'Answer Evaluator'
                      ? 'Enter the question your answer sheet responds to…'
                      : 'Ask something about your subject…'
                  }
                />
              </div>
            )}

            {/* ANSWER FILE */}

            {feature === 'Answer Evaluator' && (
              <div className="ai-form-group">
                <label
                  className="ai-form-label"
                  htmlFor="mimo-answer-file"
                >
                  Answer sheet (PDF, PNG or JPG; max 10 MB)
                </label>

                <input
                  id="mimo-answer-file"
                  className="mimo-input"
                  type="file"
                  accept=".pdf,.png,.jpg,.jpeg"
                  onChange={(e) =>
                    setAnswerFile(e.target.files?.[0] || null)
                  }
                />

                <p className="ai-form-hint">
                  Handwritten answers are supported when
                  the writing is readable.
                </p>
              </div>
            )}

            {/* PYQ HINT */}

            {feature === 'PYQ Analyzer' && (
              <p className="ai-form-hint">
                Upload past-year papers in My Library → PYQs &
                Assignments before analyzing. Results depend
                on the actual papers available.
              </p>
            )}

            {error && (
              <p className="ai-error" role="alert">
                {error}
              </p>
            )}

            {/* GENERATE BUTTON */}

            <button
              className="primary-button"
              type="submit"
              disabled={loading}
            >
              {loading ? (
                <Loader2 className="spin" size={17} />
              ) : (
                <Send size={17} />
              )}

              {loading
                ? 'Generating…'
                : feature === 'AI Notes'
                ? 'Generate notes'
                : feature === 'PYQ Analyzer'
                ? 'Analyze papers'
                : feature === 'Study Planner'
                ? 'Create plan'
                : feature === 'Mock Exams'
                ? 'Generate mock test'
                : feature === 'Answer Evaluator'
                ? 'Evaluate answer'
                : feature === 'Viva Coach'
                ? 'Generate questions'
                : 'Ask mimo'}
            </button>
          </form>
        </div>
      )}

      {/* AI TEXT RESULT */}

      {result && (
        <div className="mimo-result">
          <h3>{feature} result</h3>

          <div className="mimo-result-text mimo-markdown-answer">
            <ReactMarkdown remarkPlugins={feature === "PYQ Analyzer" ? [remarkGfm, remarkMath] : [remarkGfm]} rehypePlugins={feature === "PYQ Analyzer" ? [[rehypeKatex, { strict: "warn", throwOnError: false }]] : []}>
              {result}
            </ReactMarkdown>
          </div>

          <p className="ai-form-hint">
            AI-generated content. Verify important details.
          </p>
        </div>
      )}

      {/* MOCK QUIZ RESULT */}

      {quiz && (
        <Quiz
          key={quiz
            .map((q) => q.question)
            .join('|')
            .slice(0, 100)}
          questions={quiz}
          subjectId={subjectId}
          selectedTopics={selectedTopics}
        />
      )}
    </section>
  )
}
