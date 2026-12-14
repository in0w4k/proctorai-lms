import { useQuery } from '@tanstack/react-query'
import { Award } from 'lucide-react'
import { apiRequest } from '@/lib/api'
import {
  formatDateTime,
  getExamTypeLabel,
  getReviewStatusMeta,
  getScoreBadgeClass,
  getTrustBadgeClass,
} from '@/lib/utils'
import type { StudentGradesResponse } from '@/types/api'
import { Badge, Card, CardHeader, EmptyState, Skeleton } from '@/components/ui/Primitives'

export default function TranscriptPage() {
  const { data, isLoading } = useQuery({
    queryKey: ['student-grades'],
    queryFn: () => apiRequest<StudentGradesResponse>('/students/me/grades'),
  })

  if (isLoading) {
    return <Skeleton className="h-96" />
  }

  if (!data) return null

  const { summary, items } = data

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Card className="p-5">
          <p className="text-xs font-semibold text-slate-500 uppercase">Итоговый GPA</p>
          <p className="text-3xl font-extrabold font-mono text-blue-700 mt-2">
            {summary.gpa.toFixed(2)}
          </p>
        </Card>
        <Card className="p-5">
          <p className="text-xs font-semibold text-slate-500 uppercase">Учтённых кредитов</p>
          <p className="text-3xl font-extrabold font-mono text-slate-900 mt-2">
            {summary.total_credits} ECTS
          </p>
        </Card>
        <Card className="p-5">
          <p className="text-xs font-semibold text-slate-500 uppercase">Записей в ведомости</p>
          <p className="text-3xl font-extrabold font-mono text-slate-900 mt-2">
            {summary.attempts_count}
          </p>
        </Card>
      </div>

      <Card>
        <CardHeader
          title="Академический транскрипт"
          subtitle="Результаты рубежных контролей и итоговых экзаменов с вердиктом прокторинга"
        />
        {items.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={<Award className="w-6 h-6" />}
              title="Транскрипт пока пуст"
              description="Завершите хотя бы один экзамен, чтобы увидеть оценки и расчёт GPA."
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-100 bg-slate-50 text-xs text-slate-500 uppercase">
                  <th className="text-left px-5 py-3 font-semibold">Код</th>
                  <th className="text-left px-5 py-3 font-semibold">Дисциплина / Экзамен</th>
                  <th className="text-left px-5 py-3 font-semibold">ECTS</th>
                  <th className="text-left px-5 py-3 font-semibold">Балл</th>
                  <th className="text-left px-5 py-3 font-semibold">Оценка / GPA</th>
                  <th className="text-left px-5 py-3 font-semibold">Trust Score</th>
                  <th className="text-left px-5 py-3 font-semibold">Статус проверки</th>
                  <th className="text-left px-5 py-3 font-semibold">Дата</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {items.map((row) => {
                  const rev = getReviewStatusMeta(row.review_status)
                  return (
                    <tr key={row.id} className="hover:bg-slate-50/70">
                      <td className="px-5 py-4 font-mono text-xs font-bold text-blue-700">
                        {row.course_code}
                      </td>
                      <td className="px-5 py-4">
                        <p className="font-semibold text-slate-900">{row.exam_title}</p>
                        <p className="text-xs text-slate-500">
                          {row.course_title} · {getExamTypeLabel(row.exam_type)}
                        </p>
                      </td>
                      <td className="px-5 py-4 font-mono text-xs text-slate-700">{row.credits}</td>
                      <td className="px-5 py-4">
                        <Badge className={getScoreBadgeClass(row.score)}>
                          {row.score ?? 0}% ({row.correct_count}/{row.total_questions})
                        </Badge>
                      </td>
                      <td className="px-5 py-4 font-mono text-xs font-bold text-slate-900">
                        {row.letter_grade} · {row.gpa_points.toFixed(2)}
                      </td>
                      <td className="px-5 py-4">
                        <Badge className={getTrustBadgeClass(row.trust_score)}>
                          {row.trust_score}%
                        </Badge>
                      </td>
                      <td className="px-5 py-4">
                        <Badge className={rev.className}>{rev.label}</Badge>
                        {row.review_comment && (
                          <p className="text-[11px] text-slate-500 mt-1 max-w-xs">
                            {row.review_comment}
                          </p>
                        )}
                      </td>
                      <td className="px-5 py-4 text-xs text-slate-500">
                        {formatDateTime(row.submitted_at)}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  )
}
