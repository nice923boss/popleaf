import type { FromWorker, ToWorker } from './worker.ts'

/** The hint sticker in pixels of the tracking frame. */
export interface Sticker {
  x: number
  y: number
  radius: number
  /** Clockwise turn in radians. */
  angle: number
}

export interface Result {
  /** 0 searching, 1 tracking, 2 briefly predicted. */
  state: 0 | 1 | 2
  target: number
  quality: number
  inliers: number
  /** Focal length in pixels of the tracking frame, and its relative uncertainty. */
  focal: number
  focalSigma: number
  /** Mean brightness of the frame, 0 to 255. */
  luma: number
  /** Changes with every new lock. */
  lock: number
  /** Plane to camera: x right, y down, z forward. Row major. */
  r: Float32Array
  t: Float32Array
  /** Only while searching. */
  sticker?: Sticker
  ms: number
}

/** The tracking engine in its worker. Takes one frame at a time. */
export class Tracker {
  readonly ready: Promise<void>
  private worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
  private waiting?: (r: Result) => void
  private spare?: ArrayBuffer

  constructor() {
    this.ready = new Promise((resolve, reject) => {
      this.worker.onmessage = (e: MessageEvent<FromWorker>) => {
        const m = e.data
        if (m.type === 'ready') resolve()
        else if (m.type === 'failed') reject(new Error(m.message))
        else this.finish(m.out, m.data, m.ms)
      }
      this.worker.onerror = (e) => reject(new Error(e.message))
    })
    // Whoever awaits `ready` handles this; it may fail before anyone does.
    this.ready.catch(() => {})
  }

  private send(m: ToWorker, transfer: Transferable[] = []) {
    this.worker.postMessage(m, transfer)
  }

  private finish(o: Float32Array, data: ArrayBuffer, ms: number) {
    this.spare = data
    const done = this.waiting
    this.waiting = undefined
    done?.({
      state: o[0] as 0 | 1 | 2, target: o[1], quality: o[2], inliers: o[3], focal: o[4], focalSigma: o[5],
      luma: o[6], lock: o[7], r: o.slice(8, 17), t: o.slice(17, 20), ms,
      sticker: o[20] > 0 ? { x: o[21], y: o[22], radius: o[23], angle: o[24] } : undefined,
    })
  }

  start(w: number, h: number, focal: number) {
    this.send({ type: 'start', w, h, focal })
  }

  addTarget(id: number, data: ArrayBuffer) {
    this.send({ type: 'target', id, data }, [data])
  }

  /** A buffer for the next frame, reusing the one the worker gave back. */
  buffer(n: number): Uint8Array<ArrayBuffer> {
    const b = this.spare?.byteLength === n ? this.spare : new ArrayBuffer(n)
    this.spare = undefined
    return new Uint8Array(b)
  }

  track(gray: Uint8Array<ArrayBuffer>, t: number): Promise<Result> {
    return new Promise((resolve) => {
      this.waiting = resolve
      this.send({ type: 'frame', data: gray.buffer, t }, [gray.buffer])
    })
  }

  reset() {
    this.send({ type: 'reset' })
  }

  dispose() {
    this.worker.terminate()
  }
}
