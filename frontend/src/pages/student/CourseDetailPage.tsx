import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useParams } from 'react-router-dom'
import * as Tabs from '@radix-ui/react-tabs'
import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  FileText,
  Lock,
  PlayCircle,
  ShieldCheck,
  Video,
} from 'lucide-react'
import { apiRequest } from '@/lib/api'
import {
  formatDateTime,
  getEmbedVideoInfo,
  getExamTypeLabel,
  getScoreBadgeClass,
  getTrustBadgeClass,
} from '@/lib/utils'
import type { CourseDetailResponse, Lecture } from '@/types/api'
import { Badge, Card, EmptyState, Skeleton } from '@/components/ui/Primitives'
import { Button } from '@/components/ui/Button'
import RestrictedVideoPlayer from '@/components/media/RestrictedVideoPlayer'

export default function CourseDetailPage() {
  const { courseId } = useParams<{ courseId: string }>()
  const queryClient = useQueryClient()
  const [selectedLecture, setSelectedLecture] = useState<Lecture | null>(null)

  const { data, isLoading } = useQuery({
    queryKey: ['course-detail', courseId],
    queryFn: () => apiRequest<CourseDetailResponse>(`/courses/${courseId}`),
    enabled: Boolean(courseId),
  })

  const progressMutation = useMutation({
    mutationFn: ({
      lectureId,
      watchedSeconds,
      completed,
    }: {
      lectureId: number
      watchedSeconds: number
      completed: boolean
    }) =>
      apiRequest(`/lectures/${lectureId}/progress`, {
        method: 'PUT',
        body: JSON.stringify({ watched_seconds: watchedSeconds, completed }),
      }),
    onSuccess: (_res, vars) => {
      if (vars.completed) {
        void queryClient.invalidateQueries({ queryKey: ['course-detail', courseId] })
        void queryClient.invalidateQueries({ queryKey: ['courses'] })
      }
    },
  })

  if (isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-32" />
        <Skeleton className="h-96" />
      </div>
    )
  }

  if (!data) return null

  const { course, lectures, exams } = data
  const activeLecture = selectedLecture || lectures[0] || null

  return (
    <div className="space-y-6">
      <Link
        to="/student/courses"
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-slate-900"
      >
        <ArrowLeft className="w-3.5 h-3.5" />
        Назад к дисциплинам
      </Link>

      {/* Course Header */}
      <Card className="p-6">
        <div className="flex flex-wrap items-center gap-2 mb-2">
          <span className="px-2.5 py-1 rounded-lg bg-blue-50 text-blue-700 border border-blue-100 font-mono text-xs font-bold">
            {course.code}
          </span>
          <Badge>{course.credits} ECTS</Badge>
          <Badge>{course.semester}</Badge>
        </div>
        <h2 className="text-2xl font-bold text-slate-900">{course.title}</h2>
        {course.description && (
          <p className="text-sm text-slate-600 mt-2 max-w-3xl">{course.description}</p>
        )}
        <p className="text-xs text-slate-500 mt-3">
          Преподаватель:{' '}
          <span className="font-semibold text-slate-800">
            {course.teacher_name || 'Не назначен'}
          </span>
        </p>
      </Card>

      {/* Tabs */}
      <Tabs.Root defaultValue="lectures" className="space-y-5">
        <Tabs.List className="inline-flex p-1 rounded-xl bg-white border border-slate-200 gap-1">
          <Tabs.Trigger
            value="lectures"
            className="px-4 py-2 rounded-lg text-xs font-semibold text-slate-600 data-[state=active]:bg-blue-600 data-[state=active]:text-white transition-colors cursor-pointer"
          >
            Лекции и УМКД ({lectures.length})
          </Tabs.Trigger>
          <Tabs.Trigger
            value="exams"
            className="px-4 py-2 rounded-lg text-xs font-semibold text-slate-600 data-[state=active]:bg-blue-600 data-[state=active]:text-white transition-colors cursor-pointer"
          >
            Экзамены и РК ({exams.length})
          </Tabs.Trigger>
        </Tabs.List>

        <Tabs.Content value="lectures">
          {lectures.length === 0 ? (
            <EmptyState
              icon={<Video className="w-6 h-6" />}
              title="Материалы ещё не добавлены"
              description="Преподаватель скоро загрузит видеолекции и учебные файлы по дисциплине."
            />
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              <div className="space-y-2.5">
                {lectures.map((lec, idx) => {
                  const isActive = activeLecture?.id === lec.id
                  return (
                    <button
                      key={lec.id}
                      type="button"
                      onClick={() => setSelectedLecture(lec)}
                      className={`w-full text-left p-4 rounded-xl border transition-all cursor-pointer ${
                        isActive
                          ? 'bg-blue-50/70 border-blue-300 shadow-xs'
                          : 'bg-white border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-[11px] font-mono text-slate-400">
                          Тема {idx + 1}
                        </span>
                        {lec.completed && (
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                        )}
                      </div>
                      <p className="text-sm font-semibold text-slate-900 mt-1">{lec.title}</p>
                      {lec.description && (
                        <p className="text-xs text-slate-500 mt-1 line-clamp-2">{lec.description}</p>
                      )}
                    </button>
                  )
                })}
              </div>

              <div className="lg:col-span-2">
                {activeLecture && (
                  <Card className="p-5 space-y-4">
                    <div>
                      <div className="flex items-center justify-between gap-3">
                        <h3 className="text-lg font-bold text-slate-900">{activeLecture.title}</h3>
                        {activeLecture.completed && (
                          <Badge className="bg-emerald-50 text-emerald-700 border-emerald-200">
                            Изучено
                          </Badge>
                        )}
                      </div>
                      {activeLecture.description && (
                        <p className="text-sm text-slate-600 mt-1">{activeLecture.description}</p>
                      )}
                    </div>

                    <RestrictedVideoPlayer
                      key={activeLecture.id}
                      src={activeLecture.media_url}
                      mediaType={activeLecture.media_type}
                      title={activeLecture.title}
                      initialWatchedSeconds={activeLecture.watched_seconds}
                      completed={activeLecture.completed}
                      onProgress={(watchedSeconds, completed) => {
                        progressMutation.mutate({
                          lectureId: activeLecture.id,
                          watchedSeconds,
                          completed,
                        })
                      }}
                    />
                    <p className="text-xs text-slate-400">
                      {activeLecture.media_type === 'video' &&
                      getEmbedVideoInfo(activeLecture.media_url)
                        ? 'Встроенное видео (YouTube / Vimeo). После просмотра нажмите «Отметить как изученное».'
                        : activeLecture.media_type === 'video'
                          ? 'Перемотка видео вперёд заблокирована. Прогресс изучения сохраняется автоматически.'
                          : 'Прогресс изучения материала сохраняется автоматически при открытии.'}
                    </p>
                  </Card>
                )}
              </div>
            </div>
          )}
        </Tabs.Content>

        <Tabs.Content value="exams">
          {exams.length === 0 ? (
            <EmptyState
              icon={<FileText className="w-6 h-6" />}
              title="Нет опубликованных экзаменов"
              description="Экзамены и рубежные контроли появятся здесь после публикации преподавателем."
            />
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              {exams.map((ex) => {
                const locked = ex.attempts_used >= ex.max_attempts && !ex.in_progress_attempt_id
                return (
                  <Card key={ex.id} className="p-6 flex flex-col justify-between gap-4">
                    <div className="space-y-2.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge>{getExamTypeLabel(ex.exam_type)}</Badge>
                        {ex.proctoring_enabled && (
                          <Badge className="bg-indigo-50 text-indigo-700 border-indigo-200">
                            <ShieldCheck className="w-3 h-3" />
                            AI-Прокторинг
                          </Badge>
                        )}
                      </div>
                      <h3 className="text-lg font-bold text-slate-900">{ex.title}</h3>
                      {ex.description && <p className="text-xs text-slate-500">{ex.description}</p>}

                      <div className="grid grid-cols-3 gap-2 pt-2 text-xs">
                        <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-100">
                          <p className="text-slate-400">Время</p>
                          <p className="font-mono font-semibold text-slate-800 mt-0.5 flex items-center gap-1">
                            <Clock className="w-3 h-3" />
                            {ex.duration_minutes} мин
                          </p>
                        </div>
                        <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-100">
                          <p className="text-slate-400">Вопросы</p>
                          <p className="font-mono font-semibold text-slate-800 mt-0.5">
                            {ex.questions_count}
                          </p>
                        </div>
                        <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-100">
                          <p className="text-slate-400">Попытки</p>
                          <p className="font-mono font-semibold text-slate-800 mt-0.5">
                            {ex.attempts_used}/{ex.max_attempts}
                          </p>
                        </div>
                      </div>

                      {ex.latest_attempt && ex.latest_attempt.status !== 'in_progress' && (
                        <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between text-xs">
                          <div>
                            <p className="text-slate-500">Последняя попытка</p>
                            <p className="text-slate-400 mt-0.5">
                              {formatDateTime(ex.latest_attempt.submitted_at)}
                            </p>
                          </div>
                          <div className="flex items-center gap-2">
                            <Badge className={getScoreBadgeClass(ex.latest_attempt.score)}>
                              {ex.latest_attempt.score ?? 0}% ({ex.latest_attempt.letter_grade})
                            </Badge>
                            <Badge className={getTrustBadgeClass(ex.latest_attempt.trust_score)}>
                              Trust {ex.latest_attempt.trust_score}%
                            </Badge>
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="pt-3 border-t border-slate-100 flex justify-end">
                      {ex.in_progress_attempt_id ? (
                        <Link to={`/student/exams/${ex.id}/take/${ex.in_progress_attempt_id}`}>
                          <Button variant="secondary">
                            <PlayCircle className="w-4 h-4" />
                            Продолжить экзамен
                          </Button>
                        </Link>
                      ) : locked ? (
                        <Button variant="outline" disabled>
                          <Lock className="w-4 h-4" />
                          Попытки исчерпаны
                        </Button>
                      ) : (
                        <Link to={`/student/exams/${ex.id}/preflight`}>
                          <Button>Пройти экзамен →</Button>
                        </Link>
                      )}
                    </div>
                  </Card>
                )
              })}
            </div>
          )}
        </Tabs.Content>
      </Tabs.Root>
    </div>
  )
}
