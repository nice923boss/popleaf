/** The printed picture itself, redrawn from the camera so it can ripple, glow and tear open. */
import { AlwaysDepth, BufferAttribute, BufferGeometry, Color, DoubleSide, Mesh, MeshBasicMaterial, ShaderMaterial, Vector2, Vector4, type ColorRepresentation, type ShadowMaterial, type Texture } from 'three'
import { NIGHT } from '../player/view.ts'

export interface PictureSource {
  map: { value: Texture | null }
  night: { value: number }
  crop: { value: Vector4 }
}

export interface PageOptions {
  /** Centre of the hole. */
  center?: [number, number]
  /** Half sizes of the hole when fully open. */
  hole?: [number, number]
  /** Colour of the torn paper edge. */
  edge?: ColorRepresentation
  /** How far the paper curls up around the hole. */
  curl?: number
  /** Colour seen in the hole where the scene has nothing below the page. */
  inside?: ColorRepresentation
}

export interface Page extends Mesh {
  /** 0 closed, 1 fully open. */
  open: number
  /** Sends a ring across the paper from a point. */
  ripple(x: number, z: number, strength?: number): void
  /** Light running through the picture, 0 to 1. */
  shine: number
}

const RINGS = 4

/** 1 on the torn edge of the fully open hole, less inside. */
const SHAPE = `float shape(vec2 p) {
        vec2 q = (p - center) / hole; float a = atan(q.y, q.x);
        return length(q) * (1.0 + .05 * sin(a * 5.0 + 1.3) + .035 * sin(a * 11.0) + .02 * sin(a * 23.0 + 2.0));
      }`

/**
 * The page hides everything below the picture, so a scene can have depth: what
 * lies under y = 0 is visible only through the hole.
 */
export function page(time: { value: number }, source: PictureSource, stage: { value: Texture | null }, height: number, o: PageOptions = {}): Page {
  const { center = [0, 0], hole = [0.42, 0.42], curl = 0.05 } = o
  const [n, m] = [72, Math.max(8, Math.round(72 * height))]
  const position = new Float32Array((n + 1) * (m + 1) * 3)
  for (let j = 0; j <= m; j++) for (let i = 0; i <= n; i++) position.set([i / n - 0.5, 0, (j / m - 0.5) * height], (j * (n + 1) + i) * 3)
  const index = new Uint32Array(n * m * 6)
  for (let j = 0; j < m; j++) {
    for (let i = 0; i < n; i++) {
      const a = j * (n + 1) + i
      index.set([a, a + n + 1, a + 1, a + 1, a + n + 1, a + n + 2], (j * n + i) * 6)
    }
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(position, 3))
  g.setIndex(new BufferAttribute(index, 1))
  const rings = Array.from({ length: RINGS }, () => new Vector4(0, 0, -1e3, 0))
  const uniforms = {
    time, map: source.map, crop: source.crop, night: source.night, picture: stage, live: { value: 0 }, open: { value: 0 }, shine: { value: 0 }, rings: { value: rings },
    center: { value: new Vector2(...center) }, hole: { value: new Vector2(...hole) }, curl: { value: curl }, reach: { value: height / 2 },
    edge: { value: new Color(o.edge ?? '#fffaf0') },
  }
  const material = new ShaderMaterial({
    uniforms,
    vertexShader: `uniform float time, open, curl, reach; uniform vec2 center, hole; uniform vec4 rings[${RINGS}];
      varying vec2 flatAt; varying vec4 seen; varying float slope;
      ${SHAPE}
      void main() {
        vec3 p = position; flatAt = p.xz;
        seen = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        float border = smoothstep(.5, .44, abs(p.x)) * smoothstep(reach, reach - .06, abs(p.z));
        slope = 0.0;
        for (int i = 0; i < ${RINGS}; i++) {
          float t = time - rings[i].z; vec2 d = p.xz - rings[i].xy; float r = length(d);
          float w = r - t * .55;
          float wave = sin(w * 42.0) * exp(-w * w * 90.0) * exp(-t * 1.7) * step(0.0, t) * rings[i].w * border;
          p.y += wave * .012; slope += wave;
        }
        float lift = open * curl * exp(-pow(max(0.0, shape(position.xz) - open) * 3.4, 2.0));
        p.y += lift * border + .0006;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: `uniform sampler2D map, picture; uniform vec4 crop; uniform float open, live, shine, time, reach, night; uniform vec2 center, hole; uniform vec3 edge;
      ${NIGHT}
      varying vec2 flatAt; varying vec4 seen; varying float slope;
      ${SHAPE}
      void main() {
        float d = shape(flatAt) - open;
        if (open > .001 && d < 0.0) discard;
        vec3 c;
        if (live > .5) {
          vec2 s = seen.xy / seen.w * vec2(.5, -.5) + .5;
          c = texture2D(map, crop.xy + s * crop.zw).rgb;
        } else {
          c = texture2D(picture, vec2(flatAt.x + .5, .5 - flatAt.y / (reach * 2.0))).rgb;
        }
        if (!gl_FrontFacing) c = edge * .82;
        float torn = open > .001 ? smoothstep(.055, .03, d) : 0.0;
        float shade = open > .001 ? smoothstep(.0, .3, d) : 1.0;
        c = mix(c * (.62 + .38 * shade), edge * (.8 + .2 * smoothstep(0.0, .03, d)), torn);
        c = dusk(c + slope * .16, night);
        float band = flatAt.x + flatAt.y * .6 - (fract(time * .22) * 3.0 - 1.5);
        c += vec3(1.0, .93, .72) * exp(-band * band * 60.0) * shine * .55;
        gl_FragColor = vec4(c, 1.0);
      }`,
    side: DoubleSide,
  })
  const mesh = new Mesh(g, material) as unknown as Page
  mesh.frustumCulled = false
  mesh.renderOrder = -5
  mesh.onBeforeRender = () => {
    uniforms.live.value = source.map.value ? 1 : 0
  }
  mesh.userData.hole = { open: uniforms.open, center: uniforms.center, hole: uniforms.hole }
  mesh.add(surround(source, height), punch(g, uniforms, o.inside ?? '#2b2a1f'))
  let slot = 0
  mesh.ripple = (x, z, strength = 1) => {
    rings[slot].set(x, z, time.value, strength)
    slot = (slot + 1) % RINGS
  }
  for (const [name, u] of [['open', uniforms.open], ['shine', uniforms.shine]] as const) {
    Object.defineProperty(mesh, name, { get: () => u.value, set: (v: number) => (u.value = v) })
  }
  return mesh
}

/** Empties the hole: paints over the paper there and pushes its depth to the back, so what lies below shows. */
function punch(g: BufferGeometry, shared: Record<'open' | 'center' | 'hole', { value: unknown }>, inside: ColorRepresentation) {
  const { open, center, hole } = shared
  const material = new ShaderMaterial({
    uniforms: { open, center, hole, inside: { value: new Color(inside).convertLinearToSRGB() } },
    vertexShader: 'varying vec2 flatAt; void main() { flatAt = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform float open; uniform vec2 center, hole; uniform vec3 inside; varying vec2 flatAt;
      ${SHAPE}
      void main() {
        if (open < .001 || shape(flatAt) >= open) discard;
        gl_FragColor = vec4(inside, 1.0);
        gl_FragDepth = 1.0;
      }`,
    side: DoubleSide,
    depthFunc: AlwaysDepth,
  })
  const mesh = new Mesh(g, material)
  mesh.frustumCulled = false
  mesh.renderOrder = -12
  return mesh
}

/** The real table around the picture: invisible, but it hides what lies below it. */
function surround(source: PictureSource, height: number) {
  const [far, x, z] = [6, 0.5, height / 2]
  const quad = (x0: number, z0: number, x1: number, z1: number) => [x0, 0, z0, x0, 0, z1, x1, 0, z0, x1, 0, z0, x0, 0, z1, x1, 0, z1]
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array([
    ...quad(-far, -far, far, -z), ...quad(-far, z, far, far), ...quad(-far, -z, -x, z), ...quad(x, -z, far, z),
  ]), 3))
  const material = new MeshBasicMaterial({ colorWrite: false, side: DoubleSide })
  const mesh = new Mesh(g, material)
  mesh.frustumCulled = false
  mesh.renderOrder = -10
  // The stage has a table of its own.
  mesh.onBeforeRender = () => {
    material.depthWrite = source.map.value !== null
  }
  return mesh
}

/** Keeps shadows that fall on the picture from floating over the hole. */
export function cutGround(ground: ShadowMaterial, p: Page) {
  ground.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, p.userData.hole)
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 flatAt;').replace('#include <begin_vertex>', '#include <begin_vertex>\nflatAt = vec2(position.x, -position.y);')
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec2 flatAt; uniform float open; uniform vec2 center, hole;\n${SHAPE}`)
      .replace('#include <logdepthbuf_fragment>', '#include <logdepthbuf_fragment>\nif (open > .001 && shape(flatAt) < open) discard;')
  }
  ground.customProgramCacheKey = () => 'cut-ground'
  ground.needsUpdate = true
}
