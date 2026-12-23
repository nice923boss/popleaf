import type { Found, ScanSet } from '../../shared/types/public.ts'

/** The author kit runs the player without a server: it finds the files itself and counts nothing. */
export const source: { locate?: (path: string) => string; quiet?: boolean } = {}

export class LoadError extends Error {}

async function get<T>(path: string): Promise<T> {
  const r = await fetch(path).catch(() => {
    throw new LoadError('連不上伺服器，請檢查網路後再試一次')
  })
  if (r.ok) return r.json()
  const body = await r.json().catch(() => null)
  throw new LoadError(body?.error?.message ?? `伺服器暫時沒有回應（${r.status}）`)
}

export interface Scope {
  work?: string
  collection?: string
  preview?: string
}

export function scanSet(scope: Scope) {
  const q = new URLSearchParams(Object.entries(scope).filter(([, v]) => v) as [string, string][])
  return get<ScanSet>(`/api/scan?${q}`)
}

/** The name of a work, known only after its picture has been found. */
export const foundName = (key: string) => get<Found>(`/api/found/${key}`)

export type EventName = 'open' | 'found' | 'finish' | 'photo' | 'video'

/** Counts what visitors do. Carries no personal data and never blocks anything. */
export function report(key: string, event: EventName) {
  if (source.quiet) return
  const body = JSON.stringify({ key, event })
  fetch('/api/event', { method: 'POST', headers: { 'content-type': 'application/json' }, body, keepalive: true }).catch(() => {})
}

/** Downloads a file and reports how much has arrived, from 0 to 1. */
export async function download(url: string, onBytes?: (n: number) => void): Promise<ArrayBuffer> {
  const r = await fetch(url).catch(() => {
    throw new LoadError('下載中斷，請檢查網路後再試一次')
  })
  if (!r.ok || !r.body) throw new LoadError(`檔案下載失敗（${r.status}）`)
  if (!onBytes) return r.arrayBuffer()
  const parts: Uint8Array[] = []
  const reader = r.body.getReader()
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    parts.push(value)
    onBytes(value.length)
  }
  return new Blob(parts as BlobPart[]).arrayBuffer()
}
