/** Files of one work, downloaded once and shared by its scenes. */
import { AnimationMixer, LoadingManager, LoopOnce, LoopRepeat, Mesh, SRGBColorSpace, TextureLoader, type AnimationAction, type Group, type Texture } from 'three'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js'
import { download, source } from '../api.ts'
import type { Assets, Model } from './api.ts'
import type { Sound } from './sound.ts'

/** Stands for the folder of the work while a model asks for the files next to it. */
const INSIDE = 'work:/'

export class AssetStore implements Assets {
  onProgress: (loaded: number) => void = () => {}
  private loaded = 0
  private cache = new Map<string, Promise<unknown>>()
  private manager = new LoadingManager().setURLModifier((u) => (u.startsWith(INSIDE) ? this.url(decodeURIComponent(new URL(u).pathname)) : u))
  private gltf = new GLTFLoader(this.manager).setMeshoptDecoder(MeshoptDecoder)

  constructor(private base: string, private audio: Sound, private kept: (path: string) => string | undefined = () => undefined) {}

  /** Address of a file that is on the phone already. */
  held = (path: string) => this.kept(path)

  url = (path: string) => {
    const clean = path.replace(/^\.?\//, '')
    return source.locate?.(clean) ?? this.kept(clean) ?? new URL(clean, new URL(this.base, location.href)).href
  }

  private once<T>(kind: string, path: string, make: (url: string) => Promise<T>): Promise<T> {
    const key = `${kind}:${path}`
    const known = this.cache.get(key) as Promise<T> | undefined
    if (known) return known
    const p = make(this.url(path))
    this.cache.set(key, p)
    p.catch(() => this.cache.delete(key))
    return p
  }

  bytes = (path: string) =>
    this.once('bytes', path, (url) => download(url, (n) => this.onProgress((this.loaded += n))))

  glb = async (path: string): Promise<Model> => {
    const file = await this.once('glb', path, async (): Promise<GLTF> => {
      const data = await this.bytes(path)
      const g = await this.gltf.parseAsync(data, INSIDE + path.replace(/^\.?\//, '').replace(/[^/]*$/, ''))
      g.scene.traverse((o) => {
        if (!(o instanceof Mesh)) return
        o.castShadow = o.receiveShadow = true
        // Bones move the surface outside the box the exporter measured.
        if ('isSkinnedMesh' in o) o.frustumCulled = false
      })
      return g
    })
    return model(clone(file.scene) as Group, file)
  }

  texture = (path: string): Promise<Texture> =>
    this.once('texture', path, async (url) => {
      const t = await new TextureLoader().loadAsync(url)
      t.colorSpace = SRGBColorSpace
      t.anisotropy = 4
      return t
    })

  sound = (path: string): Promise<AudioBuffer> => this.once('sound', path, async () => this.audio.decode((await this.bytes(path)).slice(0)))

  json = <T>(path: string): Promise<T> => this.once('json', path, async () => JSON.parse(new TextDecoder().decode(await this.bytes(path))) as T)
}

function model(scene: Group, file: GLTF): Model {
  const mixer = new AnimationMixer(scene)
  let current: AnimationAction | undefined
  return {
    scene, mixer, clips: file.animations,
    play(name, o = {}) {
      const clip = file.animations.find((c) => c.name === name)
      if (!clip) throw new Error(`沒有名為「${name}」的動作，可用的有：${file.animations.map((c) => c.name).join('、') || '無'}`)
      const next = mixer.clipAction(clip)
      if (next === current && next.isRunning() && o.loop !== false) return clip.duration
      next.reset()
      next.loop = o.loop === false ? LoopOnce : LoopRepeat
      next.clampWhenFinished = true
      next.timeScale = o.speed ?? 1
      next.time = o.from ?? 0
      next.play()
      if (current && current !== next) next.crossFadeFrom(current, o.fade ?? 0.3, false)
      current = next
      return clip.duration / Math.abs(next.timeScale || 1)
    },
  }
}
