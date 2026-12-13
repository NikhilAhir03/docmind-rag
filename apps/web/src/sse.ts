export type SseEvent = { event: string; data: unknown }

/**
 * Incremental parser for server-sent events. Feed it text as it arrives and it
 * returns each complete event once. (EventSource can't send POST bodies or
 * Authorization headers, so the app reads the stream with fetch instead.)
 */
export function createSseParser() {
  let buffer = ''

  return (chunk: string): SseEvent[] => {
    buffer += chunk.replace(/\r\n/g, '\n')
    const events: SseEvent[] = []
    let end: number

    while ((end = buffer.indexOf('\n\n')) >= 0) {
      const block = buffer.slice(0, end)
      buffer = buffer.slice(end + 2)

      let event = 'message'
      const data: string[] = []
      for (const line of block.split('\n')) {
        if (line.startsWith('event:')) event = line.slice(6).trim()
        else if (line.startsWith('data:')) data.push(line.slice(5).trimStart())
      }
      if (data.length) {
        try {
          events.push({ event, data: JSON.parse(data.join('\n')) })
        } catch {
          events.push({ event, data: data.join('\n') })
        }
      }
    }
    return events
  }
}
