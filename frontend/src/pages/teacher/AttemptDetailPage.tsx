import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useParams } from 'react-router-dom'
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Eye,
  Mic,
  MonitorX,
  Phone,
  RotateCcw,
  ShieldAlert,
  UserX,
  XCircle,
} from 'lucide-react'
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { toast } from 'sonner'
import { apiRequest } from '@/lib/api'
import {
  formatDateTime,
  formatTime,
  getReviewStatusMeta,
  getScoreBadgeClass,
  getTrustBadgeClass,
  translateViolation,
} from '@/lib/utils'
import type { ProctoringAttemptDetail, ReviewStatusType } from '@/types/api'
import { Badge, Card, CardHeader, Skeleton } from '@/components/ui/Primitives'
import { Button } from '@/components/ui/Button'
import { Modal } from '@/components/ui/Modal'
import { Label, Textarea } from '@/components/ui/Input'

function ViolationIcon({ type }: { type: string }) {
  if (type === 'PHONE_DETECTED') return <Phone className="w-4 h-4 text-rose-600" />
  if (type === 'HEAD_TURNED') return <Eye className="w-4 h-4 text-amber-600" />
  if (type === 'TAB_SWITCH' || type === 'FULLSCREEN_EXIT')
    return <MonitorX className="w-4 h-4 text-rose-600" />
  if (type === 'SPEECH_DETECTED') return <Mic className="w-4 h-4 text-amber-600" />
  if (type === 'NO_PERSON' || type === 'CAMERA_LOST')
    return <UserX className="w-4 h-4 text-rose-600" />
  return <AlertTriangle className="w-4 h-4 text-rose-600" />
}

const OPTION_LETTERS = ['A', 'B', 'C', 'D', 'E', 'F']

export default function AttemptDetailPage() {
  const { attemptId } = useParams<{ attemptId: string }>()
  const queryClient = useQueryClient()

  const { data, isLoading } = useQuery({
    queryKey: ['proctoring-attempt-detail', attemptId],
    queryFn: () => apiRequest<ProctoringAttemptDetail>(`/proctoring/attempts/${attemptId}`),
    enabled: Boolean(attemptId),
  })

  const [draftComment, setDraftComment] = useState<string | null>(null)
  const [previewImg, setPreviewImg] = useState<string | null>(null)

  const reviewMutation = useMutation({
    mutationFn: (payload: {
      review_status: ReviewStatusType
      review_comment: string
      allow_retake: boolean
    }) =>
      apiRequest(`/proctoring/attempts/${attemptId}/review`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }),
    onSuccess: () => {
      toast.success('Вердикт сохранён')
      void queryClient.invalidateQueries({ queryKey: ['proctoring-attempt-detail', attemptId] })
      void queryClient.invalidateQueries({ queryKey: ['proctoring-attempts'] })
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : 'Ошибка при сохранении вердикта')
    },
  })

  if (isLoading) return <Skeleton className="h-96" />
  if (!data) return null

  const { attempt, violations, question_breakdown } = data
  const comment = draftComment ?? attempt.review_comment ?? ''
  const rev = getReviewStatusMeta(attempt.review_status)
  const behavior = attempt.behavioral_metrics || {}
  const timingChartData = question_breakdown.map((q, idx) => ({
    name: `В${idx + 1}`,
    sec: attempt.question_timings?.[String(q.question_id)]?.time_spent_sec ?? 0,
  }))

  return (
    <div className="space-y-6 pb-10">
      <Link
        to="/teacher/proctoring"
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-slate-900"
      >
        <ArrowLeft className="w-3.5 h-3.5" />
        Назад к центру прокторинга
      </Link>

      {/* Summary Header */}
      <Card className="p-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2 mb-2">
              <span className="px-2.5 py-1 rounded-lg bg-blue-50 text-blue-700 border border-blue-100 font-mono text-xs font-bold">
                {attempt.course_code}
              </span>
              <Badge className={rev.className}>{rev.label}</Badge>
              {attempt.group_name && <Badge className="font-mono">{attempt.group_name}</Badge>}
            </div>
            <h2 className="text-2xl font-bold text-slate-900">{attempt.student_name}</h2>
            <p className="text-sm text-slate-500 mt-1">
              {attempt.exam_title} · Сдан: {formatDateTime(attempt.submitted_at)}
            </p>
          </div>

          <div className="grid grid-cols-3 gap-3 shrink-0">
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-center">
              <p className="text-[11px] text-slate-500">Балл</p>
              <p className="text-xl font-extrabold font-mono text-slate-900 mt-0.5">
                {attempt.score ?? 0}% ({attempt.letter_grade})
              </p>
            </div>
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-center">
              <p className="text-[11px] text-slate-500">Trust Score</p>
              <Badge className={`${getTrustBadgeClass(attempt.trust_score)} mt-1 font-mono text-sm`}>
                {attempt.trust_score}%
              </Badge>
            </div>
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-center">
              <p className="text-[11px] text-slate-500">Нарушения</p>
              <p className="text-xl font-extrabold font-mono text-rose-600 mt-0.5">
                {violations.length}
              </p>
            </div>
          </div>
        </div>
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Timeline + Verdict */}
        <div className="lg:col-span-5 space-y-6">
          {/* Teacher Verdict */}
          <Card>
            <CardHeader
              title="Вердикт преподавателя"
              subtitle="Подтвердите результат, отправьте на проверку или выдайте пересдачу"
            />
            <div className="p-5 space-y-4">
              <div>
                <Label>Комментарий к попытке</Label>
                <Textarea
                  rows={3}
                  value={comment}
                  onChange={(e) => setDraftComment(e.target.value)}
                  placeholder="Например: зафиксировано использование телефона на 12-й минуте..."
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <Button
                  variant="primary"
                  loading={reviewMutation.isPending}
                  onClick={() =>
                    reviewMutation.mutate({
                      review_status: 'approved',
                      review_comment: comment,
                      allow_retake: false,
                    })
                  }
                >
                  <CheckCircle2 className="w-4 h-4" />
                  Подтвердить
                </Button>
                <Button
                  variant="outline"
                  loading={reviewMutation.isPending}
                  onClick={() =>
                    reviewMutation.mutate({
                      review_status: 'flagged',
                      review_comment: comment,
                      allow_retake: false,
                    })
                  }
                >
                  <ShieldAlert className="w-4 h-4 text-amber-600" />
                  На проверку
                </Button>
                <Button
                  variant="danger"
                  loading={reviewMutation.isPending}
                  onClick={() =>
                    reviewMutation.mutate({
                      review_status: 'rejected',
                      review_comment: comment,
                      allow_retake: false,
                    })
                  }
                >
                  <XCircle className="w-4 h-4" />
                  Аннулировать
                </Button>
                <Button
                  variant="secondary"
                  loading={reviewMutation.isPending}
                  onClick={() =>
                    reviewMutation.mutate({
                      review_status: 'rejected',
                      review_comment: comment || 'Выдана пересдача',
                      allow_retake: true,
                    })
                  }
                >
                  <RotateCcw className="w-4 h-4" />
                  Выдать пересдачу
                </Button>
              </div>
            </div>
          </Card>

          {/* Behavioral Profile (IsolationForest) */}
          <Card>
            <CardHeader
              title="Поведенческий профиль (IsolationForest)"
              subtitle="ML-оценка аномальности темпа ответов и кластеров нарушений"
              action={
                <Badge
                  className={
                    behavior.is_anomalous
                      ? 'bg-rose-50 text-rose-700 border-rose-200 font-mono'
                      : 'bg-emerald-50 text-emerald-700 border-emerald-200 font-mono'
                  }
                >
                  <Activity className="w-3 h-3" />
                  Риск: {behavior.anomaly_score ?? 0}%
                </Badge>
              }
            />
            <div className="p-5 space-y-4">
              <div className="grid grid-cols-3 gap-2.5 text-center">
                <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-100">
                  <p className="text-[10px] text-slate-500">Ср. время/вопр.</p>
                  <p className="font-mono text-sm font-bold text-slate-900">
                    {behavior.avg_time_per_question_sec ?? 0}с
                  </p>
                </div>
                <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-100">
                  <p className="text-[10px] text-slate-500">Угадывания &lt;4с</p>
                  <p className="font-mono text-sm font-bold text-amber-600">
                    {behavior.rapid_guess_count ?? 0}
                  </p>
                </div>
                <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-100">
                  <p className="text-[10px] text-slate-500">Пик за 60с</p>
                  <p className="font-mono text-sm font-bold text-rose-600">
                    {behavior.max_burst_60s ?? 0}
                  </p>
                </div>
              </div>

              {behavior.risk_factors && behavior.risk_factors.length > 0 && (
                <div className="space-y-1.5">
                  {behavior.risk_factors.map((rf, idx) => (
                    <p
                      key={idx}
                      className="text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5"
                    >
                      • {rf}
                    </p>
                  ))}
                </div>
              )}

              {timingChartData.some((d) => d.sec > 0) && (
                <div className="h-36">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={timingChartData}>
                      <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#64748b' }} />
                      <YAxis tick={{ fontSize: 11, fill: '#64748b' }} />
                      <Tooltip />
                      <Bar dataKey="sec" name="Время (сек)" fill="#2563eb" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>
          </Card>

          {/* Violation Timeline */}
          <Card>
            <CardHeader
              title={`Хронология нарушений (${violations.length})`}
              subtitle="Скриншоты кадров и расшифровка речи Whisper"
            />
            <div className="p-5">
              {violations.length === 0 ? (
                <div className="text-center py-8 text-sm text-slate-400">
                  Нарушений за время попытки не зафиксировано
                </div>
              ) : (
                <div className="space-y-4">
                  {violations.map((v) => (
                    <div
                      key={v.id}
                      className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/70 space-y-2.5"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-start gap-2.5">
                          <div className="w-8 h-8 rounded-lg bg-white border border-slate-200 flex items-center justify-center shrink-0">
                            <ViolationIcon type={v.violation_type} />
                          </div>
                          <div>
                            <p className="text-sm font-semibold text-slate-900">
                              {translateViolation(v.violation_type)}
                            </p>
                            <p className="text-xs font-mono text-slate-400">
                              {formatTime(v.timestamp)}
                            </p>
                          </div>
                        </div>
                        <Badge
                          className={
                            v.severity === 'high'
                              ? 'bg-rose-50 text-rose-700 border-rose-200'
                              : v.severity === 'medium'
                              ? 'bg-amber-50 text-amber-700 border-amber-200'
                              : 'bg-slate-100 text-slate-600'
                          }
                        >
                          {v.severity}
                        </Badge>
                      </div>

                      {v.details && (
                        <p className="text-xs text-slate-700 bg-white border border-slate-200 rounded-lg px-3 py-2">
                          {v.details}
                        </p>
                      )}

                      {v.screenshot_url && (
                        <button
                          type="button"
                          onClick={() => setPreviewImg(v.screenshot_url || null)}
                          className="block w-full overflow-hidden rounded-lg border border-slate-200 hover:border-blue-400 transition-colors cursor-pointer"
                        >
                          <img
                            src={v.screenshot_url}
                            alt="Кадр нарушения"
                            className="w-full h-36 object-cover"
                          />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </Card>
        </div>

        {/* Question Breakdown */}
        <div className="lg:col-span-7">
          <Card>
            <CardHeader
              title="Разбор ответов студента"
              subtitle={`Верно: ${attempt.correct_count} из ${attempt.total_questions}`}
            />
            <div className="p-5 space-y-4">
              {question_breakdown.map((q, idx) => (
                <div
                  key={q.question_id}
                  className="p-4 rounded-xl border border-slate-200 bg-white space-y-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-mono font-bold text-slate-500">
                      Вопрос #{idx + 1} · {q.points} б.
                    </span>
                    <Badge className={getScoreBadgeClass(q.is_correct ? 100 : 0)}>
                      {q.is_correct ? 'Верно' : 'Ошибка'}
                    </Badge>
                  </div>
                  <p className="text-sm font-semibold text-slate-900">{q.text}</p>
                  <div className="space-y-1.5">
                    {q.options.map((opt, j) => {
                      const isCorrect = j === q.correct_option_index
                      const isStudent = j === q.student_option_index
                      let style = 'bg-slate-50 border-slate-200 text-slate-700'
                      if (isCorrect) {
                        style = 'bg-emerald-50 border-emerald-300 text-emerald-900 font-semibold'
                      } else if (isStudent) {
                        style = 'bg-rose-50 border-rose-300 text-rose-900 font-semibold'
                      }
                      return (
                        <div
                          key={j}
                          className={`px-3 py-2 rounded-lg border text-xs flex items-center justify-between ${style}`}
                        >
                          <span>
                            <span className="font-mono mr-2">{OPTION_LETTERS[j]}:</span>
                            {opt}
                          </span>
                          <span className="text-[11px]">
                            {isCorrect && '✓ Верный ответ'}
                            {!isCorrect && isStudent && '✗ Ответ студента'}
                          </span>
                        </div>
                      )
                    })}
                  </div>
                </div>
              ))}
            </div>
          </Card>
        </div>
      </div>

      {/* Screenshot Lightbox */}
      <Modal
        open={Boolean(previewImg)}
        onOpenChange={(open) => !open && setPreviewImg(null)}
        title="Скриншот кадра нарушения"
        maxWidth="max-w-2xl"
      >
        {previewImg && (
          <img
            src={previewImg}
            alt="Увеличенный кадр нарушения"
            className="w-full rounded-xl border border-slate-200"
          />
        )}
      </Modal>
    </div>
  )
}
