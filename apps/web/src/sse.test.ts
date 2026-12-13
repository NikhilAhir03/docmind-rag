import { describe, expect, it } from 'vitest'
import { formatCost, splitCitations } from './citations.ts'
import { createSseParser } from './sse.ts'

describe('createSseParser', () => {
  it('handles events split across chunks', () => {
    const parse = createSseParser()
    expect(parse('event: tok')).toEqual([])
    expect(parse('en\ndata: {"text":"Hi"}\n')).toEqual([])
    expect(parse('\nevent: done\r\ndata: {}\r\n\r\n')).toEqual([
      { event: 'token', data: { text: 'Hi' } },
      { event: 'done', data: {} },
    ])
  })

  it('keeps non-JSON data as text', () => {
    expect(createSseParser()('data: plain\n\n')).toEqual([{ event: 'message', data: 'plain' }])
  })
})

describe('splitCitations', () => {
  it('separates text and citation markers', () => {
    expect(splitCitations('Leave is 24 days [1][3]. Ask HR [2]')).toEqual([
      { type: 'text', text: 'Leave is 24 days ' },
      { type: 'cite', n: 1 },
      { type: 'cite', n: 3 },
      { type: 'text', text: '. Ask HR ' },
      { type: 'cite', n: 2 },
    ])
  })

  it('returns plain text unchanged', () => {
    expect(splitCitations('No sources.')).toEqual([{ type: 'text', text: 'No sources.' }])
  })
})

describe('formatCost', () => {
  it('shows small amounts with more precision', () => {
    expect(formatCost(0)).toBe('$0')
    expect(formatCost(0.00234)).toBe('$0.0023')
    expect(formatCost(1.5)).toBe('$1.50')
  })
})
