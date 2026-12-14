import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { GraduationCap, Lock, Mail, ShieldCheck, Sparkles, User as UserIcon } from 'lucide-react'
import { toast } from 'sonner'
import { useAuth } from '@/context/useAuth'
import { apiRequest } from '@/lib/api'
import { Button } from '@/components/ui/Button'
import { Input, Label } from '@/components/ui/Input'

interface PublicGroup {
  id: number
  name: string
  faculty?: string | null
}

function homeByRole(role: string): string {
  if (role === 'admin') return '/admin/dashboard'
  if (role === 'teacher') return '/teacher/courses'
  return '/student/dashboard'
}

export default function LoginPage() {
  const { login, register } = useAuth()
  const navigate = useNavigate()
  const [mode, setMode] = useState<'login' | 'register'>('login')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [regFullName, setRegFullName] = useState('')
  const [regUsername, setRegUsername] = useState('')
  const [regEmail, setRegEmail] = useState('')
  const [regPassword, setRegPassword] = useState('')
  const [regConfirm, setRegConfirm] = useState('')
  const [regGroupId, setRegGroupId] = useState<string>('')
  const [groups, setGroups] = useState<PublicGroup[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (mode !== 'register') return
    let active = true
    apiRequest<PublicGroup[]>('/auth/groups')
      .then((list) => {
        if (active) setGroups(list)
      })
      .catch(() => {
        if (active) setGroups([])
      })
    return () => {
      active = false
    }
  }, [mode])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!username.trim() || !password) {
      setError('Введите логин и пароль.')
      return
    }
    setLoading(true)
    setError('')
    try {
      const user = await login(username.trim(), password)
      toast.success(`Добро пожаловать, ${user.full_name}`)
      navigate(homeByRole(user.role), { replace: true })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка входа в систему')
    } finally {
      setLoading(false)
    }
  }

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault()
    if (regFullName.trim().length < 2) {
      setError('Укажите ФИО (минимум 2 символа).')
      return
    }
    if (regUsername.trim().length < 3) {
      setError('Логин должен содержать минимум 3 символа.')
      return
    }
    if (regPassword.length < 6) {
      setError('Пароль должен содержать минимум 6 символов.')
      return
    }
    if (regPassword !== regConfirm) {
      setError('Пароли не совпадают.')
      return
    }

    setLoading(true)
    setError('')
    try {
      const user = await register({
        username: regUsername.trim(),
        full_name: regFullName.trim(),
        email: regEmail.trim() || undefined,
        password: regPassword,
        group_id: regGroupId ? Number(regGroupId) : null,
      })
      toast.success(`Аккаунт создан. Добро пожаловать, ${user.full_name}`)
      navigate(homeByRole(user.role), { replace: true })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось завершить регистрацию')
    } finally {
      setLoading(false)
    }
  }

  const switchMode = (next: 'login' | 'register') => {
    setMode(next)
    setError('')
  }

  const fillDemo = (u: string, p: string) => {
    setUsername(u)
    setPassword(p)
    setError('')
  }

  return (
    <div className="min-h-screen grid lg:grid-cols-2 bg-slate-50">
      {/* Left Brand Panel */}
      <div className="hidden lg:flex flex-col justify-between bg-slate-950 text-white p-12 relative overflow-hidden">
        <div className="absolute -top-24 -right-24 w-96 h-96 rounded-full bg-blue-600/20 blur-3xl pointer-events-none" />
        <div className="absolute -bottom-24 -left-24 w-96 h-96 rounded-full bg-indigo-600/20 blur-3xl pointer-events-none" />

        <div className="relative z-10 flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-blue-600 flex items-center justify-center shadow-lg">
            <GraduationCap className="w-5 h-5" />
          </div>
          <div>
            <span className="text-lg font-bold tracking-tight">ProctorAI LMS</span>
            <p className="text-xs text-slate-400 font-mono">Академическая платформа · 2026</p>
          </div>
        </div>

        <div className="relative z-10 max-w-lg space-y-6">
          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-slate-900 border border-slate-800 text-xs text-blue-300">
            <Sparkles className="w-3.5 h-3.5" />
            Цифровой университет нового поколения
          </div>
          <h2 className="text-4xl font-extrabold tracking-tight leading-tight">
            Учебные курсы, рубежный контроль и честный AI-прокторинг
          </h2>
          <p className="text-slate-400 text-base leading-relaxed">
            Единый академический портал: дисциплины с кредитами ECTS,
            интерактивные лекции, онлайн-тестирование с контролем позы, речи и переключений вкладок.
          </p>

          <div className="grid grid-cols-3 gap-4 pt-4">
            <div className="p-4 rounded-xl bg-slate-900/80 border border-slate-800">
              <p className="text-2xl font-bold font-mono text-blue-400">CV + NLP</p>
              <p className="text-xs text-slate-400 mt-1">YOLO11 &amp; Whisper</p>
            </div>
            <div className="p-4 rounded-xl bg-slate-900/80 border border-slate-800">
              <p className="text-2xl font-bold font-mono text-emerald-400">A – F</p>
              <p className="text-xs text-slate-400 mt-1">Транскрипт и GPA</p>
            </div>
            <div className="p-4 rounded-xl bg-slate-900/80 border border-slate-800">
              <p className="text-2xl font-bold font-mono text-amber-400">3 роли</p>
              <p className="text-xs text-slate-400 mt-1">Студент / Преп / Админ</p>
            </div>
          </div>
        </div>

        <div className="relative z-10 flex items-center gap-2 text-xs text-slate-500">
          <ShieldCheck className="w-4 h-4 text-emerald-500" />
          Защищённое соединение JWT · Офис регистратора ProctorAI
        </div>
      </div>

      {/* Right Login Card */}
      <div className="flex flex-col items-center justify-center p-6 sm:p-10">
        <div className="w-full max-w-md">
          <div className="flex lg:hidden items-center gap-2.5 mb-8 justify-center">
            <div className="w-9 h-9 rounded-xl bg-blue-600 text-white flex items-center justify-center">
              <GraduationCap className="w-5 h-5" />
            </div>
            <span className="text-xl font-bold text-slate-900">ProctorAI LMS</span>
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl shadow-sm p-8">
            <div className="grid grid-cols-2 p-1 rounded-xl bg-slate-100 mb-6">
              <button
                type="button"
                onClick={() => switchMode('login')}
                className={`py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  mode === 'login'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                Вход
              </button>
              <button
                type="button"
                onClick={() => switchMode('register')}
                className={`py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  mode === 'register'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                Регистрация
              </button>
            </div>

            {mode === 'login' ? (
              <>
                <div className="mb-6">
                  <h1 className="text-2xl font-bold text-slate-900">Вход в портал</h1>
                  <p className="text-sm text-slate-500 mt-1">
                    Введите логин (или email) и пароль вашей учётной записи
                  </p>
                </div>

                <form onSubmit={handleSubmit} className="space-y-4" noValidate>
                  <div>
                    <Label htmlFor="login-username">Логин или Email</Label>
                    <div className="relative">
                      <UserIcon className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                      <Input
                        id="login-username"
                        type="text"
                        value={username}
                        onChange={(e) => {
                          setUsername(e.target.value)
                          setError('')
                        }}
                        placeholder="student1"
                        className="pl-10"
                        autoComplete="username"
                        required
                      />
                    </div>
                  </div>

                  <div>
                    <Label htmlFor="login-password">Пароль</Label>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                      <Input
                        id="login-password"
                        type="password"
                        value={password}
                        onChange={(e) => {
                          setPassword(e.target.value)
                          setError('')
                        }}
                        placeholder="••••••••"
                        className="pl-10"
                        autoComplete="current-password"
                        required
                      />
                    </div>
                  </div>

                  {error && (
                    <div
                      role="alert"
                      className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs text-rose-700"
                    >
                      {error}
                    </div>
                  )}

                  <Button type="submit" loading={loading} className="w-full h-11 text-sm">
                    Войти в систему
                  </Button>
                </form>

                <div className="mt-7 pt-5 border-t border-slate-100">
                  <p className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider mb-2.5">
                    Быстрый вход (Демо-аккаунты)
                  </p>
                  <div className="grid grid-cols-3 gap-2">
                    <button
                      type="button"
                      onClick={() => fillDemo('student1', 'student123')}
                      className="px-2.5 py-2 rounded-lg border border-slate-200 bg-slate-50 hover:bg-blue-50 hover:border-blue-200 text-xs font-medium text-slate-700 transition-colors cursor-pointer"
                    >
                      Студент
                    </button>
                    <button
                      type="button"
                      onClick={() => fillDemo('teacher', 'teacher123')}
                      className="px-2.5 py-2 rounded-lg border border-slate-200 bg-slate-50 hover:bg-blue-50 hover:border-blue-200 text-xs font-medium text-slate-700 transition-colors cursor-pointer"
                    >
                      Преподаватель
                    </button>
                    <button
                      type="button"
                      onClick={() => fillDemo('admin', 'adminpassword')}
                      className="px-2.5 py-2 rounded-lg border border-slate-200 bg-slate-50 hover:bg-blue-50 hover:border-blue-200 text-xs font-medium text-slate-700 transition-colors cursor-pointer"
                    >
                      Админ
                    </button>
                  </div>
                </div>
              </>
            ) : (
              <>
                <div className="mb-5">
                  <h1 className="text-2xl font-bold text-slate-900">Регистрация студента</h1>
                  <p className="text-sm text-slate-500 mt-1">
                    Создайте учётную запись для доступа к курсам и экзаменам
                  </p>
                </div>

                <form onSubmit={handleRegister} className="space-y-3.5" noValidate>
                  <div>
                    <Label htmlFor="reg-fullname">ФИО</Label>
                    <Input
                      id="reg-fullname"
                      type="text"
                      value={regFullName}
                      onChange={(e) => {
                        setRegFullName(e.target.value)
                        setError('')
                      }}
                      placeholder="Иванов Иван"
                      required
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <Label htmlFor="reg-username">Логин</Label>
                      <Input
                        id="reg-username"
                        type="text"
                        value={regUsername}
                        onChange={(e) => {
                          setRegUsername(e.target.value)
                          setError('')
                        }}
                        placeholder="ivanov_i"
                        autoComplete="username"
                        required
                      />
                    </div>
                    <div>
                      <Label htmlFor="reg-group">Учебная группа</Label>
                      <select
                        id="reg-group"
                        value={regGroupId}
                        onChange={(e) => setRegGroupId(e.target.value)}
                        className="w-full h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                      >
                        <option value="">Без группы</option>
                        {groups.map((g) => (
                          <option key={g.id} value={g.id}>
                            {g.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div>
                    <Label htmlFor="reg-email">Email (необязательно)</Label>
                    <div className="relative">
                      <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                      <Input
                        id="reg-email"
                        type="email"
                        value={regEmail}
                        onChange={(e) => {
                          setRegEmail(e.target.value)
                          setError('')
                        }}
                        placeholder="student@proctorai.edu.kz"
                        className="pl-10"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <Label htmlFor="reg-password">Пароль</Label>
                      <Input
                        id="reg-password"
                        type="password"
                        value={regPassword}
                        onChange={(e) => {
                          setRegPassword(e.target.value)
                          setError('')
                        }}
                        placeholder="От 6 символов"
                        autoComplete="new-password"
                        required
                      />
                    </div>
                    <div>
                      <Label htmlFor="reg-confirm">Повторите пароль</Label>
                      <Input
                        id="reg-confirm"
                        type="password"
                        value={regConfirm}
                        onChange={(e) => {
                          setRegConfirm(e.target.value)
                          setError('')
                        }}
                        placeholder="••••••••"
                        autoComplete="new-password"
                        required
                      />
                    </div>
                  </div>

                  {error && (
                    <div
                      role="alert"
                      className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs text-rose-700"
                    >
                      {error}
                    </div>
                  )}

                  <Button type="submit" loading={loading} className="w-full h-11 text-sm">
                    Зарегистрироваться
                  </Button>
                </form>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
