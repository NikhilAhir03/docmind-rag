import { useCallback, useEffect, useState } from 'react'
import { api, tokenStore, type Conversation, type Usage, type User } from './api.ts'
import { AuthForm } from './AuthForm.tsx'
import { Chat } from './Chat.tsx'
import { formatCost } from './citations.ts'
import { Documents } from './Documents.tsx'
import { NewChat } from './NewChat.tsx'
import { useDocuments } from './useDocuments.ts'

export default function App() {
  const [user, setUser] = useState<User | null>(null)
  const [checking, setChecking] = useState(() => tokenStore.get() !== null)

  // Restore the session from a saved token.
  useEffect(() => {
    if (!checking) return
    api
      .me()
      .then((res) => setUser(res.user))
      .catch(() => tokenStore.set(null))
      .finally(() => setChecking(false))
  }, [checking])

  async function logout() {
    await api.logout().catch(() => undefined)
    tokenStore.set(null)
    setUser(null)
  }

  if (checking) return <p className="muted center pad">Loading…</p>
  if (!user) return <AuthForm onAuthenticated={setUser} />
  return <Workspace user={user} onLogout={() => void logout()} />
}

type Open = { id: number; initialQuestion?: string } | null

function Workspace({ user, onLogout }: { user: User; onLogout: () => void }) {
  const documents = useDocuments()
  const [conversations, setConversations] = useState<Conversation[]>([])
  const [usage, setUsage] = useState<Usage | null>(null)
  const [open, setOpen] = useState<Open>(null)

  const refresh = useCallback(async () => {
    const [c, u] = await Promise.allSettled([api.listConversations(), api.usage()])
    if (c.status === 'fulfilled') setConversations(c.value.data)
    if (u.status === 'fulfilled') setUsage(u.value.data)
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  async function removeConversation(c: Conversation) {
    if (!window.confirm(`Delete "${c.title ?? 'this conversation'}"?`)) return
    await api.deleteConversation(c.id)
    if (open?.id === c.id) setOpen(null)
    void refresh()
  }

  return (
    <div className="app">
      <header className="topbar">
        <strong>DocMind</strong>
        {usage && (
          <span className="muted tiny usage" title="Questions today / this month's model cost">
            {usage.today.questions}
            {usage.today.limit ? `/${usage.today.limit}` : ''} questions today · {formatCost(usage.this_month.cost_usd)} this
            month
          </span>
        )}
        <span className="muted tiny">{user.email}</span>
        <button className="link" onClick={onLogout}>
          Sign out
        </button>
      </header>

      <aside className="sidebar">
        <button className="block" onClick={() => setOpen(null)}>
          + New conversation
        </button>

        <section className="panel">
          <h2>Conversations</h2>
          {conversations.length === 0 ? (
            <p className="muted tiny">No conversations yet.</p>
          ) : (
            <ul className="conversations">
              {conversations.map((c) => (
                <li key={c.id} className={open?.id === c.id ? 'active' : ''}>
                  <button className="conv" onClick={() => setOpen({ id: c.id })}>
                    {c.title ?? 'Untitled'}
                  </button>
                  <button className="icon danger" aria-label="Delete conversation" onClick={() => void removeConversation(c)}>
                    ×
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <Documents {...documents} />
      </aside>

      <main className="content">
        {open ? (
          <Chat
            key={open.id}
            conversationId={open.id}
            initialQuestion={open.initialQuestion}
            onAsked={() => void refresh()}
          />
        ) : (
          <NewChat docs={documents.docs} onCreated={(id, question) => setOpen({ id, initialQuestion: question })} />
        )}
      </main>
    </div>
  )
}
