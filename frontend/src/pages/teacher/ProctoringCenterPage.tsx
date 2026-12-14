import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { Download, Eye, Search, ShieldAlert, ShieldCheck } from 'lucide-react'
import { apiRequest } from '@/lib/api'
import {
  exportAttemptsToCsv,
  formatDateTime,
  getReviewStatusMeta,
  getScoreBadgeClass,
  getTrustBadgeClass,
} from '@/lib/utils'
import type { Course, Group, ProctoringAttemptItem } from '@/types/api'
import { Badge, Card, EmptyState, Skeleton } from '@/components/ui/Primitives'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'

export default function ProctoringCenterPage() {
  const [courseFilter, setCourseFilter] = useState('')
  const [groupFilter, setGroupFilter] = useState('')
  const [reviewFilter, setReviewFilter] = useState('')
  const [riskFilter, setRiskFilter] = useState('')
  const [search, setSearch] = useState('')

  const { data: courses = [] } = useQuery({
    queryKey: ['courses'],
    queryFn: () => apiRequest<Course[]>('/courses'),
  })

  const { data: groups = [] } = useQuery({
    queryKey: ['groups'],
    queryFn: () => apiRequest<Group[]>('/groups'),
  })

  const queryString = useMemo(() => {
    const params = new URLSearchParams()
    if (courseFilter) params.set('course_id', courseFilter)
    if (groupFilter) params.set('group_id', groupFilter)
    if (reviewFilter) params.set('review_status', reviewFilter)
    if (riskFilter) params.set('risk_level', riskFilter)
    if (search.trim()) params.set('search', search.trim())
    const qs = params.toString()
    return qs ? `?${qs}` : ''
  }, [courseFilter, groupFilter, reviewFilter, riskFilter, search])

  const { data: attempts = [], isLoading } = useQuery({
    queryKey: ['proctoring-attempts', queryString],
    queryFn: () => apiRequest<ProctoringAttemptItem[]>(`/proctoring/attempts${queryString}`),
  })

  const totalCount = attempts.length
  const flaggedCount = attempts.filter(
    (a) => a.review_status === 'flagged' || a.trust_score < 60
  ).length
  const avgTrust =
    totalCount > 0
      ? Math.round(attempts.reduce((sum, a) => sum + a.trust_score, 0) / totalCount)
      : 100

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Центр мониторинга и прокторинга</h2>
          <p className="text-sm text-slate-500 mt-1">
            Анализ честности сдачи экзаменов, Trust Score, скриншоты нарушений и вердикты
          </p>
        </div>
        <Button
          variant="outline"
          disabled={attempts.length === 0}
          onClick={() => exportAttemptsToCsv(attempts)}
        >
          <Download className="w-4 h-4" />
          Экспорт в CSV
        </Button>
      </div>

      {/* KPI strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Card className="p-5">
          <p className="text-xs font-semibold text-slate-500 uppercase">Всего попыток</p>
          <p className="text-2xl font-extrabold font-mono text-slate-900 mt-1.5">{totalCount}</p>
        </Card>
        <Card className="p-5">
          <p className="text-xs font-semibold text-slate-500 uppercase">Требуют проверки</p>
          <p className="text-2xl font-extrabold font-mono text-amber-600 mt-1.5">{flaggedCount}</p>
        </Card>
        <Card className="p-5">
          <p className="text-xs font-semibold text-slate-500 uppercase">Средний Trust Score</p>
          <p className="text-2xl font-extrabold font-mono text-emerald-600 mt-1.5">{avgTrust}%</p>
        </Card>
      </div>

      {/* Filters */}
      <Card className="p-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="ФИО, логин или экзамен..."
              className="pl-9"
            />
          </div>

          <select
            value={courseFilter}
            onChange={(e) => setCourseFilter(e.target.value)}
            className="h-10 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700"
          >
            <option value="">Все дисциплины</option>
            {courses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.code} — {c.title}
              </option>
            ))}
          </select>

          <select
            value={groupFilter}
            onChange={(e) => setGroupFilter(e.target.value)}
            className="h-10 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700"
          >
            <option value="">Все группы</option>
            {groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>

          <select
            value={riskFilter}
            onChange={(e) => setRiskFilter(e.target.value)}
            className="h-10 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700"
          >
            <option value="">Любой риск</option>
            <option value="high">Высокий риск (&lt;50%)</option>
            <option value="medium">Средний риск (50-79%)</option>
            <option value="low">Низкий риск (80%+)</option>
          </select>

          <select
            value={reviewFilter}
            onChange={(e) => setReviewFilter(e.target.value)}
            className="h-10 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700"
          >
            <option value="">Все статусы проверки</option>
            <option value="pending">Ожидает проверки</option>
            <option value="flagged">На проверке</option>
            <option value="approved">Подтверждён</option>
            <option value="rejected">Аннулирован</option>
          </select>
        </div>
      </Card>

      {/* Table */}
      {isLoading ? (
        <Skeleton className="h-80" />
      ) : attempts.length === 0 ? (
        <EmptyState
          icon={<ShieldCheck className="w-6 h-6" />}
          title="Попыток по выбранным фильтрам нет"
          description="Измените фильтры или дождитесь сдачи экзаменов студентами."
        />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-100 bg-slate-50 text-xs text-slate-500 uppercase">
                  <th className="text-left px-5 py-3 font-semibold">Студент</th>
                  <th className="text-left px-5 py-3 font-semibold">Дисциплина / Экзамен</th>
                  <th className="text-left px-5 py-3 font-semibold">Оценка</th>
                  <th className="text-left px-5 py-3 font-semibold">Trust Score</th>
                  <th className="text-left px-5 py-3 font-semibold">Аномалия (ML)</th>
                  <th className="text-left px-5 py-3 font-semibold">Нарушения</th>
                  <th className="text-left px-5 py-3 font-semibold">Вердикт</th>
                  <th className="text-left px-5 py-3 font-semibold">Дата</th>
                  <th className="text-right px-5 py-3 font-semibold">Разбор</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {attempts.map((a) => {
                  const rev = getReviewStatusMeta(a.review_status)
                  return (
                    <tr key={a.id} className="hover:bg-slate-50/70">
                      <td className="px-5 py-4">
                        <p className="font-semibold text-slate-900">{a.student_name}</p>
                        <p className="text-xs text-slate-500 font-mono">
                          @{a.student_username}
                          {a.group_name ? ` · ${a.group_name}` : ''}
                        </p>
                      </td>
                      <td className="px-5 py-4">
                        <p className="font-medium text-slate-900">{a.exam_title}</p>
                        <p className="text-xs text-slate-500">
                          <span className="font-mono font-semibold text-blue-700 mr-1.5">
                            {a.course_code}
                          </span>
                          {a.course_title}
                        </p>
                      </td>
                      <td className="px-5 py-4">
                        {a.status === 'in_progress' ? (
                          <Badge>В процессе</Badge>
                        ) : (
                          <Badge className={getScoreBadgeClass(a.score)}>
                            {a.score ?? 0}% ({a.letter_grade})
                          </Badge>
                        )}
                      </td>
                      <td className="px-5 py-4">
                        <Badge className={getTrustBadgeClass(a.trust_score)}>
                          {a.trust_score}%
                        </Badge>
                      </td>
                      <td className="px-5 py-4">
                        <Badge
                          className={
                            (a.anomaly_score || 0) >= 60
                              ? 'bg-rose-50 text-rose-700 border-rose-200 font-mono'
                              : (a.anomaly_score || 0) >= 35
                              ? 'bg-amber-50 text-amber-700 border-amber-200 font-mono'
                              : 'bg-emerald-50 text-emerald-700 border-emerald-200 font-mono'
                          }
                        >
                          {a.anomaly_score ?? 0}%
                        </Badge>
                      </td>
                      <td className="px-5 py-4">
                        <span
                          className={`inline-flex items-center gap-1 font-mono text-xs font-bold ${
                            a.violation_count > 0 ? 'text-rose-600' : 'text-slate-500'
                          }`}
                        >
                          {a.violation_count > 0 && <ShieldAlert className="w-3.5 h-3.5" />}
                          {a.violation_count}
                        </span>
                      </td>
                      <td className="px-5 py-4">
                        <Badge className={rev.className}>{rev.label}</Badge>
                      </td>
                      <td className="px-5 py-4 text-xs text-slate-500">
                        {formatDateTime(a.submitted_at || a.started_at)}
                      </td>
                      <td className="px-5 py-4 text-right">
                        <Link to={`/teacher/proctoring/${a.id}`}>
                          <Button size="sm" variant="outline">
                            <Eye className="w-3.5 h-3.5" />
                            Детали
                          </Button>
                        </Link>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  )
}
