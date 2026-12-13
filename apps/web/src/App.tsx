import { useEffect, useState } from 'react'
import { api, tokenStore, type User } from './api.ts'
import { AuthForm } from './AuthForm.tsx'
import { Documents } from './Documents.tsx'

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

  if (checking) return <p className="muted center">Loading…</p>
  if (!user) return <AuthForm onAuthenticated={setUser} />

  return (
    <div className="shell">
      <header className="row">
        <strong>DocMind</strong>
        <span className="muted">{user.email}</span>
        <button className="link" onClick={() => void logout()}>
          Sign out
        </button>
      </header>
      <Documents />
    </div>
  )
}
