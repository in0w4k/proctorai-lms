import { useEffect, useRef, useState } from 'react'
import { AlertCircle, CheckCircle2, ExternalLink, FileText } from 'lucide-react'
import { getEmbedVideoInfo } from '@/lib/utils'

const IMAGE_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.gif', '.webp', '.svg', '.bmp']
const PDF_EXTENSIONS = ['.pdf']

function detectKind(url: string, mediaType?: string): 'image' | 'pdf' | 'video' {
  if (mediaType === 'image' || mediaType === 'pdf' || mediaType === 'video') {
    return mediaType
  }
  const clean = url.split('?')[0].toLowerCase()
  if (IMAGE_EXTENSIONS.some((ext) => clean.endsWith(ext))) return 'image'
  if (PDF_EXTENSIONS.some((ext) => clean.endsWith(ext))) return 'pdf'
  return 'video'
}

interface RestrictedVideoPlayerProps {
  src: string
  title?: string
  mediaType?: 'video' | 'pdf' | 'image'
  initialWatchedSeconds?: number
  completed?: boolean
  onProgress?: (watchedSeconds: number, completed: boolean) => void
}

export default function RestrictedVideoPlayer({
  src,
  title,
  mediaType,
  initialWatchedSeconds = 0,
  completed,
  onProgress,
}: RestrictedVideoPlayerProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const maxTimeWatched = useRef<number>(initialWatchedSeconds)
  const lastReportedAt = useRef<number>(0)
  const [videoErrorSrc, setVideoErrorSrc] = useState<string | null>(null)
  const [markedDoneSrc, setMarkedDoneSrc] = useState<string | null>(null)

  useEffect(() => {
    maxTimeWatched.current = initialWatchedSeconds
    lastReportedAt.current = 0
  }, [src, initialWatchedSeconds])

  if (!src) return null

  const kind = detectKind(src, mediaType)
  const embedInfo = kind === 'video' ? getEmbedVideoInfo(src) : null
  const hasVideoError = videoErrorSrc === src
  const isMarkedDone = Boolean(completed) || markedDoneSrc === src

  if (kind === 'image') {
    return (
      <div className="rounded-xl overflow-hidden border border-slate-200 bg-slate-100 shadow-xs">
        {title && (
          <div className="bg-slate-900 text-slate-100 text-xs px-4 py-2.5 font-medium">{title}</div>
        )}
        <img src={src} alt={title || 'Медиаматериал'} className="w-full max-h-[480px] object-contain mx-auto" />
      </div>
    )
  }

  if (kind === 'pdf') {
    return (
      <div className="rounded-xl overflow-hidden border border-slate-200 bg-white shadow-xs">
        <div className="bg-slate-900 text-slate-100 text-xs px-4 py-2.5 font-medium flex items-center justify-between">
          <span className="flex items-center gap-2">
            <FileText className="w-4 h-4 text-blue-400" />
            {title || 'Документ PDF'}
          </span>
          <a
            href={src}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 text-blue-300 hover:text-white"
            onClick={() => onProgress?.(1, true)}
          >
            Открыть в новой вкладке
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>
        <iframe src={src} title={title || 'PDF'} className="w-full h-[540px] border-0" />
      </div>
    )
  }

  if (embedInfo) {
    return (
      <div className="bg-slate-950 rounded-xl overflow-hidden shadow-sm border border-slate-800">
        <div className="bg-slate-900 text-slate-200 text-xs px-4 py-2.5 font-medium border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <span className="truncate">
            {title || (embedInfo.provider === 'youtube' ? 'Видео YouTube' : 'Видео Vimeo')}
          </span>
          <div className="flex items-center gap-3 shrink-0">
            {onProgress &&
              (isMarkedDone ? (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Изучено
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setMarkedDoneSrc(src)
                    onProgress(Math.max(1, initialWatchedSeconds), true)
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-blue-600 hover:bg-blue-500 text-white transition-colors cursor-pointer"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Отметить как изученное
                </button>
              ))}
            <a
              href={embedInfo.watchUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-blue-300 hover:text-white"
            >
              {embedInfo.provider === 'youtube' ? 'Открыть на YouTube' : 'Открыть на Vimeo'}
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>
        </div>
        <iframe
          src={embedInfo.embedUrl}
          title={title || 'Видеолекция'}
          className="w-full aspect-video border-0"
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
          referrerPolicy="strict-origin-when-cross-origin"
          allowFullScreen
        />
      </div>
    )
  }

  const handleLoadedMetadata = () => {
    const video = videoRef.current
    if (video && initialWatchedSeconds > 0 && initialWatchedSeconds < video.duration - 2) {
      video.currentTime = initialWatchedSeconds
    }
  }

  const handleTimeUpdate = () => {
    const video = videoRef.current
    if (!video || video.seeking) return
    maxTimeWatched.current = Math.max(video.currentTime, maxTimeWatched.current)

    if (onProgress) {
      const now = Date.now()
      const duration = video.duration || 0
      const isAlmostDone = duration > 0 && video.currentTime >= duration * 0.9
      if (isAlmostDone || now - lastReportedAt.current >= 10000) {
        lastReportedAt.current = now
        onProgress(Math.floor(maxTimeWatched.current), isAlmostDone)
      }
    }
  }

  const handleSeeking = () => {
    const video = videoRef.current
    if (!video) return
    if (video.currentTime > maxTimeWatched.current + 0.75) {
      video.currentTime = maxTimeWatched.current
    }
  }

  const handleEnded = () => {
    const video = videoRef.current
    const dur = video?.duration ? Math.floor(video.duration) : Math.floor(maxTimeWatched.current)
    maxTimeWatched.current = Math.max(maxTimeWatched.current, dur)
    onProgress?.(Math.floor(maxTimeWatched.current), true)
  }

  return (
    <div className="bg-slate-950 rounded-xl overflow-hidden shadow-sm border border-slate-800">
      {title && (
        <div className="bg-slate-900 text-slate-200 text-xs px-4 py-2.5 font-medium border-b border-slate-800">
          {title}
        </div>
      )}
      {hasVideoError ? (
        <div className="aspect-video flex flex-col items-center justify-center p-6 text-center text-slate-300 gap-3">
          <AlertCircle className="w-8 h-8 text-amber-400" />
          <p className="text-sm max-w-md">
            Не удалось воспроизвести видео напрямую в браузерном плеере (неподдерживаемый формат,
            CORS или ссылка ведёт не на прямой видеофайл).
          </p>
          <a
            href={src}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-300 hover:text-white underline"
          >
            Открыть материал в новой вкладке
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>
      ) : (
        <video
          ref={videoRef}
          src={src}
          controls
          controlsList="nodownload"
          onLoadedMetadata={handleLoadedMetadata}
          onTimeUpdate={handleTimeUpdate}
          onSeeking={handleSeeking}
          onEnded={handleEnded}
          onError={() => setVideoErrorSrc(src)}
          className="w-full aspect-video object-contain"
        />
      )}
    </div>
  )
}
