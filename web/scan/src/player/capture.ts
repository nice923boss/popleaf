/** Photos and videos of what is on the canvas. */
import type { Sound } from './sound.ts'

const TYPES = ['video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm']

export const MAX_SECONDS = 60

export interface Shot {
  kind: 'photo' | 'video'
  file: File
  url: string
}

const stamp = () => {
  const d = new Date()
  const two = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}${two(d.getMonth() + 1)}${two(d.getDate())}-${two(d.getHours())}${two(d.getMinutes())}${two(d.getSeconds())}`
}

function shot(kind: Shot['kind'], blob: Blob, name: string): Shot {
  const type = blob.type.split(';')[0]
  const file = new File([blob], `${name}-${stamp()}.${type.split('/')[1].replace('jpeg', 'jpg')}`, { type })
  return { kind, file, url: URL.createObjectURL(file) }
}

/** Must be called right after rendering, in the same task. */
export function photo(canvas: HTMLCanvasElement, name: string): Promise<Shot> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(shot('photo', b, name)) : reject(new Error('empty'))), 'image/jpeg', 0.94)
  })
}

export const canRecord = () =>
  typeof MediaRecorder !== 'undefined' && 'captureStream' in HTMLCanvasElement.prototype && TYPES.some((t) => MediaRecorder.isTypeSupported(t))

export class Recording {
  readonly started = performance.now()
  private recorder: MediaRecorder
  private parts: Blob[] = []
  private stream: MediaStream

  constructor(canvas: HTMLCanvasElement, sound: Sound) {
    this.stream = canvas.captureStream(30)
    const audio = sound.record()
    if (audio) this.stream.addTrack(audio)
    const mimeType = TYPES.find((t) => MediaRecorder.isTypeSupported(t))
    this.recorder = new MediaRecorder(this.stream, { mimeType, videoBitsPerSecond: 9_000_000, audioBitsPerSecond: 160_000 })
    this.recorder.ondataavailable = (e) => e.data.size && this.parts.push(e.data)
    this.recorder.start(1000)
  }

  get seconds() {
    return (performance.now() - this.started) / 1000
  }

  finish(name: string): Promise<Shot> {
    return new Promise((resolve) => {
      this.recorder.onstop = () => {
        this.stream.getVideoTracks().forEach((t) => t.stop())
        resolve(shot('video', new Blob(this.parts, { type: this.recorder.mimeType }), name))
      }
      this.recorder.stop()
    })
  }
}

/** Opens the share sheet where there is one, which is also how iPhones save to Photos. */
export async function deliver(s: Shot, title: string): Promise<void> {
  const data = { files: [s.file], title }
  if (navigator.canShare?.(data) && navigator.maxTouchPoints > 0) {
    await navigator.share(data).catch((e: DOMException) => {
      if (e.name !== 'AbortError') save(s)
    })
  } else {
    save(s)
  }
}

export function save(s: Shot) {
  const a = document.createElement('a')
  a.href = s.url
  a.download = s.file.name
  a.click()
}
