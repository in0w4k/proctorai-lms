import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'
import type {
  ExamPsychometricsResponse,
  ExamType,
  ProctoringAttemptItem,
  ReviewStatusType,
} from '@/types/api'

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

export function formatDate(iso?: string | null): string {
  if (!iso) return '—'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return '—'
  return date.toLocaleDateString('ru-RU', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  })
}

export function formatDateTime(iso?: string | null): string {
  if (!iso) return '—'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return '—'
  return date.toLocaleString('ru-RU', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

export function formatTime(iso?: string | null): string {
  if (!iso) return '—'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return '—'
  return date.toLocaleTimeString('ru-RU', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
}

export function formatCountdown(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds))
  const mins = Math.floor(safe / 60)
  const secs = safe % 60
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
}

const VIOLATION_LABELS: Record<string, string> = {
  IDENTITY_MISMATCH: 'Несовпадение лица (Face ID)',
  SPEECH_DETECTED: 'Зафиксирована речь',
  PHONE_DETECTED: 'Обнаружен мобильный телефон',
  FORBIDDEN_OBJECT: 'Запрещённый предмет в кадре',
  MULTIPLE_PEOPLE: 'Посторонние люди в кадре',
  NO_PERSON: 'Студент покинул кадр',
  TAB_SWITCH: 'Переключение вкладки браузера',
  WINDOW_BLUR: 'Потеря фокуса окна',
  COPY_PASTE: 'Попытка копирования / контекстного меню',
  DEVTOOLS_OPEN: 'Попытка открытия DevTools',
  FULLSCREEN_EXIT: 'Выход из полноэкранного режима',
  CAMERA_LOST: 'Потерян сигнал камеры/микрофона',
  HEAD_TURNED: 'Отворот головы от экрана',
  GAZE_AWAY: 'Отвод взгляда от экрана',
  LIP_MOVEMENT: 'Шевеление губ (артикуляция)',
}

export function translateViolation(raw: string): string {
  if (!raw) return 'Нарушение правил'
  const key = raw.trim()
  if (VIOLATION_LABELS[key]) return VIOLATION_LABELS[key]
  if (key.startsWith('HEAD_TURNED')) return 'Отворот головы от экрана'
  return key
}

export function getExamTypeLabel(type: ExamType): string {
  if (type === 'midterm') return 'Рубежный контроль'
  if (type === 'final') return 'Итоговый экзамен'
  return 'Тест'
}

export function getRoleLabel(role: string): string {
  if (role === 'admin') return 'Администратор'
  if (role === 'teacher') return 'Преподаватель'
  return 'Студент'
}

export function getScoreBadgeClass(score?: number | null): string {
  if (score === null || score === undefined) {
    return 'bg-slate-100 text-slate-600 border-slate-200'
  }
  if (score >= 85) return 'bg-emerald-50 text-emerald-700 border-emerald-200'
  if (score >= 60) return 'bg-amber-50 text-amber-700 border-amber-200'
  return 'bg-rose-50 text-rose-700 border-rose-200'
}

export function getTrustBadgeClass(trust: number): string {
  if (trust >= 80) return 'bg-emerald-50 text-emerald-700 border-emerald-200'
  if (trust >= 50) return 'bg-amber-50 text-amber-700 border-amber-200'
  return 'bg-rose-50 text-rose-700 border-rose-200'
}

export function getReviewStatusMeta(status: ReviewStatusType): {
  label: string
  className: string
} {
  switch (status) {
    case 'approved':
      return {
        label: 'Подтверждён',
        className: 'bg-emerald-50 text-emerald-700 border-emerald-200',
      }
    case 'flagged':
      return {
        label: 'На проверке',
        className: 'bg-amber-50 text-amber-700 border-amber-200',
      }
    case 'rejected':
      return {
        label: 'Аннулирован',
        className: 'bg-rose-50 text-rose-700 border-rose-200',
      }
    default:
      return {
        label: 'Ожидает проверки',
        className: 'bg-slate-100 text-slate-700 border-slate-200',
      }
  }
}

export function exportAttemptsToCsv(attempts: ProctoringAttemptItem[]): void {
  const headers = [
    'ID',
    'Студент',
    'Логин',
    'Группа',
    'Код дисциплины',
    'Дисциплина',
    'Экзамен',
    'Статус попытки',
    'Балл (%)',
    'Оценка',
    'Trust Score (%)',
    'Нарушений',
    'Вердикт',
    'Дата сдачи',
  ]
  const escape = (val: unknown) => {
    const s = String(val ?? '')
    return `"${s.replace(/"/g, '""')}"`
  }
  const rows = attempts.map((a) => [
    a.id,
    a.student_name,
    a.student_username,
    a.group_name ?? '',
    a.course_code,
    a.course_title,
    a.exam_title,
    a.status,
    a.score ?? '',
    a.letter_grade,
    a.trust_score,
    a.violation_count,
    getReviewStatusMeta(a.review_status).label,
    formatDateTime(a.submitted_at),
  ])

  const csvContent =
    '\uFEFF' + [headers, ...rows].map((row) => row.map(escape).join(';')).join('\n')
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `proctor_report_${new Date().toISOString().slice(0, 10)}.csv`
  link.click()
  URL.revokeObjectURL(url)
}

export function exportPsychometricsToCsv(report: ExamPsychometricsResponse): void {
  const headers = [
    '№',
    'Вопрос',
    'Индекс трудности (p)',
    'Дискриминативность (D)',
    'Корреляция r_pb',
    'Rasch b',
    'Ср. время (сек)',
    'Смены ответа',
    'Нарушений (%)',
    'Вердикт',
    'Рекомендации',
  ]
  const escape = (val: unknown) => `"${String(val ?? '').replace(/"/g, '""')}"`
  const rows = report.items.map((item) => [
    item.order_index,
    item.text,
    item.difficulty_p,
    item.discrimination_d,
    item.point_biserial_r,
    item.rasch_b,
    item.avg_time_sec,
    item.avg_answer_changes,
    item.violation_rate,
    item.quality_verdict,
    item.recommendations.join(' | '),
  ])
  const csvContent =
    '\uFEFF' + [headers, ...rows].map((row) => row.map(escape).join(';')).join('\n')
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `psychometrics_exam_${report.exam.id}_${new Date().toISOString().slice(0, 10)}.csv`
  link.click()
  URL.revokeObjectURL(url)
}

export interface EmbedVideoInfo {
  provider: 'youtube' | 'vimeo'
  embedUrl: string
  watchUrl: string
}

function parseYouTubeStartSeconds(raw: string | null): number | null {
  if (!raw) return null
  const val = raw.trim().toLowerCase()
  if (/^\d+$/.test(val)) {
    const sec = Number(val)
    return sec > 0 ? sec : null
  }
  const match = val.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/)
  if (!match) return null
  const hours = Number(match[1] || 0)
  const mins = Number(match[2] || 0)
  const secs = Number(match[3] || 0)
  const total = hours * 3600 + mins * 60 + secs
  return total > 0 ? total : null
}

export function getEmbedVideoInfo(rawUrl: string): EmbedVideoInfo | null {
  const trimmed = rawUrl.trim()
  if (!trimmed) return null

  let url: URL
  try {
    url = new URL(trimmed)
  } catch {
    return null
  }

  const host = url.hostname.toLowerCase().replace(/^www\./, '')
  const parts = url.pathname.split('/').filter(Boolean)

  // YouTube (youtu.be, youtube.com, m.youtube.com, youtube-nocookie.com)
  let ytId: string | null = null
  if (host === 'youtu.be') {
    ytId = parts[0] || null
  } else if (
    host === 'youtube.com' ||
    host === 'm.youtube.com' ||
    host === 'youtube-nocookie.com'
  ) {
    if (url.pathname === '/watch') {
      ytId = url.searchParams.get('v')
    } else if (
      parts.length >= 2 &&
      ['embed', 'shorts', 'live', 'v'].includes(parts[0])
    ) {
      ytId = parts[1]
    }
  }

  if (ytId && /^[A-Za-z0-9_-]{6,20}$/.test(ytId)) {
    const startSec =
      parseYouTubeStartSeconds(url.searchParams.get('start')) ??
      parseYouTubeStartSeconds(url.searchParams.get('t'))
    const params = new URLSearchParams({ rel: '0', modestbranding: '1' })
    if (startSec !== null) {
      params.set('start', String(startSec))
    }
    return {
      provider: 'youtube',
      embedUrl: `https://www.youtube.com/embed/${ytId}?${params.toString()}`,
      watchUrl: trimmed,
    }
  }

  // Vimeo (vimeo.com, player.vimeo.com)
  if (host === 'vimeo.com' || host === 'player.vimeo.com') {
    const vimeoId = parts.find((seg) => /^\d+$/.test(seg))
    if (vimeoId) {
      return {
        provider: 'vimeo',
        embedUrl: `https://player.vimeo.com/video/${vimeoId}`,
        watchUrl: trimmed,
      }
    }
  }

  return null
}
