import { createSseParser } from './sse.ts'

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

export type Citation = {
  n: number
  document_id: number
  document_name: string
  page: number | null
  content: string
}

export type MessageUsage = {
  provider: string | null
  model: string | null
  input_tokens: number
  output_tokens: number
  cost_usd: number
  latency_ms: number | null
}

export type Message = {
  id: number
  role: 'user' | 'assistant'
  content: string
  citations: Citation[]
  usage: MessageUsage | null
  created_at: string
}

export type Conversation = {
  id: number
  title: string | null
  documents?: { id: number; name: string; status: DocumentStatus }[]
  messages?: Message[]
  updated_at: string
}

export type Usage = {
  today: { questions: number; limit: number | null }
  this_month: { questions: number; input_tokens: number; output_tokens: number; cost_usd: number }
  documents: { count: number; limit: number | null }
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
let memoryToken: string | null = null

export const tokenStore = {
  get: (): string | null => {
    try {
      return localStorage.getItem(TOKEN_KEY) ?? memoryToken
    } catch {
      return memoryToken
    }
  },
  set: (token: string | null) => {
    memoryToken = token
    try {
      if (token) localStorage.setItem(TOKEN_KEY, token)
      else localStorage.removeItem(TOKEN_KEY)
    } catch {
      /* storage unavailable: token lives in memory for this tab */
    }
  },
}

const BASE = (import.meta.env.VITE_API_URL as string | undefined) ?? ''

function headers(init?: HeadersInit, json = true): Headers {
  const h = new Headers(init)
  h.set('Accept', 'application/json')
  if (json) h.set('Content-Type', 'application/json')
  const token = tokenStore.get()
  if (token) h.set('Authorization', `Bearer ${token}`)
  return h
}

async function toError(res: Response): Promise<ApiError> {
  const data = await res.json().catch(() => ({}))
  if (res.status === 401) tokenStore.set(null)
  return new ApiError(res.status, data.message ?? `Request failed (${res.status})`, data.errors)
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const isForm = init.body instanceof FormData
  const res = await fetch(`${BASE}/api${path}`, { ...init, headers: headers(init.headers, !!init.body && !isForm) })
  if (!res.ok) throw await toError(res)
  if (res.status === 204) return undefined as T
  return (await res.json()) as T
}

type AuthResponse = { token: string; user: User }

export type AskHandlers = {
  onSources?: (sources: Citation[]) => void
  onToken: (text: string) => void
  onDone: (result: { message_id: number; content?: string; citations: Citation[]; usage: MessageUsage }) => void
  onError: (message: string) => void
}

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

  listConversations: () => request<{ data: Conversation[] }>('/conversations'),
  createConversation: (documentIds: number[]) =>
    request<{ data: Conversation }>('/conversations', {
      method: 'POST',
      body: JSON.stringify({ document_ids: documentIds }),
    }),
  getConversation: (id: number) => request<{ data: Conversation }>(`/conversations/${id}`),
  deleteConversation: (id: number) => request<void>(`/conversations/${id}`, { method: 'DELETE' }),

  usage: () => request<{ data: Usage }>('/usage'),

  /** Sends a question and streams the answer. Resolves when the stream ends. */
  async ask(conversationId: number, content: string, h: AskHandlers, signal?: AbortSignal): Promise<void> {
    let res: Response
    try {
      res = await fetch(`${BASE}/api/conversations/${conversationId}/messages`, {
        method: 'POST',
        headers: headers({ Accept: 'text/event-stream' }),
        body: JSON.stringify({ content }),
        signal,
      })
    } catch (err) {
      if ((err as Error).name !== 'AbortError') h.onError('Could not reach the server.')
      return
    }
    if (!res.ok || !res.body) {
      h.onError(firstError(await toError(res)))
      return
    }

    const parse = createSseParser()
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader()
    let finished = false
    try {
      for (;;) {
        const { value, done } = await reader.read()
        if (done) break
        for (const evt of parse(value)) {
          if (evt.event === 'sources') h.onSources?.(evt.data as Citation[])
          else if (evt.event === 'token') h.onToken((evt.data as { text: string }).text)
          else if (evt.event === 'done') {
            finished = true
            h.onDone(evt.data as Parameters<AskHandlers['onDone']>[0])
          } else if (evt.event === 'error') {
            finished = true
            h.onError((evt.data as { message: string }).message)
          }
        }
      }
    } catch (err) {
      if ((err as Error).name === 'AbortError') return
      finished = true
      h.onError('The connection was interrupted.')
    }
    if (!finished && !signal?.aborted) h.onError('The answer ended unexpectedly. Please try again.')
  },
}

export function firstError(err: unknown): string {
  if (err instanceof ApiError) {
    const first = Object.values(err.errors)[0]?.[0]
    return first ?? err.message
  }
  return 'Something went wrong. Is the API running?'
}
