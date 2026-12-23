/// <reference lib="webworker" />
/** Runs the WASM engine off the main thread. One frame in, one result out. */
import wasmUrl from './popleaf.wasm?url'

export type ToWorker =
  | { type: 'start'; w: number; h: number; focal: number }
  | { type: 'target'; id: number; data: ArrayBuffer }
  | { type: 'frame'; data: ArrayBuffer; t: number }
  | { type: 'reset' }

export type FromWorker =
  | { type: 'ready' }
  | { type: 'failed'; message: string }
  | { type: 'result'; out: Float32Array; data: ArrayBuffer; ms: number }

interface Engine {
  memory: WebAssembly.Memory
  alloc(n: number): number
  init(w: number, h: number, focal: number): number
  add_target(ptr: number, n: number): number
  process(t: number): number
  reset(): void
}

const ctx = self as unknown as DedicatedWorkerGlobalScope
const send = (m: FromWorker, transfer: Transferable[] = []) => ctx.postMessage(m, transfer)

/** Numbers per result, as laid out in crates/wasm. */
const OUT = 25

let engine: Engine | undefined
let frame = 0
let size = 0
/** Engine index to the caller's id, and the files to add again after a restart. */
let order: number[] = []
const files = new Map<number, ArrayBuffer>()

function add(id: number, data: ArrayBuffer) {
  if (!engine || !size) return
  const ptr = engine.alloc(data.byteLength)
  new Uint8Array(engine.memory.buffer).set(new Uint8Array(data), ptr)
  if (engine.add_target(ptr, data.byteLength) >= 0) order.push(id)
}

const queue: ToWorker[] = []

function handle(m: ToWorker) {
  if (!engine) return
  if (m.type === 'start') {
    size = m.w * m.h
    order = []
    frame = engine.init(m.w, m.h, m.focal)
    files.forEach((data, id) => add(id, data))
  } else if (m.type === 'target') {
    files.set(m.id, m.data)
    add(m.id, m.data)
  } else if (m.type === 'reset') {
    engine.reset()
  } else if (m.data.byteLength === size) {
    const t0 = performance.now()
    new Uint8Array(engine.memory.buffer).set(new Uint8Array(m.data), frame)
    const ptr = engine.process(m.t)
    const out = new Float32Array(engine.memory.buffer, ptr, OUT).slice()
    out[1] = order[out[1]] ?? -1
    send({ type: 'result', out, data: m.data, ms: performance.now() - t0 }, [out.buffer, m.data])
  } else {
    // A frame of the previous size, sent just before a rotation.
    send({ type: 'result', out: new Float32Array(OUT), data: m.data, ms: 0 }, [m.data])
  }
}

ctx.onmessage = (e: MessageEvent<ToWorker>) => (engine ? handle(e.data) : queue.push(e.data))

async function boot() {
  const response = await fetch(wasmUrl)
  if (!response.ok) throw new Error(`engine ${response.status}`)
  const { instance } = await WebAssembly.instantiate(await response.arrayBuffer())
  engine = instance.exports as unknown as Engine
  queue.splice(0).forEach(handle)
  send({ type: 'ready' })
}

boot().catch((e) => send({ type: 'failed', message: String(e) }))
