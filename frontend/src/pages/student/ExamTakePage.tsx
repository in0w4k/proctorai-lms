import { useCallback, useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useParams } from 'react-router-dom'
import {
  AlertTriangle,
  Award,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Eye,
  Flag,
  Mic,
  ScanFace,
  ShieldAlert,
  ShieldCheck,
  Video,
  Wifi,
} from 'lucide-react'
import { toast } from 'sonner'
import { API_BASE_URL, apiRequest } from '@/lib/api'
import {
  formatCountdown,
  getScoreBadgeClass,
  getTrustBadgeClass,
  translateViolation,
} from '@/lib/utils'
import type { AttemptSessionResponse, AttemptSubmitResponse, QuestionTiming } from '@/types/api'
import { Badge, Card, Skeleton } from '@/components/ui/Primitives'
import { Button } from '@/components/ui/Button'
import { Modal } from '@/components/ui/Modal'
import RestrictedVideoPlayer from '@/components/media/RestrictedVideoPlayer'

interface FrameApiResult {
  status: string
  person_count: number
  head_direction: string
  gaze_direction?: string
  mouth_open?: boolean
  identity_similarity?: number | null
  warnings: Array<{ type: string; details?: string | null }>
  trust_score: number
}

interface AudioApiResult {
  status: string
  speech_detected: boolean
  vad_triggered?: boolean
  text: string
  trust_score: number
}

const OPTION_LETTERS = ['A', 'B', 'C', 'D', 'E', 'F']

function buildWsProctoringUrl(attemptId: number, token: string): string {
  const base = API_BASE_URL.replace(/^http:/i, 'ws:').replace(/^https:/i, 'wss:')
  return `${base}/ws/proctoring/${attemptId}?token=${encodeURIComponent(token)}`
}

export default function ExamTakePage() {
  const { examId, attemptId } = useParams<{ examId: string; attemptId: string }>()

  const { data: session, isLoading, error } = useQuery({
    queryKey: ['attempt-session', attemptId],
    queryFn: () => apiRequest<AttemptSessionResponse>(`/attempts/${attemptId}`),
    enabled: Boolean(attemptId),
    retry: false,
  })

  const [answers, setAnswers] = useState<Record<string, number>>({})
  const [flagged, setFlagged] = useState<Record<string, boolean>>({})
  const [qIndex, setQIndex] = useState(0)
  const [remainingSeconds, setRemainingSeconds] = useState<number | null>(null)
  const [trustScore, setTrustScore] = useState<number>(100)
  const [wsConnected, setWsConnected] = useState(false)
  const [gazeStatus, setGazeStatus] = useState<string>('Center')
  const [faceSimilarity, setFaceSimilarity] = useState<number | null>(null)
  const [hydratedForAttempt, setHydratedForAttempt] = useState<number | null>(null)

  const [violationModalMsg, setViolationModalMsg] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [submitResult, setSubmitResult] = useState<AttemptSubmitResponse | null>(null)

  const videoRef = useRef<HTMLVideoElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const wsRef = useRef<WebSocket | null>(null)
  const frameIntervalRef = useRef<number | null>(null)
  const audioIntervalRef = useRef<number | null>(null)
  const answersRef = useRef<Record<string, number>>({})
  const timingsRef = useRef<Record<string, QuestionTiming>>({})
  const activeQuestionIdRef = useRef<number | null>(null)
  const questionEnteredAtRef = useRef<number>(Date.now())
  const isCompletedRef = useRef(false)
  const saveTimeoutRef = useRef<number | null>(null)

  const flushCurrentQuestionTime = useCallback(() => {
    const qId = activeQuestionIdRef.current
    if (!qId) return
    const now = Date.now()
    const elapsedSec = Math.max(0, (now - questionEnteredAtRef.current) / 1000)
    questionEnteredAtRef.current = now
    const key = String(qId)
    const prev = timingsRef.current[key] || { time_spent_sec: 0, answer_changes: 0 }
    timingsRef.current[key] = {
      time_spent_sec: Math.round((prev.time_spent_sec + elapsedSec) * 10) / 10,
      answer_changes: prev.answer_changes,
    }
  }, [])

  // Hydrate initial session state once per attempt
  useEffect(() => {
    if (session && hydratedForAttempt !== session.attempt_id) {
      setAnswers(session.answers || {})
      answersRef.current = session.answers || {}
      setRemainingSeconds(session.remaining_seconds ?? session.duration_minutes * 60)
      setTrustScore(session.trust_score)
      setHydratedForAttempt(session.attempt_id)
      if (session.questions[0]) {
        activeQuestionIdRef.current = session.questions[0].id
        questionEnteredAtRef.current = Date.now()
      }
    }
  }, [session, hydratedForAttempt])

  // Track question switches for behavioral timing per item
  useEffect(() => {
    if (!session) return
    const nextQ = session.questions[qIndex]
    if (!nextQ) return
    if (activeQuestionIdRef.current && activeQuestionIdRef.current !== nextQ.id) {
      flushCurrentQuestionTime()
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        wsRef.current.send(
          JSON.stringify({ type: 'telemetry', question_timings: timingsRef.current })
        )
      }
    }
    activeQuestionIdRef.current = nextQ.id
    questionEnteredAtRef.current = Date.now()
  }, [qIndex, session, flushCurrentQuestionTime])

  const stopAllStreams = useCallback(() => {
    if (frameIntervalRef.current) window.clearInterval(frameIntervalRef.current)
    if (audioIntervalRef.current) window.clearInterval(audioIntervalRef.current)
    if (wsRef.current) {
      wsRef.current.close()
      wsRef.current = null
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop())
      streamRef.current = null
    }
  }, [])

  const handleSubmit = useCallback(
    async (auto = false) => {
      if (!attemptId || isCompletedRef.current || submitting) return
      setSubmitting(true)
      flushCurrentQuestionTime()
      try {
        const res = await apiRequest<AttemptSubmitResponse>(`/attempts/${attemptId}/submit`, {
          method: 'POST',
          body: JSON.stringify({
            answers: answersRef.current,
            question_timings: timingsRef.current,
          }),
        })
        isCompletedRef.current = true
        stopAllStreams()
        if (document.fullscreenElement) {
          document.exitFullscreen().catch(() => {})
        }
        setSubmitResult(res)
        if (auto) {
          toast.info('Время вышло — ответы автоматически отправлены')
        } else {
          toast.success('Экзамен успешно завершён')
        }
      } catch (err) {
        toast.error(err instanceof Error ? err.message : 'Ошибка при отправке ответов')
      } finally {
        setSubmitting(false)
      }
    },
    [attemptId, flushCurrentQuestionTime, stopAllStreams, submitting]
  )

  const timerEnabled = remainingSeconds !== null && !submitResult
  const handleSubmitRef = useRef(handleSubmit)
  useEffect(() => {
    handleSubmitRef.current = handleSubmit
  }, [handleSubmit])

  useEffect(() => {
    if (!timerEnabled) return
    const timer = window.setInterval(() => {
      setRemainingSeconds((prev) => {
        if (prev === null) return null
        if (prev <= 1) {
          window.clearInterval(timer)
          void handleSubmitRef.current(true)
          return 0
        }
        return prev - 1
      })
    }, 1000)
    return () => window.clearInterval(timer)
  }, [timerEnabled])

  // Proctoring Engine: WebSocket + HTTP fallback + Camera + Audio-only + Behavioral listeners
  useEffect(() => {
    if (!session || !session.proctoring_enabled || submitResult) return
    let mounted = true
    const currentAttemptId = session.attempt_id

    const handleFrameResult = (data: FrameApiResult) => {
      setTrustScore(data.trust_score)
      if (data.gaze_direction) setGazeStatus(data.gaze_direction)
      if (typeof data.identity_similarity === 'number') {
        setFaceSimilarity(data.identity_similarity)
      }
      if (data.warnings && data.warnings.length > 0) {
        data.warnings.forEach((w) => {
          toast.warning(`Прокторинг: ${translateViolation(w.type)}`)
        })
      }
    }

    const logClientEvent = async (
      violationType:
        | 'TAB_SWITCH'
        | 'FULLSCREEN_EXIT'
        | 'CAMERA_LOST'
        | 'WINDOW_BLUR'
        | 'COPY_PASTE'
        | 'DEVTOOLS_OPEN',
      details: string
    ) => {
      if (isCompletedRef.current) return
      const qId = activeQuestionIdRef.current
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        wsRef.current.send(
          JSON.stringify({
            type: 'event',
            violation_type: violationType,
            details,
            question_id: qId,
          })
        )
        return
      }
      try {
        const res = await apiRequest<{ trust_score: number }>('/proctoring/log-event', {
          method: 'POST',
          body: JSON.stringify({
            attempt_id: currentAttemptId,
            violation_type: violationType,
            details,
            question_id: qId,
          }),
        })
        setTrustScore(res.trust_score)
      } catch {
        // ignore transient network errors
      }
    }

    // Open WebSocket channel
    const token = localStorage.getItem('access_token')
    if (token) {
      try {
        const ws = new WebSocket(buildWsProctoringUrl(currentAttemptId, token))
        ws.onopen = () => {
          if (mounted) setWsConnected(true)
        }
        ws.onclose = () => {
          if (mounted) setWsConnected(false)
        }
        ws.onerror = () => {
          if (mounted) setWsConnected(false)
        }
        ws.onmessage = (event) => {
          try {
            const payload = JSON.parse(event.data as string) as Record<string, unknown>
            if (payload.type === 'frame_result') {
              handleFrameResult(payload as unknown as FrameApiResult)
            } else if (payload.type === 'event_ack' && typeof payload.trust_score === 'number') {
              setTrustScore(payload.trust_score)
            }
          } catch {
            // ignore malformed ws message
          }
        }
        wsRef.current = ws
      } catch {
        setWsConnected(false)
      }
    }

    async function startProctoring() {
      try {
        const savedVideoId = localStorage.getItem('proctor_video_device_id')
        const savedAudioId = localStorage.getItem('proctor_audio_device_id')

        let videoStream: MediaStream
        if (savedVideoId) {
          try {
            videoStream = await navigator.mediaDevices.getUserMedia({
              video: { deviceId: { exact: savedVideoId } },
              audio: false,
            })
          } catch (err) {
            if (err instanceof DOMException && err.name === 'OverconstrainedError') {
              videoStream = await navigator.mediaDevices.getUserMedia({
                video: { deviceId: { ideal: savedVideoId } },
                audio: false,
              })
            } else {
              throw err
            }
          }
        } else {
          videoStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false })
        }

        let capturedAudioTracks: MediaStreamTrack[] = []
        try {
          const audioStream =
            savedAudioId && savedAudioId !== 'default'
              ? await navigator.mediaDevices
                  .getUserMedia({ video: false, audio: { deviceId: { ideal: savedAudioId } } })
                  .catch(() => navigator.mediaDevices.getUserMedia({ video: false, audio: true }))
              : await navigator.mediaDevices.getUserMedia({ video: false, audio: true })
          capturedAudioTracks = audioStream.getAudioTracks()
        } catch {
          // Proceed with video proctoring even if microphone cannot be opened
        }

        const stream = new MediaStream([...videoStream.getVideoTracks(), ...capturedAudioTracks])
        if (!mounted || isCompletedRef.current) {
          stream.getTracks().forEach((t) => t.stop())
          return
        }
        streamRef.current = stream
        if (videoRef.current) {
          videoRef.current.srcObject = stream
        }

        stream.getTracks().forEach((track) => {
          track.onended = () => {
            if (!isCompletedRef.current) {
              setViolationModalMsg('Сигнал камеры или микрофона был прерван во время экзамена.')
              void logClientEvent('CAMERA_LOST', `Отключён трек: ${track.kind}`)
            }
          }
        })

        // Audio-only stream for Silero VAD + Faster-Whisper every 10s
        const audioTracks = stream.getAudioTracks()
        if (audioTracks.length > 0) {
          const audioStream = new MediaStream(audioTracks)
          const recordAudioChunk = () => {
            if (!mounted || isCompletedRef.current || !streamRef.current) return
            try {
              const recorder = new MediaRecorder(audioStream, { audioBitsPerSecond: 32000 })
              const chunks: Blob[] = []
              recorder.ondataavailable = (e) => {
                if (e.data.size > 0) chunks.push(e.data)
              }
              recorder.onstop = async () => {
                if (chunks.length === 0 || isCompletedRef.current) return
                const blob = new Blob(chunks, { type: 'audio/webm' })
                const fd = new FormData()
                fd.append('file', blob, 'audio.webm')
                fd.append('attempt_id', String(currentAttemptId))
                if (activeQuestionIdRef.current) {
                  fd.append('question_id', String(activeQuestionIdRef.current))
                }
                try {
                  const authTok = localStorage.getItem('access_token')
                  const res = await fetch(`${API_BASE_URL}/proctoring/analyze-audio`, {
                    method: 'POST',
                    headers: authTok ? { Authorization: `Bearer ${authTok}` } : undefined,
                    body: fd,
                  })
                  if (res.ok) {
                    const data = (await res.json()) as AudioApiResult
                    setTrustScore(data.trust_score)
                    if (data.speech_detected) {
                      toast.warning(`Прокторинг: зафиксирована речь («${data.text}»)`)
                    }
                  }
                } catch {
                  // ignore
                }
              }
              recorder.start()
              window.setTimeout(() => {
                if (recorder.state !== 'inactive') recorder.stop()
              }, 9500)
            } catch {
              // ignore unsupported codec edge case
            }
          }

          recordAudioChunk()
          audioIntervalRef.current = window.setInterval(recordAudioChunk, 10000)
        }

        // Frame capture every 3s via WebSocket (with HTTP fallback)
        frameIntervalRef.current = window.setInterval(async () => {
          if (isCompletedRef.current || !videoRef.current || !canvasRef.current) return
          const video = videoRef.current
          if (video.readyState < 2 || video.videoWidth === 0) return

          const canvas = canvasRef.current
          canvas.width = video.videoWidth
          canvas.height = video.videoHeight
          const ctx = canvas.getContext('2d')
          ctx?.drawImage(video, 0, 0, canvas.width, canvas.height)
          const base64 = canvas.toDataURL('image/jpeg', 0.8)
          const qId = activeQuestionIdRef.current

          if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
            wsRef.current.send(
              JSON.stringify({
                type: 'frame',
                image_base64: base64,
                question_id: qId,
              })
            )
            return
          }

          try {
            const data = await apiRequest<FrameApiResult>('/proctoring/analyze-frame', {
              method: 'POST',
              body: JSON.stringify({
                attempt_id: currentAttemptId,
                image_base64: base64,
                question_id: qId,
              }),
            })
            handleFrameResult(data)
          } catch {
            // ignore transient frame error
          }
        }, 3000)
      } catch {
        setViolationModalMsg(
          'Камера или микрофон недоступны. Прохождение экзамена без прокторинга запрещено.'
        )
        void logClientEvent('CAMERA_LOST', 'Отказано в доступе к камере/микрофону')
      }
    }

    const onVisibilityChange = () => {
      if (document.hidden && !isCompletedRef.current) {
        setViolationModalMsg(
          'Зафиксировано переключение вкладки или сворачивание окна браузера. Это действие записано в отчёт.'
        )
        void logClientEvent('TAB_SWITCH', 'Студент переключил вкладку браузера')
      }
    }

    let blurTimer: number | null = null
    let lastBlurAt = 0

    const clearBlurTimer = () => {
      if (blurTimer !== null) {
        window.clearTimeout(blurTimer)
        blurTimer = null
      }
    }

    const onWindowBlur = () => {
      if (document.hidden || isCompletedRef.current) return
      clearBlurTimer()
      blurTimer = window.setTimeout(() => {
        blurTimer = null
        if (document.hidden || document.hasFocus() || isCompletedRef.current) return
        const now = Date.now()
        if (now - lastBlurAt < 10_000) return
        lastBlurAt = now
        toast.warning('Прокторинг: потеря фокуса окна экзамена')
        void logClientEvent('WINDOW_BLUR', 'Окно браузера потеряло фокус')
      }, 700)
    }

    const onWindowFocus = () => {
      clearBlurTimer()
    }

    const onFullscreenChange = () => {
      if (!document.fullscreenElement && !isCompletedRef.current) {
        toast.warning('Прокторинг: зафиксирован выход из полноэкранного режима')
        void logClientEvent('FULLSCREEN_EXIT', 'Выход из полноэкранного режима')
      }
    }

    const onCopyOrContext = (e: Event) => {
      if (isCompletedRef.current) return
      e.preventDefault()
      toast.warning('Копирование и контекстное меню запрещены во время экзамена')
      void logClientEvent('COPY_PASTE', `Попытка действия: ${e.type}`)
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (isCompletedRef.current) return
      const isDevTools =
        e.key === 'F12' || (e.ctrlKey && e.shiftKey && ['I', 'J', 'C'].includes(e.key.toUpperCase()))
      if (isDevTools) {
        e.preventDefault()
        toast.warning('Открытие инструментов разработчика запрещено')
        void logClientEvent('DEVTOOLS_OPEN', `Нажатие ${e.key}`)
      }
    }

    void startProctoring()
    document.addEventListener('visibilitychange', onVisibilityChange)
    window.addEventListener('blur', onWindowBlur)
    window.addEventListener('focus', onWindowFocus)
    document.addEventListener('fullscreenchange', onFullscreenChange)
    document.addEventListener('copy', onCopyOrContext)
    document.addEventListener('cut', onCopyOrContext)
    document.addEventListener('paste', onCopyOrContext)
    document.addEventListener('contextmenu', onCopyOrContext)
    document.addEventListener('keydown', onKeyDown)

    return () => {
      mounted = false
      clearBlurTimer()
      document.removeEventListener('visibilitychange', onVisibilityChange)
      window.removeEventListener('blur', onWindowBlur)
      window.removeEventListener('focus', onWindowFocus)
      document.removeEventListener('fullscreenchange', onFullscreenChange)
      document.removeEventListener('copy', onCopyOrContext)
      document.removeEventListener('cut', onCopyOrContext)
      document.removeEventListener('paste', onCopyOrContext)
      document.removeEventListener('contextmenu', onCopyOrContext)
      document.removeEventListener('keydown', onKeyDown)
      stopAllStreams()
    }
  }, [session, submitResult, stopAllStreams])

  const selectOption = (questionId: number, optionIdx: number) => {
    const key = String(questionId)
    const prevAns = answers[key]
    if (prevAns !== undefined && prevAns !== optionIdx) {
      const prevT = timingsRef.current[key] || { time_spent_sec: 0, answer_changes: 0 }
      timingsRef.current[key] = {
        time_spent_sec: prevT.time_spent_sec,
        answer_changes: prevT.answer_changes + 1,
      }
    }

    const next = { ...answers, [key]: optionIdx }
    setAnswers(next)
    answersRef.current = next

    if (saveTimeoutRef.current) window.clearTimeout(saveTimeoutRef.current)
    saveTimeoutRef.current = window.setTimeout(() => {
      if (!attemptId || isCompletedRef.current) return
      flushCurrentQuestionTime()
      void apiRequest(`/attempts/${attemptId}/answers`, {
        method: 'PATCH',
        body: JSON.stringify({
          answers: { [key]: optionIdx },
          question_timings: timingsRef.current,
        }),
      }).catch(() => {})
    }, 350)
  }

  const toggleFlag = (questionId: number) => {
    setFlagged((prev) => ({ ...prev, [String(questionId)]: !prev[String(questionId)] }))
  }

  if (isLoading) {
    return (
      <div className="min-h-screen bg-slate-50 p-8 max-w-5xl mx-auto">
        <Skeleton className="h-20 mb-6" />
        <Skeleton className="h-96" />
      </div>
    )
  }

  if (error || !session) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <Card className="max-w-md w-full p-8 text-center space-y-4">
          <AlertTriangle className="w-10 h-10 text-amber-500 mx-auto" />
          <h2 className="text-xl font-bold text-slate-900">Сессия недоступна</h2>
          <p className="text-sm text-slate-500">
            {error instanceof Error ? error.message : 'Попытка не найдена или уже завершена.'}
          </p>
          <Link to="/student/courses" className="block">
            <Button className="w-full">Вернуться к дисциплинам</Button>
          </Link>
        </Card>
      </div>
    )
  }

  if (submitResult) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <Card className="max-w-lg w-full p-8 text-center space-y-6">
          <div
            className={`w-16 h-16 rounded-2xl mx-auto flex items-center justify-center ${
              submitResult.passed
                ? 'bg-emerald-50 text-emerald-600'
                : 'bg-rose-50 text-rose-600'
            }`}
          >
            {submitResult.passed ? (
              <CheckCircle2 className="w-8 h-8" />
            ) : (
              <Award className="w-8 h-8" />
            )}
          </div>

          <div>
            <h2 className="text-2xl font-bold text-slate-900">Экзамен завершён</h2>
            <p className="text-sm text-slate-500 mt-1">{session.exam_title}</p>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
              <p className="text-xs text-slate-500">Результат</p>
              <p className="text-2xl font-extrabold font-mono text-slate-900 mt-1">
                {submitResult.score}%
              </p>
            </div>
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
              <p className="text-xs text-slate-500">Оценка</p>
              <p className="text-2xl font-extrabold font-mono text-blue-700 mt-1">
                {submitResult.letter_grade}
              </p>
            </div>
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
              <p className="text-xs text-slate-500">Trust Score</p>
              <p className="text-2xl font-extrabold font-mono text-slate-900 mt-1">
                {submitResult.trust_score}%
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-2">
            <Badge className={getScoreBadgeClass(submitResult.score)}>
              Правильно: {submitResult.correct_count} из {submitResult.total_questions}
            </Badge>
            <Badge
              className={
                submitResult.passed
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  : 'bg-rose-50 text-rose-700 border-rose-200'
              }
            >
              {submitResult.passed ? 'Зачтено' : 'Ниже проходного балла'}
            </Badge>
          </div>

          <div className="grid grid-cols-2 gap-3 pt-2">
            <Link to={`/student/courses/${session.course_id}`}>
              <Button variant="outline" className="w-full">
                К дисциплине
              </Button>
            </Link>
            <Link to="/student/grades">
              <Button className="w-full">Открыть транскрипт</Button>
            </Link>
          </div>
        </Card>
      </div>
    )
  }

  const questions = session.questions
  const q = questions[qIndex]
  const currentAnswer = q ? answers[String(q.id)] : undefined
  const answeredCount = Object.keys(answers).length
  const isDangerTime = remainingSeconds !== null && remainingSeconds <= 120

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col select-none">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 h-16 bg-white border-b border-slate-200 px-4 sm:px-8 flex items-center justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-sm sm:text-base font-bold text-slate-900 truncate">
            {session.exam_title}
          </h1>
          <p className="text-xs text-slate-500">
            Отвечено {answeredCount} из {questions.length}
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          {session.proctoring_enabled && (
            <>
              <Badge
                className={
                  wsConnected
                    ? 'bg-blue-50 text-blue-700 border-blue-200 hidden sm:inline-flex'
                    : 'bg-slate-100 text-slate-600 hidden sm:inline-flex'
                }
              >
                <Wifi className="w-3 h-3" />
                {wsConnected ? 'WS Live' : 'HTTP'}
              </Badge>
              {faceSimilarity !== null && (
                <Badge className="bg-indigo-50 text-indigo-700 border-indigo-200 hidden md:inline-flex">
                  <ScanFace className="w-3 h-3" />
                  FaceID {Math.round(faceSimilarity * 100)}%
                </Badge>
              )}
              <Badge className={getTrustBadgeClass(trustScore)}>
                <ShieldCheck className="w-3.5 h-3.5" />
                Доверие: {trustScore}%
              </Badge>
            </>
          )}

          {remainingSeconds !== null && (
            <div
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl font-mono text-sm font-bold border ${
                isDangerTime
                  ? 'bg-rose-50 text-rose-700 border-rose-200 animate-pulse'
                  : 'bg-slate-100 text-slate-900 border-slate-200'
              }`}
            >
              <Clock className="w-4 h-4" />
              {formatCountdown(remainingSeconds)}
            </div>
          )}

          <Button
            size="sm"
            variant="secondary"
            loading={submitting}
            onClick={() => void handleSubmit(false)}
          >
            Завершить тест
          </Button>
        </div>
      </header>

      {/* Main Exam Area */}
      <div className="flex-1 max-w-6xl w-full mx-auto p-4 sm:p-8 grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-8 space-y-5">
          {q && (
            <Card className="p-6 sm:p-8 space-y-6">
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs font-mono font-bold text-blue-700 bg-blue-50 border border-blue-100 px-2.5 py-1 rounded-lg">
                  Вопрос {qIndex + 1} из {questions.length} · {q.points} б.
                </span>
                <button
                  type="button"
                  onClick={() => toggleFlag(q.id)}
                  className={`inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-1 rounded-lg border transition-colors cursor-pointer ${
                    flagged[String(q.id)]
                      ? 'bg-amber-50 text-amber-700 border-amber-200'
                      : 'bg-white text-slate-500 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <Flag className="w-3.5 h-3.5" />
                  {flagged[String(q.id)] ? 'Отмечен' : 'На проверку'}
                </button>
              </div>

              <h2 className="text-lg sm:text-xl font-semibold text-slate-900 leading-relaxed">
                {q.text}
              </h2>

              {q.media_url && (
                <RestrictedVideoPlayer key={`q-media-${q.id}`} src={q.media_url} />
              )}

              <div className="space-y-2.5">
                {q.options.map((opt, idx) => {
                  const selected = currentAnswer === idx
                  return (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => selectOption(q.id, idx)}
                      className={`w-full flex items-center gap-3.5 text-left p-4 rounded-xl border transition-all cursor-pointer ${
                        selected
                          ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                          : 'bg-white text-slate-800 border-slate-200 hover:border-blue-300 hover:bg-blue-50/40'
                      }`}
                    >
                      <span
                        className={`w-8 h-8 rounded-lg flex items-center justify-center font-mono text-xs font-bold shrink-0 border ${
                          selected
                            ? 'bg-white/20 border-white/30 text-white'
                            : 'bg-slate-100 border-slate-200 text-slate-600'
                        }`}
                      >
                        {OPTION_LETTERS[idx] || idx + 1}
                      </span>
                      <span className="text-sm sm:text-base font-medium flex-1">{opt}</span>
                    </button>
                  )
                })}
              </div>

              <div className="pt-4 border-t border-slate-100 flex items-center justify-between gap-3">
                <Button
                  variant="outline"
                  disabled={qIndex === 0}
                  onClick={() => setQIndex((prev) => Math.max(0, prev - 1))}
                >
                  <ChevronLeft className="w-4 h-4" />
                  Назад
                </Button>

                {qIndex + 1 < questions.length ? (
                  <Button onClick={() => setQIndex((prev) => prev + 1)}>
                    Следующий вопрос
                    <ChevronRight className="w-4 h-4" />
                  </Button>
                ) : (
                  <Button
                    variant="secondary"
                    loading={submitting}
                    onClick={() => void handleSubmit(false)}
                  >
                    Завершить и отправить
                  </Button>
                )}
              </div>
            </Card>
          )}
        </div>

        {/* Right Sidebar: Question Navigator + Proctoring Camera */}
        <div className="lg:col-span-4 space-y-5">
          <Card className="p-5 space-y-4">
            <h3 className="text-xs font-bold text-slate-500 uppercase tracking-wider">
              Навигация по вопросам
            </h3>
            <div className="grid grid-cols-5 gap-2">
              {questions.map((item, idx) => {
                const isCurrent = idx === qIndex
                const isAnswered = answers[String(item.id)] !== undefined
                const isFlagged = Boolean(flagged[String(item.id)])
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setQIndex(idx)}
                    className={`h-10 rounded-xl font-mono text-xs font-bold border transition-all relative cursor-pointer ${
                      isCurrent
                        ? 'bg-blue-600 text-white border-blue-600 ring-2 ring-blue-500/30'
                        : isAnswered
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    {idx + 1}
                    {isFlagged && (
                      <span className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-amber-500 border border-white" />
                    )}
                  </button>
                )
              })}
            </div>
          </Card>

          {session.proctoring_enabled && (
            <Card className="p-4 space-y-3">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-700 flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-rose-500 animate-pulse" />
                  AI-Мониторинг активен
                </span>
                <div className="flex items-center gap-2 text-slate-400">
                  <Video className="w-3.5 h-3.5 text-emerald-600" />
                  <Mic className="w-3.5 h-3.5 text-emerald-600" />
                </div>
              </div>
              <div className="rounded-xl overflow-hidden bg-slate-950 aspect-video border border-slate-200">
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  className="w-full h-full object-cover transform -scale-x-100"
                />
              </div>
              <canvas ref={canvasRef} className="hidden" />
              <div className="flex items-center justify-between text-[11px] text-slate-500">
                <span className="flex items-center gap-1">
                  <Eye className="w-3.5 h-3.5 text-blue-600" />
                  Взгляд: <strong>{gazeStatus}</strong>
                </span>
                <span>{examId ? 'Контроль активен' : ''}</span>
              </div>
            </Card>
          )}
        </div>
      </div>

      {/* Overlay Modal for Tab Switch / Camera Loss — NEVER unmounts ExamTakePage */}
      <Modal
        open={Boolean(violationModalMsg)}
        onOpenChange={(open) => {
          if (!open) setViolationModalMsg(null)
        }}
        title="Нарушение правил прокторинга"
      >
        <div className="space-y-4">
          <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 flex items-start gap-3">
            <ShieldAlert className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
            <p className="text-sm text-rose-800 font-medium">{violationModalMsg}</p>
          </div>
          <p className="text-xs text-slate-500">
            Ваш прогресс ответов сохранён. Пожалуйста, вернитесь к экзамену и соблюдайте правила.
          </p>
          <Button
            variant="danger"
            className="w-full"
            onClick={() => {
              setViolationModalMsg(null)
              if (document.documentElement.requestFullscreen && !document.fullscreenElement) {
                document.documentElement.requestFullscreen().catch(() => {})
              }
            }}
          >
            Продолжить экзамен
          </Button>
        </div>
      </Modal>
    </div>
  )
}
