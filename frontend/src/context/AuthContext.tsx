import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { apiRequest, setUnauthorizedHandler } from '@/lib/api'
import { AuthContext, type RegisterPayload } from '@/context/useAuth'
import type { LoginResponse, User } from '@/types/api'

function readStoredUser(): User | null {
  try {
    const token = localStorage.getItem('access_token')
    const raw = localStorage.getItem('user')
    if (!token || !raw) return null
    return JSON.parse(raw) as User
  } catch {
    return null
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(() => readStoredUser())
  const [isLoading, setIsLoading] = useState<boolean>(() => Boolean(localStorage.getItem('access_token')))

  const logout = useCallback(() => {
    localStorage.removeItem('access_token')
    localStorage.removeItem('user')
    setUser(null)
  }, [])

  const refreshUser = useCallback(async () => {
    const token = localStorage.getItem('access_token')
    if (!token) {
      setUser(null)
      setIsLoading(false)
      return
    }
    try {
      const me = await apiRequest<User>('/auth/me')
      localStorage.setItem('user', JSON.stringify(me))
      setUser(me)
    } catch {
      logout()
    } finally {
      setIsLoading(false)
    }
  }, [logout])

  useEffect(() => {
    setUnauthorizedHandler(logout)
    if (localStorage.getItem('access_token')) {
      void refreshUser()
    }
    return () => setUnauthorizedHandler(null)
  }, [logout, refreshUser])

  const login = useCallback(async (username: string, password: string): Promise<User> => {
    const data = await apiRequest<LoginResponse>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    })
    localStorage.setItem('access_token', data.access_token)
    localStorage.setItem('user', JSON.stringify(data.user))
    setUser(data.user)
    return data.user
  }, [])

  const register = useCallback(async (payload: RegisterPayload): Promise<User> => {
    const data = await apiRequest<LoginResponse>('/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
    localStorage.setItem('access_token', data.access_token)
    localStorage.setItem('user', JSON.stringify(data.user))
    setUser(data.user)
    return data.user
  }, [])

  return (
    <AuthContext.Provider value={{ user, isLoading, login, register, logout, refreshUser }}>
      {children}
    </AuthContext.Provider>
  )
}
