import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useParams } from 'react-router-dom'
import * as Tabs from '@radix-ui/react-tabs'
import {
  ArrowLeft,
  BarChart3,
  Eye,
  EyeOff,
  FileText,
  Pencil,
  Plus,
  ShieldCheck,
  Trash2,
  UploadCloud,
  Video,
} from 'lucide-react'
import { toast } from 'sonner'
import { apiRequest, uploadFileWithProgress } from '@/lib/api'
import { formatDate, getExamTypeLabel } from '@/lib/utils'
import type { CourseDetailResponse, Lecture, MediaType } from '@/types/api'
import { Badge, Card, EmptyState, Skeleton } from '@/components/ui/Primitives'
import { Button } from '@/components/ui/Button'
import { ConfirmDialog, Modal } from '@/components/ui/Modal'
import { Input, Label, Textarea } from '@/components/ui/Input'

export default function TeacherCourseManagePage() {
  const { courseId } = useParams<{ courseId: string }>()
  const queryClient = useQueryClient()

  const { data, isLoading } = useQuery({
    queryKey: ['course-detail', courseId],
    queryFn: () => apiRequest<CourseDetailResponse>(`/courses/${courseId}`),
    enabled: Boolean(courseId),
  })

  // Lecture modal state
  const [lectureModalOpen, setLectureModalOpen] = useState(false)
  const [editingLecture, setEditingLecture] = useState<Lecture | null>(null)
  const [lecTitle, setLecTitle] = useState('')
  const [lecDesc, setLecDesc] = useState('')
  const [lecUrl, setLecUrl] = useState('')
  const [lecMediaType, setLecMediaType] = useState<MediaType>('video')
  const [lecOrder, setLecOrder] = useState(0)
  const [lecFile, setLecFile] = useState<File | null>(null)
  const [uploadPct, setUploadPct] = useState<number | null>(null)
  const [savingLecture, setSavingLecture] = useState(false)

  // Delete dialogs
  const [deleteLectureId, setDeleteLectureId] = useState<number | null>(null)
  const [deleteExamId, setDeleteExamId] = useState<number | null>(null)

  const openNewLecture = () => {
    setEditingLecture(null)
    setLecTitle('')
    setLecDesc('')
    setLecUrl('')
    setLecMediaType('video')
    setLecOrder((data?.lectures.length || 0) + 1)
    setLecFile(null)
    setUploadPct(null)
    setLectureModalOpen(true)
  }

  const openEditLecture = (lec: Lecture) => {
    setEditingLecture(lec)
    setLecTitle(lec.title)
    setLecDesc(lec.description || '')
    setLecUrl(lec.media_url)
    setLecMediaType(lec.media_type)
    setLecOrder(lec.order_index)
    setLecFile(null)
    setUploadPct(null)
    setLectureModalOpen(true)
  }

  const handleSaveLecture = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!courseId) return
    if (!lecTitle.trim()) {
      toast.error('Введите название лекции')
      return
    }
    if (!lecFile && !lecUrl.trim()) {
      toast.error('Загрузите файл или укажите ссылку на материал')
      return
    }

    setSavingLecture(true)
    try {
      let finalUrl = lecUrl.trim()
      let finalType: MediaType = lecMediaType
      if (lecFile) {
        const uploaded = await uploadFileWithProgress(lecFile, (pct) => setUploadPct(pct))
        finalUrl = uploaded.url
        finalType = uploaded.media_type
      }

      if (editingLecture) {
        await apiRequest(`/lectures/${editingLecture.id}`, {
          method: 'PUT',
          body: JSON.stringify({
            title: lecTitle.trim(),
            description: lecDesc.trim(),
            media_url: finalUrl,
            media_type: finalType,
            order_index: Number(lecOrder),
          }),
        })
        toast.success('Лекция обновлена')
      } else {
        await apiRequest('/lectures', {
          method: 'POST',
          body: JSON.stringify({
            course_id: Number(courseId),
            title: lecTitle.trim(),
            description: lecDesc.trim(),
            media_url: finalUrl,
            media_type: finalType,
            order_index: Number(lecOrder),
          }),
        })
        toast.success('Лекция опубликована')
      }

      void queryClient.invalidateQueries({ queryKey: ['course-detail', courseId] })
      void queryClient.invalidateQueries({ queryKey: ['courses'] })
      setLectureModalOpen(false)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Не удалось сохранить лекцию')
    } finally {
      setSavingLecture(false)
      setUploadPct(null)
    }
  }

  const deleteLectureMutation = useMutation({
    mutationFn: (id: number) => apiRequest(`/lectures/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      toast.success('Лекция удалена')
      setDeleteLectureId(null)
      void queryClient.invalidateQueries({ queryKey: ['course-detail', courseId] })
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : 'Ошибка удаления'),
  })

  const deleteExamMutation = useMutation({
    mutationFn: (id: number) => apiRequest(`/exams/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      toast.success('Экзамен удалён')
      setDeleteExamId(null)
      void queryClient.invalidateQueries({ queryKey: ['course-detail', courseId] })
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : 'Ошибка удаления'),
  })

  const togglePublishMutation = useMutation({
    mutationFn: ({ id, isPublished }: { id: number; isPublished: boolean }) =>
      apiRequest(`/exams/${id}`, {
        method: 'PUT',
        body: JSON.stringify({ is_published: isPublished }),
      }),
    onSuccess: () => {
      toast.success('Статус публикации обновлён')
      void queryClient.invalidateQueries({ queryKey: ['course-detail', courseId] })
    },
  })

  if (isLoading) return <Skeleton className="h-96" />
  if (!data) return null

  const { course, lectures, exams } = data

  return (
    <div className="space-y-6">
      <Link
        to="/teacher/courses"
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-slate-900"
      >
        <ArrowLeft className="w-3.5 h-3.5" />
        Все дисциплины
      </Link>

      <Card className="p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2 mb-2">
            <span className="px-2.5 py-1 rounded-lg bg-blue-50 text-blue-700 border border-blue-100 font-mono text-xs font-bold">
              {course.code}
            </span>
            <Badge>{course.credits} ECTS</Badge>
            {course.groups.map((g) => (
              <Badge key={g.id} className="font-mono">
                {g.name}
              </Badge>
            ))}
          </div>
          <h2 className="text-2xl font-bold text-slate-900">{course.title}</h2>
          {course.description && (
            <p className="text-sm text-slate-500 mt-1 max-w-2xl">{course.description}</p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <Button variant="outline" onClick={openNewLecture}>
            <Plus className="w-4 h-4" />
            Добавить лекцию
          </Button>
          <Link to={`/teacher/exams/new?courseId=${course.id}`}>
            <Button>
              <Plus className="w-4 h-4" />
              Создать экзамен
            </Button>
          </Link>
        </div>
      </Card>

      <Tabs.Root defaultValue="exams" className="space-y-4">
        <Tabs.List className="inline-flex p-1 rounded-xl bg-white border border-slate-200 gap-1">
          <Tabs.Trigger
            value="exams"
            className="px-4 py-2 rounded-lg text-xs font-semibold text-slate-600 data-[state=active]:bg-blue-600 data-[state=active]:text-white cursor-pointer"
          >
            Экзамены и тесты ({exams.length})
          </Tabs.Trigger>
          <Tabs.Trigger
            value="lectures"
            className="px-4 py-2 rounded-lg text-xs font-semibold text-slate-600 data-[state=active]:bg-blue-600 data-[state=active]:text-white cursor-pointer"
          >
            Лекции и материалы ({lectures.length})
          </Tabs.Trigger>
        </Tabs.List>

        <Tabs.Content value="exams">
          {exams.length === 0 ? (
            <EmptyState
              icon={<FileText className="w-6 h-6" />}
              title="Нет экзаменов"
              description="Создайте тест или рубежный контроль для этой дисциплины."
              action={
                <Link to={`/teacher/exams/new?courseId=${course.id}`}>
                  <Button>Создать экзамен</Button>
                </Link>
              }
            />
          ) : (
            <Card className="overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-slate-100 bg-slate-50 text-xs text-slate-500 uppercase">
                      <th className="text-left px-5 py-3 font-semibold">Название</th>
                      <th className="text-left px-5 py-3 font-semibold">Тип</th>
                      <th className="text-left px-5 py-3 font-semibold">Параметры</th>
                      <th className="text-left px-5 py-3 font-semibold">Статус</th>
                      <th className="text-right px-5 py-3 font-semibold">Действия</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {exams.map((ex) => (
                      <tr key={ex.id} className="hover:bg-slate-50/70">
                        <td className="px-5 py-4">
                          <p className="font-semibold text-slate-900">{ex.title}</p>
                          <p className="text-xs text-slate-400">
                            Создан {formatDate(ex.created_at)} · Вопросов: {ex.questions_count}
                          </p>
                        </td>
                        <td className="px-5 py-4">
                          <Badge>{getExamTypeLabel(ex.exam_type)}</Badge>
                        </td>
                        <td className="px-5 py-4 text-xs text-slate-600 space-y-0.5">
                          <p>{ex.duration_minutes} мин · Порог {ex.passing_score}%</p>
                          <p className="flex items-center gap-1 text-slate-500">
                            {ex.proctoring_enabled ? (
                              <>
                                <ShieldCheck className="w-3.5 h-3.5 text-blue-600" /> AI-Прокторинг
                              </>
                            ) : (
                              'Без прокторинга'
                            )}
                          </p>
                        </td>
                        <td className="px-5 py-4">
                          <button
                            type="button"
                            onClick={() =>
                              togglePublishMutation.mutate({
                                id: ex.id,
                                isPublished: !ex.is_published,
                              })
                            }
                            className="cursor-pointer"
                          >
                            {ex.is_published ? (
                              <Badge className="bg-emerald-50 text-emerald-700 border-emerald-200">
                                <Eye className="w-3 h-3" /> Опубликован
                              </Badge>
                            ) : (
                              <Badge className="bg-slate-100 text-slate-600 border-slate-200">
                                <EyeOff className="w-3 h-3" /> Черновик
                              </Badge>
                            )}
                          </button>
                        </td>
                        <td className="px-5 py-4 text-right">
                          <div className="inline-flex items-center gap-1">
                            <Link to={`/teacher/exams/${ex.id}/analytics`}>
                              <Button variant="ghost" size="sm" title="Психометрика и качество заданий">
                                <BarChart3 className="w-4 h-4 text-blue-600" />
                              </Button>
                            </Link>
                            <Link to={`/teacher/exams/${ex.id}/edit`}>
                              <Button variant="ghost" size="sm" title="Редактировать">
                                <Pencil className="w-4 h-4" />
                              </Button>
                            </Link>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => setDeleteExamId(ex.id)}
                              className="text-rose-600 hover:bg-rose-50"
                              title="Удалить"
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
        </Tabs.Content>

        <Tabs.Content value="lectures">
          {lectures.length === 0 ? (
            <EmptyState
              icon={<Video className="w-6 h-6" />}
              title="Нет загруженных лекций"
              description="Загрузите видеолекцию, изображение или PDF-конспект."
              action={<Button onClick={openNewLecture}>Добавить лекцию</Button>}
            />
          ) : (
            <Card className="overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-slate-100 bg-slate-50 text-xs text-slate-500 uppercase">
                      <th className="text-left px-5 py-3 font-semibold">№</th>
                      <th className="text-left px-5 py-3 font-semibold">Название</th>
                      <th className="text-left px-5 py-3 font-semibold">Формат</th>
                      <th className="text-left px-5 py-3 font-semibold">Дата</th>
                      <th className="text-right px-5 py-3 font-semibold">Действия</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {lectures.map((lec) => (
                      <tr key={lec.id} className="hover:bg-slate-50/70">
                        <td className="px-5 py-4 font-mono text-xs text-slate-500">
                          {lec.order_index}
                        </td>
                        <td className="px-5 py-4">
                          <p className="font-semibold text-slate-900">{lec.title}</p>
                          {lec.description && (
                            <p className="text-xs text-slate-500 max-w-md truncate">
                              {lec.description}
                            </p>
                          )}
                        </td>
                        <td className="px-5 py-4">
                          <Badge className="uppercase font-mono">{lec.media_type}</Badge>
                        </td>
                        <td className="px-5 py-4 text-xs text-slate-500">
                          {formatDate(lec.created_at)}
                        </td>
                        <td className="px-5 py-4 text-right">
                          <div className="inline-flex items-center gap-1">
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => openEditLecture(lec)}
                              title="Редактировать"
                            >
                              <Pencil className="w-4 h-4" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => setDeleteLectureId(lec.id)}
                              className="text-rose-600 hover:bg-rose-50"
                              title="Удалить"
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
        </Tabs.Content>
      </Tabs.Root>

      {/* Lecture Modal */}
      <Modal
        open={lectureModalOpen}
        onOpenChange={setLectureModalOpen}
        title={editingLecture ? 'Редактировать лекцию' : 'Новая лекция'}
        description="Поддерживаются видео (MP4/WEBM), ссылки YouTube/Vimeo, презентации PDF и изображения"
      >
        <form onSubmit={handleSaveLecture} className="space-y-4">
          <div className="grid grid-cols-3 gap-3">
            <div className="col-span-2">
              <Label>Название лекции</Label>
              <Input
                value={lecTitle}
                onChange={(e) => setLecTitle(e.target.value)}
                placeholder="Лекция 1. Введение..."
                required
              />
            </div>
            <div>
              <Label>Порядковый №</Label>
              <Input
                type="number"
                min={0}
                value={lecOrder}
                onChange={(e) => setLecOrder(Number(e.target.value))}
              />
            </div>
          </div>

          <div>
            <Label>Описание</Label>
            <Textarea
              rows={2}
              value={lecDesc}
              onChange={(e) => setLecDesc(e.target.value)}
              placeholder="Краткое содержание лекции..."
            />
          </div>

          <div>
            <Label>Загрузить новый файл (в S3)</Label>
            <input
              type="file"
              accept="video/*,application/pdf,image/*"
              onChange={(e) => setLecFile(e.target.files?.[0] || null)}
              className="block w-full text-xs text-slate-600 file:mr-3 file:py-2 file:px-4 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-blue-50 file:text-blue-700 hover:file:bg-blue-100 cursor-pointer"
            />
          </div>

          <div>
            <Label>Или ссылка (YouTube, Vimeo, прямой URL на MP4/PDF)</Label>
            <Input
              value={lecUrl}
              onChange={(e) => setLecUrl(e.target.value)}
              placeholder="https://youtu.be/... или https://..."
            />
          </div>

          {uploadPct !== null && (
            <div>
              <div className="flex justify-between text-xs text-slate-500 mb-1">
                <span>Загрузка файла...</span>
                <span className="font-mono">{uploadPct}%</span>
              </div>
              <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                <div
                  className="h-full bg-blue-600 transition-all"
                  style={{ width: `${uploadPct}%` }}
                />
              </div>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setLectureModalOpen(false)}>
              Отмена
            </Button>
            <Button type="submit" loading={savingLecture}>
              <UploadCloud className="w-4 h-4" />
              {editingLecture ? 'Сохранить' : 'Опубликовать'}
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={deleteLectureId !== null}
        onOpenChange={(open) => !open && setDeleteLectureId(null)}
        title="Удалить лекцию?"
        description="Материал лекции и прогресс просмотра студентов по ней будут удалены."
        confirmLabel="Удалить"
        loading={deleteLectureMutation.isPending}
        onConfirm={() => deleteLectureId && deleteLectureMutation.mutate(deleteLectureId)}
      />

      <ConfirmDialog
        open={deleteExamId !== null}
        onOpenChange={(open) => !open && setDeleteExamId(null)}
        title="Удалить экзамен?"
        description="Будут удалены все вопросы, попытки студентов и отчёты прокторинга по этому экзамену."
        confirmLabel="Удалить"
        loading={deleteExamMutation.isPending}
        onConfirm={() => deleteExamId && deleteExamMutation.mutate(deleteExamId)}
      />
    </div>
  )
}
