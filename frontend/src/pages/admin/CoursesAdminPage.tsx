import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { BookOpen, ExternalLink, Pencil, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { apiRequest } from '@/lib/api'
import type { Course, Group, User } from '@/types/api'
import { Badge, Card, EmptyState, Skeleton } from '@/components/ui/Primitives'
import { Button } from '@/components/ui/Button'
import { ConfirmDialog, Modal } from '@/components/ui/Modal'
import { Input, Label, Textarea } from '@/components/ui/Input'

export default function CoursesAdminPage() {
  const queryClient = useQueryClient()
  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState<Course | null>(null)

  const [code, setCode] = useState('')
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [credits, setCredits] = useState(5)
  const [semester, setSemester] = useState('2026-2027 Осень')
  const [teacherId, setTeacherId] = useState<string>('')
  const [groupIds, setGroupIds] = useState<number[]>([])
  const [deleteId, setDeleteId] = useState<number | null>(null)

  const { data: courses = [], isLoading } = useQuery({
    queryKey: ['courses'],
    queryFn: () => apiRequest<Course[]>('/courses'),
  })

  const { data: groups = [] } = useQuery({
    queryKey: ['groups'],
    queryFn: () => apiRequest<Group[]>('/groups'),
  })

  const { data: teachers = [] } = useQuery({
    queryKey: ['users', 'teachers'],
    queryFn: () => apiRequest<User[]>('/users?role=teacher'),
  })

  const openCreate = () => {
    setEditing(null)
    setCode('')
    setTitle('')
    setDescription('')
    setCredits(5)
    setSemester('2026-2027 Осень')
    setTeacherId(teachers[0] ? String(teachers[0].id) : '')
    setGroupIds([])
    setModalOpen(true)
  }

  const openEdit = (c: Course) => {
    setEditing(c)
    setCode(c.code)
    setTitle(c.title)
    setDescription(c.description || '')
    setCredits(c.credits)
    setSemester(c.semester)
    setTeacherId(c.teacher_id ? String(c.teacher_id) : '')
    setGroupIds(c.groups.map((g) => g.id))
    setModalOpen(true)
  }

  const toggleGroup = (gid: number) => {
    setGroupIds((prev) =>
      prev.includes(gid) ? prev.filter((id) => id !== gid) : [...prev, gid]
    )
  }

  const saveMutation = useMutation({
    mutationFn: () => {
      const payload = {
        code: code.trim(),
        title: title.trim(),
        description: description.trim() || null,
        credits: Number(credits),
        semester: semester.trim(),
        teacher_id: teacherId ? Number(teacherId) : null,
        group_ids: groupIds,
      }
      if (editing) {
        return apiRequest<Course>(`/courses/${editing.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        })
      }
      return apiRequest<Course>('/courses', {
        method: 'POST',
        body: JSON.stringify(payload),
      })
    },
    onSuccess: () => {
      toast.success(editing ? 'Дисциплина обновлена' : 'Дисциплина создана')
      setModalOpen(false)
      void queryClient.invalidateQueries({ queryKey: ['courses'] })
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : 'Ошибка сохранения'),
  })

  const deleteMutation = useMutation({
    mutationFn: (id: number) => apiRequest(`/courses/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      toast.success('Дисциплина удалена')
      setDeleteId(null)
      void queryClient.invalidateQueries({ queryKey: ['courses'] })
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : 'Ошибка удаления'),
  })

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Каталог дисциплин</h2>
          <p className="text-sm text-slate-500 mt-1">
            Назначайте преподавателей, кредиты и академические группы
          </p>
        </div>
        <Button onClick={openCreate}>
          <Plus className="w-4 h-4" />
          Добавить дисциплину
        </Button>
      </div>

      {isLoading ? (
        <Skeleton className="h-80" />
      ) : courses.length === 0 ? (
        <EmptyState
          icon={<BookOpen className="w-6 h-6" />}
          title="Нет дисциплин"
          description="Добавьте первый учебный курс."
          action={<Button onClick={openCreate}>Добавить дисциплину</Button>}
        />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-100 bg-slate-50 text-xs text-slate-500 uppercase">
                  <th className="text-left px-5 py-3 font-semibold">Код</th>
                  <th className="text-left px-5 py-3 font-semibold">Дисциплина</th>
                  <th className="text-left px-5 py-3 font-semibold">Преподаватель</th>
                  <th className="text-left px-5 py-3 font-semibold">Группы</th>
                  <th className="text-left px-5 py-3 font-semibold">Контент</th>
                  <th className="text-right px-5 py-3 font-semibold">Действия</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {courses.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-50/70">
                    <td className="px-5 py-4 font-mono font-bold text-blue-700">{c.code}</td>
                    <td className="px-5 py-4">
                      <p className="font-semibold text-slate-900">{c.title}</p>
                      <p className="text-xs text-slate-400">
                        {c.credits} ECTS · {c.semester}
                      </p>
                    </td>
                    <td className="px-5 py-4 text-slate-700">
                      {c.teacher_name || 'Не назначен'}
                    </td>
                    <td className="px-5 py-4">
                      <div className="flex flex-wrap gap-1">
                        {c.groups.length === 0 ? (
                          <span className="text-xs text-slate-400">—</span>
                        ) : (
                          c.groups.map((g) => (
                            <Badge key={g.id} className="font-mono">
                              {g.name}
                            </Badge>
                          ))
                        )}
                      </div>
                    </td>
                    <td className="px-5 py-4 text-xs text-slate-600">
                      {c.lectures_count} лек. / {c.exams_count} экз.
                    </td>
                    <td className="px-5 py-4 text-right">
                      <div className="inline-flex items-center gap-1">
                        <Link to={`/teacher/courses/${c.id}`}>
                          <Button variant="ghost" size="sm" title="Открыть материалы">
                            <ExternalLink className="w-4 h-4" />
                          </Button>
                        </Link>
                        <Button variant="ghost" size="sm" onClick={() => openEdit(c)}>
                          <Pencil className="w-4 h-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => setDeleteId(c.id)}
                          className="text-rose-600 hover:bg-rose-50"
                        >
                          <Trash2 className="w-4 h-4" />
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <Modal
        open={modalOpen}
        onOpenChange={setModalOpen}
        title={editing ? 'Редактировать дисциплину' : 'Новая дисциплина'}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault()
            saveMutation.mutate()
          }}
          className="space-y-4"
        >
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>Код</Label>
              <Input
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="CS201"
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
            <Label>Название</Label>
            <Input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Алгоритмы и структуры данных"
              required
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>Преподаватель</Label>
              <select
                value={teacherId}
                onChange={(e) => setTeacherId(e.target.value)}
                className="w-full h-10 rounded-lg border border-slate-200 bg-white px-3 text-sm"
              >
                <option value="">Не назначен</option>
                {teachers.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.full_name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <Label>Семестр</Label>
              <Input
                value={semester}
                onChange={(e) => setSemester(e.target.value)}
                required
              />
            </div>
          </div>

          <div>
            <Label>Описание</Label>
            <Textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>

          <div>
            <Label>Академические группы</Label>
            <div className="flex flex-wrap gap-2">
              {groups.map((g) => {
                const active = groupIds.includes(g.id)
                return (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => toggleGroup(g.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-mono border cursor-pointer ${
                      active
                        ? 'bg-blue-600 text-white border-blue-600'
                        : 'bg-white text-slate-700 border-slate-200'
                    }`}
                  >
                    {g.name}
                  </button>
                )
              })}
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>
              Отмена
            </Button>
            <Button type="submit" loading={saveMutation.isPending}>
              Сохранить
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={deleteId !== null}
        onOpenChange={(open) => !open && setDeleteId(null)}
        title="Удалить дисциплину?"
        description="Все лекции, экзамены и попытки студентов по этой дисциплине будут удалены."
        confirmLabel="Удалить"
        loading={deleteMutation.isPending}
        onConfirm={() => deleteId && deleteMutation.mutate(deleteId)}
      />
    </div>
  )
}
