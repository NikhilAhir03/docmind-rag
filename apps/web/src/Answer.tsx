import type { Citation } from './api.ts'
import { splitCitations } from './citations.ts'

type Props = {
  text: string
  citations: Citation[]
  onCite: (citation: Citation) => void
}

/** Renders answer text with each [n] as a clickable chip that opens its source. */
export function Answer({ text, citations, onCite }: Props) {
  const byNumber = new Map(citations.map((c) => [c.n, c]))

  return (
    <p className="answer">
      {splitCitations(text).map((seg, i) => {
        if (seg.type === 'text') return <span key={i}>{seg.text}</span>
        const c = byNumber.get(seg.n)
        if (!c) return <sup key={i} className="cite missing">{seg.n}</sup>
        return (
          <button
            key={i}
            className="cite"
            title={`${c.document_name}${c.page ? `, page ${c.page}` : ''}`}
            onClick={() => onCite(c)}
          >
            {seg.n}
          </button>
        )
      })}
    </p>
  )
}
