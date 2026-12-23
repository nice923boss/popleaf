/** The bubble that grows out of a hint sticker: what you are looking for is close. */
import type { Vector3 } from 'three'
import { h } from '../dom.ts'
import type { Sound } from './sound.ts'

/** Where the sticker is on the page, in CSS pixels. */
export type Spot = Pick<Vector3, 'x' | 'y'> & { radius: number }

const STEM = `<svg viewBox="0 0 120 100" aria-hidden="true">
  <path class="stalk" d="M60 100C56 74 58 44 60 4" fill="none" stroke="#2b6a38" stroke-width="7" stroke-linecap="round" pathLength="1"/>
  <path class="left" fill="#7fb35a" d="M58 74C32 77 13 62 11 35 38 34 58 47 58 74z"/>
  <path class="right" fill="#f5bd3d" d="M59 52C57 28 74 12 101 12 102 38 85 53 59 52z"/></svg>`

/** Keeps the bubble up through frames that missed the sticker. */
const LINGER = 500
const QUIET = 9000
const MARGIN = 14

export class Hint {
  readonly root: HTMLElement
  /** When the sticker was last in view. */
  seenAt = -Infinity
  private stem = h('div', { class: 'stem', html: STEM })
  private say = h('div', { class: 'say' }, h('strong', {}, '就在附近'), h('span', {}, '找找看四周'))
  private rings = h('div', { class: 'rings' }, h('i'), h('i'))
  private voice = h('p', { class: 'unseen', role: 'status' })
  private at?: Spot
  private goal?: Spot
  private raf = 0
  private clock = 0
  private below = false
  private rang = -Infinity

  constructor(private sound: Sound) {
    this.root = h('div', { class: 'hint' }, this.rings, this.stem, this.say, this.voice)
  }

  get on() {
    return this.root.classList.contains('on')
  }

  show(spot: Spot) {
    const now = performance.now()
    this.goal = spot
    this.seenAt = now
    if (this.on) return
    this.at = spot
    this.below = false
    this.root.classList.add('on')
    this.voice.textContent = '就在附近，找找看四周'
    if (now - this.rang > QUIET) {
      this.rang = now
      this.sound.chime()
      if (navigator.userActivation?.hasBeenActive) navigator.vibrate?.([30, 70, 30])
    }
    this.clock = now
    cancelAnimationFrame(this.raf)
    this.raf = requestAnimationFrame(this.step)
  }

  hide() {
    if (!this.on) return
    this.root.classList.remove('on')
    this.voice.textContent = ''
    // The way out is a transition, so the place is kept until it is done.
    setTimeout(() => this.on || cancelAnimationFrame(this.raf), 400)
  }

  private step = (now: number) => {
    this.raf = requestAnimationFrame(this.step)
    const { at, goal } = this
    if (!at || !goal) return
    if (this.on && now - this.seenAt > LINGER) this.hide()
    const k = 1 - Math.exp(-(now - this.clock) / 70)
    this.clock = now
    this.at = { x: at.x + (goal.x - at.x) * k, y: at.y + (goal.y - at.y) * k, radius: at.radius + (goal.radius - at.radius) * k }
    this.place(this.at)
  }

  private place({ x, y, radius }: Spot) {
    const { clientWidth: w, clientHeight: height } = this.root
    const { offsetWidth: sw, offsetHeight: sh } = this.say
    const tall = Math.min(height * 0.16, Math.max(54, radius * 0.75))
    const edge = radius * 0.92
    const room = MARGIN + 74
    const above = y - edge - tall - sh
    // Changes sides only when it has to, so it does not flicker in between.
    if (above < room) this.below = true
    else if (this.below && above > room + 40) this.below = false
    const foot = this.below ? y + edge + tall : y - edge
    const left = Math.min(w - sw - MARGIN, Math.max(MARGIN, x - sw / 2))
    const top = Math.min(height - sh - MARGIN, Math.max(MARGIN, this.below ? foot - 4 : foot - tall - sh + 6))
    this.rings.style.transform = `translate(${x}px, ${y}px) scale(${radius / 50})`
    this.stem.style.transform = `translate(${x}px, ${foot}px) scale(${tall / 100})`
    this.say.style.transform = `translate(${left}px, ${top}px)`
    this.say.style.setProperty('--from', `${x - left}px ${this.below ? 0 : sh}px`)
  }

  dispose() {
    cancelAnimationFrame(this.raf)
  }
}
