import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Pencil, Plus, Search, ShieldCheck, Trash2, User as UserIcon } from 'lucide-react'
import { toast } from 'sonner'
import { useAuth } from '@/context/useAuth'
import { apiRequest } from '@/lib/api'
import { getRoleLabel } from '@/lib/utils'
import type { Group, RoleType, User } from '@/types/api'
import { Badge, Card, EmptyState, Skeleton } from '@/components/ui/Primitives'
import { Button } from '@/components/ui/Button'
import { ConfirmDialog, Modal } from '@/components/ui/Modal'
import { Input, Label } from '@/components/ui/Input'

export default function UsersPage() {
  const { user: currentUser } = useAuth()
  const queryClient = useQueryClient()

  const [roleFilter, setRoleFilter] = useState('')
  const [groupFilter, setGroupFilter] = useState('')
  const [search, setSearch] = useState('')

  const [modalOpen, setModalOpen] = useState(false)
  const [editingUser, setEditingUser] = useState<User | null>(null)
  const [username, setUsername] = useState('')
  const [fullName, setFullName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [role, setRole] = useState<RoleType>('student')
  const [groupId, setGroupId] = useState<string>('')
  const [isActive, setIsActive] = useState(true)

  const [deleteId, setDeleteId] = useState<number | null>(null)

  const qs = useMemo(() => {
    const p = new URLSearchParams()
    if (roleFilter) p.set('role', roleFilter)
    if (groupFilter) p.set('group_id', groupFilter)
    if (search.trim()) p.set('search', search.trim())
    const s = p.toString()
    return s ? `?${s}` : ''
  }, [roleFilter, groupFilter, search])

  const { data: users = [], isLoading } = useQuery({
    queryKey: ['users', qs],
    queryFn: () => apiRequest<User[]>(`/users${qs}`),
  })

  const { data: groups = [] } = useQuery({
    queryKey: ['groups'],
    queryFn: () => apiRequest<Group[]>('/groups'),
  })

  const openCreate = () => {
    setEditingUser(null)
    setUsername('')
    setFullName('')
    setEmail('')
    setPassword('')
    setRole('student')
    setGroupId(groups[0] ? String(groups[0].id) : '')
    setIsActive(true)
    setModalOpen(true)
  }

  const openEdit = (u: User) => {
    setEditingUser(u)
    setUsername(u.username)
    setFullName(u.full_name)
    setEmail(u.email || '')
    setPassword('')
    setRole(u.role)
    setGroupId(u.group_id ? String(u.group_id) : '')
    setIsActive(u.is_active)
    setModalOpen(true)
  }

  const saveMutation = useMutation({
    mutationFn: async () => {
      const payload: Record<string, unknown> = {
        username: username.trim(),
        full_name: fullName.trim(),
        email: email.trim() || null,
        role,
        group_id: role === 'student' && groupId ? Number(groupId) : null,
        is_active: isActive,
      }
      if (password.trim()) {
        payload.password = password.trim()
      }

      if (editingUser) {
        return apiRequest<User>(`/users/${editingUser.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        })
      }
      return apiRequest<User>('/users', {
        method: 'POST',
        body: JSON.stringify(payload),
      })
    },
    onSuccess: () => {
      toast.success(editingUser ? 'Пользователь обновлён' : 'Пользователь создан')
      setModalOpen(false)
      void queryClient.invalidateQueries({ queryKey: ['users'] })
      void queryClient.invalidateQueries({ queryKey: ['groups'] })
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : 'Ошибка сохранения'),
  })

  const deleteMutation = useMutation({
    mutationFn: (id: number) => apiRequest(`/users/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      toast.success('Пользователь удалён')
      setDeleteId(null)
      void queryClient.invalidateQueries({ queryKey: ['users'] })
      void queryClient.invalidateQueries({ queryKey: ['groups'] })
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : 'Ошибка удаления'),
  })

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Реестр пользователей</h2>
          <p className="text-sm text-slate-500 mt-1">
            Управление студентами, преподавателями и администраторами
          </p>
        </div>
        <Button onClick={openCreate}>
          <Plus className="w-4 h-4" />
          Добавить пользователя
        </Button>
      </div>

      <Card className="p-4">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Поиск по ФИО, логину, email..."
              className="pl-9"
            />
          </div>
          <select
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value)}
            className="h-10 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700"
          >
            <option value="">Все роли</option>
            <option value="student">Студент</option>
            <option value="teacher">Преподаватель</option>
            <option value="admin">Администратор</option>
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
        </div>
      </Card>

      {isLoading ? (
        <Skeleton className="h-80" />
      ) : users.length === 0 ? (
        <EmptyState
          icon={<UserIcon className="w-6 h-6" />}
          title="Пользователи не найдены"
          description="Измените параметры поиска или добавьте новую учётную запись."
        />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-100 bg-slate-50 text-xs text-slate-500 uppercase">
                  <th className="text-left px-5 py-3 font-semibold">ФИО / Логин</th>
                  <th className="text-left px-5 py-3 font-semibold">Роль</th>
                  <th className="text-left px-5 py-3 font-semibold">Группа</th>
                  <th className="text-left px-5 py-3 font-semibold">Статус</th>
                  <th className="text-right px-5 py-3 font-semibold">Действия</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {users.map((u) => {
                  const isSelf = u.id === currentUser?.id
                  return (
                    <tr key={u.id} className="hover:bg-slate-50/70">
                      <td className="px-5 py-4">
                        <p className="font-semibold text-slate-900">
                          {u.full_name}
                          {isSelf && (
                            <span className="ml-2 text-[10px] font-bold bg-blue-50 text-blue-700 px-1.5 py-0.5 rounded uppercase">
                              Вы
                            </span>
                          )}
                        </p>
                        <p className="text-xs text-slate-500 font-mono">
                          @{u.username}
                          {u.email ? ` · ${u.email}` : ''}
                        </p>
                      </td>
                      <td className="px-5 py-4">
                        <Badge>
                          {u.role === 'admin' && <ShieldCheck className="w-3 h-3 text-blue-600" />}
                          {getRoleLabel(u.role)}
                        </Badge>
                      </td>
                      <td className="px-5 py-4 font-mono text-xs text-slate-700">
                        {u.group_name || '—'}
                      </td>
                      <td className="px-5 py-4">
                        <Badge
                          className={
                            u.is_active
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : 'bg-rose-50 text-rose-700 border-rose-200'
                          }
                        >
                          {u.is_active ? 'Активен' : 'Заблокирован'}
                        </Badge>
                      </td>
                      <td className="px-5 py-4 text-right">
                        <div className="inline-flex items-center gap-1">
                          <Button variant="ghost" size="sm" onClick={() => openEdit(u)}>
                            <Pencil className="w-4 h-4" />
                          </Button>
                          {!isSelf && (
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => setDeleteId(u.id)}
                              className="text-rose-600 hover:bg-rose-50"
                            >
                              <Trash2 className="w-4 h-4" />
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <Modal
        open={modalOpen}
        onOpenChange={setModalOpen}
        title={editingUser ? 'Редактировать пользователя' : 'Новый пользователь'}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault()
            if (!editingUser && !password.trim()) {
              toast.error('Укажите пароль для нового пользователя')
              return
            }
            saveMutation.mutate()
          }}
          className="space-y-4"
        >
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>Логин</Label>
              <Input
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="student3"
                required
              />
            </div>
            <div>
              <Label>Роль</Label>
              <select
                value={role}
                onChange={(e) => setRole(e.target.value as RoleType)}
                className="w-full h-10 rounded-lg border border-slate-200 bg-white px-3 text-sm"
              >
                <option value="student">Студент</option>
                <option value="teacher">Преподаватель</option>
                <option value="admin">Администратор</option>
              </select>
            </div>
          </div>

          <div>
            <Label>ФИО</Label>
            <Input
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Иванов Иван Иванович"
              required
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>Email (необязательно)</Label>
              <Input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="user@proctorai.edu.kz"
              />
            </div>
            <div>
              <Label>{editingUser ? 'Новый пароль (если меняете)' : 'Пароль'}</Label>
              <Input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
              />
            </div>
          </div>

          {role === 'student' && (
            <div>
              <Label>Академическая группа</Label>
              <select
                value={groupId}
                onChange={(e) => setGroupId(e.target.value)}
                className="w-full h-10 rounded-lg border border-slate-200 bg-white px-3 text-sm"
              >
                <option value="">Без группы</option>
                {groups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          {editingUser && (
            <label className="inline-flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={isActive}
                onChange={(e) => setIsActive(e.target.checked)}
                className="w-4 h-4 accent-blue-600"
              />
              Учётная запись активна
            </label>
          )}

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
        title="Удалить пользователя?"
        description="Все попытки экзаменов и логи нарушений этого пользователя будут удалены."
        confirmLabel="Удалить"
        loading={deleteMutation.isPending}
        onConfirm={() => deleteId && deleteMutation.mutate(deleteId)}
      />
    </div>
  )
}
