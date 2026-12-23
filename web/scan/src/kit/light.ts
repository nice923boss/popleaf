/** Fireflies, dust, sparkles, falling petals and beams of light. */
import {
  AdditiveBlending, BufferAttribute, BufferGeometry, Color, DoubleSide, Group, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, NormalBlending, PlaneGeometry,
  Points, ShaderMaterial, type ColorRepresentation, type Object3D,
} from 'three'
import { random } from './ease.ts'
import type { Area } from './foliage.ts'

const OUT = '\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n'

export interface Animated {
  update(dt: number): void
}

/** 0 hides it, 1 shows it fully. */
export interface Dimmable extends Object3D {
  level: number
}

export interface GlowOptions {
  area?: Area
  count?: number
  color?: ColorRepresentation
  /** Size of a spot in picture widths. */
  size?: number
  /** Lowest and highest place. */
  height?: [number, number]
  /** How far a spot wanders. */
  drift?: number
  /** How strongly it blinks, 0 to 1. */
  blink?: number
  seed?: number
}

type Time = { value: number }

function dimmable<T extends Object3D>(object: T, material: ShaderMaterial): T & Dimmable {
  return Object.defineProperty(object, 'level', {
    get: () => material.uniforms.level.value,
    set: (v: number) => {
      material.uniforms.level.value = v
      object.visible = v > 0.001
    },
  }) as T & Dimmable
}

export function fireflies(time: Time, o: GlowOptions = {}): Points & Dimmable {
  const { count = 60, size = 0.022, drift = 0.06, blink = 0.8, height = [0.05, 0.6], area = { radius: [0.6, 0.6] } } = o
  const rand = random((o.seed ?? 1) * 7 + 1)
  const position = new Float32Array(count * 3)
  const look = new Float32Array(count * 3)
  for (let i = 0; i < count; i++) {
    const a = rand() * Math.PI * 2
    const r = Math.sqrt(rand())
    const [cx, cz] = area.center ?? [0, 0]
    position.set([cx + Math.cos(a) * r * area.radius[0], rand.range(...height), cz + Math.sin(a) * r * area.radius[1]], i * 3)
    look.set([rand(), rand.range(0.5, 1.4), rand() * 100], i * 3)
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(position, 3))
  g.setAttribute('look', new BufferAttribute(look, 3))
  const material = new ShaderMaterial({
    uniforms: { time, level: { value: 1 }, size: { value: size }, drift: { value: drift }, blink: { value: blink }, color: { value: new Color(o.color ?? '#ffe27a') } },
    vertexShader: `attribute vec3 look; uniform float time, size, drift, blink; varying float bright;
      void main() {
        float t = time * .35 + look.z;
        vec3 p = position + drift * vec3(sin(t * 1.7) + .5 * sin(t * 3.1), .7 * sin(t * 1.3 + look.x * 6.0), cos(t * 1.1) + .5 * cos(t * 2.7));
        vec4 v = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * v;
        bright = 1.0 - blink * (.5 + .5 * sin(time * (1.2 + look.x * 1.6) + look.z * 6.3));
        float px = projectionMatrix[1][1] * .5 / -v.z;
        gl_PointSize = clamp(size * look.y * length(modelViewMatrix[0].xyz) * px * viewport, 1.5, 160.0);
      }`.replace('uniform float time', 'uniform float viewport, time'),
    fragmentShader: `uniform vec3 color; uniform float level; varying float bright;
      void main() {
        float d = length(gl_PointCoord - .5) * 2.0;
        float halo = pow(max(0.0, 1.0 - d), 2.2);
        float core = smoothstep(.34, .12, d);
        gl_FragColor = vec4(mix(color, vec3(1.0), core * .75), (halo * .75 + core) * bright * level);
        ${OUT}
      }`,
    transparent: true, depthWrite: false, blending: AdditiveBlending,
  })
  material.uniforms.viewport = { value: 1000 }
  const p = new Points(g, material)
  p.frustumCulled = false
  p.onBeforeRender = (renderer) => {
    const target = renderer.getRenderTarget()
    material.uniforms.viewport.value = target ? target.height : renderer.domElement.height
  }
  return dimmable(p, material)
}

export interface BeamOptions {
  color?: ColorRepresentation
  count?: number
  height?: number
  /** Width of the light on the ground. */
  width?: number
  /** Sideways lean at the top. */
  lean?: number
  strength?: number
  seed?: number
}

/** Shafts of light falling onto the origin. */
export function beams(time: Time, o: BeamOptions = {}): Group & Dimmable {
  const { count = 5, height = 1.3, width = 0.6, lean = 0.35, strength = 0.3 } = o
  const rand = random((o.seed ?? 1) * 13 + 4)
  const material = new ShaderMaterial({
    uniforms: { time, level: { value: 1 }, strength: { value: strength }, color: { value: new Color(o.color ?? '#fff1b8') }, lean: { value: lean }, height: { value: height } },
    vertexShader: `attribute vec4 shaft; uniform float lean, height; varying vec2 at; varying float id;
      void main() {
        at = uv; id = shaft.w;
        vec4 c = modelViewMatrix * vec4(shaft.x + lean * uv.y, height * uv.y, shaft.y, 1.0);
        vec3 axis = normalize((modelViewMatrix * vec4(lean, height, 0.0, 0.0)).xyz);
        vec3 side = normalize(cross(axis, normalize(-c.xyz)));
        c.xyz += side * position.x * shaft.z * (.55 + .45 * (1.0 - uv.y)) * length(modelViewMatrix[0].xyz);
        gl_Position = projectionMatrix * c;
      }`,
    fragmentShader: `uniform vec3 color; uniform float level, time, strength; varying vec2 at; varying float id;
      void main() {
        float across = sin(at.x * 3.14159);
        float along = smoothstep(0.0, .1, at.y) * pow(1.0 - at.y, 1.3);
        float shimmer = .72 + .28 * sin(time * (.5 + id * .4) + id * 17.0);
        gl_FragColor = vec4(color, across * across * along * shimmer * strength * level);
        ${OUT}
      }`,
    transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide,
  })
  const plane = new PlaneGeometry(1, 1)
  const g = new InstancedBufferGeometry()
  g.index = plane.index
  g.setAttribute('position', plane.getAttribute('position'))
  g.setAttribute('uv', plane.getAttribute('uv'))
  const shaft = new Float32Array(count * 4)
  for (let i = 0; i < count; i++) shaft.set([((i + 0.5) / count - 0.5) * width + rand.range(-0.04, 0.04), rand.range(-0.25, 0.25) * width, rand.range(0.35, 0.8) * width * 0.5, rand()], i * 4)
  g.setAttribute('shaft', new InstancedBufferAttribute(shaft, 4))
  g.instanceCount = count
  const m = new Mesh(g, material)
  m.frustumCulled = false
  m.renderOrder = 5
  return dimmable(new Group().add(m), material)
}

export interface BurstOptions {
  colors?: ColorRepresentation[]
  /** Most pieces in the air at once. */
  count?: number
  size?: number
  /** 'spark' glows, 'petal' tumbles, 'paper' is confetti. */
  look?: 'spark' | 'petal' | 'paper'
  gravity?: number
}

export interface Burst extends Object3D {
  /** Throws `n` pieces from a point. */
  fire(x: number, y: number, z: number, n?: number, speed?: number): void
}

/** Pieces that fly up and fall. One object serves any number of throws. */
export function burst(time: Time, o: BurstOptions = {}): Mesh & Burst {
  const { count = 240, size = 0.018, look = 'spark', gravity = look === 'spark' ? 0.35 : 0.55 } = o
  const rand = random(99)
  const palette = (o.colors ?? (look === 'spark' ? ['#fff3b0', '#ffd15c', '#ffffff'] : ['#ffb7c5', '#ff8fa3', '#fff0f2'])).map((c) => new Color(c))
  const plane = new PlaneGeometry(1, 1)
  const g = new InstancedBufferGeometry()
  g.index = plane.index
  g.setAttribute('position', plane.getAttribute('position'))
  g.setAttribute('uv', plane.getAttribute('uv'))
  const origin = new InstancedBufferAttribute(new Float32Array(count * 4), 4)
  const speed = new InstancedBufferAttribute(new Float32Array(count * 4), 4)
  const tint = new InstancedBufferAttribute(new Float32Array(count * 3), 3)
  for (let i = 0; i < count; i++) {
    origin.setXYZW(i, 0, 0, 0, -1e3)
    const c = palette[i % palette.length]
    tint.setXYZ(i, c.r, c.g, c.b)
  }
  g.setAttribute('origin', origin)
  g.setAttribute('speed', speed)
  g.setAttribute('tint', tint)
  g.instanceCount = count
  const shape = {
    spark: 'float d = length(at) * 2.0; float a = pow(max(0.0, 1.0 - d), 1.8) + smoothstep(.12, 0.0, abs(at.x)) * smoothstep(.5, 0.0, abs(at.y)) + smoothstep(.12, 0.0, abs(at.y)) * smoothstep(.5, 0.0, abs(at.x));',
    petal: 'float d = length(at * vec2(2.9, 2.0)); float a = smoothstep(1.0, .9, d);',
    paper: 'float a = 1.0;',
  }[look]
  const material = new ShaderMaterial({
    uniforms: { time, size: { value: size }, gravity: { value: gravity } },
    vertexShader: `attribute vec4 origin, speed; attribute vec3 tint; uniform float time, size, gravity; varying vec2 at; varying vec3 c; varying float fade;
      void main() {
        float t = time - origin.w; float life = speed.w;
        fade = t < 0.0 || t > life ? 0.0 : smoothstep(life, life * .6, t);
        at = position.xy; c = tint;
        float drag = 1.6;
        vec3 p = origin.xyz + speed.xyz * (1.0 - exp(-drag * t)) / drag;
        p.y = max(.004, p.y - gravity * t * t * .5 / (1.0 + t));
        vec4 v = modelViewMatrix * vec4(p, 1.0);
        float s = size * length(modelViewMatrix[0].xyz) * (fade > 0.0 ? 1.0 : 0.0);
        float a = t * (2.0 + speed.x * 9.0) + speed.z * 40.0;
        vec2 q = mat2(cos(a), sin(a), -sin(a), cos(a)) * position.xy;
        ${look === 'spark' ? 's *= fade;' : 'q.y *= cos(t * 5.0 + speed.y * 30.0);'}
        v.xy += q * s;
        gl_Position = projectionMatrix * v;
      }`,
    fragmentShader: `varying vec2 at; varying vec3 c; varying float fade;
      void main() { ${shape} gl_FragColor = vec4(c, min(a, 1.0) * fade); if (gl_FragColor.a < .01) discard; ${OUT} }`,
    transparent: true, depthWrite: false, side: DoubleSide, blending: look === 'spark' ? AdditiveBlending : NormalBlending,
  })
  const m = new Mesh(g, material) as unknown as Mesh & Burst
  m.frustumCulled = false
  m.renderOrder = 6
  let next = 0
  m.fire = (x, y, z, n = 18, force = 0.5) => {
    for (let i = 0; i < n; i++) {
      const a = rand() * Math.PI * 2
      const out = force * rand.range(0.15, 0.7)
      origin.setXYZW(next, x, y, z, time.value)
      speed.setXYZW(next, Math.cos(a) * out, force * rand.range(0.5, 1.3), Math.sin(a) * out, rand.range(0.8, look === 'spark' ? 1.5 : 2.6))
      next = (next + 1) % count
    }
    origin.needsUpdate = speed.needsUpdate = true
  }
  return m
}
