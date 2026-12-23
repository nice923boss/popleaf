/** Trees, bushes, grass, ferns and flowers that sway in one shared wind. */
import {
  BufferAttribute, BufferGeometry, CanvasTexture, CatmullRomCurve3, Color, DoubleSide, DynamicDrawUsage, Group, InstancedMesh, LinearMipmapLinearFilter,
  Matrix4, Mesh, MeshDepthMaterial, MeshLambertMaterial, MeshStandardMaterial, Quaternion, RGBADepthPacking, Sphere, SRGBColorSpace, TubeGeometry, Vector3,
  type ColorRepresentation, type Material, type Object3D,
} from 'three'
import { random } from './ease.ts'

export interface Wind {
  time: { value: number }
  strength: { value: number }
}

type Rand = ReturnType<typeof random>
type Shader = Parameters<Material['onBeforeCompile']>[0]

const WIND = `
uniform float windTime; uniform float windStrength;
vec3 sway(vec3 p, float weight) {
  float a = sin(windTime * 1.3 + p.x * 3.1 + p.z * 2.3) + .5 * sin(windTime * 2.9 + p.x * 7.0 - p.z * 5.0);
  float b = cos(windTime * 1.1 + p.z * 3.7 + p.x * 1.9) + .4 * sin(windTime * 3.7 + p.z * 9.0);
  return vec3(a, 0.0, b * .6) * weight * windStrength;
}`

function patch(material: Material, wind: Wind, head: string, edits: [string, string][], key: string) {
  material.onBeforeCompile = (s: Shader) => {
    s.uniforms.windTime = wind.time
    s.uniforms.windStrength = wind.strength
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${WIND}\n${head}`)
    for (const [from, to] of edits) s.vertexShader = s.vertexShader.replace(from, to)
  }
  material.customProgramCacheKey = () => key
}

let leafSprite: CanvasTexture | undefined

/** A tuft of painted leaves, white so it can take any colour. */
function leaves(): CanvasTexture {
  if (leafSprite) return leafSprite
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 256
  const g = canvas.getContext('2d') as CanvasRenderingContext2D
  const rand = random(7)
  // Transparent pixels keep the leaf colour, or edges would darken in the distance.
  g.fillStyle = 'rgba(214,214,214,0.004)'
  g.fillRect(0, 0, 256, 256)
  const stroke = (x: number, y: number, angle: number, length: number, width: number, light: number) => {
    g.save()
    g.translate(x, y)
    g.rotate(angle)
    const v = Math.round(light * 255)
    g.fillStyle = `rgb(${v},${v},${v})`
    g.beginPath()
    g.moveTo(0, 0)
    g.bezierCurveTo(length * 0.25, -width, length * 0.75, -width * 0.9, length, 0)
    g.bezierCurveTo(length * 0.75, width * 0.9, length * 0.25, width, 0, 0)
    g.fill()
    g.strokeStyle = `rgba(255,255,255,.35)`
    g.lineWidth = 1.6
    g.beginPath()
    g.moveTo(length * 0.12, 0)
    g.lineTo(length * 0.86, 0)
    g.stroke()
    g.restore()
  }
  for (let ring = 0; ring < 3; ring++) {
    const n = 11 - ring * 3
    for (let i = 0; i < n; i++) {
      const a = ((i + rand() * 0.6) / n) * Math.PI * 2 + ring
      const start = 8 + rand() * 16
      stroke(128 + Math.cos(a) * start, 128 + Math.sin(a) * start, a + rand.range(-0.35, 0.35), 100 - ring * 26 + rand() * 12, 17 - ring * 2.4, 0.74 + ring * 0.11 + rand() * 0.06)
    }
  }
  leafSprite = new CanvasTexture(canvas)
  leafSprite.colorSpace = SRGBColorSpace
  leafSprite.minFilter = LinearMipmapLinearFilter
  leafSprite.anisotropy = 4
  return leafSprite
}

const LEAF_HEAD = 'attribute vec3 leafCenter; attribute vec3 leafData;'
/** Turns every quad towards whoever looks, including the light when it draws shadows. */
const LEAF_PLACE = `
  vec3 toRight = normalize(vec3(modelViewMatrix[0][0], modelViewMatrix[1][0], modelViewMatrix[2][0]));
  vec3 toUp = normalize(vec3(modelViewMatrix[0][1], modelViewMatrix[1][1], modelViewMatrix[2][1]));
  float turn = leafData.y + sin(windTime * 1.7 + leafData.z * 40.0) * .12 * windStrength;
  vec2 corner = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * position.xy * leafData.x;
  vec3 transformed = leafCenter + toRight * corner.x + toUp * corner.y;
  transformed += sway(leafCenter, .012 + .02 * leafData.z);`

function leafMaterials(wind: Wind) {
  const look = new MeshLambertMaterial({ map: leaves(), vertexColors: true, alphaTest: 0.42, side: DoubleSide })
  look.alphaToCoverage = true
  patch(look, wind, LEAF_HEAD, [['#include <begin_vertex>', LEAF_PLACE]], 'leaf')
  const shade = new MeshDepthMaterial({ depthPacking: RGBADepthPacking, map: leaves(), alphaTest: 0.42 })
  patch(shade, wind, LEAF_HEAD, [['#include <begin_vertex>', LEAF_PLACE]], 'leaf-shadow')
  return { look, shade }
}

export interface Blob {
  at: [number, number, number]
  radius: number
}

/** Leaf tufts spread over a few overlapping balls. */
function crownGeometry(blobs: Blob[], colors: Color[], density: number, tuft: number, rand: Rand) {
  const [dark, mid, light] = colors
  const spots: { p: Vector3; n: Vector3; c: Color; size: number; rnd: number }[] = []
  const low = Math.min(...blobs.map((b) => b.at[1] - b.radius))
  const high = Math.max(...blobs.map((b) => b.at[1] + b.radius))
  const middle = blobs.reduce((v, b) => v.add(new Vector3(...b.at)), new Vector3()).divideScalar(blobs.length)
  for (const b of blobs) {
    const n = Math.max(14, Math.round(density * b.radius * b.radius))
    const center = new Vector3(...b.at)
    for (let i = 0; i < n; i++) {
      // Fibonacci sphere with a little disorder: even cover, no visible pattern.
      const y = 1 - (2 * (i + 0.5)) / n
      const r = Math.sqrt(1 - y * y)
      const a = i * 2.399963 + rand() * 0.5
      const dir = new Vector3(Math.cos(a) * r, y, Math.sin(a) * r)
      const depth = rand() < 0.22 ? rand.range(0.55, 0.8) : rand.range(0.86, 1.04)
      const p = dir.clone().multiply(new Vector3(1, 0.92, 1)).multiplyScalar(b.radius * depth).add(center)
      const buried = blobs.some((o) => o !== b && p.distanceTo(new Vector3(...o.at)) < o.radius * 0.72)
      if (buried) continue
      const up = (p.y - low) / (high - low)
      const lit = 0.62 * up + 0.3 * (dir.y * 0.5 + 0.5) + rand.range(-0.14, 0.14) - (depth < 0.82 ? 0.35 : 0)
      const c = lit < 0.5 ? dark.clone().lerp(mid, Math.max(0, lit) * 2) : mid.clone().lerp(light, Math.min(1, (lit - 0.5) * 2))
      const n2 = dir.clone().multiplyScalar(0.65).add(p.clone().sub(middle).normalize().multiplyScalar(0.5)).add(new Vector3(0, 0.22, 0)).normalize()
      spots.push({ p, n: n2, c, size: tuft * rand.range(0.8, 1.25), rnd: rand() })
    }
  }
  const count = spots.length
  const position = new Float32Array(count * 12)
  const normal = new Float32Array(count * 12)
  const color = new Float32Array(count * 12)
  const uv = new Float32Array(count * 8)
  const center = new Float32Array(count * 12)
  const data = new Float32Array(count * 12)
  const index = new Uint16Array(count * 6)
  const corners = [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]]
  spots.forEach((s, i) => {
    const turn = s.rnd * Math.PI * 2
    corners.forEach(([x, y], k) => {
      const v = i * 4 + k
      position.set([x, y, 0], v * 3)
      normal.set(s.n.toArray(), v * 3)
      color.set(s.c.toArray(), v * 3)
      uv.set([x + 0.5, y + 0.5], v * 2)
      center.set(s.p.toArray(), v * 3)
      data.set([s.size, turn, s.rnd], v * 3)
    })
    index.set([0, 1, 2, 0, 2, 3].map((k) => i * 4 + k), i * 6)
  })
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(position, 3))
  g.setAttribute('normal', new BufferAttribute(normal, 3))
  g.setAttribute('color', new BufferAttribute(color, 3))
  g.setAttribute('uv', new BufferAttribute(uv, 2))
  g.setAttribute('leafCenter', new BufferAttribute(center, 3))
  g.setAttribute('leafData', new BufferAttribute(data, 3))
  g.setIndex(new BufferAttribute(index, 1))
  return g
}

const three = (list: ColorRepresentation[]) => {
  const c = list.map((x) => new Color(x))
  return [c[0], c[1] ?? c[0], c[2] ?? c[1] ?? c[0]]
}

/** A tapering, slightly bent tube with darker creases. */
function limb(points: Vector3[], r0: number, r1: number, colors: Color[], rand: Rand) {
  const curve = new CatmullRomCurve3(points)
  const [rows, sides] = [10, 9]
  const g = new TubeGeometry(curve, rows, 1, sides, false)
  const p = g.getAttribute('position')
  const color = new Float32Array(p.count * 3)
  const wobble = Array.from({ length: sides + 1 }, () => rand.range(0.86, 1.14))
  wobble[sides] = wobble[0]
  for (let i = 0; i < p.count; i++) {
    const row = Math.floor(i / (sides + 1))
    const side = i % (sides + 1)
    const k = row / rows
    const flare = 1 + 1.1 * Math.max(0, 1 - k * 5) ** 2
    const r = (r0 + (r1 - r0) * k) * flare * wobble[side]
    const c = curve.getPointAt(k)
    p.setXYZ(i, c.x + (p.getX(i) - c.x) * r, c.y + (p.getY(i) - c.y) * r * (k < 0.02 ? 0 : 1), c.z + (p.getZ(i) - c.z) * r)
    colors[side % 2 ? 0 : 1].clone().lerp(colors[2], k * 0.45).toArray(color, i * 3)
  }
  g.setAttribute('color', new BufferAttribute(color, 3))
  g.computeVertexNormals()
  return g
}

export interface TreeOptions {
  height?: number
  /** Radius of the crown. */
  crown?: number
  /** Dark, middle and light leaf colours. */
  leaves?: ColorRepresentation[]
  bark?: ColorRepresentation[]
  /** Balls that make up the crown; one large ball plus smaller ones when absent. */
  blobs?: Blob[]
  /** Size of one tuft relative to the crown. */
  tuft?: number
  density?: number
  lean?: number
  seed?: number
}

export function tree(wind: Wind, o: TreeOptions = {}): Group {
  const { height = 0.7, crown = 0.2, seed = 1, lean = 0.06 } = o
  const rand = random(seed * 97 + 3)
  const top = height - crown
  const at = (k: number) => new Vector3(Math.sin(k * 2.2 + seed) * lean * k * height, k * top, Math.cos(k * 1.7 + seed) * lean * 0.7 * k * height)
  const bark = three(o.bark ?? ['#6d4a34', '#8b6245', '#a57d59'])
  const wood = new MeshStandardMaterial({ vertexColors: true, roughness: 0.95 })
  const group = new Group()
  const thick = crown * 0.13
  const parts = [limb([0, 0.33, 0.66, 1].map(at), thick, thick * 0.55, bark, rand)]
  for (const side of [-1, 1]) {
    const from = at(0.68 + side * 0.08)
    const to = from.clone().add(new Vector3(side * crown * 0.62, crown * 0.6, rand.range(-0.4, 0.4) * crown))
    const mid = from.clone().lerp(to, 0.5).add(new Vector3(0, -crown * 0.07, 0))
    parts.push(limb([from, mid, to], thick * 0.5, thick * 0.22, bark, rand))
  }
  for (const g of parts) {
    const m = new Mesh(g, wood)
    m.castShadow = m.receiveShadow = true
    group.add(m)
  }
  const head = at(1)
  const blobs = o.blobs ?? [
    { at: [0, 0, 0], radius: crown },
    ...Array.from({ length: 4 }, (_, i): Blob => {
      const a = i * 1.6 + rand() * 0.8
      return { at: [Math.cos(a) * crown * 0.68, rand.range(-0.32, 0.2) * crown, Math.sin(a) * crown * 0.68], radius: crown * rand.range(0.5, 0.66) }
    }),
    { at: [rand.range(-0.2, 0.2) * crown, crown * 0.55, 0], radius: crown * 0.62 },
  ]
  group.add(crownMesh(wind, blobs.map((b) => ({ at: [b.at[0] + head.x, b.at[1] + head.y, b.at[2] + head.z], radius: b.radius })), crown, o, rand))
  return group
}

function crownMesh(wind: Wind, blobs: Blob[], size: number, o: TreeOptions, rand: Rand) {
  const { tuft = 0.62, density = 95 } = o
  const colors = three(o.leaves ?? ['#2f6b4f', '#5d9a56', '#a9c76a'])
  const { look, shade } = leafMaterials(wind)
  const m = new Mesh(crownGeometry(blobs, colors, density / (size * size), size * tuft, rand), look)
  m.customDepthMaterial = shade
  m.castShadow = m.receiveShadow = true
  m.name = 'crown'
  // The leaves are placed by the shader; the balls they cover are what a finger meets.
  const ball = new Sphere()
  const point = new Vector3()
  m.raycast = (ray, hits) => {
    for (const b of blobs) {
      ball.set(point.set(...b.at), b.radius).applyMatrix4(m.matrixWorld)
      const at = ray.ray.intersectSphere(ball, new Vector3())
      const distance = at ? at.distanceTo(ray.ray.origin) : Infinity
      if (at && distance >= ray.near && distance <= ray.far) hits.push({ distance, point: at, object: m })
    }
  }
  return m
}

/** A leafy ball that sits on the ground. */
export function bush(wind: Wind, o: TreeOptions = {}): Group {
  const { crown = 0.09, seed = 1 } = o
  const rand = random(seed * 31 + 11)
  const blobs = o.blobs ?? Array.from({ length: 4 }, (_, i): Blob => {
    const radius = crown * rand.range(0.55, 0.8)
    return { at: [Math.cos(i * 1.7) * crown * 0.55, radius * 0.8, Math.sin(i * 1.7) * crown * 0.45], radius }
  })
  return new Group().add(crownMesh(wind, blobs, crown, { density: 70, tuft: 0.7, ...o }, rand))
}

/** Places as [x, z], or [x, z, height] on uneven ground. */
export type Spots = [number, number, number?][]

export interface Area {
  /** Half sizes of an ellipse around the origin. */
  radius: [number, number]
  /** Keep this ellipse in the middle free. */
  hole?: [number, number]
  center?: [number, number]
}

/** Random places in an area, not too close to each other. */
export function scatter(area: Area, count: number, gap: number, rand: Rand): Spots {
  const spots: Spots = []
  const [cx, cz] = area.center ?? [0, 0]
  for (let i = 0; i < count * 12 && spots.length < count; i++) {
    const [x, z] = [rand.range(-1, 1), rand.range(-1, 1)]
    if (x * x + z * z > 1) continue
    const [px, pz] = [x * area.radius[0], z * area.radius[1]]
    if (area.hole && (px / area.hole[0]) ** 2 + (pz / area.hole[1]) ** 2 < 1) continue
    if (spots.some(([sx, sz]) => (sx - px - cx) ** 2 + (sz - pz - cz) ** 2 < gap * gap)) continue
    spots.push([px + cx, pz + cz])
  }
  return spots
}

const BLADE_HEAD = 'attribute vec3 bladeRoot;'

/** A blade bent forward: position.y runs from 0 at the root to 1 at the tip. */
function blades(spots: Spots, height: number, colors: Color[], rand: Rand, spread = 0.012, perTuft = 5) {
  const count = spots.length * perTuft
  const rows = 4
  const verts = rows * 2 - 1
  const position = new Float32Array(count * verts * 3)
  const normal = new Float32Array(count * verts * 3)
  const color = new Float32Array(count * verts * 3)
  const root = new Float32Array(count * verts * 3)
  const index: number[] = []
  let v = 0
  for (const [sx, sz, sy = 0] of spots) {
    for (let b = 0; b < perTuft; b++) {
      const a = rand() * Math.PI * 2
      const [dx, dz] = [Math.cos(a), Math.sin(a)]
      const h = height * rand.range(0.55, 1.15)
      const w = height * rand.range(0.07, 0.11)
      const lean = h * rand.range(0.18, 0.6)
      const [rx, rz] = [sx + dx * spread * rand(), sz + dz * spread * rand()]
      const tint = rand.range(-0.15, 0.15)
      const first = v
      for (let r = 0; r < rows; r++) {
        const k = r / (rows - 1)
        const half = w * (1 - k ** 1.6)
        const c = k < 0.5 ? colors[0].clone().lerp(colors[1], k * 2) : colors[1].clone().lerp(colors[2], (k - 0.5) * 2)
        c.multiplyScalar(1 + tint)
        for (const side of r === rows - 1 ? [0] : [-1, 1]) {
          position.set([rx + dx * lean * k * k - dz * half * side, sy + h * k * (1 - 0.18 * k), rz + dz * lean * k * k + dx * half * side], v * 3)
          normal.set(new Vector3(-dx * 0.35, 1, -dz * 0.35).normalize().toArray(), v * 3)
          color.set(c.toArray(), v * 3)
          root.set([rx, k * k, rz], v * 3)
          v++
        }
      }
      for (let r = 0; r < rows - 2; r++) {
        const i = first + r * 2
        index.push(i, i + 1, i + 2, i + 1, i + 3, i + 2)
      }
      const i = first + (rows - 2) * 2
      index.push(i, i + 1, i + 2)
    }
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(position, 3))
  g.setAttribute('normal', new BufferAttribute(normal, 3))
  g.setAttribute('color', new BufferAttribute(color, 3))
  g.setAttribute('bladeRoot', new BufferAttribute(root, 3))
  g.setIndex(index)
  return g
}

export interface GrassOptions {
  at?: Spots
  area?: Area
  count?: number
  height?: number
  colors?: ColorRepresentation[]
  seed?: number
}

export function grass(wind: Wind, o: GrassOptions = {}): Mesh {
  const { height = 0.05, count = 160, seed = 1 } = o
  const rand = random(seed * 53 + 5)
  const spots = o.at ?? scatter(o.area ?? { radius: [0.5, 0.5] }, count, height * 0.25, rand)
  const material = new MeshLambertMaterial({ vertexColors: true, side: DoubleSide })
  patch(material, wind, BLADE_HEAD, [['#include <begin_vertex>', `vec3 transformed = position + sway(bladeRoot, bladeRoot.y * ${(height * 0.32).toFixed(4)});`]], `blade${height.toFixed(3)}`)
  const m = new Mesh(blades(spots, height, three(o.colors ?? ['#2e6a45', '#5f9f4e', '#b9d56a']), rand), material)
  m.receiveShadow = true
  return m
}

/** One frond: a curved stem with paired leaflets. */
function frond(length: number, colors: Color[]) {
  const position: number[] = []
  const color: number[] = []
  const n = 11
  const at = (k: number) => new Vector3(0, Math.sin(k * 1.9) * length * 0.62, k * length * 0.86)
  const push = (p: Vector3, k: number) => {
    position.push(p.x, p.y, p.z)
    colors[0].clone().lerp(colors[2], k).toArray(color, color.length)
  }
  for (let i = 0; i < n; i++) {
    const k = (i + 0.6) / n
    const p = at(k)
    const ahead = at(k + 0.08)
    const size = length * 0.34 * Math.sin(Math.PI * (0.12 + 0.86 * (1 - k))) ** 0.8
    for (const side of [-1, 1]) {
      const tip = p.clone().add(new Vector3(side * size, -size * 0.16, size * 0.42))
      push(p, 0.1 + k * 0.4)
      push(p.clone().lerp(tip, 0.45).add(ahead.clone().sub(p).multiplyScalar(0.55)), 0.4 + k * 0.4)
      push(tip, 0.8)
      push(p, 0.1 + k * 0.4)
      push(tip, 0.8)
      push(p.clone().lerp(tip, 0.45).sub(ahead.clone().sub(p).multiplyScalar(0.35)), 0.3 + k * 0.4)
    }
  }
  return { position, color }
}

export function fern(wind: Wind, o: { size?: number; colors?: ColorRepresentation[]; fronds?: number; seed?: number } = {}): Mesh {
  const { size = 0.12, fronds = 8, seed = 1 } = o
  const rand = random(seed * 17 + 2)
  const colors = three(o.colors ?? ['#24603f', '#4b9150', '#9cc65f'])
  const position: number[] = []
  const color: number[] = []
  const root: number[] = []
  for (let i = 0; i < fronds; i++) {
    const f = frond(size * rand.range(0.75, 1.1), colors)
    const turn = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), (i / fronds) * Math.PI * 2 + rand.range(-0.25, 0.25))
    for (let v = 0; v < f.position.length; v += 3) {
      const p = new Vector3(f.position[v], f.position[v + 1], f.position[v + 2])
      root.push(i, (p.length() / size) ** 2, i * 0.37)
      position.push(...p.applyQuaternion(turn).toArray())
    }
    color.push(...f.color)
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(position), 3))
  g.setAttribute('color', new BufferAttribute(new Float32Array(color), 3))
  g.setAttribute('bladeRoot', new BufferAttribute(new Float32Array(root), 3))
  g.computeVertexNormals()
  const material = new MeshLambertMaterial({ vertexColors: true, side: DoubleSide })
  patch(material, wind, BLADE_HEAD, [['#include <begin_vertex>', `vec3 transformed = position + sway(bladeRoot, bladeRoot.y * ${(size * 0.09).toFixed(4)});`]], `fern${size.toFixed(3)}`)
  const m = new Mesh(g, material)
  m.castShadow = m.receiveShadow = true
  return m
}

export type FlowerKind = 'daisy' | 'poppy' | 'tulip' | 'bell'

/** A petal in its own plane, curved lengthwise and across. */
function petal(length: number, width: number, cup: number, curl: number) {
  const position: Vector3[] = []
  const [rows, cols] = [6, 4]
  for (let r = 0; r <= rows; r++) {
    const k = r / rows
    const w = width * Math.sin(Math.PI * (0.12 + 0.8 * k)) ** 0.75
    for (let c = 0; c <= cols; c++) {
      const s = (c / cols) * 2 - 1
      const angle = cup + curl * k
      position.push(new Vector3(s * w * 0.5, Math.sin(angle) * length * k + s * s * w * 0.22, Math.cos(angle) * length * k))
    }
  }
  const index: number[] = []
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const i = r * (cols + 1) + c
      index.push(i, i + 1, i + cols + 1, i + 1, i + cols + 2, i + cols + 1)
    }
  }
  return { position, index, rows, cols }
}

const BLOOM = {
  daisy: { petals: 13, length: 0.5, width: 0.2, cup: 0.12, curl: -0.25, rings: 1, heart: 0.17 },
  poppy: { petals: 5, length: 0.52, width: 0.62, cup: 0.75, curl: -0.35, rings: 2, heart: 0.12 },
  tulip: { petals: 6, length: 0.72, width: 0.46, cup: 1.36, curl: 0.32, rings: 1, heart: 0 },
  bell: { petals: 6, length: 0.5, width: 0.34, cup: 1.18, curl: -0.75, rings: 1, heart: 0.06 },
}

function bloom(kind: FlowerKind, color: Color, heart: Color) {
  const b = BLOOM[kind]
  const position: number[] = []
  const colors: number[] = []
  const index: number[] = []
  const pale = color.clone().lerp(new Color('#fff6e0'), 0.35)
  const deep = color.clone().multiplyScalar(0.72)
  for (let ring = 0; ring < b.rings; ring++) {
    for (let i = 0; i < b.petals; i++) {
      const shape = petal(b.length * (1 - ring * 0.18), b.width, b.cup + ring * 0.35, b.curl)
      const turn = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), ((i + ring * 0.5) / b.petals) * Math.PI * 2)
      const first = position.length / 3
      shape.position.forEach((p, v) => {
        const k = Math.floor(v / (shape.cols + 1)) / shape.rows
        const out = i % 2 ? 1 : 0.97
        position.push(...p.clone().multiplyScalar(out).add(new Vector3(0, i * 0.002, 0.03)).applyQuaternion(turn).toArray())
        deep.clone().lerp(color, Math.min(1, k * 2.2)).lerp(pale, Math.max(0, k - 0.55)).toArray(colors, colors.length)
      })
      index.push(...shape.index.map((v) => v + first))
    }
  }
  if (b.heart) {
    const first = position.length / 3
    const [rows, sides] = [3, 10]
    for (let r = 0; r <= rows; r++) {
      const a = (r / rows) * Math.PI * 0.5
      for (let s = 0; s < sides; s++) {
        const t = (s / sides) * Math.PI * 2
        position.push(Math.cos(t) * Math.cos(a) * b.heart, Math.sin(a) * b.heart * 0.8 + 0.04, Math.sin(t) * Math.cos(a) * b.heart)
        heart.clone().multiplyScalar(0.75 + 0.35 * (r / rows)).toArray(colors, colors.length)
        if (r < rows) index.push(...[first + r * sides + s, first + (r + 1) * sides + s, first + r * sides + ((s + 1) % sides)], ...[first + r * sides + ((s + 1) % sides), first + (r + 1) * sides + s, first + (r + 1) * sides + ((s + 1) % sides)])
      }
    }
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(position), 3))
  g.setAttribute('color', new BufferAttribute(new Float32Array(colors), 3))
  g.setIndex(index)
  g.computeVertexNormals()
  return g
}

export interface FlowerOptions {
  kind?: FlowerKind
  at: Spots
  colors?: ColorRepresentation[]
  heart?: ColorRepresentation
  /** Width of a flower head. */
  size?: number
  height?: number
  seed?: number
}

export interface Flowers extends Group {
  /** Grows flowers from 0 to 1. The wave runs outwards from the first spot. */
  grow(k: number): void
  /** Makes the flower nearest to a point of the picture jump. */
  poke(x: number, z: number): void
  update(dt: number): void
}

export function flowers(wind: Wind, o: FlowerOptions): Flowers {
  const { kind = 'daisy', size = 0.045, height = 0.08, seed = 1, at } = o
  const rand = random(seed * 41 + 9)
  const palette = (o.colors ?? ['#ffffff']).map((c) => new Color(c))
  const group = new Group() as Flowers
  const plants = at.map(([x, z, y = 0]) => ({
    x, y, z, color: Math.floor(rand() * palette.length), turn: rand() * Math.PI * 2, tilt: rand.range(0.12, 0.45), h: height * rand.range(0.75, 1.2),
    s: size * rand.range(0.85, 1.15), late: 0, poke: 0,
  }))
  const reach = Math.max(1e-3, ...plants.map((p) => Math.hypot(p.x - at[0][0], p.z - at[0][1])))
  plants.forEach((p) => (p.late = 0.6 * (Math.hypot(p.x - at[0][0], p.z - at[0][1]) / reach)))
  const heads = palette.map((c) => {
    const m = new MeshLambertMaterial({ vertexColors: true, side: DoubleSide })
    const mesh = new InstancedMesh(bloom(kind, c, new Color(o.heart ?? '#f4b63a')), m, at.length)
    mesh.instanceMatrix.setUsage(DynamicDrawUsage)
    mesh.castShadow = true
    mesh.count = 0
    mesh.frustumCulled = false
    group.add(mesh)
    return mesh
  })
  const stem = new Mesh(
    blades(at.flatMap((s): Spots => [s, s]), height * 0.7, three(['#2f6d43', '#4f9450', '#8fbf5c']), rand, 0.004, 2),
    new MeshLambertMaterial({ vertexColors: true, side: DoubleSide }),
  )
  stem.receiveShadow = true
  const stalk = new InstancedMesh(limb([new Vector3(), new Vector3(0, 0.5, 0), new Vector3(0, 1, 0)], 0.022, 0.016, three(['#3b7a45', '#4f9450', '#77ad58']), rand), new MeshLambertMaterial({ vertexColors: true }), at.length)
  stalk.instanceMatrix.setUsage(DynamicDrawUsage)
  stalk.frustumCulled = false
  group.add(stem, stalk)

  let grown = 1
  const [m, q, up, dir] = [new Matrix4(), new Quaternion(), new Vector3(0, 1, 0), new Vector3()]
  const place = () => {
    const used = heads.map(() => 0)
    plants.forEach((p, i) => {
      const k = Math.min(1, Math.max(0, (grown * 1.6 - p.late) / 1))
      const rise = k * k * (3 - 2 * k)
      const open = Math.max(0, Math.min(1, (k - 0.35) / 0.65))
      const pop = 1 + 0.35 * Math.sin(Math.PI * Math.min(1, open * 1.25)) * (open < 0.8 ? 1 : 0) + p.poke * 0.5
      const t = wind.time.value
      const blow = 0.1 * wind.strength.value
      dir.set(Math.sin(p.turn) * p.tilt + Math.sin(t * 1.4 + p.x * 9) * blow, 1, Math.cos(p.turn) * p.tilt + Math.cos(t * 1.2 + p.z * 9) * blow).normalize()
      const h = p.h * rise * (1 + p.poke * 0.25)
      q.setFromUnitVectors(up, dir)
      m.compose(new Vector3(p.x, p.y, p.z), q, new Vector3(h * 0.9 + 1e-5, h + 1e-5, h * 0.9 + 1e-5))
      stalk.setMatrixAt(i, m)
      const s = p.s * open * pop + 1e-5
      m.compose(new Vector3(p.x, p.y, p.z).addScaledVector(dir, h), q.multiply(new Quaternion().setFromAxisAngle(up, p.turn)), new Vector3(s, s, s))
      heads[p.color].setMatrixAt(used[p.color]++, m)
    })
    stem.scale.y = Math.max(1e-4, Math.min(1, grown * 1.3))
    stem.visible = grown > 0
    heads.forEach((mesh, i) => {
      mesh.count = used[i]
      mesh.instanceMatrix.needsUpdate = true
    })
    stalk.instanceMatrix.needsUpdate = true
  }
  group.grow = (k) => (grown = k)
  group.poke = (x, z) => {
    const near = plants.reduce((a, b) => ((b.x - x) ** 2 + (b.z - z) ** 2 < (a.x - x) ** 2 + (a.z - z) ** 2 ? b : a))
    near.poke = 1
  }
  group.update = (dt) => {
    plants.forEach((p) => (p.poke *= Math.exp(-dt * 5)))
    place()
  }
  place()
  return group
}

/** Frees what an object holds on the graphics card. */
export function dispose(object: Object3D) {
  object.traverse((o) => {
    const m = o as Mesh
    m.geometry?.dispose()
    for (const material of [m.material, m.customDepthMaterial].flat()) material?.dispose()
  })
}
