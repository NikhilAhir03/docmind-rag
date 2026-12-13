import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { api, firstError, type Citation, type Conversation, type Message } from './api.ts'
import { Answer } from './Answer.tsx'
import { formatCost } from './citations.ts'
import { SourcePanel } from './SourcePanel.tsx'

type Props = {
  conversationId: number
  /** A question to send as soon as the conversation opens (from the "new chat" screen). */
  initialQuestion?: string
  onAsked: () => void
}

type Draft = { content: string; citations: Citation[] }

export function Chat({ conversationId, initialQuestion, onAsked }: Props) {
  const [conversation, setConversation] = useState<Conversation | null>(null)
  const [messages, setMessages] = useState<Message[]>([])
  const [draft, setDraft] = useState<Draft | null>(null)
  const [input, setInput] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [source, setSource] = useState<Citation | null>(null)
  const abortRef = useRef<AbortController | null>(null)
  // Mirrors `draft` so stream callbacks always see the latest text without side effects in updaters.
  const draftRef = useRef<Draft | null>(null)
  const updateDraft = (next: Draft | null) => {
    draftRef.current = next
    setDraft(next)
  }
  const sentInitial = useRef(false)
  const endRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let cancelled = false
    api
      .getConversation(conversationId)
      .then((res) => {
        if (cancelled) return
        setConversation(res.data)
        setMessages(res.data.messages ?? [])
      })
      .catch((err) => !cancelled && setError(firstError(err)))
    return () => {
      cancelled = true
      abortRef.current?.abort()
    }
  }, [conversationId])

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
  }, [messages, draft?.content])

  async function send(question: string) {
    const content = question.trim()
    if (!content || draft) return
    setError(null)
    setInput('')
    setSource(null)

    const temp: Message = {
      id: -Date.now(),
      role: 'user',
      content,
      citations: [],
      usage: null,
      created_at: new Date().toISOString(),
    }
    setMessages((prev) => [...prev, temp])
    setConversation((c) => (c && !c.title ? { ...c, title: content.length > 60 ? `${content.slice(0, 57)}...` : content } : c))
    updateDraft({ content: '', citations: [] })

    const controller = new AbortController()
    abortRef.current = controller
    let sources: Citation[] = []

    await api.ask(
      conversationId,
      content,
      {
        onSources: (s) => {
          sources = s
          if (draftRef.current) updateDraft({ ...draftRef.current, citations: s })
        },
        onToken: (text) => {
          if (draftRef.current) updateDraft({ ...draftRef.current, content: draftRef.current.content + text })
        },
        onDone: (result) => {
          const finished = draftRef.current
          updateDraft(null)
          if (finished) {
            setMessages((prev) => [
              ...prev,
              {
                id: result.message_id,
                role: 'assistant',
                content: (result.content ?? finished.content).trim(),
                citations: result.citations.length ? result.citations : sources,
                usage: result.usage,
                created_at: new Date().toISOString(),
              },
            ])
          }
          onAsked()
        },
        onError: (message) => {
          updateDraft(null)
          setError(message)
          setMessages((prev) => prev.filter((m) => m.id !== temp.id))
          setInput(content)
        },
      },
      controller.signal,
    )
    // Stopped by the user: keep what was streamed so far, unsaved.
    if (controller.signal.aborted && draftRef.current?.content) {
      const partial = draftRef.current
      setMessages((prev) => [
        ...prev,
        { id: -Date.now(), role: 'assistant', content: `${partial.content.trim()} …(stopped)`, citations: partial.citations, usage: null, created_at: new Date().toISOString() },
      ])
    }
    updateDraft(null)
  }

  useEffect(() => {
    if (initialQuestion && conversation && !sentInitial.current) {
      sentInitial.current = true
      void send(initialQuestion)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialQuestion, conversation])

  function onSubmit(e: FormEvent) {
    e.preventDefault()
    void send(input)
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      void send(input)
    }
  }

  const readyCount = conversation?.documents?.filter((d) => d.status === 'ready').length ?? 0

  return (
    <div className={`chat ${source ? 'with-source' : ''}`}>
      <div className="chat-main">
        <header className="chat-header">
          <h2>{conversation?.title ?? 'New conversation'}</h2>
          <p className="muted tiny">
            Searching {conversation?.documents?.map((d) => d.name).join(', ') ?? '…'}
          </p>
        </header>

        <div className="messages">
          {messages.length === 0 && !draft && (
            <p className="muted center">Ask anything about these documents. Answers cite the passage they came from.</p>
          )}
          {messages.map((m) =>
            m.role === 'user' ? (
              <div key={m.id} className="bubble user">{m.content}</div>
            ) : (
              <div key={m.id} className="bubble assistant">
                <Answer text={m.content} citations={m.citations} onCite={setSource} />
                {m.usage && (
                  <p className="meta">
                    {m.usage.model ?? m.usage.provider} · {m.usage.input_tokens + m.usage.output_tokens} tokens ·{' '}
                    {formatCost(m.usage.cost_usd)}
                    {m.usage.latency_ms !== null && ` · ${(m.usage.latency_ms / 1000).toFixed(1)}s`}
                  </p>
                )}
              </div>
            ),
          )}
          {draft && (
            <div className="bubble assistant" aria-live="polite">
              {draft.content ? (
                <Answer text={draft.content} citations={draft.citations} onCite={setSource} />
              ) : (
                <p className="muted">
                  {draft.citations.length ? `Reading ${draft.citations.length} passages…` : 'Searching your documents…'}
                </p>
              )}
            </div>
          )}
          {error && <p className="error" role="alert">{error}</p>}
          <div ref={endRef} />
        </div>

        <form className="composer" onSubmit={onSubmit}>
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={onKeyDown}
            placeholder={readyCount ? 'Ask a question… (Enter to send, Shift+Enter for a new line)' : 'Waiting for documents to finish processing…'}
            rows={2}
            maxLength={2000}
            disabled={!!draft}
          />
          {draft ? (
            <button type="button" className="secondary" onClick={() => abortRef.current?.abort()}>
              Stop
            </button>
          ) : (
            <button type="submit" disabled={!input.trim() || readyCount === 0}>
              Ask
            </button>
          )}
        </form>
      </div>

      {source && <SourcePanel citation={source} onClose={() => setSource(null)} />}
    </div>
  )
}
