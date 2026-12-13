import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react'
import { api, firstError, type DocumentItem } from './api.ts'

const ACCEPT = '.pdf,.docx,.txt,.md'
const POLL_MS = 3000

function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

export function Documents() {
  const [docs, setDocs] = useState<DocumentItem[]>([])
  const [loading, setLoading] = useState(true)
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  const load = useCallback(async () => {
    try {
      const res = await api.listDocuments()
      setDocs(res.data)
    } catch (err) {
      setError(firstError(err))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  // Poll while anything is still being processed.
  const pending = docs.some((d) => d.status === 'uploaded' || d.status === 'processing')
  useEffect(() => {
    if (!pending) return
    const id = setInterval(() => void load(), POLL_MS)
    return () => clearInterval(id)
  }, [pending, load])

  async function onFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setError(null)
    setUploading(true)
    try {
      const res = await api.uploadDocument(file)
      setDocs((prev) => [res.data, ...prev])
    } catch (err) {
      setError(firstError(err))
    } finally {
      setUploading(false)
    }
  }

  async function remove(doc: DocumentItem) {
    if (!window.confirm(`Delete "${doc.name}"?`)) return
    try {
      await api.deleteDocument(doc.id)
      setDocs((prev) => prev.filter((d) => d.id !== doc.id))
    } catch (err) {
      setError(firstError(err))
    }
  }

  return (
    <section>
      <div className="row">
        <h2>Your documents</h2>
        <button onClick={() => inputRef.current?.click()} disabled={uploading}>
          {uploading ? 'Uploading…' : 'Upload document'}
        </button>
        <input ref={inputRef} type="file" accept={ACCEPT} onChange={onFile} hidden />
      </div>
      <p className="muted">PDF, DOCX, TXT or Markdown, up to 20 MB.</p>

      {error && <p className="error" role="alert">{error}</p>}

      {loading ? (
        <p className="muted">Loading…</p>
      ) : docs.length === 0 ? (
        <div className="card empty">No documents yet. Upload one to get started.</div>
      ) : (
        <ul className="docs">
          {docs.map((doc) => (
            <li key={doc.id} className="card doc">
              <div>
                <strong>{doc.name}</strong>
                <span className="muted">
                  {formatSize(doc.size_bytes)}
                  {doc.chunk_count !== null && ` · ${doc.chunk_count} chunks`}
                </span>
                {doc.error && <span className="error">{doc.error}</span>}
              </div>
              <span className={`badge ${doc.status}`}>{doc.status}</span>
              <button className="link danger" onClick={() => void remove(doc)}>
                Delete
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
