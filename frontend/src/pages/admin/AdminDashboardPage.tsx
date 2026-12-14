import { useQuery } from '@tanstack/react-query'
import { BarChart3, BookOpen, Layers, ShieldAlert, Users } from 'lucide-react'
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { apiRequest } from '@/lib/api'
import { translateViolation } from '@/lib/utils'
import type { AnalyticsOverview } from '@/types/api'
import { Card, CardHeader, Skeleton } from '@/components/ui/Primitives'

export default function AdminDashboardPage() {
  const { data, isLoading } = useQuery({
    queryKey: ['analytics-overview'],
    queryFn: () => apiRequest<AnalyticsOverview>('/analytics/overview'),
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

  const { kpis, violations_by_type, score_distribution } = data
  const violationChartData = violations_by_type.map((v) => ({
    name: translateViolation(v.type),
    count: v.count,
  }))

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="p-5">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold text-slate-500 uppercase">Пользователи</p>
            <Users className="w-4 h-4 text-blue-600" />
          </div>
          <p className="text-3xl font-extrabold font-mono text-slate-900 mt-2">
            {kpis.users_count}
          </p>
          <p className="text-xs text-slate-500 mt-1">Студентов: {kpis.students_count}</p>
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold text-slate-500 uppercase">Группы и курсы</p>
            <Layers className="w-4 h-4 text-indigo-600" />
          </div>
          <p className="text-3xl font-extrabold font-mono text-slate-900 mt-2">
            {kpis.courses_count}
          </p>
          <p className="text-xs text-slate-500 mt-1">Академических групп: {kpis.groups_count}</p>
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold text-slate-500 uppercase">Средний балл</p>
            <BookOpen className="w-4 h-4 text-emerald-600" />
          </div>
          <p className="text-3xl font-extrabold font-mono text-slate-900 mt-2">
            {kpis.average_score}%
          </p>
          <p className="text-xs text-slate-500 mt-1">Всего попыток: {kpis.attempts_count}</p>
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold text-slate-500 uppercase">Средний Trust Score</p>
            <ShieldAlert className="w-4 h-4 text-amber-600" />
          </div>
          <p className="text-3xl font-extrabold font-mono text-slate-900 mt-2">
            {kpis.average_trust_score}%
          </p>
          <p className="text-xs text-slate-500 mt-1">Подозрительных попыток: {kpis.flagged_count}</p>
        </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card>
          <CardHeader
            title="Распределение оценок"
            subtitle="Количество сданных экзаменов по диапазонам"
            action={<BarChart3 className="w-4 h-4 text-slate-400" />}
          />
          <div className="p-6 h-72">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={score_distribution}>
                <XAxis dataKey="range" tick={{ fontSize: 12, fill: '#64748b' }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: '#64748b' }} />
                <Tooltip />
                <Bar dataKey="count" fill="#2563eb" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card>
          <CardHeader
            title="Типы нарушений AI-прокторинга"
            subtitle="Частота фиксации по всей платформе"
          />
          <div className="p-6 h-72">
            {violationChartData.length === 0 ? (
              <div className="h-full flex items-center justify-center text-sm text-slate-400">
                Нарушений пока не зафиксировано
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={violationChartData} layout="vertical" margin={{ left: 20 }}>
                  <XAxis type="number" allowDecimals={false} tick={{ fontSize: 12, fill: '#64748b' }} />
                  <YAxis
                    type="category"
                    dataKey="name"
                    width={160}
                    tick={{ fontSize: 11, fill: '#334155' }}
                  />
                  <Tooltip />
                  <Bar dataKey="count" fill="#e11d48" radius={[0, 6, 6, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </Card>
      </div>
    </div>
  )
}
