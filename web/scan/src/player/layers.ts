/** Scenes made of ready-made layers, for works without a script. */
import { Box3, Color, DoubleSide, Euler, Group, LinearFilter, MathUtils, Mesh, MeshDepthMaterial, MeshStandardMaterial, PlaneGeometry, RGBADepthPacking, ShaderMaterial, SRGBColorSpace, Vector3, VideoTexture, type Material, type Object3D } from 'three'
import type { Alpha, Enter, Layer, Place, Scene } from '../../../shared/types/manifest.ts'
import { clamp, ease } from '../kit/ease.ts'
import type { Assets, SceneContext, SceneScript } from './api.ts'
import type { Sound } from './sound.ts'

const APPEAR = 0.9

interface Part {
  object: Object3D
  enter: Enter
  update?(dt: number, t: number): void
  dispose?(): void
}

function place(o: Object3D, p: Place) {
  const [x, y, z] = p.rotation.map(MathUtils.degToRad)
  o.position.set(...p.position)
  o.setRotationFromEuler(new Euler(x, y, z))
  o.scale.setScalar(p.scale)
}

/** A flat piece that lies on the picture, or stands on its lower edge. */
function sheet(width: number, aspect: number, standing: boolean, wall: boolean) {
  const g = new PlaneGeometry(width, width * aspect)
  // On a wall, "standing" things already face the viewer; they only lift off the paper.
  if (standing && !wall) g.translate(0, (width * aspect) / 2, 0)
  else g.rotateX(-Math.PI / 2).translate(0, standing ? 0.06 : 0.003, 0)
  return g
}

function videoMaterial(map: VideoTexture, alpha: Alpha) {
  const split = alpha.mode === 'sideBySide' ? 'vec2(.5, 1.0)' : alpha.mode === 'stacked' ? 'vec2(1.0, .5)' : 'vec2(1.0)'
  const colour = alpha.mode === 'stacked' ? 'vec2(0.0, .5)' : 'vec2(0.0)'
  const matte = alpha.mode === 'sideBySide' ? 'vec2(.5, 0.0)' : 'vec2(0.0)'
  const key = alpha.mode === 'chroma' ? new Color(alpha.color).convertLinearToSRGB() : new Color()
  return new ShaderMaterial({
    uniforms: {
      map: { value: map }, level: { value: 1 }, key: { value: key },
      reach: { value: alpha.mode === 'chroma' ? alpha.tolerance : 0 }, soft: { value: alpha.mode === 'chroma' ? Math.max(0.01, alpha.softness) : 0.1 },
    },
    vertexShader: 'varying vec2 at; void main() { at = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform sampler2D map; uniform vec3 key; uniform float reach, soft, level; varying vec2 at;
      vec2 tint(vec3 c) { return vec2(-.169 * c.r - .331 * c.g + .5 * c.b, .5 * c.r - .419 * c.g - .081 * c.b); }
      void main() {
        vec3 c = texture2D(map, at * ${split} + ${colour}).rgb; float a = 1.0;
        ${alpha.mode === 'sideBySide' || alpha.mode === 'stacked' ? `a = texture2D(map, at * ${split} + ${matte}).g;` : ''}
        ${alpha.mode === 'chroma' ? `a = smoothstep(reach, reach + soft, distance(tint(c), tint(key)));
          vec3 over = max(vec3(0.0), key - max(max(min(key.r, key.g), min(key.g, key.b)), min(key.r, key.b)));
          float spill = max(0.0, dot(c, normalize(over + 1e-4)) - dot(c, vec3(.333)) * 1.1);
          c -= normalize(over + 1e-4) * spill * (1.0 - a * .5);` : ''}
        if (a * level < .01) discard;
        gl_FragColor = vec4(c, a * level);
      }`,
    transparent: true, side: DoubleSide, depthWrite: alpha.mode === 'none',
  })
}

async function video(layer: Extract<Layer, { type: 'video' }>, assets: Assets, sound: Sound, wall: boolean): Promise<Part> {
  const el = document.createElement('video')
  Object.assign(el, { src: assets.url(layer.src), loop: layer.looped, muted: true, playsInline: true, preload: 'auto', crossOrigin: 'anonymous' })
  await new Promise<void>((resolve, reject) => {
    el.onloadeddata = () => resolve()
    el.onerror = () => reject(new Error(`影片無法播放：${layer.src}`))
    el.load()
  })
  const map = new VideoTexture(el)
  map.minFilter = map.magFilter = LinearFilter
  const [w, h] = [el.videoWidth / (layer.alpha.mode === 'sideBySide' ? 2 : 1), el.videoHeight / (layer.alpha.mode === 'stacked' ? 2 : 1)]
  const material = videoMaterial(map, layer.alpha)
  const object = new Mesh(sheet(layer.width, h / w, layer.standing, wall), material)
  let heard = false
  let playing = false
  let idle = 0
  // Playback follows the scene: it stops when the picture is out of sight.
  const watch = setInterval(() => {
    if (playing && performance.now() - idle > 250) {
      playing = false
      el.pause()
    }
  }, 200)
  return {
    object, enter: layer.enter,
    update() {
      idle = performance.now()
      if (playing) return
      playing = true
      if (!heard) {
        heard = true
        sound.attach(el)
      }
      el.play().catch(() => {
        el.muted = true
        void el.play().catch(() => {})
      })
    },
    dispose() {
      clearInterval(watch)
      el.pause()
      el.removeAttribute('src')
      el.load()
      map.dispose()
    },
  }
}

async function image(layer: Extract<Layer, { type: 'image' }>, assets: Assets, wall: boolean): Promise<Part> {
  const map = await assets.texture(layer.src)
  map.colorSpace = SRGBColorSpace
  const { width, height } = map.image as { width: number; height: number }
  const material = new MeshStandardMaterial({ map, roughness: 0.9, alphaTest: 0.4, side: DoubleSide })
  material.alphaToCoverage = true
  const object = new Mesh(sheet(layer.width, height / width, layer.standing, wall), material)
  object.castShadow = true
  object.customDepthMaterial = new MeshDepthMaterial({ depthPacking: RGBADepthPacking, map, alphaTest: 0.4 })
  const base = layer.place.position[1]
  const late = layer.place.position[0] * 5
  return { object, enter: layer.enter, update: (_, t) => (object.position.y = base + layer.float * (0.5 + 0.5 * Math.sin(t * 1.8 + late))) }
}

async function glb(layer: Extract<Layer, { type: 'model' }>, assets: Assets): Promise<Part> {
  const m = await assets.glb(layer.src)
  const object = new Group().add(m.scene)
  if (layer.fit) {
    const box = new Box3().setFromObject(m.scene)
    const size = box.getSize(new Vector3())
    const s = layer.fit / Math.max(size.x, size.y, size.z, 1e-6)
    const c = box.getCenter(new Vector3())
    m.scene.scale.multiplyScalar(s)
    m.scene.position.set(-c.x * s, -box.min.y * s, -c.z * s)
  }
  if (layer.animation) m.play(layer.animation)
  else m.clips.forEach((c) => m.mixer.clipAction(c).play())
  return { object, enter: layer.enter }
}

function fade(o: Object3D, k: number) {
  o.traverse((x) => {
    const m = (x as Mesh).material as (Material & { uniforms?: { level?: { value: number } } }) | undefined
    if (!m) return
    if (m.uniforms?.level) m.uniforms.level.value = k
    else {
      m.transparent = k < 1 || m.userData.clear === true
      m.opacity = k
    }
  })
}

export async function layerScene(scene: Scene, ctx: SceneContext, assets: Assets, sound: Sound): Promise<SceneScript> {
  const wall = scene.posture === 'wall'
  const parts = await Promise.all(
    scene.layers.map((l) => (l.type === 'model' ? glb(l, assets) : l.type === 'video' ? video(l, assets, sound, wall) : image(l, assets, wall))),
  )
  // The outer group carries the entrance, the inner one the place given in the manifest.
  const outer = parts.map((p, i) => {
    const g = new Group().add(p.object)
    place(p.object, scene.layers[i].place)
    ctx.root.add(g)
    return g
  })
  return {
    update(dt, t) {
      parts.forEach((p, i) => {
        const k = clamp((t - i * 0.18) / APPEAR)
        if (p.enter === 'pop') outer[i].scale.setScalar(Math.max(1e-3, ease.spring(k)))
        else if (p.enter === 'fade' && k < 1.01) fade(p.object, k)
        p.update?.(dt, t)
      })
    },
    dispose: () => parts.forEach((p) => p.dispose?.()),
  }
}
