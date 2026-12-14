import type { ReactNode } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { Toaster } from 'sonner'
import { AuthProvider } from '@/context/AuthContext'
import { useAuth } from '@/context/useAuth'
import type { RoleType } from '@/types/api'
import AppShell from '@/components/layout/AppShell'
import LoginPage from '@/pages/LoginPage'
import ProfilePage from '@/pages/ProfilePage'
import StudentDashboardPage from '@/pages/student/StudentDashboardPage'
import StudentCoursesPage from '@/pages/student/StudentCoursesPage'
import CourseDetailPage from '@/pages/student/CourseDetailPage'
import ExamPreflightPage from '@/pages/student/ExamPreflightPage'
import ExamTakePage from '@/pages/student/ExamTakePage'
import TranscriptPage from '@/pages/student/TranscriptPage'
import TeacherCoursesPage from '@/pages/teacher/TeacherCoursesPage'
import TeacherCourseManagePage from '@/pages/teacher/TeacherCourseManagePage'
import ExamBuilderPage from '@/pages/teacher/ExamBuilderPage'
import ExamAnalyticsPage from '@/pages/teacher/ExamAnalyticsPage'
import ProctoringCenterPage from '@/pages/teacher/ProctoringCenterPage'
import AttemptDetailPage from '@/pages/teacher/AttemptDetailPage'
import AdminDashboardPage from '@/pages/admin/AdminDashboardPage'
import UsersPage from '@/pages/admin/UsersPage'
import GroupsPage from '@/pages/admin/GroupsPage'
import CoursesAdminPage from '@/pages/admin/CoursesAdminPage'

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 15_000,
      retry: 1,
    },
  },
})

function homeRouteForRole(role: RoleType): string {
  if (role === 'admin') return '/admin/dashboard'
  if (role === 'teacher') return '/teacher/courses'
  return '/student/dashboard'
}

function RequireAuth({
  roles,
  withShell = true,
  children,
}: {
  roles?: RoleType[]
  withShell?: boolean
  children: ReactNode
}) {
  const { user, isLoading } = useAuth()

  if (isLoading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center text-sm text-slate-500">
        Загрузка академического портала...
      </div>
    )
  }

  if (!user) {
    return <Navigate to="/login" replace />
  }

  if (roles && !roles.includes(user.role)) {
    return <Navigate to={homeRouteForRole(user.role)} replace />
  }

  if (!withShell) {
    return <>{children}</>
  }

  return <AppShell>{children}</AppShell>
}

function PublicLoginGuard() {
  const { user, isLoading } = useAuth()
  if (isLoading) return null
  if (user) {
    return <Navigate to={homeRouteForRole(user.role)} replace />
  }
  return <LoginPage />
}

function RootRedirect() {
  const { user, isLoading } = useAuth()
  if (isLoading) return null
  if (!user) return <Navigate to="/login" replace />
  return <Navigate to={homeRouteForRole(user.role)} replace />
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/" element={<RootRedirect />} />
            <Route path="/login" element={<PublicLoginGuard />} />

            <Route
              path="/profile"
              element={
                <RequireAuth>
                  <ProfilePage />
                </RequireAuth>
              }
            />

            {/* Student Routes */}
            <Route
              path="/student/dashboard"
              element={
                <RequireAuth roles={['student']}>
                  <StudentDashboardPage />
                </RequireAuth>
              }
            />
            <Route
              path="/student/courses"
              element={
                <RequireAuth roles={['student']}>
                  <StudentCoursesPage />
                </RequireAuth>
              }
            />
            <Route
              path="/student/courses/:courseId"
              element={
                <RequireAuth roles={['student']}>
                  <CourseDetailPage />
                </RequireAuth>
              }
            />
            <Route
              path="/student/exams/:examId/preflight"
              element={
                <RequireAuth roles={['student']}>
                  <ExamPreflightPage />
                </RequireAuth>
              }
            />
            <Route
              path="/student/exams/:examId/take/:attemptId"
              element={
                <RequireAuth roles={['student']} withShell={false}>
                  <ExamTakePage />
                </RequireAuth>
              }
            />
            <Route
              path="/student/grades"
              element={
                <RequireAuth roles={['student']}>
                  <TranscriptPage />
                </RequireAuth>
              }
            />

            {/* Teacher + Admin Shared Course & Proctoring Routes */}
            <Route
              path="/teacher/courses"
              element={
                <RequireAuth roles={['teacher', 'admin']}>
                  <TeacherCoursesPage />
                </RequireAuth>
              }
            />
            <Route
              path="/teacher/courses/:courseId"
              element={
                <RequireAuth roles={['teacher', 'admin']}>
                  <TeacherCourseManagePage />
                </RequireAuth>
              }
            />
            <Route
              path="/teacher/exams/new"
              element={
                <RequireAuth roles={['teacher', 'admin']}>
                  <ExamBuilderPage />
                </RequireAuth>
              }
            />
            <Route
              path="/teacher/exams/:examId/edit"
              element={
                <RequireAuth roles={['teacher', 'admin']}>
                  <ExamBuilderPage />
                </RequireAuth>
              }
            />
            <Route
              path="/teacher/exams/:examId/analytics"
              element={
                <RequireAuth roles={['teacher', 'admin']}>
                  <ExamAnalyticsPage />
                </RequireAuth>
              }
            />
            <Route
              path="/teacher/proctoring"
              element={
                <RequireAuth roles={['teacher', 'admin']}>
                  <ProctoringCenterPage />
                </RequireAuth>
              }
            />
            <Route
              path="/teacher/proctoring/:attemptId"
              element={
                <RequireAuth roles={['teacher', 'admin']}>
                  <AttemptDetailPage />
                </RequireAuth>
              }
            />

            {/* Admin Routes */}
            <Route
              path="/admin/dashboard"
              element={
                <RequireAuth roles={['admin']}>
                  <AdminDashboardPage />
                </RequireAuth>
              }
            />
            <Route
              path="/admin/users"
              element={
                <RequireAuth roles={['admin']}>
                  <UsersPage />
                </RequireAuth>
              }
            />
            <Route
              path="/admin/groups"
              element={
                <RequireAuth roles={['admin']}>
                  <GroupsPage />
                </RequireAuth>
              }
            />
            <Route
              path="/admin/courses"
              element={
                <RequireAuth roles={['admin']}>
                  <CoursesAdminPage />
                </RequireAuth>
              }
            />

            <Route path="*" element={<RootRedirect />} />
          </Routes>
        </BrowserRouter>
        <Toaster position="top-right" richColors closeButton />
      </AuthProvider>
    </QueryClientProvider>
  )
}
