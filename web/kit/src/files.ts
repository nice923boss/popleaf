/** Files people hand over, as paths and contents. */
import type { ScanSet } from '../../shared/types/public.ts'
import type { Manifest } from '../../shared/types/manifest.ts'
import type { Kernel } from './kernel.js'
import Desk from './desk.ts?worker&inline'

export type Files = Map<string, Uint8Array<ArrayBuffer>>

type Remote = { [K in keyof Kernel]: (...args: Parameters<Kernel[K]>) => Promise<ReturnType<Kernel[K]>> }

/** The checks, answering one after the other from their own thread. */
export function openDesk(): Remote {
  const worker = new Desk()
  const waiting = new Map<number, { ok: (v: unknown) => void; no: (e: Error) => void }>()
  let last = 0
  worker.onmessage = ({ data }) => {
    const w = waiting.get(data.id)
    waiting.delete(data.id)
    if (data.error) w?.no(new Error(data.error))
    else w?.ok(data.value)
  }
  const ask = (name: string) => (...args: unknown[]) =>
    new Promise((ok, no) => {
      waiting.set(++last, { ok, no })
      worker.postMessage({ id: last, name, args })
    })
  return new Proxy({} as Remote, { get: (_, name) => (name === 'then' ? undefined : ask(String(name))) })
}

const bytes = async (f: Blob) => new Uint8Array(await f.arrayBuffer())

const HIDDEN = /^(\.|_|node_modules$|src$)/

type Handle = FileSystemHandle & { getFile(): Promise<File>; values(): AsyncIterable<Handle> }

export async function fromDrop(items: DataTransferItemList): Promise<Files> {
  const out: Files = new Map()
  // The list empties once the event is over, so everything is taken from it first.
  const given = [...items].filter((i) => i.kind === 'file').map((i) => ({
    // Entries cannot be read on a page opened from disk; handles can, where the browser has them.
    handle: location.protocol !== 'file:' ? null : (i as unknown as { getAsFileSystemHandle?: () => Promise<Handle> }).getAsFileSystemHandle?.().catch(() => null),
    entry: i.webkitGetAsEntry(),
    file: i.getAsFile(),
  }))
  const read = async (at: Handle, path: string): Promise<void> => {
    if (at.kind === 'file') out.set(path, await bytes(await at.getFile()))
    else if (!HIDDEN.test(at.name)) for await (const one of at.values()) await read(one, `${path}/${one.name}`)
  }
  const walk = async (e: FileSystemEntry): Promise<void> => {
    if (e.isFile) {
      const file = await new Promise<File>((ok, no) => (e as FileSystemFileEntry).file(ok, no))
      out.set(e.fullPath.slice(1), await bytes(file))
      return
    }
    if (HIDDEN.test(e.name)) return
    const reader = (e as FileSystemDirectoryEntry).createReader()
    for (;;) {
      const some = await new Promise<FileSystemEntry[]>((ok, no) => reader.readEntries(ok, no))
      if (!some.length) return
      for (const one of some) await walk(one)
    }
  }
  for (const { handle, entry, file } of given) {
    const held = await handle
    if (held) await read(held, held.name)
    else if (file && !entry?.isDirectory) out.set(file.name, await bytes(file))
    else if (entry) await walk(entry)
  }
  return out
}

export async function fromPicker(list: FileList): Promise<Files> {
  const out: Files = new Map()
  for (const f of list) {
    const path = f.webkitRelativePath || f.name
    if (/(^|\/)(\.|_|node_modules\/|src\/)/.test(path)) continue
    out.set(path, await bytes(f))
  }
  return out
}

/** Paths as the manifest writes them: relative to the folder it lies in. */
export function rooted(files: Files): Files {
  const at = [...files.keys()].filter((p) => /(^|\/)popleaf\.json$/.test(p)).sort((a, b) => a.length - b.length)[0]
  if (!at) return files
  const root = at.slice(0, -'popleaf.json'.length)
  return new Map([...files].filter(([p]) => p.startsWith(root)).map(([p, d]) => [p.slice(root.length), d]))
}

const TYPES: Record<string, string> = {
  js: 'text/javascript', mjs: 'text/javascript', json: 'application/json', glb: 'model/gltf-binary', gltf: 'model/gltf+json',
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', svg: 'image/svg+xml',
  mp4: 'video/mp4', webm: 'video/webm', mp3: 'audio/mpeg', m4a: 'audio/mp4', ogg: 'audio/ogg', wav: 'audio/wav',
}
const typeOf = (path: string) => TYPES[path.split('.').pop()?.toLowerCase() ?? ''] ?? 'application/octet-stream'

/** Gives every file of a work an address of its own, without a server. */
export class Shelf {
  private made = new Map<string, string>()

  constructor(private files: Files) {}

  /** Undefined when there is no such file, which the player reports by name. */
  url = (path: string): string | undefined => {
    const known = this.made.get(path)
    if (known) return known
    const data = this.files.get(path)
    if (!data) return undefined
    const parts: BlobPart[] = /\.m?js$/.test(path) ? [this.script(path, data)] : [data]
    const url = URL.createObjectURL(new Blob(parts, { type: typeOf(path) }))
    this.made.set(path, url)
    return url
  }

  /** Scripts import each other by relative path, which means nothing to a blob. */
  private script(path: string, data: Uint8Array, open: string[] = []): string {
    if (open.includes(path)) throw new Error(`腳本互相引用：${[...open, path].join(' → ')}`)
    const code = new TextDecoder().decode(data)
    const swapped = code.replace(/((?:\bfrom|\bimport)\s*\(?\s*)(['"])(\.{1,2}\/[^'"]+)\2/g, (_, head: string, q: string, to: string) => {
      const target = new URL(to, `file:///${path}`).pathname.slice(1)
      const next = this.files.get(decodeURIComponent(target))
      if (!next) throw new Error(`${path} 引用的 ${to} 不存在`)
      const url = this.made.get(target) ?? URL.createObjectURL(new Blob([this.script(target, next, [...open, path])], { type: 'text/javascript' }))
      this.made.set(target, url)
      return `${head}${q}${url}${q}`
    })
    return `${swapped}\n//# sourceURL=${path}`
  }

  close() {
    this.made.forEach((url) => URL.revokeObjectURL(url))
    this.made.clear()
  }
}

/** The same description the server would send, made from the files at hand. */
export async function toScanSet(manifest: Manifest, shelf: Shelf, plf: (i: number) => string): Promise<ScanSet> {
  const targets = await Promise.all(manifest.targets.map(async (t, i) => {
    const url = shelf.url(t.image)
    if (!url) throw new Error(`找不到辨識圖 ${t.image}`)
    const img = new Image()
    img.src = url
    await img.decode()
    return { id: t.id, label: t.label ?? null, aspect: img.naturalHeight / img.naturalWidth, widthMm: t.widthMm, data: plf(i), picture: url, thumb: url }
  }))
  const about = {
    slug: manifest.slug, title: manifest.title, description: manifest.description, credit: manifest.credit ?? null,
    cover: (manifest.cover && shelf.url(manifest.cover)) || null,
  }
  return { title: manifest.title, text: '', works: [{ key: manifest.slug, base: '/', about, scene: manifest.scene, targets, bytes: 0, files: [] }] }
}
