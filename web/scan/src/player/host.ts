/** Builds one scene and runs its story. */
import * as THREE from 'three'
import type { ScanTarget, ScanWork } from '../../../shared/types/public.ts'
import { createKit } from '../kit/index.ts'
import { dispose } from '../kit/foliage.ts'
import { ease } from '../kit/ease.ts'
import type { Assets, Chapter, SceneContext, SceneFunction, SceneScript } from './api.ts'
import type { AssetStore } from './assets.ts'
import { layerScene } from './layers.ts'
import type { Sound } from './sound.ts'
import type { View } from './view.ts'

export interface Story {
  chapter: number
  chapters: number
  /** The current chapter has had its time. */
  ready: boolean
}

export interface HostEvents {
  caption(text: string | null): void
  story(s: Story): void
  finish(): void
}

const readingTime = (text: string) => 2 + text.length * 0.17

export class SceneHost {
  readonly root = new THREE.Group()
  events: HostEvents = { caption() {}, story() {}, finish() {} }
  /** 0 out of sight, 1 there. */
  presence = 0
  private inner = new THREE.Group()
  private script: SceneScript = {}
  private kitUpdate: (dt: number) => void = () => {}
  /** Clips of every model the scene has asked for. */
  private mixers: THREE.AnimationMixer[] = []
  private broken = new Set<string>()
  private taps: { object: THREE.Object3D; fn: (p: THREE.Vector3) => void }[] = []
  private time = 0
  private chapter = -1
  private chapterTime = 0
  private lines: { text: string; until: number }[] = []
  private said: { text: string; until: number } | null = null
  private caption: string | null = null
  private ready = false
  private ambient?: { stop(fade?: number): void }
  private ground: THREE.Mesh
  private night = { at: 0, goal: 0, pace: 1 }
  private sharp = false
  private stagePicture = { value: null as THREE.Texture | null }

  private constructor(readonly work: ScanWork, readonly target: ScanTarget, private view: View, private assets: AssetStore, private sound: Sound) {
    const material = new THREE.ShadowMaterial({ color: '#1a1d14', opacity: 0.34 })
    this.ground = new THREE.Mesh(new THREE.PlaneGeometry(5, 5), material)
    this.ground.rotation.x = -Math.PI / 2
    this.ground.position.y = 0.001
    this.ground.receiveShadow = true
    this.ground.renderOrder = -3
    this.root.add(this.ground, this.inner)
    this.root.visible = false
    this.root.name = `${work.key}/${target.id}`
  }

  static async create(work: ScanWork, target: ScanTarget, view: View, assets: AssetStore, sound: Sound): Promise<SceneHost> {
    const host = new SceneHost(work, target, view, assets, sound)
    await host.build()
    return host
  }

  private async build() {
    const { work, target, view } = this
    // Over a camera nobody sees this one, and a scene can do without it.
    const small = this.assets.held(`~/${target.id}.jpg`) ?? target.thumb
    if (small) this.stagePicture.value = await this.pictureTexture(small).catch(() => null)
    const lite = (navigator.hardwareConcurrency ?? 8) <= 4 || Math.min(screen.width, screen.height) < 360
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches
    const made = createKit({ source: view.picture, stage: this.stagePicture, height: target.aspect, lite, calm, camera: view.camera, ground: this.ground.material as THREE.ShadowMaterial })
    this.kitUpdate = made.update
    const { url, texture, sound, json } = this.assets
    const assets: Assets = {
      url, texture, sound, json,
      glb: async (path) => {
        const model = await this.assets.glb(path)
        this.mixers.push(model.mixer)
        return model
      },
    }
    const ctx: SceneContext = {
      THREE, root: this.inner, assets, kit: made.kit, camera: view.camera, renderer: view.renderer, lite, calm,
      card: { id: target.id, label: target.label, width: 1, height: target.aspect, widthMm: target.widthMm, posture: work.scene.posture },
      onTap: (object, fn) => this.taps.push({ object, fn }),
      say: (text, seconds) => (this.said = { text, until: this.time + (seconds ?? readingTime(text)) }),
      play: (buffer, o) => this.sound.play(buffer, o),
      next: () => this.next(),
      night: (level, seconds = 2) => (this.night = { ...this.night, goal: Math.min(1, Math.max(0, level)), pace: 1 / Math.max(0.01, seconds) }),
    }
    if (work.scene.script) {
      const module = (await import(/* @vite-ignore */ this.assets.url(work.scene.script))) as { default: SceneFunction }
      this.script = (await module.default(ctx)) ?? {}
    } else {
      this.script = await layerScene(work.scene, ctx, assets, this.sound)
    }
    // Set the first moment up, so what gets prepared is what will be seen.
    this.script.update?.(0, 0)
    this.kitUpdate(0)
    this.mixers.forEach((m) => m.update(0))
    await view.prepare(this.root)
  }

  private async pictureTexture(path: string) {
    const t = await new THREE.TextureLoader().loadAsync(path)
    // The page shader writes screen colours directly.
    t.colorSpace = THREE.NoColorSpace
    return t
  }

  /** Swaps in the full-size picture. False when there is none, or it is there already. */
  async sharpen(): Promise<boolean> {
    const { picture } = this.target
    if (this.sharp || !picture) return false
    this.sharp = true
    const fine = await this.pictureTexture(picture).catch(() => null)
    if (!fine) return (this.sharp = false)
    this.stagePicture.value?.dispose()
    this.stagePicture.value = fine
    return true
  }

  get picture() {
    return this.stagePicture.value
  }

  get tall() {
    return this.script.tall ?? 0.8
  }

  get chapters(): Chapter[] {
    return this.script.chapters ?? []
  }

  /** One mistake in a scene must not stop the picture: say it once, then leave that part out. */
  private guard(part: string, run: () => void) {
    if (this.broken.has(part)) return
    try {
      run()
    } catch (e) {
      this.broken.add(part)
      console.error(`${this.work.about?.slug ?? this.work.key} ${part}`, e)
    }
  }

  private begin() {
    const a = this.work.scene.ambient
    if (a) {
      this.assets.sound(a.src).then((b) => {
        this.ambient ??= this.sound.play(b, { loop: true, volume: a.volume })
      }).catch((e) => console.warn(e))
    }
    if (this.chapters.length) this.enter(0)
    else this.events.story({ chapter: 0, chapters: 0, ready: false })
  }

  private enter(i: number) {
    this.guard(`chapters[${this.chapter}].leave`, () => this.chapters[this.chapter]?.leave?.())
    this.chapter = i
    this.chapterTime = 0
    this.ready = false
    const c = this.chapters[i]
    let at = 0
    this.lines = [c.text ?? []].flat().map((text) => ({ text, until: (at += readingTime(text)) }))
    this.guard(`chapters[${i}].enter`, () => c.enter?.())
    this.events.story({ chapter: i, chapters: this.chapters.length, ready: false })
  }

  next() {
    if (this.chapter + 1 < this.chapters.length) this.enter(this.chapter + 1)
    else this.events.finish()
  }

  update(dt: number, visible: boolean) {
    const goal = visible ? 1 : 0
    this.presence = visible ? Math.min(1, this.presence + dt / 0.35) : Math.max(0, this.presence - dt / 0.12)
    this.root.visible = this.presence > 0
    this.inner.scale.setScalar(Math.max(1e-3, goal ? ease.out(this.presence) : this.presence))
    if (!visible) {
      if (this.night.at > 0) this.view.setNight(this.night.at * this.presence)
      return
    }
    if (this.time === 0) this.begin()
    this.time += dt
    this.chapterTime += dt
    // Clips first, so a script can still bend a bone its own way.
    this.mixers.forEach((m) => m.update(dt))
    this.kitUpdate(dt)
    this.guard('update', () => this.script.update?.(dt, this.time))
    const c = this.chapters[this.chapter]
    this.guard(`chapters[${this.chapter}].update`, () => c?.update?.(dt, this.chapterTime))
    this.captions(c)
    const { at, goal: to, pace } = this.night
    if (at !== to) this.night = { ...this.night, at: at < to ? Math.min(to, at + dt * pace) : Math.max(to, at - dt * pace) }
    if (at || to) this.view.setNight(this.night.at * this.presence)
  }

  private captions(c?: Chapter) {
    const last = this.lines.at(-1)
    if (c && !this.ready && this.chapterTime > (c.length ?? (last?.until ?? 4))) {
      this.ready = true
      this.events.story({ chapter: this.chapter, chapters: this.chapters.length, ready: true })
    }
    if (this.said && this.time > this.said.until) this.said = null
    const timed = this.work.scene.captions.find((x) => this.time >= x.at && this.time < x.to)
    const line = this.lines.find((l) => this.chapterTime < l.until) ?? last
    const hint = !c && this.time > 1.2 && this.time < 6 ? this.work.scene.hint : undefined
    const text = this.said?.text ?? timed?.text ?? line?.text ?? hint ?? null
    if (text !== this.caption) this.events.caption((this.caption = text))
  }

  /** Returns whether anything was hit. */
  tap(x: number, y: number): boolean {
    if (!this.taps.length || this.presence < 1) return false
    const ray = new THREE.Raycaster()
    ray.setFromCamera(new THREE.Vector2(x, y), this.view.camera)
    const hits = this.taps
      .flatMap(({ object, fn }) => {
        const hit = shown(object) ? ray.intersectObject(object, true)[0] : undefined
        return hit ? [{ hit, fn, depth: depth(object) }] : []
      })
      .sort((a, b) => a.hit.distance - b.hit.distance || b.depth - a.depth)
    if (!hits.length) return false
    this.guard('onTap', () => hits[0].fn(this.inner.worldToLocal(hits[0].hit.point.clone())))
    return true
  }

  dispose() {
    if (this.night.at > 0) this.view.setNight(0)
    this.ambient?.stop(0.3)
    this.guard('dispose', () => this.script.dispose?.())
    this.root.removeFromParent()
    dispose(this.root)
    this.stagePicture.value?.dispose()
  }
}

/** How far down the scene an object sits: of a group and a thing inside it, the thing answers a tap. */
const depth = (o: THREE.Object3D | null): number => (o ? 1 + depth(o.parent) : 0)

function shown(o: THREE.Object3D | null): boolean {
  return !o || (o.visible && shown(o.parent))
}
