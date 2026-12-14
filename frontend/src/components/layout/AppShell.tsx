import { useState, type ReactNode } from 'react'
import { NavLink, useLocation, useNavigate } from 'react-router-dom'
import {
  Award,
  BarChart3,
  BookOpen,
  GraduationCap,
  Layers,
  LayoutDashboard,
  LogOut,
  Menu,
  ShieldCheck,
  User as UserIcon,
  Users,
  X,
} from 'lucide-react'
import { useAuth } from '@/context/useAuth'
import { cn, getRoleLabel } from '@/lib/utils'

interface NavItem {
  to: string
  label: string
  icon: React.ComponentType<{ className?: string }>
}

const STUDENT_NAV: NavItem[] = [
  { to: '/student/dashboard', label: 'Главная', icon: LayoutDashboard },
  { to: '/student/courses', label: 'Мои дисциплины', icon: BookOpen },
  { to: '/student/grades', label: 'Транскрипт', icon: Award },
]

const TEACHER_NAV: NavItem[] = [
  { to: '/teacher/courses', label: 'Мои дисциплины', icon: BookOpen },
  { to: '/teacher/proctoring', label: 'Центр прокторинга', icon: ShieldCheck },
]

const ADMIN_NAV: NavItem[] = [
  { to: '/admin/dashboard', label: 'Аналитика', icon: BarChart3 },
  { to: '/admin/courses', label: 'Дисциплины', icon: BookOpen },
  { to: '/admin/groups', label: 'Группы', icon: Layers },
  { to: '/admin/users', label: 'Пользователи', icon: Users },
  { to: '/teacher/proctoring', label: 'Центр прокторинга', icon: ShieldCheck },
]

function getPageTitle(pathname: string): string {
  if (pathname.includes('/student/dashboard')) return 'Панель студента'
  if (pathname.includes('/student/courses/')) return 'Дисциплина'
  if (pathname.includes('/student/courses')) return 'Мои дисциплины'
  if (pathname.includes('/student/grades')) return 'Академический транскрипт'
  if (pathname.includes('/teacher/courses/')) return 'Управление дисциплиной'
  if (pathname.includes('/teacher/courses')) return 'Дисциплины преподавателя'
  if (pathname.includes('/teacher/exams/') && pathname.includes('/analytics')) {
    return 'Психометрика и качество заданий'
  }
  if (pathname.includes('/teacher/exams/')) return 'Конструктор экзамена'
  if (pathname.includes('/teacher/proctoring/')) return 'Детали попытки и прокторинг'
  if (pathname.includes('/teacher/proctoring')) return 'Центр прокторинга'
  if (pathname.includes('/admin/dashboard')) return 'Панель администратора'
  if (pathname.includes('/admin/courses')) return 'Управление дисциплинами'
  if (pathname.includes('/admin/groups')) return 'Академические группы'
  if (pathname.includes('/admin/users')) return 'Реестр пользователей'
  if (pathname.includes('/profile')) return 'Профиль и безопасность'
  return 'ProctorAI LMS'
}

export default function AppShell({ children }: { children: ReactNode }) {
  const { user, logout } = useAuth()
  const [mobileOpen, setMobileOpen] = useState(false)
  const location = useLocation()
  const navigate = useNavigate()

  if (!user) return null

  const navItems =
    user.role === 'admin' ? ADMIN_NAV : user.role === 'teacher' ? TEACHER_NAV : STUDENT_NAV

  const handleLogout = () => {
    logout()
    navigate('/login')
  }

  const sidebarContent = (
    <div className="flex flex-col h-full bg-slate-950 text-slate-200">
      <div className="flex items-center justify-between px-5 h-16 border-b border-slate-800/80">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-blue-600 flex items-center justify-center text-white shadow-sm">
            <GraduationCap className="w-4 h-4" />
          </div>
          <div>
            <p className="text-sm font-bold text-white tracking-tight leading-none">ProctorAI</p>
            <p className="text-[10px] text-slate-400 font-mono mt-1 uppercase tracking-wider">
              Academic LMS
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          className="lg:hidden p-1.5 rounded-lg text-slate-400 hover:text-white cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <nav className="flex-1 px-3 py-5 space-y-1 overflow-y-auto">
        {navItems.map((item) => {
          const Icon = item.icon
          return (
            <NavLink
              key={item.to}
              to={item.to}
              onClick={() => setMobileOpen(false)}
              className={({ isActive }) =>
                cn(
                  'flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-all',
                  isActive
                    ? 'bg-blue-600 text-white shadow-sm'
                    : 'text-slate-400 hover:text-white hover:bg-slate-900'
                )
              }
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span>{item.label}</span>
            </NavLink>
          )
        })}
      </nav>

      <div className="p-3 border-t border-slate-800/80 space-y-1">
        <NavLink
          to="/profile"
          onClick={() => setMobileOpen(false)}
          className={({ isActive }) =>
            cn(
              'flex items-center gap-3 px-3 py-2.5 rounded-xl transition-colors',
              isActive ? 'bg-slate-800 text-white' : 'hover:bg-slate-900 text-slate-300'
            )
          }
        >
          <div className="w-8 h-8 rounded-full bg-slate-800 border border-slate-700 flex items-center justify-center shrink-0 text-blue-400">
            <UserIcon className="w-4 h-4" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold text-white truncate">{user.full_name}</p>
            <p className="text-[11px] text-slate-400 truncate">
              {getRoleLabel(user.role)}
              {user.group_name ? ` · ${user.group_name}` : ''}
            </p>
          </div>
        </NavLink>

        <button
          type="button"
          onClick={handleLogout}
          className="w-full flex items-center gap-3 px-3.5 py-2 rounded-xl text-xs font-medium text-slate-400 hover:text-rose-400 hover:bg-slate-900 transition-colors cursor-pointer"
        >
          <LogOut className="w-4 h-4" />
          <span>Выйти из системы</span>
        </button>
      </div>
    </div>
  )

  return (
    <div className="min-h-screen flex bg-slate-50">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 sticky top-0 h-screen">{sidebarContent}</aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-slate-950/60" onClick={() => setMobileOpen(false)} />
          <aside className="relative z-10 w-64 h-full">{sidebarContent}</aside>
        </div>
      )}

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-30 h-16 bg-white/90 backdrop-blur-md border-b border-slate-200/80 px-4 sm:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-2 rounded-lg text-slate-600 hover:bg-slate-100 cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
            <h1 className="text-base sm:text-lg font-bold text-slate-900 truncate">
              {getPageTitle(location.pathname)}
            </h1>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <span className="hidden sm:inline-flex items-center px-2.5 py-1 rounded-lg bg-blue-50 text-blue-700 border border-blue-100 text-xs font-medium">
              2026–2027 · Осень
            </span>
            <span className="inline-flex items-center px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 text-xs font-mono">
              @{user.username}
            </span>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-8 max-w-7xl w-full mx-auto animate-fade-in">
          {children}
        </main>
      </div>
    </div>
  )
}
