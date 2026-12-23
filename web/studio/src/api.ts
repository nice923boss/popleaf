/** Requests to the studio API. */
import type { Report } from '../../shared/types/report.ts'

export class ApiError extends Error {
  constructor(message: string, readonly status: number, readonly code: string, readonly detail: unknown) {
    super(message)
  }

  /** The list of problems, when a package was refused. */
  get report(): Report | null {
    const d = this.detail as Report | null
    return d && Array.isArray(d.errors) ? d : null
  }
}

/** The problems of a package, when that is why a call failed. */
export const refused = (e: unknown): Report | null => (e instanceof ApiError ? e.report : null)

/** Called when the session has ended. */
export const session = { ended: () => {} }

function problem(status: number, text: string): ApiError {
  let e: { message?: string; code?: string; detail?: unknown } = {}
  try {
    e = JSON.parse(text).error ?? {}
  } catch {
    // Not from this server, e.g. a proxy page.
  }
  if (status === 401 && e.code !== 'wrong_password') session.ended()
  return new ApiError(e.message ?? `伺服器回應 ${status}`, status, e.code ?? '', e.detail ?? null)
}

const OFFLINE = '連不上 Popleaf 伺服器，請確認它正在執行'

export async function api<T = void>(method: string, path: string, body?: unknown): Promise<T> {
  const raw = body instanceof Blob
  const r = await fetch(`/api${path}`, {
    method,
    headers: body === undefined || raw ? {} : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : raw ? body : JSON.stringify(body),
  }).catch(() => {
    throw new ApiError(OFFLINE, 0, 'offline', null)
  })
  const text = await r.text()
  if (!r.ok) throw problem(r.status, text)
  return (text ? JSON.parse(text) : undefined) as T
}

/** Files of a package by path; `:package`, `:changes` and `:picture/<id>` are explained in studio.rs. */
export type Upload = Map<string, Blob>

/** Sends a package and reports how much of it has left the computer. */
export function upload<T>(path: string, files: Upload, progress?: (share: number) => void): Promise<T> {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest()
    x.open('POST', `/api${path}`)
    x.upload.onprogress = (e) => progress?.(e.total ? e.loaded / e.total : 0)
    x.onload = () => (x.status < 300 ? resolve(JSON.parse(x.responseText) as T) : reject(problem(x.status, x.responseText)))
    x.onerror = () => reject(new ApiError(OFFLINE, 0, 'offline', null))
    const form = new FormData()
    for (const [name, blob] of files) form.append(name, blob, 'file')
    x.send(form)
  })
}

export const message = (e: unknown) => (e instanceof Error ? e.message : String(e))
