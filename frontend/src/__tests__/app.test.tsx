import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AuthProvider } from '@/context/AuthContext'
import LoginPage from '@/pages/LoginPage'
import RestrictedVideoPlayer from '@/components/media/RestrictedVideoPlayer'

function renderLoginFlow() {
  return render(
    <AuthProvider>
      <MemoryRouter initialEntries={['/login']}>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/student/dashboard" element={<div>Кабинет студента</div>} />
        </Routes>
      </MemoryRouter>
    </AuthProvider>
  )
}

describe('Login and Registration UI flows', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  it('shows validation error on empty login submit and authenticates valid student', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          access_token: 'jwt-test-token',
          token_type: 'bearer',
          user: {
            id: 3,
            username: 'student1',
            full_name: 'Умиров Нуркен',
            role: 'student',
            is_active: true,
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    )

    const user = userEvent.setup()
    renderLoginFlow()

    await user.click(screen.getByRole('button', { name: /Войти в систему/i }))
    expect(screen.getByRole('alert')).toHaveTextContent('Введите логин и пароль.')

    await user.type(screen.getByLabelText(/Логин или Email/i), 'student1')
    await user.type(screen.getByLabelText(/^Пароль$/i), 'student123')
    await user.click(screen.getByRole('button', { name: /Войти в систему/i }))

    await waitFor(() => {
      expect(screen.getByText('Кабинет студента')).toBeInTheDocument()
    })
    expect(localStorage.getItem('access_token')).toBe('jwt-test-token')
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('/auth/login'),
      expect.objectContaining({ method: 'POST' })
    )
  })

  it('validates registration form and registers new student with group selection', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(JSON.stringify([{ id: 1, name: 'CS-2401', faculty: 'ФИТ' }]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            access_token: 'jwt-new-student',
            token_type: 'bearer',
            user: {
              id: 10,
              username: 'new_user',
              full_name: 'Новый Студент',
              role: 'student',
              group_id: 1,
              group_name: 'CS-2401',
              is_active: true,
            },
          }),
          { status: 201, headers: { 'Content-Type': 'application/json' } }
        )
      )

    const user = userEvent.setup()
    renderLoginFlow()

    await user.click(screen.getByRole('button', { name: 'Регистрация' }))
    await waitFor(() => {
      expect(screen.getByRole('option', { name: 'CS-2401' })).toBeInTheDocument()
    })

    await user.type(screen.getByLabelText(/ФИО/i), 'Новый Студент')
    await user.type(screen.getByLabelText(/^Логин$/i), 'new_user')
    await user.selectOptions(screen.getByLabelText(/Учебная группа/i), '1')
    await user.type(screen.getByLabelText(/^Пароль$/i), 'secret123')
    await user.type(screen.getByLabelText(/Повторите пароль/i), 'wrong123')
    await user.click(screen.getByRole('button', { name: 'Зарегистрироваться' }))

    expect(screen.getByRole('alert')).toHaveTextContent('Пароли не совпадают.')

    await user.clear(screen.getByLabelText(/Повторите пароль/i))
    await user.type(screen.getByLabelText(/Повторите пароль/i), 'secret123')
    await user.click(screen.getByRole('button', { name: 'Зарегистрироваться' }))

    await waitFor(() => {
      expect(screen.getByText('Кабинет студента')).toBeInTheDocument()
    })
    expect(localStorage.getItem('access_token')).toBe('jwt-new-student')
    expect(fetchMock).toHaveBeenLastCalledWith(
      expect.stringContaining('/auth/register'),
      expect.objectContaining({ method: 'POST' })
    )
  })
})

describe('RestrictedVideoPlayer', () => {
  it('renders YouTube embed iframe and triggers completion callback', async () => {
    const onProgress = vi.fn()
    const user = userEvent.setup()

    render(
      <RestrictedVideoPlayer
        src="https://youtu.be/rCbdQc42eCw?si=test"
        title="Микросервисы"
        mediaType="video"
        onProgress={onProgress}
      />
    )

    const iframe = screen.getByTitle('Микросервисы')
    expect(iframe).toHaveAttribute(
      'src',
      'https://www.youtube.com/embed/rCbdQc42eCw?rel=0&modestbranding=1'
    )

    await user.click(screen.getByRole('button', { name: /Отметить как изученное/i }))
    expect(onProgress).toHaveBeenCalledWith(1, true)
    expect(screen.getByText('Изучено')).toBeInTheDocument()
  })

  it('shows readable fallback message when direct HTML5 video fails to load', () => {
    const { container } = render(
      <RestrictedVideoPlayer
        src="https://example.com/broken.mp4"
        title="Сломанное видео"
        mediaType="video"
      />
    )

    const video = container.querySelector('video')
    expect(video).not.toBeNull()
    fireEvent.error(video as HTMLVideoElement)

    expect(
      screen.getByText(/Не удалось воспроизвести видео напрямую в браузерном плеере/i)
    ).toBeInTheDocument()
  })
})
