import { useRef, useState, type ChangeEvent } from 'react'
import type { DocumentItem } from './api.ts'

const ACCEPT = '.pdf,.docx,.txt,.md'

function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

type Props = {
  docs: DocumentItem[]
  loading: boolean
  error: string | null
  upload: (file: File) => Promise<boolean>
  remove: (id: number) => Promise<void>
}

export function Documents({ docs, loading, error, upload, remove }: Props) {
  const [uploading, setUploading] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  async function onFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setUploading(true)
    await upload(file)
    setUploading(false)
  }

  async function onDelete(doc: DocumentItem) {
    if (window.confirm(`Delete "${doc.name}"? Conversations that use it will no longer search it.`)) {
      await remove(doc.id)
    }
  }

  return (
    <section className="panel">
      <div className="row">
        <h2>Documents</h2>
        <button className="small" onClick={() => inputRef.current?.click()} disabled={uploading}>
          {uploading ? 'Uploading…' : 'Upload'}
        </button>
        <input ref={inputRef} type="file" accept={ACCEPT} onChange={onFile} hidden />
      </div>
      <p className="muted tiny">PDF, DOCX, TXT or Markdown, up to 20 MB.</p>

      {error && <p className="error" role="alert">{error}</p>}

      {loading ? (
        <p className="muted">Loading…</p>
      ) : docs.length === 0 ? (
        <p className="muted">No documents yet. Upload one to get started.</p>
      ) : (
        <ul className="docs">
          {docs.map((doc) => (
            <li key={doc.id} className="doc">
              <div>
                <span className="doc-name" title={doc.name}>{doc.name}</span>
                <span className="muted tiny">
                  {formatSize(doc.size_bytes)}
                  {doc.chunk_count !== null && ` · ${doc.chunk_count} chunks`}
                </span>
                {doc.error && <span className="error tiny">{doc.error}</span>}
              </div>
              <span className={`badge ${doc.status}`}>{doc.status}</span>
              <button className="icon danger" aria-label={`Delete ${doc.name}`} onClick={() => void onDelete(doc)}>
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
