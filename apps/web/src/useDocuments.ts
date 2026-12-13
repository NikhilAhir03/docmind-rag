import { useCallback, useEffect, useState } from 'react'
import { api, firstError, type DocumentItem } from './api.ts'

const POLL_MS = 3000

/** Document list with upload/delete, polling while anything is still processing. */
export function useDocuments() {
  const [docs, setDocs] = useState<DocumentItem[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const refresh = useCallback(async () => {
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
    void refresh()
  }, [refresh])

  const pending = docs.some((d) => d.status === 'uploaded' || d.status === 'processing')
  useEffect(() => {
    if (!pending) return
    const id = setInterval(() => void refresh(), POLL_MS)
    return () => clearInterval(id)
  }, [pending, refresh])

  const upload = useCallback(async (file: File) => {
    setError(null)
    try {
      const res = await api.uploadDocument(file)
      setDocs((prev) => [res.data, ...prev])
      return true
    } catch (err) {
      setError(firstError(err))
      return false
    }
  }, [])

  const remove = useCallback(async (id: number) => {
    try {
      await api.deleteDocument(id)
      setDocs((prev) => prev.filter((d) => d.id !== id))
    } catch (err) {
      setError(firstError(err))
    }
  }, [])

  return { docs, loading, error, setError, upload, remove, refresh }
}
