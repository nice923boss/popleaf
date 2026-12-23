export type CameraProblem = 'denied' | 'missing' | 'busy' | 'unsupported' | 'embedded'

export class CameraError extends Error {
  constructor(readonly problem: CameraProblem) {
    super(problem)
  }
}

const EMBEDDED = /\b(FBAN|FBAV|Instagram|MicroMessenger|Threads|TikTok|musical_ly)\b/i

/** Apps whose built-in browser usually has no camera access. */
export const inAppBrowser = () => EMBEDDED.test(navigator.userAgent)

export const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)

const weak = () => (navigator.hardwareConcurrency ?? 8) <= 4

/** The rear camera as a playing video element. */
export class Camera {
  readonly video: HTMLVideoElement
  private stream?: MediaStream

  constructor() {
    this.video = document.createElement('video')
    this.video.muted = true
    this.video.playsInline = true
    this.video.setAttribute('playsinline', '')
  }

  async open(): Promise<void> {
    if (!navigator.mediaDevices?.getUserMedia) throw new CameraError(inAppBrowser() ? 'embedded' : 'unsupported')
    const [width, height] = weak() ? [1280, 720] : [1920, 1080]
    const wish = { width: { ideal: width }, height: { ideal: height }, frameRate: { ideal: 30, max: 60 } }
    const ask = (video: MediaTrackConstraints) => navigator.mediaDevices.getUserMedia({ audio: false, video })
    try {
      this.stream = await ask({ ...wish, facingMode: { ideal: 'environment' } })
    } catch (e) {
      const name = (e as DOMException).name
      if (name === 'NotAllowedError' || name === 'SecurityError') throw new CameraError(inAppBrowser() ? 'embedded' : 'denied')
      if (name === 'NotFoundError') throw new CameraError('missing')
      // Some phones refuse a combination of wishes they cannot meet exactly.
      this.stream = await ask({ facingMode: 'environment' }).catch(() => {
        throw new CameraError('busy')
      })
    }
    this.video.srcObject = this.stream
    await this.video.play()
    await this.keepFocus()
  }

  private get track() {
    return this.stream?.getVideoTracks()[0]
  }

  private async keepFocus() {
    const modes = (this.track?.getCapabilities?.() as { focusMode?: string[] } | undefined)?.focusMode
    if (!modes?.includes('continuous')) return
    await this.track?.applyConstraints({ advanced: [{ focusMode: 'continuous' } as MediaTrackConstraintSet] }).catch(() => {})
  }

  /** Key under which the lens calibration of this camera is remembered. */
  get key() {
    const { videoWidth: w, videoHeight: h } = this.video
    return `popleaf.focal.${this.track?.label || 'camera'}.${Math.max(w, h)}x${Math.min(w, h)}`
  }

  get alive() {
    return this.track?.readyState === 'live' && !this.track.muted
  }

  /** Phones stop the camera while the page is in the background. */
  async resume() {
    if (this.track?.readyState === 'live') {
      await this.video.play().catch(() => {})
      return
    }
    this.close()
    await this.open()
  }

  close() {
    this.stream?.getTracks().forEach((t) => t.stop())
    this.stream = undefined
    this.video.srcObject = null
  }
}
