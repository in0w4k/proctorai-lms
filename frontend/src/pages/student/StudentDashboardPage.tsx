import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import {
  ArrowRight,
  Award,
  BookOpen,
  CheckCircle2,
  Clock,
  PlayCircle,
  ShieldCheck,
} from 'lucide-react'
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { apiRequest } from '@/lib/api'
import { formatDateTime, getExamTypeLabel, getScoreBadgeClass } from '@/lib/utils'
import type { StudentDashboardResponse } from '@/types/api'
import { Badge, Card, CardHeader, EmptyState, Skeleton } from '@/components/ui/Primitives'
import { Button } from '@/components/ui/Button'

export default function StudentDashboardPage() {
  const { data, isLoading } = useQuery({
    queryKey: ['student-dashboard'],
    queryFn: () => apiRequest<StudentDashboardResponse>('/students/me/dashboard'),
  })

  if (isLoading) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((n) => (
            <Skeleton key={n} className="h-28" />
          ))}
        </div>
        <Skeleton className="h-72" />
      </div>
    )
  }

  if (!data) return null

  const { kpis, upcoming_exams, recent_attempts } = data
  const lecturePct =
    kpis.lectures_total > 0
      ? Math.round((kpis.lectures_completed / kpis.lectures_total) * 100)
      : 0

  const chartData = [...recent_attempts]
    .reverse()
    .map((a) => ({ name: a.course_code || a.exam_title.slice(0, 10), score: a.score }))

  return (
    <div className="space-y-6">
      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="p-5">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">GPA</p>
            <Award className="w-4 h-4 text-blue-600" />
          </div>
          <p className="text-3xl font-extrabold font-mono text-slate-900 mt-2">
            {kpis.gpa.toFixed(2)}
          </p>
          <p className="text-xs text-slate-500 mt-1">
            Средний балл: <span className="font-semibold text-slate-700">{kpis.average_score}%</span>
          </p>
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
              Дисциплины
            </p>
            <BookOpen className="w-4 h-4 text-indigo-600" />
          </div>
          <p className="text-3xl font-extrabold font-mono text-slate-900 mt-2">
            {kpis.courses_count}
          </p>
          <p className="text-xs text-slate-500 mt-1">Активных курсов в семестре</p>
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
              Лекции
            </p>
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
          </div>
          <p className="text-3xl font-extrabold font-mono text-slate-900 mt-2">
            {kpis.lectures_completed}/{kpis.lectures_total}
          </p>
          <div className="mt-2 h-1.5 bg-slate-100 rounded-full overflow-hidden">
            <div
              className="h-full bg-emerald-500 rounded-full transition-all"
              style={{ width: `${lecturePct}%` }}
            />
          </div>
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
              Экзамены
            </p>
            <Clock className="w-4 h-4 text-amber-600" />
          </div>
          <p className="text-3xl font-extrabold font-mono text-slate-900 mt-2">
            {kpis.available_exams_count}
          </p>
          <p className="text-xs text-slate-500 mt-1">
            Доступно к сдаче · Сдано: {kpis.completed_exams_count}
          </p>
        </Card>
      </div>

      {/* Main grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Upcoming / Available Exams */}
        <Card className="lg:col-span-2">
          <CardHeader
            title="Доступные экзамены и рубежные контроли"
            subtitle="Требуется включённая камера и микрофон при активном AI-прокторинге"
            action={
              <Link to="/student/courses" className="text-xs font-semibold text-blue-600 hover:underline">
                Все курсы →
              </Link>
            }
          />
          <div className="p-6">
            {upcoming_exams.length === 0 ? (
              <EmptyState
                icon={<CheckCircle2 className="w-6 h-6 text-emerald-500" />}
                title="Все экзамены сданы"
                description="На данный момент нет открытых невыполненных тестирований."
              />
            ) : (
              <div className="space-y-3">
                {upcoming_exams.map((ex) => (
                  <div
                    key={ex.id}
                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-xl border border-slate-200 hover:border-blue-200 hover:bg-blue-50/20 transition-colors"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-mono font-semibold text-blue-700 bg-blue-50 border border-blue-100 px-2 py-0.5 rounded-md">
                          {ex.course_code}
                        </span>
                        <Badge>{getExamTypeLabel(ex.exam_type)}</Badge>
                        {ex.proctoring_enabled && (
                          <Badge className="bg-indigo-50 text-indigo-700 border-indigo-200">
                            <ShieldCheck className="w-3 h-3" />
                            AI-Прокторинг
                          </Badge>
                        )}
                      </div>
                      <h4 className="font-semibold text-slate-900">{ex.title}</h4>
                      <p className="text-xs text-slate-500">
                        {ex.course_title} · {ex.duration_minutes} мин · Попытки: {ex.attempts_used}/
                        {ex.max_attempts}
                      </p>
                    </div>

                    <div className="shrink-0">
                      {ex.in_progress_attempt_id ? (
                        <Link to={`/student/exams/${ex.id}/take/${ex.in_progress_attempt_id}`}>
                          <Button size="sm" variant="secondary">
                            <PlayCircle className="w-4 h-4" />
                            Продолжить
                          </Button>
                        </Link>
                      ) : (
                        <Link to={`/student/exams/${ex.id}/preflight`}>
                          <Button size="sm">
                            Приступить
                            <ArrowRight className="w-4 h-4" />
                          </Button>
                        </Link>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </Card>

        {/* Chart */}
        <Card>
          <CardHeader title="Динамика оценок" subtitle="Последние результаты (%)" />
          <div className="p-6">
            {chartData.length === 0 ? (
              <p className="text-sm text-slate-400 text-center py-12">
                Сдайте первый экзамен для отображения статистики
              </p>
            ) : (
              <div className="h-56">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData}>
                    <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#64748b' }} />
                    <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: '#64748b' }} />
                    <Tooltip />
                    <Bar dataKey="score" fill="#2563eb" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>
        </Card>
      </div>

      {/* Recent Grades */}
      <Card>
        <CardHeader
          title="Недавние результаты"
          action={
            <Link to="/student/grades" className="text-xs font-semibold text-blue-600 hover:underline">
              Полный транскрипт →
            </Link>
          }
        />
        <div className="overflow-x-auto">
          {recent_attempts.length === 0 ? (
            <p className="text-sm text-slate-400 text-center py-8">Пока нет завершённых попыток</p>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-100 bg-slate-50/70 text-xs text-slate-500 uppercase">
                  <th className="text-left px-6 py-3 font-semibold">Дисциплина</th>
                  <th className="text-left px-6 py-3 font-semibold">Экзамен</th>
                  <th className="text-left px-6 py-3 font-semibold">Оценка</th>
                  <th className="text-left px-6 py-3 font-semibold">Trust Score</th>
                  <th className="text-left px-6 py-3 font-semibold">Дата</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {recent_attempts.map((a) => (
                  <tr key={a.id} className="hover:bg-slate-50/60">
                    <td className="px-6 py-3.5">
                      <span className="font-mono text-xs font-semibold text-blue-700 mr-2">
                        {a.course_code}
                      </span>
                      <span className="text-slate-700">{a.course_title}</span>
                    </td>
                    <td className="px-6 py-3.5 font-medium text-slate-900">{a.exam_title}</td>
                    <td className="px-6 py-3.5">
                      <span
                        className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold border ${getScoreBadgeClass(
                          a.score
                        )}`}
                      >
                        {a.score}% ({a.letter_grade})
                      </span>
                    </td>
                    <td className="px-6 py-3.5 font-mono text-xs text-slate-700">
                      {a.trust_score}%
                    </td>
                    <td className="px-6 py-3.5 text-xs text-slate-500">
                      {formatDateTime(a.submitted_at)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </Card>
    </div>
  )
}
