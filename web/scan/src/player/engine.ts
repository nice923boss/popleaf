/** Runs camera, tracking, scenes and pictures. The user interface sits on top in ui.ts. */
import { Vector2, Vector3 } from 'three'
import { download, report } from '../api.ts'
import type { ScanSet, ScanTarget, ScanWork } from '../../../shared/types/public.ts'
import { Camera } from '../track/camera.ts'
import { Feed } from '../track/feed.ts'
import { Tracker, type Result } from '../track/tracker.ts'
import { depotFor, type Depot } from '../depot.ts'
import { AssetStore } from './assets.ts'
import { photo, Recording, type Shot } from './capture.ts'
import type { Spot } from './hint.ts'
import { SceneHost, type Story } from './host.ts'
import { Sound } from './sound.ts'
import { Stage } from './stage.ts'
import { View } from './view.ts'

export type Mode = 'idle' | 'camera' | 'stage'

export interface Entry {
  work: ScanWork
  target: ScanTarget
}

export interface EngineEvents {
  /** The picture came into or went out of sight. */
  sight(entry: Entry | null): void
  caption(text: string | null): void
  story(s: Story): void
  finish(): void
  /** Download of the current work, 0 to 1. Null when done. */
  loading(share: number | null): void
  /** Average brightness of the picture from the camera. */
  luma(value: number): void
  /** A hint sticker is in view while nothing else is. In CSS pixels of the page. */
  sticker(at: Spot): void
  problem(message: string): void
}

const LOST_AFTER = 200
/** How long a finished picture must be out of view before it plays again. */
const AWAY = 1500

export class Engine {
  readonly sound = new Sound()
  readonly entries: Entry[]
  mode: Mode = 'idle'
  current?: SceneHost
  last?: Result
  frames = 0
  readonly depot: Depot
  private view: View
  private camera = new Camera()
  private tracker?: Tracker
  private feed?: Feed
  private stage?: Stage
  private stores = new Map<string, AssetStore>()
  private building?: { entry: Entry; done: Promise<SceneHost>; ready?: boolean }
  private wanted?: Entry
  private seenAt = -1e9
  private inSight = false
  private clock = performance.now()
  private raf = 0
  private wake?: WakeLockSentinel
  private closed = false
  private counted = new Set<string>()
  private passed?: { entry: Entry; at: number }

  constructor(canvas: HTMLCanvasElement, readonly set: ScanSet, private events: EngineEvents) {
    this.depot = depotFor(set)
    this.view = new View(canvas)
    this.entries = set.works.flatMap((work) => work.targets.map((target) => ({ work, target })))
    addEventListener('resize', this.resize)
    document.addEventListener('visibilitychange', this.visibility)
  }

  // --- scenes -------------------------------------------------------------

  private store(work: ScanWork) {
    const known = this.stores.get(work.key)
    if (known) return known
    const s = new AssetStore(work.base, this.sound, (path) => this.depot.locate(work, path))
    s.onProgress = (n) => {
      // Pictures that arrive after the story has started (the sharp one under it) are not worth a word.
      if (work.files.length === 0 && this.building?.entry.work === work && !this.building.ready) this.events.loading(Math.min(0.99, n / Math.max(1, work.bytes)))
    }
    this.stores.set(work.key, s)
    return s
  }

  /** Builds the scene of an entry, or returns the one being built. */
  prepare(entry: Entry): Promise<SceneHost> {
    if (this.building?.entry === entry) return this.building.done
    const { work, target } = entry
    const share = (n: number) => this.building?.entry.work === work && this.events.loading(Math.min(0.99, n))
    const done = this.depot.need(work, share).then(() => SceneHost.create(work, target, this.view, this.store(work), this.sound))
    this.building = { entry, done }
    this.events.loading(0)
    done.then(
      () => {
        if (this.building?.done !== done) return
        this.building = { entry, done, ready: true }
        this.events.loading(null)
      },
      (e) => {
        if (this.building?.done === done) this.building = undefined
        console.error(e)
        this.events.loading(null)
        this.events.problem(e instanceof Error ? e.message : '有檔案沒有下載成功，請檢查網路後再試一次')
      },
    )
    return done
  }

  /** Puts an entry on, replacing the one before. */
  private async use(entry: Entry) {
    if (this.wanted === entry) return
    this.wanted = entry
    const host = await this.prepare(entry).catch(() => undefined)
    if (!host) {
      if (this.wanted === entry) this.wanted = undefined
      return
    }
    if (this.wanted !== entry || this.closed) {
      if (this.current !== host && this.building?.done !== undefined) host.root.removeFromParent()
      return
    }
    this.put(host)
  }

  private put(host: SceneHost) {
    const old = this.current
    if (old === host) return
    if (old) {
      old.root.removeFromParent()
      setTimeout(() => old.dispose())
    }
    host.events = {
      caption: (t) => this.events.caption(t),
      story: (s) => this.events.story(s),
      finish: () => this.finish(),
    }
    this.current = host
    this.view.scene.add(host.root)
    this.view.setPosture(host.work.scene.posture === 'wall')
    this.lay(host)
  }

  /** Puts the picture on the table of the stage, the sharp one as soon as it is here. */
  private lay(host: SceneHost) {
    const { stage } = this
    if (!stage) return
    const put = () => stage.setPicture(host.target.aspect, host.picture, host.tall)
    put()
    void host.sharpen().then((better) => better && this.current === host && put())
  }

  async restart() {
    const host = this.current
    if (!host) return
    const { work, target } = host
    const entry = this.entries.find((e) => e.work === work && e.target === target)
    if (!entry) return
    this.building = undefined
    this.events.caption(null)
    const fresh = await this.prepare(entry).catch(() => undefined)
    if (fresh && this.current === host) this.put(fresh)
  }

  /** Puts the story away to look for another picture. The same one counts again after leaving the view. */
  moveOn() {
    const old = this.current
    const entry = this.entries.find((e) => e.target === old?.target)
    if (!old || !entry) return
    this.passed = { entry, at: performance.now() }
    this.current = this.wanted = this.building = undefined
    old.root.removeFromParent()
    setTimeout(() => old.dispose())
    this.events.caption(null)
    this.sight(false)
  }

  /** Its sticker is still around, but what it points at has been found. */
  private get justPassed() {
    return !!this.passed && performance.now() - this.passed.at < 10_000
  }

  /** The camera still points at the picture that has just been put away. */
  get onPassed() {
    return !!this.passed && performance.now() - this.passed.at < 400
  }

  next() {
    this.current?.next()
  }

  private count(work: ScanWork, event: 'open' | 'found' | 'finish' | 'photo' | 'video') {
    const key = `${work.key}:${event}`
    if (this.counted.has(key) && event !== 'photo' && event !== 'video') return
    this.counted.add(key)
    report(work.key, event)
  }

  finish() {
    if (this.current) this.count(this.current.work, 'finish')
    this.events.finish()
  }

  // --- modes --------------------------------------------------------------

  /** Loads the tracker and its pictures ahead of the camera. */
  async loadTracker(onShare: (n: number) => void = () => {}): Promise<void> {
    if (this.tracker) return this.tracker.ready
    const tracker = (this.tracker = new Tracker())
    let done = 0
    await Promise.all([
      tracker.ready,
      ...this.entries.map(async ({ work, target }, i) => {
        const kept = await this.depot.open(work, `~/${target.id}.plf`)
        tracker.addTarget(i, await (kept ? kept.arrayBuffer() : download(target.data)))
        onShare(++done / this.entries.length)
      }),
    ]).catch((e) => {
      tracker.dispose()
      this.tracker = undefined
      throw e
    })
  }

  /** Must start inside a tap: sound and the permission prompt depend on it. */
  async startCamera() {
    this.sound.unlock()
    const opening = this.camera.open()
    await Promise.all([opening, this.loadTracker()]).catch((e) => {
      this.camera.close()
      throw e
    })
    if (this.closed) return this.camera.close()
    this.stage?.leave()
    const { view } = this
    this.feed ??= this.makeFeed()
    this.mode = 'camera'
    this.sight(false)
    if (this.current) this.current.presence = 0
    this.tracker?.reset()
    view.resize()
    this.feed.start()
    if (this.set.works.length === 1) this.count(this.set.works[0], 'open')
    this.run()
    void this.stayAwake()
  }

  private makeFeed() {
    const feed = new Feed(this.view.renderer, this.camera, this.tracker as Tracker)
    feed.hold = () => (this.current?.presence ?? 0) > 0
    feed.onFrame = ({ texture, result }) => {
      if (this.mode !== 'camera') return
      this.view.setPicture(texture, feed.size)
      if (result && this.entries[result.target]) {
        this.view.setPose(result)
        this.seenAt = performance.now()
        this.recognised(this.entries[result.target])
      }
    }
    feed.onResult = (r) => {
      this.last = r
      this.frames++
      this.view.setLuma(r.luma)
      this.events.luma(r.luma)
      if (r.sticker && !this.justPassed) {
        const { scale, ...p } = this.view.onPage(r.sticker.x, r.sticker.y)
        this.events.sticker({ ...p, radius: r.sticker.radius * scale })
      }
    }
    return feed
  }

  private recognised(entry: Entry) {
    const now = performance.now()
    if (this.passed?.entry === entry && now - this.passed.at < AWAY) {
      this.passed.at = now
      return
    }
    this.passed = undefined
    void this.use(entry)
    if (this.current?.target === entry.target) {
      this.sight(true)
      this.count(entry.work, 'found')
    }
  }

  private sight(on: boolean) {
    if (on === this.inSight) return
    this.inSight = on
    this.sound.duck(!on)
    this.events.sight(on && this.current ? { work: this.current.work, target: this.current.target } : null)
  }

  async startStage(entry: Entry = this.entries[0]) {
    this.sound.unlock()
    this.stopCamera()
    this.view.resize()
    this.stage ??= new Stage(this.view, entry.work.scene.posture === 'wall')
    this.view.setLuma(-1)
    this.mode = 'stage'
    this.stage.enter()
    this.run()
    const shown = this.current && this.entries.find((e) => e.target === this.current?.target)
    await this.use(shown ?? entry)
    if (this.current) this.lay(this.current)
    this.sight(true)
  }

  private stopCamera() {
    this.feed?.stop()
    this.camera.close()
    void this.wake?.release().catch(() => {})
    this.wake = undefined
  }

  private async stayAwake() {
    this.wake = await navigator.wakeLock?.request('screen').catch(() => undefined)
  }

  // --- frame loop ---------------------------------------------------------

  private run() {
    cancelAnimationFrame(this.raf)
    this.clock = performance.now()
    const tick = (now: number) => {
      this.raf = requestAnimationFrame(tick)
      const dt = Math.min(0.1, Math.max(0, (now - this.clock) / 1000))
      this.clock = now
      this.step(dt)
    }
    this.raf = requestAnimationFrame(tick)
  }

  private step(dt: number) {
    if (this.held) return this.draw()
    if (this.mode === 'stage') this.stage?.update(dt)
    else if (this.inSight && performance.now() - this.seenAt > LOST_AFTER) this.sight(false)
    this.current?.update(dt, this.inSight)
    this.draw()
    this.view.pace(dt)
  }

  /** Time stands still, and moves only by `advance`. For pictures of an exact moment. */
  held = false

  async advance(seconds: number) {
    for (let left = seconds; left > 1e-6; left -= 1 / 30) {
      const dt = Math.min(1 / 30, left)
      this.stage?.update(dt)
      this.current?.update(dt, true)
      // Lets a story that waits for this moment go on.
      await new Promise((done) => setTimeout(done))
    }
    this.draw()
  }

  /** Looks at the stage from a direction, in degrees; `near` below 1 comes closer. */
  lookFrom(turn: number, up: number, near = 1) {
    this.stage?.look(turn, up, near)
  }

  private draw() {
    this.view.render(this.mode === 'camera', this.mode === 'stage' || (this.current?.presence ?? 0) > 0)
  }

  tap(clientX: number, clientY: number) {
    const r = this.view.canvas.getBoundingClientRect()
    return this.current?.tap(((clientX - r.left) / r.width) * 2 - 1, 1 - ((clientY - r.top) / r.height) * 2) ?? false
  }

  get chapters() {
    return this.current?.chapters.length ?? 0
  }

  /** Where a point of the scene (picture widths) is on the page, in pixels. */
  locate(x: number, y: number, z: number): [number, number] {
    const { canvas, camera } = this.view
    const r = canvas.getBoundingClientRect()
    const p = new Vector3(x, y, z)
    this.current?.root.localToWorld(p)
    p.project(camera)
    return [r.left + ((p.x + 1) / 2) * r.width, r.top + ((1 - p.y) / 2) * r.height]
  }

  /** Corners of the found picture in page pixels, for the debug outline and tests. */
  outline(): [number, number][] {
    const { canvas, camera } = this.view
    const h = (this.current?.target.aspect ?? 1) / 2
    return ([[-0.5, -h], [0.5, -h], [0.5, h], [-0.5, h]] as const).map(([x, z]) => {
      const p = new Vector3(x, 0, z).project(camera)
      return [((p.x + 1) / 2) * canvas.clientWidth, ((1 - p.y) / 2) * canvas.clientHeight]
    })
  }

  get stats() {
    const { renderer } = this.view
    return {
      mode: this.mode, inSight: this.inSight, frames: this.frames, ...this.feed?.stats, size: this.feed?.size.toArray() ?? new Vector2().toArray(),
      ratio: renderer.getPixelRatio(), calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, textures: renderer.info.memory.textures,
    }
  }

  // --- pictures -----------------------------------------------------------

  private get fileName() {
    return this.current?.work.about?.slug ?? 'popleaf'
  }

  photo(): Promise<Shot> {
    if (this.current) this.count(this.current.work, 'photo')
    this.draw()
    return photo(this.view.canvas, this.fileName)
  }

  record(): Recording {
    if (this.current) this.count(this.current.work, 'video')
    return new Recording(this.view.canvas, this.sound)
  }

  // --- page life ----------------------------------------------------------

  private resize = () => {
    this.view.resize()
    if (this.mode === 'stage') this.stage?.resize()
  }

  private visibility = () => {
    if (document.hidden) {
      this.sound.pause(true)
      return
    }
    this.sound.pause(false)
    if (this.mode !== 'camera') return
    this.camera.resume().catch(() => this.events.problem('相機中斷了，請重新開啟相機'))
    void this.stayAwake()
  }

  dispose() {
    this.closed = true
    cancelAnimationFrame(this.raf)
    removeEventListener('resize', this.resize)
    document.removeEventListener('visibilitychange', this.visibility)
    this.stopCamera()
    this.current?.dispose()
    this.feed?.dispose()
    this.tracker?.dispose()
    this.sound.dispose()
    this.view.dispose()
  }
}
