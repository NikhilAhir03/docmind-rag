import { useState, type FormEvent } from 'react'
import { api, firstError, type DocumentItem } from './api.ts'

type Props = {
  docs: DocumentItem[]
  onCreated: (conversationId: number, question: string) => void
}

/** Pick the documents to search, then ask the first question. */
export function NewChat({ docs, onCreated }: Props) {
  const ready = docs.filter((d) => d.status === 'ready')
  const [selected, setSelected] = useState<Set<number>>(new Set())
  const [question, setQuestion] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  // Default to all ready documents until the user picks.
  const chosen = selected.size ? [...selected] : ready.map((d) => d.id)

  function toggle(id: number) {
    setSelected((prev) => {
      const next = new Set(prev.size ? prev : ready.map((d) => d.id))
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!question.trim() || chosen.length === 0) return
    setBusy(true)
    setError(null)
    try {
      const res = await api.createConversation(chosen)
      onCreated(res.data.id, question.trim())
    } catch (err) {
      setError(firstError(err))
      setBusy(false)
    }
  }

  if (ready.length === 0) {
    return (
      <div className="empty-state">
        <h2>Ask your documents anything</h2>
        <p className="muted">
          {docs.length
            ? 'Your documents are still being processed. This usually takes a few seconds.'
            : 'Upload a PDF, Word document or text file on the left to get started.'}
        </p>
      </div>
    )
  }

  return (
    <form className="new-chat" onSubmit={submit}>
      <h2>New conversation</h2>
      <fieldset>
        <legend className="muted">Search in</legend>
        {ready.map((d) => (
          <label key={d.id} className="check">
            <input type="checkbox" checked={chosen.includes(d.id)} onChange={() => toggle(d.id)} />
            {d.name}
          </label>
        ))}
      </fieldset>
      <textarea
        value={question}
        onChange={(e) => setQuestion(e.target.value)}
        placeholder="What would you like to know?"
        rows={3}
        maxLength={2000}
        autoFocus
      />
      {chosen.length === 0 && <p className="error">Pick at least one document.</p>}
      {error && <p className="error" role="alert">{error}</p>}
      <button type="submit" disabled={busy || !question.trim() || chosen.length === 0}>
        {busy ? 'Starting…' : 'Ask'}
      </button>
    </form>
  )
}
