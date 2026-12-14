import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Layers, Pencil, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { apiRequest } from '@/lib/api'
import type { Group } from '@/types/api'
import { Badge, Card, EmptyState, Skeleton } from '@/components/ui/Primitives'
import { Button } from '@/components/ui/Button'
import { ConfirmDialog, Modal } from '@/components/ui/Modal'
import { Input, Label } from '@/components/ui/Input'

export default function GroupsPage() {
  const queryClient = useQueryClient()
  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState<Group | null>(null)
  const [name, setName] = useState('')
  const [faculty, setFaculty] = useState('')
  const [courseYear, setCourseYear] = useState(1)
  const [deleteId, setDeleteId] = useState<number | null>(null)

  const { data: groups = [], isLoading } = useQuery({
    queryKey: ['groups'],
    queryFn: () => apiRequest<Group[]>('/groups'),
  })

  const openCreate = () => {
    setEditing(null)
    setName('')
    setFaculty('')
    setCourseYear(1)
    setModalOpen(true)
  }

  const openEdit = (g: Group) => {
    setEditing(g)
    setName(g.name)
    setFaculty(g.faculty || '')
    setCourseYear(g.course_year)
    setModalOpen(true)
  }

  const saveMutation = useMutation({
    mutationFn: () => {
      const payload = {
        name: name.trim(),
        faculty: faculty.trim() || null,
        course_year: Number(courseYear),
      }
      if (editing) {
        return apiRequest<Group>(`/groups/${editing.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        })
      }
      return apiRequest<Group>('/groups', {
        method: 'POST',
        body: JSON.stringify(payload),
      })
    },
    onSuccess: () => {
      toast.success(editing ? 'Группа обновлена' : 'Группа создана')
      setModalOpen(false)
      void queryClient.invalidateQueries({ queryKey: ['groups'] })
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : 'Ошибка сохранения'),
  })

  const deleteMutation = useMutation({
    mutationFn: (id: number) => apiRequest(`/groups/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      toast.success('Группа удалена')
      setDeleteId(null)
      void queryClient.invalidateQueries({ queryKey: ['groups'] })
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : 'Ошибка удаления'),
  })

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Академические группы</h2>
          <p className="text-sm text-slate-500 mt-1">
            Управление потоками и учебными группами для записи на дисциплины
          </p>
        </div>
        <Button onClick={openCreate}>
          <Plus className="w-4 h-4" />
          Создать группу
        </Button>
      </div>

      {isLoading ? (
        <Skeleton className="h-72" />
      ) : groups.length === 0 ? (
        <EmptyState
          icon={<Layers className="w-6 h-6" />}
          title="Нет групп"
          description="Создайте первую академическую группу."
          action={<Button onClick={openCreate}>Создать группу</Button>}
        />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-100 bg-slate-50 text-xs text-slate-500 uppercase">
                  <th className="text-left px-5 py-3 font-semibold">Шифр группы</th>
                  <th className="text-left px-5 py-3 font-semibold">Факультет / Школа</th>
                  <th className="text-left px-5 py-3 font-semibold">Курс</th>
                  <th className="text-left px-5 py-3 font-semibold">Студентов</th>
                  <th className="text-right px-5 py-3 font-semibold">Действия</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {groups.map((g) => (
                  <tr key={g.id} className="hover:bg-slate-50/70">
                    <td className="px-5 py-4 font-mono font-bold text-blue-700">{g.name}</td>
                    <td className="px-5 py-4 text-slate-700">{g.faculty || '—'}</td>
                    <td className="px-5 py-4">
                      <Badge>{g.course_year} курс</Badge>
                    </td>
                    <td className="px-5 py-4 font-mono text-slate-700">{g.student_count}</td>
                    <td className="px-5 py-4 text-right">
                      <div className="inline-flex items-center gap-1">
                        <Button variant="ghost" size="sm" onClick={() => openEdit(g)}>
                          <Pencil className="w-4 h-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => setDeleteId(g.id)}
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
        title={editing ? 'Редактировать группу' : 'Новая группа'}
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
              <Label>Название / Шифр</Label>
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="CS-2401"
                required
              />
            </div>
            <div>
              <Label>Курс обучения</Label>
              <Input
                type="number"
                min={1}
                max={6}
                value={courseYear}
                onChange={(e) => setCourseYear(Number(e.target.value))}
                required
              />
            </div>
          </div>
          <div>
            <Label>Факультет / Школа</Label>
            <Input
              value={faculty}
              onChange={(e) => setFaculty(e.target.value)}
              placeholder="Факультет информационных технологий"
            />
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
        title="Удалить группу?"
        description="Студенты этой группы останутся в системе без привязки к группе."
        confirmLabel="Удалить"
        loading={deleteMutation.isPending}
        onConfirm={() => deleteId && deleteMutation.mutate(deleteId)}
      />
    </div>
  )
}
