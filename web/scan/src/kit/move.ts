/** Uneven ground and characters that walk on it. */
import { CatmullRomCurve3, Matrix4, Mesh, Vector3, type Object3D } from 'three'
import type { Model } from '../player/api.ts'
import type { Spots } from './foliage.ts'
import { clamp, mix, smooth } from './ease.ts'

export interface Terrain {
  /** Height of the ground, in the space the object was placed in. `outside` where there is none. */
  (x: number, z: number): number
  /** The same places with the height of the ground, for `grass` and `flowers`. */
  lift(spots: Spots): Spots
}

/** Reads the heights of a mesh once, so characters and plants can stand on it. */
export function terrain(object: Object3D, o: { cells?: number; outside?: number } = {}): Terrain {
  const { cells = 128, outside = 0 } = o
  const up = object.parent
  object.updateWorldMatrix(true, true)
  const home = up ? up.matrixWorld.clone().invert() : new Matrix4()
  const tris: Vector3[] = []
  object.traverse((m) => {
    if (!(m instanceof Mesh)) return
    const { index, attributes } = m.geometry
    const place = home.clone().multiply(m.matrixWorld)
    for (let i = 0, n = index?.count ?? attributes.position.count; i < n; i++) tris.push(new Vector3().fromBufferAttribute(attributes.position, index ? index.getX(i) : i).applyMatrix4(place))
  })
  const lo = new Vector3(Infinity, 0, Infinity)
  const hi = new Vector3(-Infinity, 0, -Infinity)
  for (const v of tris) (lo.min(v), hi.max(v))
  const [w, d] = [(hi.x - lo.x) / (cells - 1) || 1, (hi.z - lo.z) / (cells - 1) || 1]
  const grid = new Float32Array(cells * cells).fill(NaN)
  for (let i = 0; i < tris.length; i += 3) {
    const [a, b, c] = [tris[i], tris[i + 1], tris[i + 2]]
    const area = (b.z - c.z) * (a.x - c.x) + (c.x - b.x) * (a.z - c.z)
    if (Math.abs(area) < 1e-12) continue
    const from = (p: number, q: number, r: number, base: number, step: number) => Math.max(0, Math.ceil((Math.min(p, q, r) - base) / step - 1e-6))
    const to = (p: number, q: number, r: number, base: number, step: number) => Math.min(cells - 1, Math.floor((Math.max(p, q, r) - base) / step + 1e-6))
    for (let row = from(a.z, b.z, c.z, lo.z, d); row <= to(a.z, b.z, c.z, lo.z, d); row++) {
      for (let col = from(a.x, b.x, c.x, lo.x, w); col <= to(a.x, b.x, c.x, lo.x, w); col++) {
        const [x, z] = [lo.x + col * w - c.x, lo.z + row * d - c.z]
        const p = ((b.z - c.z) * x + (c.x - b.x) * z) / area
        const q = ((c.z - a.z) * x + (a.x - c.x) * z) / area
        if (p < -1e-4 || q < -1e-4 || p + q > 1.0001) continue
        const y = p * a.y + q * b.y + (1 - p - q) * c.y
        const at = row * cells + col
        if (!(grid[at] >= y)) grid[at] = y
      }
    }
  }
  const read = (col: number, row: number) => {
    const y = grid[row * cells + col]
    return Number.isNaN(y) ? outside : y
  }
  const height = (x: number, z: number) => {
    const [u, v] = [(x - lo.x) / w, (z - lo.z) / d]
    if (!(u >= 0 && v >= 0 && u <= cells - 1 && v <= cells - 1)) return outside
    const [c, r] = [Math.min(cells - 2, Math.floor(u)), Math.min(cells - 2, Math.floor(v))]
    return mix(mix(read(c, r), read(c + 1, r), u - c), mix(read(c, r + 1), read(c + 1, r + 1), u - c), v - r)
  }
  return Object.assign(height, { lift: (spots: Spots): Spots => spots.map(([x, z]) => [x, z, height(x, z)]) })
}

export interface ActorOptions {
  ground?: (x: number, z: number) => number
  scale?: number
  /** Clip that plays when nothing else does. */
  rest?: string
  /** How far one round of a walking clip carries the model at scale 1. Keeps feet from sliding. */
  stride?: Record<string, number>
}

export interface GoOptions {
  /** Walking clip. */
  clip?: string
  /** Picture widths per second. */
  speed?: number
  /** Where to look on the way, for a crab that walks sideways or someone backing off. Without it, ahead. */
  facing?: [number, number] | number
  /** Where to look afterwards: a point, or an angle in radians. */
  then?: [number, number] | number
}

export interface Actor {
  model: Model
  /** Holds the model; move it with `stand` and `go`. */
  object: Object3D
  /** Puts it somewhere at once. `facing` 0 looks at the bottom edge of the picture. */
  stand(x: number, z: number, facing?: [number, number] | number): Actor
  /** Walks through the points, starting where it is. Resolves on arrival, or never if another `go` or `stand` comes first. */
  go(points: [number, number][], o?: GoOptions): Promise<void>
  /** Turns on the spot. */
  turn(facing: [number, number] | number): void
  /** Plays a clip once and then rests, or keeps it going with `loop`. Returns its length in seconds. */
  act(clip: string, o?: { loop?: boolean; fade?: number; speed?: number }): number
  /** Changes what it does when idle. */
  rest(clip: string): void
  readonly walking: boolean
  update(dt: number): void
}

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))

export function actor(model: Model, holder: Object3D, o: ActorOptions = {}): Actor {
  const { ground = () => 0, scale = 1, stride = {} } = o
  let rest = o.rest ?? 'idle'
  let way: { curve: CatmullRomCurve3; length: number; gone: number; speed: number; facing?: [number, number] | number; then?: [number, number] | number; done: () => void } | undefined
  let goal = 0
  /** Seconds until a one-off clip ends. */
  let busy = 0
  holder.add(model.scene)
  model.scene.scale.setScalar(scale)
  const has = (name: string) => model.clips.some((c) => c.name === name)
  if (has(rest)) model.play(rest)
  const angle = (f: [number, number] | number) => (typeof f === 'number' ? f : Math.atan2(f[0] - holder.position.x, f[1] - holder.position.z))
  const settle = () => (holder.position.y = ground(holder.position.x, holder.position.z))

  const self: Actor = {
    model, object: holder,
    stand(x, z, facing) {
      way = undefined
      holder.position.set(x, 0, z)
      settle()
      if (facing !== undefined) holder.rotation.y = goal = angle(facing)
      return self
    },
    go(points, { clip = 'walk', speed = 0.2, facing, then } = {}) {
      const curve = new CatmullRomCurve3([[holder.position.x, holder.position.z], ...points].map(([x, z]) => new Vector3(x, 0, z)), false, 'centripetal')
      const c = model.clips.find((x) => x.name === clip)
      busy = 0
      model.play(clip, { fade: 0.25, speed: c && stride[clip] ? (speed * c.duration) / (stride[clip] * scale) : 1 })
      return new Promise((done) => (way = { curve, length: curve.getLength(), gone: 0, speed, facing, then, done }))
    },
    turn: (facing) => void (goal = angle(facing)),
    act(clip, { loop = false, fade = 0.25, speed } = {}) {
      const long = model.play(clip, { loop, fade, speed })
      busy = loop ? Infinity : long
      return long
    },
    rest(clip) {
      rest = clip
      busy = 0
      if (!way) model.play(rest, { fade: 0.4 })
    },
    get walking() {
      return !!way
    },
    update(dt) {
      if (way) {
        // Eases in and out over the first and last few steps.
        const slow = Math.min(smooth(way.gone + way.speed * 0.08, 0, way.speed * 0.4), smooth(way.length - way.gone + way.speed * 0.06, 0, way.speed * 0.4))
        way.gone += dt * way.speed * Math.max(0.12, slow)
        const k = clamp(way.gone / way.length)
        const p = way.curve.getPointAt(k)
        holder.position.set(p.x, 0, p.z)
        settle()
        const t = way.curve.getTangentAt(Math.min(1, k + 0.02))
        goal = way.facing === undefined ? Math.atan2(t.x, t.z) : angle(way.facing)
        if (k >= 1) {
          const { then, done } = way
          way = undefined
          if (then !== undefined) goal = angle(then)
          model.play(rest, { fade: 0.3 })
          done()
        }
      } else if (busy > 0 && busy !== Infinity) {
        busy -= dt
        if (busy <= 0) model.play(rest, { fade: 0.35 })
      }
      holder.rotation.y += wrap(goal - holder.rotation.y) * (1 - Math.exp(-dt * 7))
    },
  }
  return self
}
