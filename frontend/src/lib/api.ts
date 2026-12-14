export const API_BASE_URL =
  (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/+$/, '') ||
  'http://127.0.0.1:8000/api/v1'

type UnauthorizedHandler = () => void

let unauthorizedHandler: UnauthorizedHandler | null = null

export function setUnauthorizedHandler(handler: UnauthorizedHandler | null) {
  unauthorizedHandler = handler
}

export class ApiError extends Error {
  status: number
  detail: string

  constructor(status: number, detail: string) {
    super(detail)
    this.status = status
    this.detail = detail
  }
}

export async function apiRequest<T>(
  endpoint: string,
  options: RequestInit = {}
): Promise<T> {
  const token = localStorage.getItem('access_token')
  const headers = new Headers(options.headers)

  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`)
  }

  if (
    options.body &&
    typeof options.body === 'string' &&
    !headers.has('Content-Type')
  ) {
    headers.set('Content-Type', 'application/json')
  }

  const response = await fetch(`${API_BASE_URL}${endpoint}`, {
    ...options,
    headers,
  })

  if (response.status === 401) {
    localStorage.removeItem('access_token')
    localStorage.removeItem('user')
    if (unauthorizedHandler && !endpoint.startsWith('/auth/login')) {
      unauthorizedHandler()
    }
  }

  if (!response.ok) {
    let detail = `Ошибка сервера (${response.status})`
    try {
      const data = await response.json()
      if (typeof data?.detail === 'string') {
        detail = data.detail
      } else if (Array.isArray(data?.detail) && data.detail[0]?.msg) {
        detail = data.detail[0].msg
      }
    } catch {
      // ignore non-json error body
    }
    throw new ApiError(response.status, detail)
  }

  if (response.status === 204) {
    return undefined as T
  }

  return (await response.json()) as T
}

export function uploadFileWithProgress(
  file: File,
  onProgress?: (percent: number) => void
): Promise<{ status: string; url: string; media_type: 'video' | 'image' | 'pdf' }> {
  return new Promise((resolve, reject) => {
    const token = localStorage.getItem('access_token')
    const xhr = new XMLHttpRequest()
    xhr.open('POST', `${API_BASE_URL}/upload`)
    if (token) {
      xhr.setRequestHeader('Authorization', `Bearer ${token}`)
    }

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && onProgress) {
        const pct = Math.round((event.loaded / event.total) * 100)
        onProgress(pct)
      }
    }

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          resolve(JSON.parse(xhr.responseText))
        } catch {
          reject(new Error('Некорректный ответ сервера при загрузке файла'))
        }
      } else {
        let detail = `Ошибка загрузки (${xhr.status})`
        try {
          const err = JSON.parse(xhr.responseText)
          if (typeof err?.detail === 'string') detail = err.detail
        } catch {
          // ignore
        }
        reject(new ApiError(xhr.status, detail))
      }
    }

    xhr.onerror = () => reject(new Error('Сетевая ошибка при загрузке файла'))

    const formData = new FormData()
    formData.append('file', file)
    xhr.send(formData)
  })
}
