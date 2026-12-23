/** The canvas: camera picture behind, scene in front, registered to each other. */
import {
  Color, DirectionalLight, HemisphereLight, Matrix4, Mesh, NeutralToneMapping, NoBlending, OrthographicCamera, PCFShadowMap,
  PerspectiveCamera, PlaneGeometry, PMREMGenerator, RawShaderMaterial, Scene, SRGBColorSpace, Vector2, Vector4, WebGLRenderer, WebGLRenderTarget, type Object3D, type Texture,
} from 'three'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import type { Result } from '../track/tracker.ts'

/** Day turned to moonlight, for colours that are already on the screen. */
export const NIGHT = `vec3 dusk(vec3 c, float k) {
      float l = dot(c, vec3(.3, .59, .11));
      return mix(c, mix(vec3(l), c, .5) * vec3(.24, .31, .52), k);
    }`

const BACKDROP = {
  vertexShader: `precision highp float; attribute vec3 position; varying vec2 at; uniform vec4 crop;
    void main() { at = crop.xy + (position.xy * vec2(.5, -.5) + .5) * crop.zw; gl_Position = vec4(position.xy, 1.0, 1.0); }`,
  fragmentShader: `precision highp float; varying vec2 at; uniform sampler2D map; uniform float night;
    ${NIGHT}
    void main() { gl_FragColor = vec4(dusk(texture2D(map, at).rgb, night), 1.0); }`,
}

/** Camera looks along -z with y up; the tracker's looks along +z with y down. */
const FLIP = new Matrix4().makeScale(1, -1, -1)
/** Scene axes (y out of the picture) to tracker axes (z into the picture). */
const LAY = new Matrix4().set(1, 0, 0, 0, 0, 0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 1)

export class View {
  readonly renderer: WebGLRenderer
  readonly scene = new Scene()
  readonly camera = new PerspectiveCamera(50, 1, 0.02, 60)
  readonly sun = new DirectionalLight(0xfff0d8, 2.6)
  readonly sky = new HemisphereLight(0xeaf4ff, 0xb79f7c, 1.15)
  /** The camera picture, for effects that bend or ripple the printed page. */
  readonly picture = { map: { value: null as Texture | null }, crop: { value: new Vector4(0, 0, 1, 1) }, night: { value: 0 } }
  private backdrop: Mesh<PlaneGeometry, RawShaderMaterial>
  private eye = new OrthographicCamera()
  private frame = new Vector2(640, 360)
  private viewport = new Vector2(1, 1)
  private ratio: number
  private slow = 0
  private light = 1
  private day = { sun: new Color(0xfff0d8), sky: new Color(0xeaf4ff), ground: new Color(0xb79f7c) }
  private moon = { sun: new Color(0x9db8ff), sky: new Color(0x6f8fd6), ground: new Color(0x2c3550) }

  constructor(readonly canvas: HTMLCanvasElement) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', stencil: true })
    const { renderer } = this
    renderer.outputColorSpace = SRGBColorSpace
    renderer.toneMapping = NeutralToneMapping
    renderer.autoClear = false
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = PCFShadowMap
    this.ratio = Math.min(devicePixelRatio || 1, 2)
    this.camera.matrixAutoUpdate = false

    const pmrem = new PMREMGenerator(renderer)
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
    this.scene.environmentIntensity = 0.35
    pmrem.dispose()

    this.sun.position.set(-1.1, 2.2, 0.9)
    this.sun.castShadow = true
    this.sun.shadow.mapSize.set(2048, 2048)
    this.sun.shadow.bias = -0.0006
    this.sun.shadow.normalBias = 0.006
    this.sun.shadow.radius = 5
    const c = this.sun.shadow.camera
    c.left = c.bottom = -1.25
    c.right = c.top = 1.25
    c.near = 0.4
    c.far = 5
    this.scene.add(this.sun, this.sun.target, this.sky)

    const material = new RawShaderMaterial({ ...BACKDROP, uniforms: this.picture, blending: NoBlending, depthTest: false, depthWrite: false })
    this.backdrop = new Mesh(new PlaneGeometry(2, 2), material)
    this.backdrop.frustumCulled = false
    this.resize()
  }

  resize() {
    const { clientWidth: w, clientHeight: h } = this.canvas.parentElement ?? document.documentElement
    this.viewport.set(Math.max(1, w), Math.max(1, h))
    this.renderer.setPixelRatio(this.ratio)
    this.renderer.setSize(this.viewport.x, this.viewport.y, false)
    this.crop()
  }

  /** The part of the camera picture that fills the screen, as in object-fit: cover. */
  private crop() {
    const { frame: f, viewport: v } = this
    const scale = Math.max(v.x / f.x, v.y / f.y)
    const w = v.x / scale / f.x
    const h = v.y / scale / f.y
    this.picture.crop.value.set((1 - w) / 2, (1 - h) / 2, w, h)
  }

  setPicture(map: Texture, frame: Vector2) {
    this.picture.map.value = map
    if (!frame.equals(this.frame)) {
      this.frame.copy(frame)
      this.crop()
    }
  }

  /** Where a pixel of the tracking frame is on the page, and how large. */
  onPage(x: number, y: number) {
    const { x: cx, y: cy, z: cw, w: ch } = this.picture.crop.value
    const { clientWidth: w, clientHeight: h } = this.canvas
    return { x: ((x / this.frame.x - cx) / cw) * w, y: ((y / this.frame.y - cy) / ch) * h, scale: w / cw / this.frame.x }
  }

  /** Moves the camera to where the phone is, seen from the printed picture. */
  setPose(p: Result) {
    const { frame: f, camera } = this
    const { z: cw, w: ch } = this.picture.crop.value
    const sx = (2 * p.focal) / (cw * f.x)
    const sy = (2 * p.focal) / (ch * f.y)
    const { near, far } = camera
    camera.projectionMatrix.set(sx, 0, 0, 0, 0, sy, 0, 0, 0, 0, (far + near) / (near - far), (2 * far * near) / (near - far), 0, 0, -1, 0)
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert()
    const [r, t] = [p.r, p.t]
    const pose = new Matrix4().set(r[0], r[1], r[2], t[0], r[3], r[4], r[5], t[1], r[6], r[7], r[8], t[2], 0, 0, 0, 1)
    camera.matrix.copy(pose.premultiply(FLIP).multiply(LAY)).invert()
    camera.matrix.decompose(camera.position, camera.quaternion, camera.scale)
    camera.updateMatrixWorld(true)
  }

  /** Dims the scene in a dark room and brightens it in a bright one. */
  setLuma(luma: number) {
    if (luma < 0) this.light = 1
    const goal = luma < 0 ? 1 : Math.min(1.12, Math.max(0.55, 0.55 + (luma / 255) * 1.05))
    this.light += (goal - this.light) * 0.04
    this.relight()
  }

  /** 0 is day, 1 is a moonlit night. The camera picture and the page darken along. */
  setNight(k: number) {
    this.picture.night.value = k
    this.relight()
  }

  private relight() {
    const { sun, sky, day, moon, light, picture: { night: { value: k } } } = this
    sun.color.lerpColors(day.sun, moon.sun, k)
    sky.color.lerpColors(day.sky, moon.sky, k)
    sky.groundColor.lerpColors(day.ground, moon.ground, k)
    sun.intensity = (2.6 - 1.75 * k) * light
    sky.intensity = (1.15 - 0.6 * k) * light
    this.scene.environmentIntensity = (0.35 - 0.27 * k) * light
  }

  /** Light comes from above: over a table that is out of the picture, on a wall it is the picture's top. */
  setPosture(wall: boolean) {
    this.sun.position.set(...(wall ? [-0.9, 1.7, -1.6] : [-1.1, 2.2, 0.9]) as [number, number, number])
    this.sky.position.set(0, wall ? 0.4 : 1, wall ? -1 : 0)
  }

  render(withPicture: boolean, withScene: boolean) {
    const { renderer } = this
    renderer.clear()
    if (withPicture && this.picture.map.value) renderer.render(this.backdrop, this.eye)
    if (withScene) renderer.render(this.scene, this.camera)
  }

  /** Uploads and compiles everything so the first appearance does not stutter. */
  async prepare(object: Object3D) {
    const { renderer, scene, camera } = this
    const visible = object.visible
    object.visible = true
    if (!object.parent) scene.add(object)
    await renderer.compileAsync(object, camera, scene).catch(() => {})
    const tiny = new WebGLRenderTarget(16, 16)
    const culled: Object3D[] = []
    object.traverse((o) => {
      if (o.frustumCulled) culled.push(o)
      o.frustumCulled = false
    })
    const before = renderer.getRenderTarget()
    renderer.setRenderTarget(tiny)
    renderer.render(scene, camera)
    renderer.setRenderTarget(before)
    culled.forEach((o) => (o.frustumCulled = true))
    tiny.dispose()
    object.visible = visible
  }

  /** Lowers the resolution on phones that cannot keep up. */
  pace(dt: number) {
    this.slow = dt > 0.024 && dt < 0.2 ? this.slow + 1 : Math.max(0, this.slow - 2)
    if (this.slow < 45 || this.ratio <= 1) return
    this.slow = 0
    this.ratio = Math.max(1, this.ratio - 0.25)
    this.resize()
  }

  dispose() {
    this.scene.environment?.dispose()
    this.backdrop.geometry.dispose()
    this.backdrop.material.dispose()
    this.renderer.dispose()
  }
}

