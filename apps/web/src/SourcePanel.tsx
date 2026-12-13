import type { Citation } from './api.ts'

type Props = { citation: Citation; onClose: () => void }

export function SourcePanel({ citation, onClose }: Props) {
  return (
    <aside className="source-panel" aria-label="Source passage">
      <div className="row">
        <h2>Source [{citation.n}]</h2>
        <button className="icon" aria-label="Close source" onClick={onClose}>
          ×
        </button>
      </div>
      <p className="muted">
        {citation.document_name}
        {citation.page !== null && ` · page ${citation.page}`}
      </p>
      <blockquote>{citation.content}</blockquote>
    </aside>
  )
}
