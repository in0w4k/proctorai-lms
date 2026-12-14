# ProctorAI LMS — Frontend

Современный академический клиент на **React 19 + TypeScript + Vite 7 + Tailwind CSS v4**.

## Стек

- **React 19 + TypeScript** (`strict: true`)
- **React Router v7** (маршрутизация и role-based guards)
- **TanStack Query** (кэширование запросов, инвалидация мутаций)
- **Radix UI + Tailwind CSS v4 + Lucide Icons**
- **Sonner** (toast-уведомления), **Recharts** (графики аналитики)

## Структура `src/`

- `types/api.ts` — TypeScript-контракты всех API-ответов
- `lib/api.ts` — fetch-клиент с JWT и `XMLHttpRequest` загрузкой с прогрессом
- `lib/utils.ts` — форматирование дат/таймеров, перевод нарушений, экспорт CSV
- `context/AuthContext.tsx` — управление сессией через `/auth/me`
- `components/ui/` — базовые UI-примитивы (`Button`, `Card`, `Badge`, `Modal`, `ConfirmDialog`, `Input`, `EmptyState`, `Skeleton`)
- `components/layout/AppShell.tsx` — адаптивный каркас академического портала
- `components/media/RestrictedVideoPlayer.tsx` — плеер видео без перемотки вперёд, изображений и PDF с трекингом прогресса
- `pages/student/` — `StudentDashboardPage`, `StudentCoursesPage`, `CourseDetailPage`, `ExamPreflightPage`, `ExamTakePage`, `TranscriptPage`
- `pages/teacher/` — `TeacherCoursesPage`, `TeacherCourseManagePage`, `ExamBuilderPage`, `ProctoringCenterPage`, `AttemptDetailPage`, `ExamAnalyticsPage`
- `pages/admin/` — `AdminDashboardPage`, `UsersPage`, `GroupsPage`, `CoursesAdminPage`

## Команды

```bash
cd frontend
npm install
npm run dev      # Dev-сервер на http://localhost:5173
npm run lint     # Проверка ESLint
npm run typecheck # Проверка типов TypeScript (tsc -b)
npm test         # UI-тесты Vitest
npm run build    # Сборка в dist/
```

Переменная окружения: `VITE_API_URL` (по умолчанию `http://127.0.0.1:8000/api/v1`, см. `frontend/.env.example`).
