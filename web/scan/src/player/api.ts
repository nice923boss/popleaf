/** What a scene script receives and returns. Documented in docs/scene-sdk.md. */
import type { AnimationClip, AnimationMixer, Camera, Group, Object3D, Texture, WebGLRenderer } from 'three'
import type * as THREE from 'three'
import type { Kit } from '../kit/index.ts'
import type { PlayOptions } from './sound.ts'

export interface Card {
  id: string
  label: string | null
  /** The picture is always 1 wide; everything in a scene is measured in picture widths. */
  width: 1
  height: number
  widthMm: number
  posture: 'table' | 'wall'
}

export interface Model {
  scene: Group
  clips: AnimationClip[]
  mixer: AnimationMixer
  /** Fades to a clip by name. Returns its length in seconds. */
  play(name: string, o?: { fade?: number; loop?: boolean; speed?: number; from?: number }): number
}

export interface Assets {
  url(path: string): string
  /** A fresh copy every time, animated automatically. */
  glb(path: string): Promise<Model>
  texture(path: string): Promise<Texture>
  sound(path: string): Promise<AudioBuffer>
  json<T = unknown>(path: string): Promise<T>
}

export interface Chapter {
  name?: string
  /** Shown one after another at the bottom of the screen. */
  text?: string | string[]
  /** Seconds after which the arrow to the next chapter lights up. */
  length?: number
  enter?(): void
  /** `t` counts from the start of the chapter. */
  update?(dt: number, t: number): void
  leave?(): void
}

export interface SceneContext {
  THREE: typeof THREE
  /** Put everything in here. Origin at the picture's centre, x right, y out of the picture, z to its bottom edge. */
  root: Group
  card: Card
  assets: Assets
  kit: Kit
  camera: Camera
  renderer: WebGLRenderer
  /** Small screens and slow phones. Use fewer things. */
  lite: boolean
  /** Visitor prefers less movement. */
  calm: boolean
  /** Calls back when the object, or anything inside it, is tapped. When several fit, the nearest and innermost one answers. */
  onTap(object: Object3D, fn: (point: THREE.Vector3) => void): void
  /** Shows a line of text for a while. */
  say(text: string, seconds?: number): void
  play(buffer: AudioBuffer, o?: PlayOptions): { stop(fade?: number): void }
  /** Turns the light down to a moonlit night (1) or back to day (0), the camera picture included. */
  night(level: number, seconds?: number): void
  /** Moves on, as if the visitor had pressed the arrow. */
  next(): void
}

export interface SceneScript {
  /** `t` counts from the first appearance and stops while the picture is out of sight. */
  update?(dt: number, t: number): void
  chapters?: Chapter[]
  /** Height of the tallest thing, in picture widths, so the table view can fit it in. 0.8 when absent. */
  tall?: number
  dispose?(): void
}

export type SceneFunction = (ctx: SceneContext) => SceneScript | void | Promise<SceneScript | void>
