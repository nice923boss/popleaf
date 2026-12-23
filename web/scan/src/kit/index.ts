/** Ready-made parts for scenes. Everything moves by itself once it is in the scene. */
import {
  AdditiveBlending, CanvasTexture, Group, Mesh, MeshBasicMaterial, PlaneGeometry, SRGBColorSpace, Vector3, type Camera, type ColorRepresentation, type Object3D, type ShadowMaterial, type Texture,
} from 'three'
import { clamp, ease, mix, random, smooth, Spring, Timeline } from './ease.ts'
import { bush, fern, flowers, grass, scatter, tree, type Flowers, type FlowerOptions, type GrassOptions, type TreeOptions, type Wind } from './foliage.ts'
import type { Model } from '../player/api.ts'
import { beams, burst, fireflies, type BeamOptions, type BurstOptions, type GlowOptions } from './light.ts'
import { actor, terrain, type Actor, type ActorOptions } from './move.ts'
import { Story } from './story.ts'
import { water, type WaterOptions } from './water.ts'
import { cutGround, page, type PageOptions, type PictureSource } from './page.ts'

let blot: CanvasTexture | undefined

function softSpot() {
  if (blot) return blot
  const c = document.createElement('canvas')
  c.width = c.height = 128
  const g = c.getContext('2d') as CanvasRenderingContext2D
  const fill = g.createRadialGradient(64, 64, 4, 64, 64, 64)
  fill.addColorStop(0, 'rgba(255,255,255,1)')
  fill.addColorStop(0.35, 'rgba(255,255,255,.62)')
  fill.addColorStop(0.7, 'rgba(255,255,255,.16)')
  fill.addColorStop(1, 'rgba(255,255,255,0)')
  g.fillStyle = fill
  g.fillRect(0, 0, 128, 128)
  blot = new CanvasTexture(c)
  blot.colorSpace = SRGBColorSpace
  return blot
}

/** Light, dust and shadows let a tap through to whatever is behind them. */
function untouchable<T extends Object3D>(o: T): T {
  o.traverse((x) => (x.raycast = () => {}))
  return o
}

export function createKit(env: { source: PictureSource; stage: { value: Texture | null }; height: number; lite: boolean; calm: boolean; camera: Camera; ground: ShadowMaterial }) {
  const wind: Wind = { time: { value: 0 }, strength: { value: env.calm ? 0.35 : 1 } }
  const { time } = wind
  const growing: Flowers[] = []
  const facing: Object3D[] = []
  const actors: Actor[] = []
  const story = new Story()
  const thin = (n: number) => (env.lite ? Math.ceil(n * 0.55) : n)
  const eye = new Vector3()

  const kit = {
    /** Shared breeze. `wind.strength.value` is 1 by default. */
    wind,
    tree: (o?: TreeOptions) => tree(wind, { density: env.lite ? 60 : 95, ...o }),
    bush: (o?: TreeOptions) => bush(wind, { density: env.lite ? 44 : 70, ...o }),
    grass: (o: GrassOptions = {}) => grass(wind, { ...o, count: thin(o.count ?? 160) }),
    fern: (o?: Parameters<typeof fern>[1]) => fern(wind, o),
    flowers(o: FlowerOptions) {
      const f = flowers(wind, o)
      growing.push(f)
      return f
    },
    scatter,
    fireflies: (o: GlowOptions = {}) => untouchable(fireflies(time, { ...o, count: thin(o.count ?? 60) })),
    /** Slow dust in the light. */
    dust: (o: GlowOptions = {}) => untouchable(fireflies(time, { size: 0.007, blink: 0.35, drift: 0.05, color: '#fff6da', ...o, count: thin(o.count ?? 90) })),
    beams: (o?: BeamOptions) => untouchable(beams(time, o)),
    burst: (o?: BurstOptions) => untouchable(burst(time, o)),
    /** A pond. `poke(x, z)` sends rings across it. */
    water: (o?: WaterOptions) => water(time, o),
    page(o?: PageOptions) {
      const p = page(time, env.source, env.stage, env.height, o)
      cutGround(env.ground, p)
      return p
    },
    /** Soft dark spot under something that touches the ground. */
    contact(radius = 0.1, strength = 0.42, color: ColorRepresentation = '#1c2417') {
      const m = new Mesh(new PlaneGeometry(radius * 2, radius * 2), new MeshBasicMaterial({ map: softSpot(), color, transparent: true, opacity: strength, depthWrite: false }))
      m.rotation.x = -Math.PI / 2
      m.position.y = 0.0015
      m.renderOrder = -4
      return untouchable(m)
    },
    /** Soft light, for lanterns and magic. */
    halo(radius = 0.2, color: ColorRepresentation = '#ffd98a', strength = 0.8) {
      const m = new Mesh(new PlaneGeometry(radius * 2, radius * 2), new MeshBasicMaterial({ map: softSpot(), color, transparent: true, opacity: strength, depthWrite: false, blending: AdditiveBlending }))
      return kit.face(untouchable(m))
    },
    /** Keeps an object turned towards the viewer. */
    face<T extends Object3D>(o: T, upright = false): T {
      o.userData.upright = upright
      facing.push(o)
      return o
    },
    /** Reads the height of a mesh, already placed in the scene, so things can stand on it: `y = ground(x, z)`. */
    terrain,
    /** Lets a model walk, turn and act. Add `actor.object` to the scene. */
    actor(model: Model, o?: ActorOptions): Actor {
      const a = actor(model, new Group(), o)
      actors.push(a)
      return a
    },
    /**
     * Stage directions as async code: `perform(async (cue) => { await cue(girl.go(path)); await cue(0.5); girl.act('wave') })`.
     * A new performance drops the one before it, so chapters can be skipped at any time.
     */
    perform: story.perform,
    group: () => new Group(),
    Timeline, Spring, ease, clamp, mix, smooth, random,
  }

  const update = (dt: number) => {
    time.value += dt
    growing.forEach((f) => f.update(dt))
    story.update(dt)
    actors.forEach((a) => a.update(dt))
    env.camera.getWorldPosition(eye)
    for (const o of facing) {
      if (!o.parent) continue
      const to = eye.clone()
      if (o.userData.upright) to.y = o.getWorldPosition(new Vector3()).y
      o.lookAt(to)
    }
  }
  return { kit, update }
}

export type Kit = ReturnType<typeof createKit>['kit']
