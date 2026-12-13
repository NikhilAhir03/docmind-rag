export type Segment = { type: 'text'; text: string } | { type: 'cite'; n: number }

/** Splits "Leave is 24 days [1][3]." into text and citation segments. */
export function splitCitations(answer: string): Segment[] {
  const segments: Segment[] = []
  const re = /\[(\d+)\]/g
  let last = 0
  let m: RegExpExecArray | null

  while ((m = re.exec(answer))) {
    if (m.index > last) segments.push({ type: 'text', text: answer.slice(last, m.index) })
    segments.push({ type: 'cite', n: Number(m[1]) })
    last = m.index + m[0].length
  }
  if (last < answer.length) segments.push({ type: 'text', text: answer.slice(last) })
  return segments
}

export function formatCost(usd: number): string {
  if (usd === 0) return '$0'
  if (usd < 0.01) return `$${usd.toFixed(4)}`
  return `$${usd.toFixed(2)}`
}
