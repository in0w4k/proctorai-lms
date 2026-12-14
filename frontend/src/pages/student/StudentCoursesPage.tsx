import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { BookOpen, ChevronRight, FileText, GraduationCap, Video } from 'lucide-react'
import { apiRequest } from '@/lib/api'
import type { Course } from '@/types/api'
import { Badge, Card, EmptyState, Skeleton } from '@/components/ui/Primitives'

export default function StudentCoursesPage() {
  const { data: courses = [], isLoading } = useQuery({
    queryKey: ['courses'],
    queryFn: () => apiRequest<Course[]>('/courses'),
  })

  if (isLoading) {
    return (
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
        {[1, 2, 3].map((n) => (
          <Skeleton key={n} className="h-56" />
        ))}
      </div>
    )
  }

  if (courses.length === 0) {
    return (
      <EmptyState
        icon={<BookOpen className="w-6 h-6" />}
        title="Дисциплины не найдены"
        description="Вашей академической группе пока не назначены дисциплины. Обратитесь в офис регистратора."
      />
    )
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-slate-900">Учебные дисциплины семестра</h2>
        <p className="text-sm text-slate-500 mt-1">
          Выберите дисциплину для изучения лекций УМКД и прохождения рубежного контроля
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
        {courses.map((course) => {
          const pct =
            course.lectures_count > 0
              ? Math.round((course.completed_lectures_count / course.lectures_count) * 100)
              : 0

          return (
            <Link key={course.id} to={`/student/courses/${course.id}`} className="group block">
              <Card className="p-6 h-full flex flex-col hover:border-blue-300 hover:shadow-md transition-all">
                <div className="flex items-center justify-between gap-2 mb-3">
                  <span className="px-2.5 py-1 rounded-lg bg-blue-50 text-blue-700 border border-blue-100 font-mono text-xs font-bold">
                    {course.code}
                  </span>
                  <Badge>{course.credits} ECTS</Badge>
                </div>

                <h3 className="text-lg font-bold text-slate-900 group-hover:text-blue-700 transition-colors line-clamp-2">
                  {course.title}
                </h3>
                {course.description && (
                  <p className="text-xs text-slate-500 mt-2 line-clamp-2 flex-1">
                    {course.description}
                  </p>
                )}

                <div className="mt-5 pt-4 border-t border-slate-100 space-y-3">
                  <div className="flex items-center gap-2 text-xs text-slate-600">
                    <GraduationCap className="w-3.5 h-3.5 text-slate-400" />
                    <span className="truncate">{course.teacher_name || 'Преподаватель не назначен'}</span>
                  </div>

                  <div>
                    <div className="flex items-center justify-between text-xs text-slate-500 mb-1">
                      <span>Прогресс лекций</span>
                      <span className="font-mono font-semibold text-slate-700">
                        {course.completed_lectures_count}/{course.lectures_count} ({pct}%)
                      </span>
                    </div>
                    <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-blue-600 rounded-full transition-all"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>

                  <div className="flex items-center justify-between pt-1 text-xs font-medium text-slate-600">
                    <div className="flex items-center gap-3">
                      <span className="flex items-center gap-1">
                        <Video className="w-3.5 h-3.5 text-slate-400" />
                        {course.lectures_count} лекций
                      </span>
                      <span className="flex items-center gap-1">
                        <FileText className="w-3.5 h-3.5 text-slate-400" />
                        {course.exams_count} экзам.
                      </span>
                    </div>
                    <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-blue-600 group-hover:translate-x-0.5 transition-all" />
                  </div>
                </div>
              </Card>
            </Link>
          )
        })}
      </div>
    </div>
  )
}
