import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { BookOpen, ChevronRight, FileText, Plus, Users, Video } from 'lucide-react'
import { toast } from 'sonner'
import { apiRequest } from '@/lib/api'
import type { Course, Group } from '@/types/api'
import { Badge, Card, EmptyState, Skeleton } from '@/components/ui/Primitives'
import { Button } from '@/components/ui/Button'
import { Modal } from '@/components/ui/Modal'
import { Input, Label, Textarea } from '@/components/ui/Input'

export default function TeacherCoursesPage() {
  const queryClient = useQueryClient()
  const [openCreate, setOpenCreate] = useState(false)
  const [code, setCode] = useState('')
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [credits, setCredits] = useState(5)
  const [semester, setSemester] = useState('2026-2027 Осень')
  const [selectedGroups, setSelectedGroups] = useState<number[]>([])

  const { data: courses = [], isLoading } = useQuery({
    queryKey: ['courses'],
    queryFn: () => apiRequest<Course[]>('/courses'),
  })

  const { data: groups = [] } = useQuery({
    queryKey: ['groups'],
    queryFn: () => apiRequest<Group[]>('/groups'),
  })

  const createMutation = useMutation({
    mutationFn: () =>
      apiRequest<Course>('/courses', {
        method: 'POST',
        body: JSON.stringify({
          code: code.trim(),
          title: title.trim(),
          description: description.trim() || null,
          credits: Number(credits),
          semester: semester.trim(),
          group_ids: selectedGroups,
        }),
      }),
    onSuccess: () => {
      toast.success('Дисциплина создана')
      void queryClient.invalidateQueries({ queryKey: ['courses'] })
      setOpenCreate(false)
      setCode('')
      setTitle('')
      setDescription('')
      setSelectedGroups([])
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : 'Ошибка создания дисциплины')
    },
  })

  const toggleGroup = (gid: number) => {
    setSelectedGroups((prev) =>
      prev.includes(gid) ? prev.filter((id) => id !== gid) : [...prev, gid]
    )
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Мои дисциплины</h2>
          <p className="text-sm text-slate-500 mt-1">
            Управляйте материалами УМКД, тестами и привязанными группами
          </p>
        </div>
        <Button onClick={() => setOpenCreate(true)}>
          <Plus className="w-4 h-4" />
          Создать дисциплину
        </Button>
      </div>

      {isLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {[1, 2, 3].map((n) => (
            <Skeleton key={n} className="h-52" />
          ))}
        </div>
      ) : courses.length === 0 ? (
        <EmptyState
          icon={<BookOpen className="w-6 h-6" />}
          title="Нет дисциплин"
          description="Создайте первую дисциплину, чтобы добавлять лекции и экзамены."
          action={<Button onClick={() => setOpenCreate(true)}>Создать дисциплину</Button>}
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {courses.map((course) => (
            <Link key={course.id} to={`/teacher/courses/${course.id}`} className="group block">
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

                <div className="mt-5 pt-4 border-t border-slate-100 space-y-2.5">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <Users className="w-3.5 h-3.5 text-slate-400" />
                    {course.groups.length === 0 ? (
                      <span className="text-xs text-slate-400">Группы не назначены</span>
                    ) : (
                      course.groups.map((g) => (
                        <span
                          key={g.id}
                          className="text-[11px] font-mono bg-slate-100 text-slate-700 px-2 py-0.5 rounded-md"
                        >
                          {g.name}
                        </span>
                      ))
                    )}
                  </div>

                  <div className="flex items-center justify-between text-xs font-medium text-slate-600 pt-1">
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
                    <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-blue-600" />
                  </div>
                </div>
              </Card>
            </Link>
          ))}
        </div>
      )}

      <Modal
        open={openCreate}
        onOpenChange={setOpenCreate}
        title="Новая дисциплина"
        description="Укажите код предмета, кредиты и академические группы"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault()
            createMutation.mutate()
          }}
          className="space-y-4"
        >
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>Код курса</Label>
              <Input
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="CS305"
                required
              />
            </div>
            <div>
              <Label>Кредиты ECTS</Label>
              <Input
                type="number"
                min={1}
                max={20}
                value={credits}
                onChange={(e) => setCredits(Number(e.target.value))}
                required
              />
            </div>
          </div>

          <div>
            <Label>Название дисциплины</Label>
            <Input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Операционные системы"
              required
            />
          </div>

          <div>
            <Label>Семестр</Label>
            <Input
              value={semester}
              onChange={(e) => setSemester(e.target.value)}
              placeholder="2026-2027 Осень"
              required
            />
          </div>

          <div>
            <Label>Описание</Label>
            <Textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Краткая программа курса..."
            />
          </div>

          <div>
            <Label>Академические группы</Label>
            <div className="flex flex-wrap gap-2">
              {groups.map((g) => {
                const active = selectedGroups.includes(g.id)
                return (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => toggleGroup(g.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-mono border cursor-pointer transition-colors ${
                      active
                        ? 'bg-blue-600 text-white border-blue-600'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    {g.name}
                  </button>
                )
              })}
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setOpenCreate(false)}>
              Отмена
            </Button>
            <Button type="submit" loading={createMutation.isPending}>
              Создать
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  )
}
