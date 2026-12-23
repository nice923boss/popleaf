/**
 * Files of the works, fetched once and kept on the phone.
 *
 * Fetching ahead stands in line at the server, so a crowd arriving together
 * does not choke it. What a visitor is looking at right now goes first.
 */
import type { ScanFile, ScanSet, ScanWork } from '../../shared/types/public.ts'
import { LoadError } from './api.ts'

const STORE = 'popleaf-files'
const DIARY = 'popleaf-files'
/** Unused files go after this many days. The browser may drop them earlier. */
const KEEP_DAYS = 30
const KEEP_BYTES = 400e6
const LANES = 3
/** Silence after which a visitor is told about the line. */
const QUIET = 2500

const TYPES: Record<string, string> = {
  glb: 'model/gltf-binary', gltf: 'model/gltf+json', json: 'application/json', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg',
  webp: 'image/webp', svg: 'image/svg+xml', mp4: 'video/mp4', webm: 'video/webm', mp3: 'audio/mpeg', m4a: 'audio/mp4', ogg: 'audio/ogg', wav: 'audio/wav',
}

const extension = (path: string) => path.slice(path.lastIndexOf('.') + 1).toLowerCase()
/** Scripts import each other by path, so they keep their own address and live in the browser's cache. */
const isScript = (path: string) => /^m?js$/.test(extension(path))
const address = (hash: string) => `/d/${hash}.bin`
const today = () => Math.floor(Date.now() / 864e5)
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))

// --- what is on the phone -------------------------------------------------

/** Day of last use and size of every kept file. */
type Diary = Record<string, [day: number, size: number]>

function diary(change?: (d: Diary) => void): Diary {
  let d: Diary = {}
  try {
    d = JSON.parse(localStorage.getItem(DIARY) ?? '{}')
    if (change) {
      change(d)
      localStorage.setItem(DIARY, JSON.stringify(d))
    }
  } catch {
    // Private windows may refuse storage: files then last as long as the page.
  }
  return d
}

const openStore = () => (globalThis.caches ? caches.open(STORE).catch(() => undefined) : Promise.resolve(undefined))

/** Drops what nobody has used for a while, oldest first. */
async function tidy(store: Cache, wanted: Set<string>) {
  const old = diary()
  const known = Object.entries(old).sort(([, a], [, b]) => b[0] - a[0])
  let bytes = 0
  const keep = new Set(known.filter(([, [day, size]]) => (bytes += size) <= KEEP_BYTES && today() - day <= KEEP_DAYS).map(([hash]) => hash))
  const hashOf = (r: Request) => new URL(r.url).pathname.slice(3, -4)
  const kept = new Set<string>()
  for (const r of await store.keys()) {
    const hash = hashOf(r)
    if (keep.has(hash) || wanted.has(hash)) kept.add(hash)
    else await store.delete(r)
  }
  // The browser may have dropped files on its own.
  diary((d) => Object.keys(d).forEach((h) => old[h] && !kept.has(h) && delete d[h]))
}

// --- fetching -------------------------------------------------------------

interface Job {
  done: Promise<Blob>
  /** Nothing has arrived yet, so asking again without standing in line loses nothing. */
  idle: boolean
  urgent: boolean
  stop: AbortController
}

export interface Stock {
  bytes: number
  total: number
  /** Others are being served first. */
  queued: boolean
  /** Everything is on the phone. */
  ready: boolean
  /** Fetching ahead has given up; files still come when they are needed. */
  stopped: boolean
}

export class Depot {
  onChange: (s: Stock) => void = () => {}
  private store = openStore()
  private jobs = new Map<string, Job>()
  private blobs = new Map<string, Blob>()
  private urls = new Map<string, string>()
  private have = new Set<string>()
  private got = new Map<string, number>()
  private files: Map<string, { file: ScanFile; work: ScanWork }>
  private heard = performance.now()
  private running?: Promise<void>
  private stopped = false
  private checked: Promise<void>

  constructor(set: ScanSet) {
    this.files = new Map(set.works.flatMap((work) => work.files.map((file) => [isScript(file.path) ? work.base + file.path : file.hash, { file, work }])))
    this.checked = this.look()
  }

  /** Bytes of the whole set. */
  get total() {
    return [...this.files.values()].reduce((n, f) => n + f.file.size, 0)
  }

  private async look() {
    const store = await this.store
    if (!store) return
    const wanted = new Set([...this.files.values()].map((f) => f.file.hash))
    await tidy(store, wanted).catch(() => {})
    const kept = (await store.keys().catch(() => [])).map((r) => new URL(r.url).pathname.slice(3, -4))
    kept.filter((h) => this.files.has(h)).forEach((h) => this.have.add(h))
    diary((d) => this.have.forEach((h) => d[h] && (d[h] = [today(), d[h][1]])))
  }

  /** Resolves to what is still missing, in bytes. */
  async missing() {
    await this.checked
    return [...this.files].reduce((n, [id, f]) => n + (this.have.has(id) ? 0 : f.file.size), 0)
  }

  private tell(queued = false) {
    let bytes = 0
    for (const [id, f] of this.files) bytes += this.have.has(id) ? f.file.size : Math.min(f.file.size, this.got.get(id) ?? 0)
    this.onChange({ bytes, total: this.total, queued, ready: this.have.size === this.files.size, stopped: this.stopped })
  }

  /** Fetches the whole set in the background. Safe to call again after it stopped. */
  ahead(): Promise<void> {
    return (this.running ??= this.stockUp().finally(() => (this.running = undefined)))
  }

  private async stockUp() {
    await this.checked
    this.stopped = false
    // Phones that start together ask for different files, which fills the edge faster.
    const rest = [...this.files.keys()].filter((id) => !this.have.has(id)).map((id) => [Math.random(), id] as const).sort((a, b) => a[0] - b[0]).map(([, id]) => id)
    this.heard = performance.now()
    this.tell()
    const watch = setInterval(() => performance.now() - this.heard > QUIET && this.tell(true), 1000)
    const lane = async () => {
      for (let id = rest.pop(); id !== undefined; id = rest.pop()) await this.take(id, false)
    }
    try {
      await Promise.all(Array.from({ length: LANES }, lane))
      // Firefox would interrupt the visitor with a question.
      if (!/firefox/i.test(navigator.userAgent)) navigator.storage?.persist?.().catch(() => {})
    } catch (e) {
      rest.length = 0
      this.stopped = true
      throw e
    } finally {
      clearInterval(watch)
      this.tell()
    }
  }

  /** Gets every file of a work into reach, before anything else. */
  async need(work: ScanWork, onShare: (n: number) => void = () => {}) {
    await this.checked
    const files = work.files.filter((f) => !isScript(f.path))
    const total = files.reduce((n, f) => n + f.size, 0) || 1
    const share = () => onShare(files.reduce((n, f) => n + (this.blobs.has(f.hash) ? f.size : Math.min(f.size, this.got.get(f.hash) ?? 0)), 0) / total)
    const watch = setInterval(share, 100)
    try {
      await Promise.all(files.map((f) => this.hold(f.hash)))
    } finally {
      clearInterval(watch)
    }
  }

  /** One file, ready to be read. Undefined when the set does not list it. */
  async open(work: ScanWork, path: string): Promise<Blob | undefined> {
    const file = work.files.find((f) => f.path === path)
    return file && this.hold(file.hash)
  }

  /** Address of a file that is in reach. */
  locate(work: ScanWork, path: string): string | undefined {
    const file = isScript(path) ? undefined : work.files.find((f) => f.path === path)
    const blob = file && this.blobs.get(file.hash)
    if (!blob) return
    const known = this.urls.get(file.hash)
    if (known) return known
    const url = URL.createObjectURL(blob.slice(0, blob.size, TYPES[extension(path)] ?? ''))
    this.urls.set(file.hash, url)
    return url
  }

  private async hold(hash: string): Promise<Blob> {
    const known = this.blobs.get(hash)
    if (known) return known
    await this.checked
    const kept = await (await this.store)?.match(address(hash)).catch(() => undefined)
    const blob = kept ? await kept.blob() : await this.take(hash, true)
    this.blobs.set(hash, blob)
    return blob
  }

  private take(id: string, urgent: boolean): Promise<Blob> {
    const job = this.jobs.get(id)
    if (job && (job.urgent || !urgent || !job.idle)) return job.done
    const stop = new AbortController()
    const next: Job = { idle: true, urgent, stop, done: this.fetch(id, urgent, stop.signal, () => (next.idle = false)) }
    this.jobs.set(id, next)
    if (job) {
      // Whoever waits for the slow request gets the fast one.
      job.stop.abort(next.done)
    }
    next.done.finally(() => this.jobs.get(id) === next && this.jobs.delete(id)).catch(() => {})
    return next.done
  }

  private async fetch(id: string, urgent: boolean, signal: AbortSignal, started: () => void): Promise<Blob> {
    const { file, work } = this.files.get(id)!
    const url = isScript(file.path) ? work.base + file.path : address(file.hash)
    const tries = urgent ? 4 : 40
    for (let n = 1; ; n++) {
      try {
        const r = await fetch(url, { signal, headers: urgent ? {} : { 'x-ahead': '1' } })
        if (r.status === 503 && n < tries) {
          await wait((Number(r.headers.get('retry-after')) || 4) * 1000 * (0.5 + Math.random()))
          continue
        }
        if (!r.ok || !r.body) throw new LoadError(`檔案下載失敗（${r.status}）`)
        const blob = await this.read(id, r.body, started)
        if (file.size && blob.size !== file.size) throw new Error('short file')
        await this.keep(id, file, blob)
        return blob
      } catch (e) {
        if (signal.aborted) return signal.reason as Promise<Blob>
        this.got.delete(id)
        // Not there any more, or the connection is gone for good.
        if (e instanceof LoadError || n >= Math.min(tries, 5)) throw e instanceof LoadError ? e : new LoadError('下載中斷，請檢查網路後再試一次')
        await wait(600 * 2 ** n)
      }
    }
  }

  private async read(id: string, body: ReadableStream<Uint8Array>, started: () => void) {
    const parts: Uint8Array[] = []
    const reader = body.getReader()
    let bytes = 0
    for (;;) {
      const { done, value } = await reader.read()
      if (done) return new Blob(parts as BlobPart[])
      started()
      parts.push(value)
      this.got.set(id, (bytes += value.length))
      this.heard = performance.now()
      this.tell()
    }
  }

  private async keep(id: string, file: ScanFile, blob: Blob) {
    if (!isScript(file.path)) {
      const store = await this.store
      const kept = await store?.put(address(file.hash), new Response(blob)).then(() => true, () => false)
      if (kept) diary((d) => (d[file.hash] = [today(), file.size]))
      // No room on the phone: hold on to it while the page is open.
      else this.blobs.set(file.hash, blob)
    }
    this.have.add(id)
    this.tell()
  }
}

const depots = new WeakMap<ScanSet, Depot>()

export function depotFor(set: ScanSet): Depot {
  const known = depots.get(set) ?? new Depot(set)
  depots.set(set, known)
  return known
}
