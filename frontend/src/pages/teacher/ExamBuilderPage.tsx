import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { ArrowLeft, CheckCircle2, Circle, Pencil, Plus, Save, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { apiRequest, uploadFileWithProgress } from '@/lib/api'
import type { Course, ExamAdmin, ExamType, QuestionAdmin } from '@/types/api'
import { Badge, Card, CardHeader, Skeleton } from '@/components/ui/Primitives'
import { Button } from '@/components/ui/Button'
import { Input, Label, Textarea } from '@/components/ui/Input'

interface LocalQuestion {
  id?: number
  localKey: string
  text: string
  options: string[]
  correct_option_index: number
  media_url?: string | null
  pendingFile?: File | null
  points: number
}

function makeEmptyQuestion(): LocalQuestion {
  return {
    localKey: `${Date.now()}-${Math.random()}`,
    text: '',
    options: ['', '', '', ''],
    correct_option_index: 0,
    media_url: '',
    pendingFile: null,
    points: 1,
  }
}

export default function ExamBuilderPage() {
  const { examId } = useParams<{ examId: string }>()
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const isEdit = Boolean(examId)

  const { data: courses = [] } = useQuery({
    queryKey: ['courses'],
    queryFn: () => apiRequest<Course[]>('/courses'),
  })

  const { data: existingExam, isLoading: loadingExam } = useQuery({
    queryKey: ['exam-admin', examId],
    queryFn: () => apiRequest<ExamAdmin>(`/exams/${examId}`),
    enabled: isEdit,
  })

  const [courseId, setCourseId] = useState<number>(
    Number(searchParams.get('courseId')) || 0
  )
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [examType, setExamType] = useState<ExamType>('quiz')
  const [durationMinutes, setDurationMinutes] = useState(30)
  const [passingScore, setPassingScore] = useState(50)
  const [maxAttempts, setMaxAttempts] = useState(1)
  const [proctoringEnabled, setProctoringEnabled] = useState(true)
  const [shuffleQuestions, setShuffleQuestions] = useState(false)
  const [isPublished, setIsPublished] = useState(true)

  const [questions, setQuestions] = useState<LocalQuestion[]>([])
  const [draft, setDraft] = useState<LocalQuestion>(() => makeEmptyQuestion())
  const [editingLocalKey, setEditingLocalKey] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [hydratedId, setHydratedId] = useState<number | null>(null)

  useEffect(() => {
    if (!isEdit && courseId === 0 && courses.length > 0) {
      setCourseId(courses[0].id)
    }
  }, [isEdit, courseId, courses])

  useEffect(() => {
    if (existingExam && hydratedId !== existingExam.id) {
      setCourseId(existingExam.course_id)
      setTitle(existingExam.title)
      setDescription(existingExam.description || '')
      setExamType(existingExam.exam_type)
      setDurationMinutes(existingExam.duration_minutes)
      setPassingScore(existingExam.passing_score)
      setMaxAttempts(existingExam.max_attempts)
      setProctoringEnabled(existingExam.proctoring_enabled)
      setShuffleQuestions(existingExam.shuffle_questions)
      setIsPublished(existingExam.is_published)
      setQuestions(
        existingExam.questions.map((q, idx) => ({
          id: q.id,
          localKey: `existing-${q.id || idx}`,
          text: q.text,
          options: q.options.length >= 2 ? [...q.options] : ['', '', '', ''],
          correct_option_index: q.correct_option_index,
          media_url: q.media_url || '',
          pendingFile: null,
          points: q.points || 1,
        }))
      )
      setHydratedId(existingExam.id)
    }
  }, [existingExam, hydratedId])

  const saveDraftQuestion = () => {
    if (!draft.text.trim()) {
      toast.error('Введите текст вопроса')
      return
    }
    const cleanOptions = draft.options.map((o) => o.trim())
    if (cleanOptions.some((o) => !o)) {
      toast.error('Заполните все варианты ответа')
      return
    }

    const updatedQ: LocalQuestion = {
      ...draft,
      text: draft.text.trim(),
      options: cleanOptions,
    }

    if (editingLocalKey) {
      setQuestions((prev) =>
        prev.map((item) => (item.localKey === editingLocalKey ? updatedQ : item))
      )
      setEditingLocalKey(null)
      toast.success('Вопрос обновлён')
    } else {
      setQuestions((prev) => [...prev, updatedQ])
      toast.success('Вопрос добавлен в список')
    }
    setDraft(makeEmptyQuestion())
  }

  const startEditQuestion = (q: LocalQuestion) => {
    setEditingLocalKey(q.localKey)
    setDraft({ ...q, options: [...q.options] })
  }

  const removeQuestion = (localKey: string) => {
    setQuestions((prev) => prev.filter((q) => q.localKey !== localKey))
    if (editingLocalKey === localKey) {
      setEditingLocalKey(null)
      setDraft(makeEmptyQuestion())
    }
  }

  const handleSaveExam = async () => {
    if (!courseId) {
      toast.error('Выберите дисциплину')
      return
    }
    if (!title.trim()) {
      toast.error('Введите название экзамена')
      return
    }
    if (questions.length === 0) {
      toast.error('Добавьте хотя бы один вопрос')
      return
    }

    setSaving(true)
    try {
      const preparedQuestions: QuestionAdmin[] = []
      for (let i = 0; i < questions.length; i += 1) {
        const q = questions[i]
        let mediaUrl = q.media_url || null
        if (q.pendingFile) {
          const uploaded = await uploadFileWithProgress(q.pendingFile)
          mediaUrl = uploaded.url
        }
        preparedQuestions.push({
          ...(q.id ? { id: q.id } : {}),
          text: q.text,
          options: q.options,
          correct_option_index: q.correct_option_index,
          media_url: mediaUrl || null,
          points: q.points,
          order_index: i,
        })
      }

      const payload = {
        course_id: courseId,
        title: title.trim(),
        description: description.trim(),
        exam_type: examType,
        duration_minutes: Number(durationMinutes),
        passing_score: Number(passingScore),
        max_attempts: Number(maxAttempts),
        proctoring_enabled: proctoringEnabled,
        shuffle_questions: shuffleQuestions,
        is_published: isPublished,
        questions: preparedQuestions,
      }

      if (isEdit && examId) {
        await apiRequest(`/exams/${examId}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        })
        toast.success('Экзамен обновлён')
      } else {
        await apiRequest('/exams', {
          method: 'POST',
          body: JSON.stringify(payload),
        })
        toast.success('Экзамен создан')
      }

      void queryClient.invalidateQueries({ queryKey: ['course-detail', String(courseId)] })
      void queryClient.invalidateQueries({ queryKey: ['courses'] })
      navigate(`/teacher/courses/${courseId}`)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Ошибка при сохранении экзамена')
    } finally {
      setSaving(false)
    }
  }

  if (isEdit && loadingExam) return <Skeleton className="h-96" />

  const optionLabels = ['A', 'B', 'C', 'D']

  return (
    <div className="max-w-4xl mx-auto space-y-6 pb-12">
      <Link
        to={courseId ? `/teacher/courses/${courseId}` : '/teacher/courses'}
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-slate-900"
      >
        <ArrowLeft className="w-3.5 h-3.5" />
        Назад к дисциплине
      </Link>

      <Card>
        <CardHeader
          title={isEdit ? 'Редактирование экзамена' : 'Новый экзамен'}
          subtitle="Настройте параметры контроля, лимит времени и AI-прокторинг"
        />
        <div className="p-6 space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <Label>Дисциплина</Label>
              <select
                value={courseId}
                onChange={(e) => setCourseId(Number(e.target.value))}
                className="w-full h-10 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900"
              >
                {courses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.code} — {c.title}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <Label>Тип контроля</Label>
              <select
                value={examType}
                onChange={(e) => setExamType(e.target.value as ExamType)}
                className="w-full h-10 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900"
              >
                <option value="quiz">Текущий тест</option>
                <option value="midterm">Рубежный контроль (РК)</option>
                <option value="final">Итоговый экзамен</option>
              </select>
            </div>
          </div>

          <div>
            <Label>Название экзамена</Label>
            <Input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="РК1: Алгоритмы и структуры данных"
            />
          </div>

          <div>
            <Label>Инструкции для студентов</Label>
            <Textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Правила и темы, охватываемые тестированием..."
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <Label>Время (минут)</Label>
              <Input
                type="number"
                min={1}
                max={300}
                value={durationMinutes}
                onChange={(e) => setDurationMinutes(Number(e.target.value))}
              />
            </div>
            <div>
              <Label>Проходной балл (%)</Label>
              <Input
                type="number"
                min={0}
                max={100}
                value={passingScore}
                onChange={(e) => setPassingScore(Number(e.target.value))}
              />
            </div>
            <div>
              <Label>Макс. попыток</Label>
              <Input
                type="number"
                min={1}
                max={20}
                value={maxAttempts}
                onChange={(e) => setMaxAttempts(Number(e.target.value))}
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-6 pt-1">
            <label className="inline-flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={proctoringEnabled}
                onChange={(e) => setProctoringEnabled(e.target.checked)}
                className="w-4 h-4 accent-blue-600"
              />
              Включить AI-прокторинг (камера + микрофон)
            </label>
            <label className="inline-flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={shuffleQuestions}
                onChange={(e) => setShuffleQuestions(e.target.checked)}
                className="w-4 h-4 accent-blue-600"
              />
              Перемешивать вопросы
            </label>
            <label className="inline-flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={isPublished}
                onChange={(e) => setIsPublished(e.target.checked)}
                className="w-4 h-4 accent-blue-600"
              />
              Опубликован для студентов
            </label>
          </div>
        </div>
      </Card>

      {/* Question Builder */}
      <Card>
        <CardHeader
          title={editingLocalKey ? 'Редактирование вопроса' : 'Добавить вопрос'}
          subtitle="Поддерживается текст, 4 варианта ответа, вес в баллах и прикреплённое медиа"
        />
        <div className="p-6 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
            <div className="sm:col-span-3">
              <Label>Текст вопроса</Label>
              <Textarea
                rows={2}
                value={draft.text}
                onChange={(e) => setDraft({ ...draft, text: e.target.value })}
                placeholder="Введите формулировку вопроса..."
              />
            </div>
            <div>
              <Label>Баллы за вопрос</Label>
              <Input
                type="number"
                min={1}
                max={20}
                value={draft.points}
                onChange={(e) => setDraft({ ...draft, points: Number(e.target.value) || 1 })}
              />
            </div>
          </div>

          <div>
            <Label>Медиафайл к вопросу (необязательно)</Label>
            <input
              type="file"
              accept="image/*,video/*"
              onChange={(e) =>
                setDraft({ ...draft, pendingFile: e.target.files?.[0] || null })
              }
              className="block w-full text-xs text-slate-600 file:mr-3 file:py-2 file:px-4 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-slate-100 file:text-slate-700 hover:file:bg-slate-200 cursor-pointer"
            />
            {draft.media_url && !draft.pendingFile && (
              <p className="text-[11px] text-slate-400 mt-1 truncate">
                Текущий файл: {draft.media_url}
              </p>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {draft.options.map((opt, idx) => {
              const isCorrect = draft.correct_option_index === idx
              return (
                <div
                  key={idx}
                  className={`flex items-center gap-2.5 px-3 py-2 rounded-xl border ${
                    isCorrect
                      ? 'border-blue-500 bg-blue-50/40 ring-1 ring-blue-500/30'
                      : 'border-slate-200 bg-white'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setDraft({ ...draft, correct_option_index: idx })}
                    className="shrink-0 cursor-pointer"
                    title="Отметить как правильный ответ"
                  >
                    {isCorrect ? (
                      <CheckCircle2 className="w-5 h-5 text-blue-600" />
                    ) : (
                      <Circle className="w-5 h-5 text-slate-300 hover:text-slate-500" />
                    )}
                  </button>
                  <input
                    type="text"
                    value={opt}
                    onChange={(e) => {
                      const nextOpts = [...draft.options]
                      nextOpts[idx] = e.target.value
                      setDraft({ ...draft, options: nextOpts })
                    }}
                    placeholder={`Вариант ${optionLabels[idx]}`}
                    className="flex-1 bg-transparent text-sm text-slate-900 outline-none"
                  />
                </div>
              )
            })}
          </div>

          <div className="flex items-center gap-2">
            <Button type="button" variant="outline" onClick={saveDraftQuestion}>
              <Plus className="w-4 h-4" />
              {editingLocalKey ? 'Сохранить изменения вопроса' : 'Добавить вопрос'}
            </Button>
            {editingLocalKey && (
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  setEditingLocalKey(null)
                  setDraft(makeEmptyQuestion())
                }}
              >
                Отменить редактирование
              </Button>
            )}
          </div>
        </div>
      </Card>

      {/* Questions List */}
      <Card>
        <CardHeader title={`Список вопросов (${questions.length})`} />
        <div className="p-6 space-y-3">
          {questions.length === 0 ? (
            <p className="text-sm text-slate-400 italic text-center py-6">
              Вопросы пока не добавлены
            </p>
          ) : (
            questions.map((q, idx) => (
              <div
                key={q.localKey}
                className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 flex items-start justify-between gap-4"
              >
                <div className="space-y-2">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-mono font-bold text-slate-500">
                      #{idx + 1}
                    </span>
                    <Badge>{q.points} б.</Badge>
                    {(q.media_url || q.pendingFile) && (
                      <Badge className="bg-blue-50 text-blue-700 border-blue-200">
                        С медиа
                      </Badge>
                    )}
                  </div>
                  <p className="text-sm font-semibold text-slate-900">{q.text}</p>
                  <div className="flex flex-wrap gap-1.5">
                    {q.options.map((opt, j) => (
                      <span
                        key={j}
                        className={`text-xs px-2.5 py-1 rounded-lg border ${
                          j === q.correct_option_index
                            ? 'bg-emerald-50 text-emerald-800 border-emerald-200 font-semibold'
                            : 'bg-white text-slate-600 border-slate-200'
                        }`}
                      >
                        {optionLabels[j]}: {opt}
                      </span>
                    ))}
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => startEditQuestion(q)}
                    title="Редактировать вопрос"
                  >
                    <Pencil className="w-4 h-4" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => removeQuestion(q.localKey)}
                    className="text-rose-600 hover:bg-rose-50"
                    title="Удалить вопрос"
                  >
                    <Trash2 className="w-4 h-4" />
                  </Button>
                </div>
              </div>
            ))
          )}
        </div>
      </Card>

      <div className="flex justify-end">
        <Button size="lg" loading={saving} onClick={handleSaveExam} className="min-w-56">
          <Save className="w-4 h-4" />
          {isEdit ? 'Сохранить изменения экзамена' : 'Опубликовать экзамен'}
        </Button>
      </div>
    </div>
  )
}
