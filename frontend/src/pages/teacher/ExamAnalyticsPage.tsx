import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useParams } from 'react-router-dom'
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  Award,
  BarChart3,
  CheckCircle2,
  Clock,
  Download,
  ShieldAlert,
} from 'lucide-react'
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { apiRequest } from '@/lib/api'
import { exportPsychometricsToCsv, getExamTypeLabel } from '@/lib/utils'
import type { ExamPsychometricsResponse, QuestionPsychometricItem } from '@/types/api'
import { Badge, Card, CardHeader, EmptyState, Skeleton } from '@/components/ui/Primitives'
import { Button } from '@/components/ui/Button'

const VERDICT_META: Record<
  QuestionPsychometricItem['quality_verdict'],
  { label: string; className: string }
> = {
  excellent: {
    label: 'Эталонное задание',
    className: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
  good: {
    label: 'Хорошее задание',
    className: 'bg-blue-50 text-blue-700 border-blue-200',
  },
  needs_review: {
    label: 'Требует внимания',
    className: 'bg-amber-50 text-amber-700 border-amber-200',
  },
  defective: {
    label: 'Брак / Пересмотреть',
    className: 'bg-rose-50 text-rose-700 border-rose-200',
  },
}

const DISTRACTOR_STATUS_META: Record<string, { label: string; barClass: string }> = {
  correct: { label: 'Верный ключ', barClass: 'bg-emerald-500' },
  effective: { label: 'Рабочий дистрактор', barClass: 'bg-blue-500' },
  non_functional: { label: 'Мёртвый (<5%)', barClass: 'bg-slate-300' },
  misleading: { label: 'Ловушка для сильных', barClass: 'bg-amber-500' },
}

const OPTION_LETTERS = ['A', 'B', 'C', 'D', 'E', 'F']

export default function ExamAnalyticsPage() {
  const { examId } = useParams<{ examId: string }>()
  const [selectedQuestionId, setSelectedQuestionId] = useState<number | null>(null)

  const { data, isLoading } = useQuery({
    queryKey: ['exam-psychometrics', examId],
    queryFn: () => apiRequest<ExamPsychometricsResponse>(`/exams/${examId}/analytics`),
    enabled: Boolean(examId),
  })

  if (isLoading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-28" />
        <Skeleton className="h-72" />
      </div>
    )
  }

  if (!data) return null

  const { exam, summary, items } = data
  const activeIccItem =
    items.find((it) => it.question_id === selectedQuestionId) || items[0] || null

  const cttChartData = items.map((it) => ({
    name: `В${it.order_index}`,
    difficulty: Number((it.difficulty_p * 100).toFixed(1)),
    r_pb: Number((it.point_biserial_r * 100).toFixed(1)),
  }))

  const behaviorChartData = items.map((it) => ({
    name: `В${it.order_index}`,
    avg_time: it.avg_time_sec,
    violation_rate: it.violation_rate,
  }))

  return (
    <div className="space-y-6 pb-10">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <Link
            to="/teacher/courses"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-slate-900"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            К дисциплинам
          </Link>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-2xl font-bold text-slate-900">{exam.title}</h2>
            <Badge>{getExamTypeLabel(exam.exam_type)}</Badge>
          </div>
          <p className="text-xs text-slate-500">
            Психометрический анализ качества заданий (CTT + 1PL Rasch IRT + Дистракторы + Поведенческая корреляция)
          </p>
        </div>

        <Button
          variant="outline"
          disabled={items.length === 0}
          onClick={() => exportPsychometricsToCsv(data)}
        >
          <Download className="w-4 h-4" />
          Экспорт CSV
        </Button>
      </div>

      {/* Exam-Level KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="p-5">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold text-slate-500 uppercase">Альфа Кронбаха (α)</p>
            <Award className="w-4 h-4 text-blue-600" />
          </div>
          <p className="text-3xl font-extrabold font-mono text-slate-900 mt-2">
            {summary.cronbach_alpha !== null ? summary.cronbach_alpha.toFixed(3) : '—'}
          </p>
          <p className="text-xs text-slate-500 mt-1">{summary.alpha_interpretation}</p>
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold text-slate-500 uppercase">Средний балл ± SD</p>
            <BarChart3 className="w-4 h-4 text-indigo-600" />
          </div>
          <p className="text-3xl font-extrabold font-mono text-slate-900 mt-2">
            {summary.mean_score}%
          </p>
          <p className="text-xs text-slate-500 mt-1">
            SD = {summary.std_dev}% · Медиана {summary.median_score}%
          </p>
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold text-slate-500 uppercase">Успешность сдачи</p>
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
          </div>
          <p className="text-3xl font-extrabold font-mono text-emerald-700 mt-2">
            {summary.pass_rate}%
          </p>
          <p className="text-xs text-slate-500 mt-1">
            Завершённых попыток: {summary.attempts_count}
          </p>
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold text-slate-500 uppercase">Ошибка измерения (SEM)</p>
            <Activity className="w-4 h-4 text-amber-600" />
          </div>
          <p className="text-3xl font-extrabold font-mono text-slate-900 mt-2">
            ±{summary.sem}%
          </p>
          <p className="text-xs text-slate-500 mt-1">
            Проходной порог: {exam.passing_score}%
          </p>
        </Card>
      </div>

      {summary.attempts_count === 0 ? (
        <EmptyState
          icon={<BarChart3 className="w-6 h-6" />}
          title="Нет завершённых попыток"
          description="Психометрический анализ появится автоматически после того, как студенты завершат экзамен."
        />
      ) : (
        <>
          {/* Charts Row */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <Card>
              <CardHeader
                title="Трудность (p) и Дискриминативность (r_pb)"
                subtitle="Шкала в процентах (-100..100)"
              />
              <div className="p-5 h-72">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={cttChartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="name" tick={{ fontSize: 12, fill: '#64748b' }} />
                    <YAxis domain={[-50, 100]} tick={{ fontSize: 11, fill: '#64748b' }} />
                    <Tooltip />
                    <Legend />
                    <Bar dataKey="difficulty" name="Трудность p (%)" fill="#2563eb" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="r_pb" name="r_pb × 100" fill="#10b981" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Card>

            <Card>
              <CardHeader
                title="Кривая 1PL Rasch (ICC)"
                subtitle={
                  activeIccItem
                    ? `Вопрос №${activeIccItem.order_index} · b = ${activeIccItem.rasch_b}`
                    : 'Выберите вопрос'
                }
                action={
                  <select
                    value={activeIccItem?.question_id || ''}
                    onChange={(e) => setSelectedQuestionId(Number(e.target.value))}
                    className="h-8 rounded-lg border border-slate-200 bg-white px-2 text-xs font-mono"
                  >
                    {items.map((it) => (
                      <option key={it.question_id} value={it.question_id}>
                        Вопрос {it.order_index} (b={it.rasch_b})
                      </option>
                    ))}
                  </select>
                }
              />
              <div className="p-5 h-72">
                {activeIccItem && (
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={activeIccItem.icc_curve}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis dataKey="theta" tick={{ fontSize: 11, fill: '#64748b' }} />
                      <YAxis domain={[0, 1]} tick={{ fontSize: 11, fill: '#64748b' }} />
                      <Tooltip />
                      <Line
                        type="monotone"
                        dataKey="prob"
                        name="P(θ)"
                        stroke="#4f46e5"
                        strokeWidth={3}
                        dot={{ r: 3 }}
                      />
                    </LineChart>
                  </ResponsiveContainer>
                )}
              </div>
            </Card>

            <Card>
              <CardHeader
                title="Время (сек) vs Нарушения (%)"
                subtitle="Связь поведения с качеством задания"
              />
              <div className="p-5 h-72">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={behaviorChartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="name" tick={{ fontSize: 12, fill: '#64748b' }} />
                    <YAxis tick={{ fontSize: 11, fill: '#64748b' }} />
                    <Tooltip />
                    <Legend />
                    <Bar dataKey="avg_time" name="Ср. время (сек)" fill="#0f172a" radius={[4, 4, 0, 0]} />
                    <Bar
                      dataKey="violation_rate"
                      name="Нарушения (%)"
                      fill="#e11d48"
                      radius={[4, 4, 0, 0]}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Card>
          </div>

          {/* Item-by-Item Detailed Breakdown + Distractors */}
          <div className="space-y-4">
            <h3 className="text-base font-bold text-slate-900">
              Детальный психометрический профиль заданий ({items.length})
            </h3>

            {items.map((item) => {
              const vMeta = VERDICT_META[item.quality_verdict]
              return (
                <Card key={item.question_id} className="p-6 space-y-5">
                  <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                    <div className="space-y-2 max-w-2xl">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-bold text-blue-700 bg-blue-50 border border-blue-100 px-2.5 py-0.5 rounded-lg">
                          Вопрос #{item.order_index}
                        </span>
                        <Badge className={vMeta.className}>{vMeta.label}</Badge>
                        {item.violation_rate >= 35 && (
                          <Badge className="bg-rose-50 text-rose-700 border-rose-200">
                            <ShieldAlert className="w-3 h-3" />
                            Риск списывания: {item.violation_rate}%
                          </Badge>
                        )}
                      </div>
                      <h4 className="text-base font-semibold text-slate-900">{item.text}</h4>
                    </div>

                    <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 shrink-0">
                      <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-100 text-center">
                        <p className="text-[10px] text-slate-500">p-value</p>
                        <p className="font-mono text-sm font-bold text-slate-900">
                          {item.difficulty_p.toFixed(2)}
                        </p>
                      </div>
                      <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-100 text-center">
                        <p className="text-[10px] text-slate-500">Индекс D</p>
                        <p className="font-mono text-sm font-bold text-slate-900">
                          {item.discrimination_d.toFixed(2)}
                        </p>
                      </div>
                      <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-100 text-center">
                        <p className="text-[10px] text-slate-500">r_pb</p>
                        <p
                          className={`font-mono text-sm font-bold ${
                            item.point_biserial_r < 0
                              ? 'text-rose-600'
                              : item.point_biserial_r >= 0.25
                              ? 'text-emerald-600'
                              : 'text-amber-600'
                          }`}
                        >
                          {item.point_biserial_r.toFixed(2)}
                        </p>
                      </div>
                      <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-100 text-center">
                        <p className="text-[10px] text-slate-500">Rasch b</p>
                        <p className="font-mono text-sm font-bold text-indigo-700">
                          {item.rasch_b.toFixed(2)}
                        </p>
                      </div>
                      <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-100 text-center">
                        <p className="text-[10px] text-slate-500">Время</p>
                        <p className="font-mono text-sm font-bold text-slate-900 flex items-center justify-center gap-0.5">
                          <Clock className="w-3 h-3 text-slate-400" />
                          {item.avg_time_sec}с
                        </p>
                      </div>
                      <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-100 text-center">
                        <p className="text-[10px] text-slate-500">Нарушения</p>
                        <p className="font-mono text-sm font-bold text-rose-600">
                          {item.violation_rate}%
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Distractor Bars */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {item.distractors.map((d) => {
                      const dMeta = DISTRACTOR_STATUS_META[d.status] || DISTRACTOR_STATUS_META.effective
                      return (
                        <div
                          key={d.index}
                          className={`p-3 rounded-xl border ${
                            d.is_correct
                              ? 'bg-emerald-50/40 border-emerald-200'
                              : 'bg-slate-50/60 border-slate-200'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 text-xs mb-1.5">
                            <span className="font-semibold text-slate-800 truncate">
                              <span className="font-mono mr-1.5">{OPTION_LETTERS[d.index]}:</span>
                              {d.text}
                            </span>
                            <span className="font-mono font-bold text-slate-700 shrink-0">
                              {d.percentage}% ({d.count})
                            </span>
                          </div>
                          <div className="h-2 bg-slate-200/70 rounded-full overflow-hidden mb-1.5">
                            <div
                              className={`h-full rounded-full ${dMeta.barClass}`}
                              style={{ width: `${d.percentage}%` }}
                            />
                          </div>
                          <div className="flex items-center justify-between text-[11px] text-slate-500">
                            <span>{dMeta.label}</span>
                            <span className="font-mono">
                              Top27%: {d.upper_pct}% · Low27%: {d.lower_pct}%
                            </span>
                          </div>
                        </div>
                      )
                    })}
                  </div>

                  {/* Recommendations */}
                  <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                    {item.recommendations.map((rec, i) => (
                      <p key={i} className="text-xs text-slate-700 flex items-start gap-2">
                        <AlertTriangle className="w-3.5 h-3.5 text-blue-600 shrink-0 mt-0.5" />
                        <span>{rec}</span>
                      </p>
                    ))}
                  </div>
                </Card>
              )
            })}
          </div>
        </>
      )}
    </div>
  )
}
