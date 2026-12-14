import { useCallback, useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useNavigate, useParams } from 'react-router-dom'
import {
  AlertCircle,
  ArrowLeft,
  Camera,
  CheckCircle2,
  Eye,
  Mic,
  MonitorX,
  RefreshCw,
  ScanFace,
  ShieldCheck,
  Smartphone,
} from 'lucide-react'
import { toast } from 'sonner'
import { useAuth } from '@/context/useAuth'
import { apiRequest } from '@/lib/api'
import { getExamTypeLabel } from '@/lib/utils'
import type { AttemptSessionResponse, ExamStudentItem, User } from '@/types/api'
import { Badge, Card, Skeleton } from '@/components/ui/Primitives'
import { Button } from '@/components/ui/Button'

interface CalibrateResult {
  calibrated: boolean
  person_count: number
  face_detected: boolean
  identity_verified?: boolean | null
  identity_similarity?: number | null
  message: string
}

const VIDEO_DEVICE_STORAGE_KEY = 'proctor_video_device_id'
const AUDIO_DEVICE_STORAGE_KEY = 'proctor_audio_device_id'
const VIRTUAL_CAMERA_RE = /obs|virtual|manycam|snap camera|droidcam/i

function formatDomErrorDetail(err: unknown): string {
  if (err instanceof DOMException) {
    const constraint =
      'constraint' in err && typeof (err as OverconstrainedError).constraint === 'string'
        ? (err as OverconstrainedError).constraint
        : ''
    const parts = [err.name]
    if (constraint) parts.push(`[${constraint}]`)
    if (err.message) parts.push(`— ${err.message}`)
    return parts.join(' ')
  }
  if (err instanceof Error && err.message) return err.message
  return String(err)
}

function explainMediaError(err: unknown): string {
  const name = err instanceof DOMException ? err.name : ''
  const detail = formatDomErrorDetail(err)
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return `Выбранная камера занята другим приложением или заблокирована в Windows (проверьте шторку камеры / Zoom / Discord / OBS). (${detail})`
  }
  if (name === 'OverconstrainedError' || name === 'NotFoundError') {
    return `Выбранная камера не найдена или не поддерживает запрос браузера. Выберите другое устройство или нажмите «Обновить». (${detail})`
  }
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    return `Доступ к камере запрещён. Разрешите доступ в настройках браузера и обновите страницу. (${detail})`
  }
  return `Не удалось запустить выбранную камеру. Проверьте разрешения браузера и попробуйте снова. (${detail})`
}

export default function ExamPreflightPage() {
  const { examId } = useParams<{ examId: string }>()
  const navigate = useNavigate()
  const { user, refreshUser } = useAuth()

  const { data: exam, isLoading } = useQuery({
    queryKey: ['exam-detail', examId],
    queryFn: () => apiRequest<ExamStudentItem>(`/exams/${examId}`),
    enabled: Boolean(examId),
  })

  const videoRef = useRef<HTMLVideoElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const rafRef = useRef<number | null>(null)
  const audioCtxRef = useRef<AudioContext | null>(null)

  const [videoDevices, setVideoDevices] = useState<MediaDeviceInfo[]>([])
  const [audioDevices, setAudioDevices] = useState<MediaDeviceInfo[]>([])
  const [requestedVideoId, setRequestedVideoId] = useState<string>(
    () => localStorage.getItem(VIDEO_DEVICE_STORAGE_KEY) || ''
  )
  const [requestedAudioId, setRequestedAudioId] = useState<string>(
    () => localStorage.getItem(AUDIO_DEVICE_STORAGE_KEY) || ''
  )
  const [activeVideoId, setActiveVideoId] = useState('')
  const [activeAudioId, setActiveAudioId] = useState('')
  const [activeVideoLabel, setActiveVideoLabel] = useState('')

  const [mediaReady, setMediaReady] = useState(false)
  const [mediaError, setMediaError] = useState('')
  const [micWarning, setMicWarning] = useState('')
  const [micLevel, setMicLevel] = useState(0)
  const [starting, setStarting] = useState(false)
  const [enrollingFace, setEnrollingFace] = useState(false)
  const [calibratingMsg, setCalibratingMsg] = useState('')
  const [refreshTick, setRefreshTick] = useState(0)

  const stopCurrentMedia = useCallback(() => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current)
      rafRef.current = null
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close()
      audioCtxRef.current = null
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop())
      streamRef.current = null
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null
    }
  }, [])

  useEffect(() => {
    if (!exam || !exam.proctoring_enabled) return

    let active = true

    async function acquireVideoStream(vId: string): Promise<MediaStream> {
      if (!vId) {
        return await navigator.mediaDevices.getUserMedia({ video: true, audio: false })
      }
      try {
        return await navigator.mediaDevices.getUserMedia({
          video: { deviceId: { exact: vId } },
          audio: false,
        })
      } catch (err) {
        if (err instanceof DOMException && err.name === 'OverconstrainedError') {
          return await navigator.mediaDevices.getUserMedia({
            video: { deviceId: { ideal: vId } },
            audio: false,
          })
        }
        throw err
      }
    }

    async function acquireAudioStream(aId: string): Promise<MediaStream> {
      if (aId && aId !== 'default') {
        try {
          return await navigator.mediaDevices.getUserMedia({
            video: false,
            audio: { deviceId: { ideal: aId } },
          })
        } catch {
          // fall through to default audio
        }
      }
      return await navigator.mediaDevices.getUserMedia({ video: false, audio: true })
    }

    async function initMedia() {
      stopCurrentMedia()
      // Give Windows DirectShow/MediaFoundation time to release previous camera handle
      await new Promise((r) => setTimeout(r, 150))
      if (!active) return

      try {
        const preDevices = await navigator.mediaDevices.enumerateDevices()
        if (!active) return
        const preCams = preDevices.filter((d) => d.kind === 'videoinput')
        const preMics = preDevices.filter((d) => d.kind === 'audioinput')
        setVideoDevices(preCams)
        setAudioDevices(preMics)

        // Validate stored deviceId if permission was already granted (non-empty deviceIds exist)
        let effectiveVideoId = requestedVideoId
        const knownCamIds = preCams.map((c) => c.deviceId).filter(Boolean)
        if (effectiveVideoId && knownCamIds.length > 0 && !knownCamIds.includes(effectiveVideoId)) {
          localStorage.removeItem(VIDEO_DEVICE_STORAGE_KEY)
          effectiveVideoId = ''
        }

        // Step 1: Acquire video stream independently so mic errors cannot kill camera preview
        const videoStream = await acquireVideoStream(effectiveVideoId)
        if (!active) {
          videoStream.getTracks().forEach((t) => t.stop())
          return
        }

        const postDevices = await navigator.mediaDevices.enumerateDevices()
        if (!active) {
          videoStream.getTracks().forEach((t) => t.stop())
          return
        }
        const cams = postDevices.filter((d) => d.kind === 'videoinput')
        const mics = postDevices.filter((d) => d.kind === 'audioinput')
        setVideoDevices(cams)
        setAudioDevices(mics)

        const currentVideoTrack = videoStream.getVideoTracks()[0]
        const currentLabel = currentVideoTrack?.label || ''
        const currentCamId = currentVideoTrack?.getSettings().deviceId || ''

        // Auto-skip virtual cameras (e.g. OBS) ONLY when no explicit camera is saved,
        // then return immediately so the next effect run opens the physical camera cleanly.
        const hasExplicitSavedCam = Boolean(localStorage.getItem(VIDEO_DEVICE_STORAGE_KEY))
        if (!hasExplicitSavedCam && VIRTUAL_CAMERA_RE.test(currentLabel)) {
          const physicalCam = cams.find((c) => c.label && !VIRTUAL_CAMERA_RE.test(c.label))
          if (physicalCam && physicalCam.deviceId && physicalCam.deviceId !== currentCamId) {
            videoStream.getTracks().forEach((t) => t.stop())
            localStorage.setItem(VIDEO_DEVICE_STORAGE_KEY, physicalCam.deviceId)
            setRequestedVideoId(physicalCam.deviceId)
            return
          }
        }

        // Step 2: Acquire audio stream independently
        let audioTracks: MediaStreamTrack[] = []
        let audioWarningMsg = ''
        try {
          const audioStream = await acquireAudioStream(requestedAudioId)
          if (!active) {
            videoStream.getTracks().forEach((t) => t.stop())
            audioStream.getTracks().forEach((t) => t.stop())
            return
          }
          audioTracks = audioStream.getAudioTracks()
        } catch (audioErr) {
          audioWarningMsg = `Микрофон недоступен (${formatDomErrorDetail(audioErr)}). Аудиоконтроль ограничен.`
        }

        const combinedStream = new MediaStream([...videoStream.getVideoTracks(), ...audioTracks])
        streamRef.current = combinedStream
        const finalAudioTrack = combinedStream.getAudioTracks()[0]
        setActiveVideoLabel(currentLabel)
        setActiveVideoId(currentCamId)
        setActiveAudioId(finalAudioTrack?.getSettings().deviceId || '')
        setMicWarning(audioWarningMsg)

        if (videoRef.current) {
          videoRef.current.srcObject = combinedStream
        }
        setMediaReady(true)
        setMediaError('')

        const AudioContextClass = window.AudioContext
        if (AudioContextClass && audioTracks.length > 0) {
          const ctx = new AudioContextClass()
          audioCtxRef.current = ctx
          const source = ctx.createMediaStreamSource(combinedStream)
          const analyser = ctx.createAnalyser()
          analyser.fftSize = 256
          source.connect(analyser)
          const dataArr = new Uint8Array(analyser.frequencyBinCount)

          const tick = () => {
            if (!active) return
            analyser.getByteFrequencyData(dataArr)
            const avg = dataArr.reduce((acc, v) => acc + v, 0) / dataArr.length
            setMicLevel(Math.min(100, Math.round((avg / 90) * 100)))
            rafRef.current = requestAnimationFrame(tick)
          }
          tick()
        } else {
          setMicLevel(0)
        }
      } catch (err) {
        try {
          const fallbackDevices = await navigator.mediaDevices.enumerateDevices()
          if (active) {
            setVideoDevices(fallbackDevices.filter((d) => d.kind === 'videoinput'))
            setAudioDevices(fallbackDevices.filter((d) => d.kind === 'audioinput'))
          }
        } catch {
          // ignore
        }
        if (!active) return
        setMediaReady(false)
        setActiveVideoLabel('')
        setActiveVideoId('')
        setMicLevel(0)
        setMediaError(explainMediaError(err))
      }
    }

    void initMedia()

    const onDeviceChange = () => {
      void navigator.mediaDevices.enumerateDevices().then((all) => {
        if (!active) return
        setVideoDevices(all.filter((d) => d.kind === 'videoinput'))
        setAudioDevices(all.filter((d) => d.kind === 'audioinput'))
      })
    }
    navigator.mediaDevices?.addEventListener?.('devicechange', onDeviceChange)

    return () => {
      active = false
      navigator.mediaDevices?.removeEventListener?.('devicechange', onDeviceChange)
      stopCurrentMedia()
    }
  }, [exam, requestedVideoId, requestedAudioId, refreshTick, stopCurrentMedia])

  const handleVideoDeviceChange = (deviceId: string) => {
    setCalibratingMsg('')
    setMediaError('')
    if (deviceId) {
      localStorage.setItem(VIDEO_DEVICE_STORAGE_KEY, deviceId)
    } else {
      localStorage.removeItem(VIDEO_DEVICE_STORAGE_KEY)
    }
    setRequestedVideoId(deviceId)
  }

  const handleAudioDeviceChange = (deviceId: string) => {
    setMicWarning('')
    if (deviceId) {
      localStorage.setItem(AUDIO_DEVICE_STORAGE_KEY, deviceId)
    } else {
      localStorage.removeItem(AUDIO_DEVICE_STORAGE_KEY)
    }
    setRequestedAudioId(deviceId)
  }

  const captureFrameBase64 = (): string | null => {
    const video = videoRef.current
    const canvas = canvasRef.current
    if (!video || !canvas || video.readyState < 2 || video.videoWidth === 0) {
      return null
    }
    canvas.width = video.videoWidth
    canvas.height = video.videoHeight
    const ctx = canvas.getContext('2d')
    ctx?.drawImage(video, 0, 0, canvas.width, canvas.height)
    return canvas.toDataURL('image/jpeg', 0.85)
  }

  const handleEnrollFaceHere = async () => {
    const frame = captureFrameBase64()
    if (!frame) {
      toast.error('Видеопоток камеры ещё не готов')
      return
    }
    setEnrollingFace(true)
    try {
      await apiRequest<User>('/auth/me/face-reference', {
        method: 'POST',
        body: JSON.stringify({ image_base64: frame }),
      })
      await refreshUser()
      toast.success('Эталон Face ID (ArcFace) сохранён!')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Не удалось зарегистрировать Face ID')
    } finally {
      setEnrollingFace(false)
    }
  }

  const handleStartExam = async () => {
    if (!exam) return
    if (exam.proctoring_enabled && !mediaReady) {
      toast.error('Сначала предоставьте доступ к камере и микрофону')
      return
    }

    setStarting(true)
    setCalibratingMsg('')
    try {
      let preflightFrame: string | null = null

      if (exam.proctoring_enabled) {
        preflightFrame = captureFrameBase64()
        if (!preflightFrame) {
          setCalibratingMsg(
            'Камера ещё не передала изображение. Подождите секунду или выберите другую камеру.'
          )
          setStarting(false)
          return
        }

        const preCheck = await apiRequest<CalibrateResult>('/proctoring/preflight-check', {
          method: 'POST',
          body: JSON.stringify({ image_base64: preflightFrame }),
        })

        if (!preCheck.calibrated) {
          setCalibratingMsg(
            preCheck.message || 'Лицо не обнаружено в кадре. Выберите физическую веб-камеру.'
          )
          toast.warning(preCheck.message || 'Проверка камеры не пройдена')
          setStarting(false)
          return
        }
      }

      const session = await apiRequest<AttemptSessionResponse>(`/exams/${exam.id}/start`, {
        method: 'POST',
      })

      if (exam.proctoring_enabled && preflightFrame) {
        await apiRequest<CalibrateResult>('/proctoring/calibrate', {
          method: 'POST',
          body: JSON.stringify({ attempt_id: session.attempt_id, image_base64: preflightFrame }),
        })
      }

      if (document.documentElement.requestFullscreen) {
        document.documentElement.requestFullscreen().catch(() => {
          // ignore if blocked
        })
      }
      navigate(`/student/exams/${exam.id}/take/${session.attempt_id}`, { replace: true })
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Не удалось начать экзамен')
      setStarting(false)
    }
  }

  if (isLoading) {
    return <Skeleton className="h-96 max-w-4xl mx-auto" />
  }

  if (!exam) return null

  const isVirtualCamActive = Boolean(activeVideoLabel && VIRTUAL_CAMERA_RE.test(activeVideoLabel))

  const rules = [
    { icon: MonitorX, text: 'Не переключайте вкладки браузера и не сворачивайте окно' },
    { icon: Eye, text: 'Смотрите прямо в экран, не отворачивайте голову надолго' },
    { icon: Smartphone, text: 'Использование мобильных телефонов и шпаргалок запрещено' },
    { icon: Mic, text: 'Соблюдайте тишину — микрофон анализирует речь каждые 10 секунд' },
  ]

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <Link
        to={`/student/courses/${exam.course_id}`}
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-slate-900"
      >
        <ArrowLeft className="w-3.5 h-3.5" />
        Вернуться к дисциплине
      </Link>

      <Card className="p-6 sm:p-8">
        <div className="flex flex-wrap items-center gap-2 mb-3">
          {exam.course_code && (
            <span className="px-2.5 py-1 rounded-lg bg-blue-50 text-blue-700 border border-blue-100 font-mono text-xs font-bold">
              {exam.course_code}
            </span>
          )}
          <Badge>{getExamTypeLabel(exam.exam_type)}</Badge>
          {exam.proctoring_enabled ? (
            <Badge className="bg-indigo-50 text-indigo-700 border-indigo-200">
              <ShieldCheck className="w-3 h-3" />
              AI-Прокторинг включён
            </Badge>
          ) : (
            <Badge>Без прокторинга</Badge>
          )}
        </div>

        <h2 className="text-2xl font-bold text-slate-900">{exam.title}</h2>
        {exam.description && <p className="text-sm text-slate-600 mt-2">{exam.description}</p>}

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-6">
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-100">
            <p className="text-xs text-slate-400">Длительность</p>
            <p className="text-sm font-bold font-mono text-slate-900 mt-0.5">
              {exam.duration_minutes} мин
            </p>
          </div>
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-100">
            <p className="text-xs text-slate-400">Вопросов</p>
            <p className="text-sm font-bold font-mono text-slate-900 mt-0.5">
              {exam.questions_count}
            </p>
          </div>
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-100">
            <p className="text-xs text-slate-400">Проходной балл</p>
            <p className="text-sm font-bold font-mono text-slate-900 mt-0.5">
              {exam.passing_score}%
            </p>
          </div>
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-100">
            <p className="text-xs text-slate-400">Попытки</p>
            <p className="text-sm font-bold font-mono text-slate-900 mt-0.5">
              {exam.attempts_used} / {exam.max_attempts}
            </p>
          </div>
        </div>
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card className="p-6 space-y-4">
          <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wider">
            Правила проведения экзамена
          </h3>
          <div className="space-y-3">
            {rules.map((r, i) => {
              const Icon = r.icon
              return (
                <div
                  key={i}
                  className="flex items-start gap-3 p-3.5 rounded-xl bg-slate-50 border border-slate-100"
                >
                  <Icon className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
                  <span className="text-xs sm:text-sm text-slate-700 font-medium">{r.text}</span>
                </div>
              )
            })}
          </div>
        </Card>

        <Card className="p-6 flex flex-col justify-between gap-4">
          {exam.proctoring_enabled ? (
            <>
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wider">
                    Pre-flight проверка оборудования
                  </h3>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setRefreshTick((t) => t + 1)}
                      className="p-1.5 rounded-lg border border-slate-200 text-slate-500 hover:text-slate-900 hover:bg-slate-50 cursor-pointer"
                      title="Обновить список устройств"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                    </button>
                    {mediaReady ? (
                      <Badge className="bg-emerald-50 text-emerald-700 border-emerald-200">
                        <CheckCircle2 className="w-3 h-3" />
                        Готово
                      </Badge>
                    ) : (
                      <Badge className="bg-amber-50 text-amber-700 border-amber-200">
                        Ошибка камеры
                      </Badge>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                      Камера
                    </label>
                    <select
                      value={activeVideoId || requestedVideoId}
                      onChange={(e) => handleVideoDeviceChange(e.target.value)}
                      className="w-full h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-800 truncate"
                    >
                      {videoDevices.length === 0 && <option value="">Камера по умолчанию</option>}
                      {videoDevices.map((d, idx) => (
                        <option key={d.deviceId || idx} value={d.deviceId}>
                          {d.label || `Камера ${idx + 1}`}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                      Микрофон
                    </label>
                    <select
                      value={activeAudioId || requestedAudioId}
                      onChange={(e) => handleAudioDeviceChange(e.target.value)}
                      className="w-full h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-800 truncate"
                    >
                      {audioDevices.length === 0 && <option value="">Микрофон по умолчанию</option>}
                      {audioDevices.map((d, idx) => (
                        <option key={d.deviceId || idx} value={d.deviceId}>
                          {d.label || `Микрофон ${idx + 1}`}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {isVirtualCamActive && (
                  <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800 flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>
                      Сейчас выбрана виртуальная камера (<strong>{activeVideoLabel}</strong>). Выберите
                      физическую веб-камеру в списке выше или запустите трансляцию в OBS.
                    </span>
                  </div>
                )}

                <div className="relative rounded-xl overflow-hidden bg-slate-950 aspect-video border border-slate-200">
                  <video
                    ref={videoRef}
                    autoPlay
                    playsInline
                    muted
                    className="w-full h-full object-cover transform -scale-x-100"
                  />
                  <div className="absolute bottom-2.5 left-2.5 bg-slate-900/75 text-white text-[11px] px-2.5 py-1 rounded-lg flex items-center gap-1.5">
                    <Camera className="w-3.5 h-3.5 text-blue-400" />
                    {activeVideoLabel || 'Ожидание видеопотока...'}
                  </div>
                </div>
                <canvas ref={canvasRef} className="hidden" />

                <div>
                  <div className="flex items-center justify-between text-xs text-slate-600 mb-1.5">
                    <span className="flex items-center gap-1.5 font-medium">
                      <Mic className="w-3.5 h-3.5 text-blue-600" />
                      Уровень микрофона
                    </span>
                    <span className="font-mono text-slate-400">{micLevel}%</span>
                  </div>
                  <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-blue-600 transition-all duration-100 rounded-full"
                      style={{ width: `${micLevel}%` }}
                    />
                  </div>
                </div>

                {micWarning && (
                  <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800 flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{micWarning}</span>
                  </div>
                )}

                {mediaError && (
                  <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{mediaError}</span>
                  </div>
                )}

                {calibratingMsg && (
                  <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800 flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{calibratingMsg}</span>
                  </div>
                )}

                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2 text-xs">
                    <ScanFace className="w-4 h-4 text-blue-600 shrink-0" />
                    <span className="font-medium text-slate-700">
                      Face ID (ArcFace):{' '}
                      <strong>{user?.has_face_reference ? 'эталон загружен' : 'не зарегистрирован'}</strong>
                    </span>
                  </div>
                  {mediaReady && (
                    <button
                      type="button"
                      disabled={enrollingFace}
                      onClick={() => void handleEnrollFaceHere()}
                      className="text-xs font-semibold text-blue-600 hover:underline cursor-pointer disabled:opacity-50"
                    >
                      {enrollingFace
                        ? 'Сохранение...'
                        : user?.has_face_reference
                        ? 'Обновить фото'
                        : 'Сделать фото сейчас'}
                    </button>
                  )}
                </div>
              </div>

              <Button
                size="lg"
                onClick={handleStartExam}
                disabled={!mediaReady}
                loading={starting}
                className="w-full"
              >
                Откалибровать позу и начать экзамен
              </Button>
            </>
          ) : (
            <div className="flex flex-col items-center justify-center text-center h-full py-8 gap-4">
              <CheckCircle2 className="w-12 h-12 text-emerald-500" />
              <div>
                <h3 className="text-base font-bold text-slate-900">Готово к запуску</h3>
                <p className="text-xs text-slate-500 mt-1">
                  Для этого тестирования видео-прокторинг отключён.
                </p>
              </div>
              <Button size="lg" onClick={handleStartExam} loading={starting} className="w-full">
                Начать тестирование
              </Button>
            </div>
          )}
        </Card>
      </div>
    </div>
  )
}
