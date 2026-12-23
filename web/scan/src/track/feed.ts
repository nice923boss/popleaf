/**
 * Locks the picture on screen to the pose computed from it.
 *
 * While tracking, a camera frame is shown only once its own pose is known, so
 * content never lags behind or runs ahead of the background. While searching,
 * frames go straight to the screen. When the lock breaks, the last locked frame
 * stays until the content has left, or it would float over a picture it does
 * not belong to.
 */
import {
  LinearFilter, Mesh, NearestFilter, NoBlending, NoColorSpace, OrthographicCamera, PlaneGeometry, RawShaderMaterial,
  RGBAFormat, Texture, UnsignedByteType, Vector2, WebGLRenderTarget, type WebGLRenderer,
} from 'three'
import type { Camera } from './camera.ts'
import type { Result, Tracker } from './tracker.ts'

const LONG_SIDE = 640

/** Averages 2 × 2 samples per pixel and packs four gray pixels into one RGBA pixel. */
const GRAY = {
  vertexShader: `precision highp float; attribute vec3 position; void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }`,
  fragmentShader: `precision highp float;
    uniform sampler2D map;
    uniform vec2 size;
    float luma(vec2 p) {
      vec3 c = texture2D(map, (p + vec2(-.25, -.25)) / size).rgb + texture2D(map, (p + vec2(.25, -.25)) / size).rgb
             + texture2D(map, (p + vec2(-.25, .25)) / size).rgb + texture2D(map, (p + vec2(.25, .25)) / size).rgb;
      return dot(c, vec3(.07475, .14675, .0285));
    }
    void main() {
      vec2 p = vec2(floor(gl_FragCoord.x) * 4.0 + .5, gl_FragCoord.y);
      gl_FragColor = vec4(luma(p), luma(p + vec2(1., 0.)), luma(p + vec2(2., 0.)), luma(p + vec2(3., 0.)));
    }`,
}

export interface Shown {
  texture: Texture
  /** Present when the picture on screen carries a pose. */
  result?: Result
}

export class Feed {
  /** Size of the tracking frame. */
  readonly size = new Vector2()
  onFrame: (shown: Shown) => void = () => {}
  /** Every result, also while nothing is locked. */
  onResult: (r: Result) => void = () => {}
  /** True while content placed by the last pose is still visible. */
  hold: () => boolean = () => false
  stats = { track: 0, read: 0, fps: 0 }

  private textures: Texture[]
  private back = 0
  /** The locked frame on screen, which must not be painted over. */
  private kept?: Texture
  private target?: WebGLRenderTarget
  private quad: Mesh<PlaneGeometry, RawShaderMaterial>
  private eye = new OrthographicCamera()
  private busy = false
  private fresh = false
  private locked = false
  private running = false
  private focal = 0
  private video: HTMLVideoElement
  private sourceSize = ''
  private asyncRead = true
  private last = 0
  private epoch = 0

  constructor(private renderer: WebGLRenderer, private camera: Camera, private tracker: Tracker) {
    this.video = camera.video
    this.textures = [this.texture(), this.texture(), this.texture()]
    const material = new RawShaderMaterial({
      ...GRAY, uniforms: { map: { value: null }, size: { value: this.size } }, blending: NoBlending, depthTest: false, depthWrite: false,
    })
    this.quad = new Mesh(new PlaneGeometry(2, 2), material)
    this.quad.frustumCulled = false
  }

  private texture() {
    const t = new Texture(this.video as unknown as HTMLImageElement)
    t.flipY = false
    t.generateMipmaps = false
    t.minFilter = t.magFilter = LinearFilter
    t.colorSpace = NoColorSpace
    return t
  }

  start() {
    this.running = true
    const remembered = Number(localStorage.getItem(this.camera.key))
    this.focal = remembered > 0 ? remembered : 0
    this.listen()
  }

  stop() {
    this.running = false
    this.locked = false
    this.kept = undefined
    this.epoch++
  }

  private listen() {
    const next = () => {
      if (!this.running) return
      this.fresh = true
      this.pump()
      this.listen()
    }
    if ('requestVideoFrameCallback' in this.video) this.video.requestVideoFrameCallback(next)
    else requestAnimationFrame(next)
  }

  private upload(t: Texture) {
    t.needsUpdate = true
    this.renderer.initTexture(t)
  }

  /** Adapts to the camera size, which also changes when the phone is turned. */
  private fit() {
    const { videoWidth: w, videoHeight: h } = this.video
    if (!w || !h) return false
    const key = `${w}x${h}`
    if (key === this.sourceSize) return true
    this.sourceSize = key
    this.epoch++
    const long = Math.max(w, h)
    this.size.set(Math.round((w * LONG_SIDE) / long / 4) * 4, Math.round((h * LONG_SIDE) / long / 4) * 4)
    // The texture upload reads these attributes, which a video leaves at 0.
    Object.assign(this.video, { width: w, height: h })
    this.textures.forEach((t) => t.dispose())
    this.textures = [this.texture(), this.texture(), this.texture()]
    this.kept = undefined
    this.target?.dispose()
    this.target = new WebGLRenderTarget(this.size.x / 4, this.size.y, {
      format: RGBAFormat, type: UnsignedByteType, minFilter: NearestFilter, magFilter: NearestFilter, depthBuffer: false,
    })
    this.tracker.start(this.size.x, this.size.y, this.focal)
    return true
  }

  private pump() {
    if (!this.running || !this.fresh || this.video.readyState < 2 || !this.fit()) return
    if (this.busy) {
      // Keep the live picture moving until there is a pose to wait for.
      if (this.live()) this.show(this.textures[this.other()])
      return
    }
    this.fresh = false
    void this.track()
  }

  private live() {
    if (this.locked || (this.kept && this.hold())) return false
    this.kept = undefined
    return true
  }

  /** A texture that is neither being tracked nor kept on screen. */
  private other() {
    const next = (this.back + 1) % 3
    return this.textures[next] === this.kept ? (next + 1) % 3 : next
  }

  private show(t: Texture, result?: Result) {
    if (!result) this.upload(t)
    this.onFrame({ texture: t, result })
  }

  private async track() {
    this.busy = true
    const { epoch } = this
    try {
      const texture = this.textures[this.back]
      this.upload(texture)
      if (this.live()) this.onFrame({ texture })
      const t = performance.now()
      const gray = await this.gray(texture)
      this.stats.read = performance.now() - t
      if (epoch !== this.epoch) return
      const result = await this.tracker.track(gray, t)
      if (epoch !== this.epoch || !this.running) return
      this.finish(texture, result, t)
    } finally {
      this.busy = false
    }
    this.pump()
  }

  private finish(texture: Texture, result: Result, t: number) {
    this.stats.track = result.ms
    this.stats.fps += (1000 / Math.max(1, t - this.last) - this.stats.fps) * 0.1
    this.last = t
    const locked = result.state !== 0
    this.onResult(result)
    if (locked) {
      this.kept = texture
      this.onFrame({ texture, result })
      this.remember(result)
    }
    this.locked = locked
    this.back = this.other()
  }

  private remember(r: Result) {
    if (r.focalSigma > 0.012 || r.state !== 1 || Math.abs(r.focal / (this.focal || 1) - 1) < 0.004) return
    this.focal = r.focal
    localStorage.setItem(this.camera.key, r.focal.toFixed(2))
  }

  private async gray(map: Texture): Promise<Uint8Array<ArrayBuffer>> {
    const { renderer, target, size } = this
    if (!target) throw new Error('not ready')
    this.quad.material.uniforms.map.value = map
    const before = renderer.getRenderTarget()
    renderer.setRenderTarget(target)
    renderer.render(this.quad, this.eye)
    renderer.setRenderTarget(before)
    const out = this.tracker.buffer(size.x * size.y)
    if (this.asyncRead) {
      try {
        await renderer.readRenderTargetPixelsAsync(target, 0, 0, target.width, target.height, out)
        return out
      } catch {
        this.asyncRead = false
      }
    }
    renderer.readRenderTargetPixels(target, 0, 0, target.width, target.height, out)
    return out
  }

  dispose() {
    this.stop()
    this.textures.forEach((t) => t.dispose())
    this.target?.dispose()
    this.quad.geometry.dispose()
    this.quad.material.dispose()
  }
}
