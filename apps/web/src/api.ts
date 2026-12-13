export type User = { id: number; name: string; email: string }

export type DocumentStatus = 'uploaded' | 'processing' | 'ready' | 'failed'

export type DocumentItem = {
  id: number
  name: string
  mime_type: string
  size_bytes: number
  status: DocumentStatus
  chunk_count: number | null
  error: string | null
  created_at: string
}

export class ApiError extends Error {
  readonly status: number
  readonly errors: Record<string, string[]>

  constructor(status: number, message: string, errors: Record<string, string[]> = {}) {
    super(message)
    this.status = status
    this.errors = errors
  }
}

const TOKEN_KEY = 'docmind.token'

export const tokenStore = {
  get: (): string | null => {
    try {
      return localStorage.getItem(TOKEN_KEY)
    } catch {
      return null
    }
  },
  set: (token: string | null) => {
    try {
      if (token) localStorage.setItem(TOKEN_KEY, token)
      else localStorage.removeItem(TOKEN_KEY)
    } catch {
      /* storage unavailable: token lives only for this tab */
    }
  },
}

const BASE = (import.meta.env.VITE_API_URL as string | undefined) ?? ''

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers)
  headers.set('Accept', 'application/json')
  if (init.body && !(init.body instanceof FormData)) headers.set('Content-Type', 'application/json')

  const token = tokenStore.get()
  if (token) headers.set('Authorization', `Bearer ${token}`)

  const res = await fetch(`${BASE}/api${path}`, { ...init, headers })

  if (res.status === 204) return undefined as T

  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    if (res.status === 401) tokenStore.set(null)
    throw new ApiError(res.status, data.message ?? `Request failed (${res.status})`, data.errors)
  }
  return data as T
}

type AuthResponse = { token: string; user: User }

export const api = {
  register: (name: string, email: string, password: string) =>
    request<AuthResponse>('/register', { method: 'POST', body: JSON.stringify({ name, email, password }) }),

  login: (email: string, password: string) =>
    request<AuthResponse>('/login', { method: 'POST', body: JSON.stringify({ email, password }) }),

  me: () => request<{ user: User }>('/me'),

  logout: () => request<{ message: string }>('/logout', { method: 'POST' }),

  listDocuments: () => request<{ data: DocumentItem[] }>('/documents'),

  uploadDocument: (file: File) => {
    const body = new FormData()
    body.append('file', file)
    return request<{ data: DocumentItem }>('/documents', { method: 'POST', body })
  },

  deleteDocument: (id: number) => request<void>(`/documents/${id}`, { method: 'DELETE' }),
}

export function firstError(err: unknown): string {
  if (err instanceof ApiError) {
    const first = Object.values(err.errors)[0]?.[0]
    return first ?? err.message
  }
  return 'Something went wrong. Is the API running?'
}
