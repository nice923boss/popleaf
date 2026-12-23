/** Motion helpers. Everything is a function of time, so scenes can restart cleanly. */
export const clamp = (x: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, x))
export const mix = (a: number, b: number, k: number) => a + (b - a) * k
/** 0 to 1 while `t` goes from `from` to `to`, without a jolt at either end. */
export const smooth = (t: number, from = 0, to = 1) => {
  const k = clamp((t - from) / (to - from))
  return k * k * (3 - 2 * k)
}

export type Ease = (k: number) => number

export const ease = {
  linear: (k: number) => k,
  in: (k: number) => k * k * k,
  out: (k: number) => 1 - (1 - k) ** 3,
  inOut: (k: number) => (k < 0.5 ? 4 * k ** 3 : 1 - (2 - 2 * k) ** 3 / 2),
  /** Shoots a little past the goal. */
  back: (k: number) => 1 + 2.2 * (k - 1) ** 3 + 1.2 * (k - 1) ** 2,
  /** Springs around the goal, for things that pop up. */
  spring: (k: number) => (k <= 0 ? 0 : k >= 1 ? 1 : 1 - Math.exp(-6.5 * k) * Math.cos(11 * k) * (1 - k * k * k)),
}

interface Step {
  from: number
  to: number
  fn: (k: number) => void
  ease: Ease
}

/** Animations laid out on a time axis. `set(t)` puts everything where it belongs at that moment. */
export class Timeline {
  private steps: Step[] = []
  private calls: { at: number; fn: () => void }[] = []
  private t = -1

  /** Runs `fn` with 0 to 1 between `start` and `start + length`. */
  add(start: number, length: number, fn: (k: number) => void, how: Ease = ease.inOut) {
    this.steps.push({ from: start, to: start + length, fn, ease: how })
    this.steps.sort((a, b) => a.from - b.from)
    return this
  }

  /** Runs `fn` once when time passes `at`. */
  call(at: number, fn: () => void) {
    this.calls.push({ at, fn })
    return this
  }

  get length() {
    return Math.max(0, ...this.steps.map((s) => s.to), ...this.calls.map((c) => c.at))
  }

  set(t: number): void {
    const before = this.t
    if (t < before) {
      // Going back: undo later steps first so earlier ones have the last word.
      for (const s of [...this.steps].reverse()) if (before > s.from) s.fn(s.ease(0))
      this.t = -1
      if (t <= 0) return
      return this.set(t)
    }
    for (const s of this.steps) {
      if (t < s.from) break
      if (before < s.to) s.fn(s.ease(clamp((t - s.from) / (s.to - s.from || 1e-6))))
    }
    this.t = t
    for (const c of this.calls) if (before < c.at && t >= c.at) c.fn()
  }
}

/** Follows a goal like a damped spring. */
export class Spring {
  velocity = 0
  constructor(public value = 0, public goal = value, public stiffness = 120, public damping = 14) {}

  step(dt: number) {
    const h = Math.min(dt, 0.05) / 4
    for (let i = 0; i < 4; i++) {
      this.velocity += ((this.goal - this.value) * this.stiffness - this.velocity * this.damping) * h
      this.value += this.velocity * h
    }
    return this.value
  }
}

/** Repeatable random numbers from 0 to 1. */
export function random(seed = 1) {
  let a = Math.imul(seed, 2654435761) >>> 0
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  return Object.assign(next, {
    range: (lo: number, hi: number) => lo + (hi - lo) * next(),
    pick: <T>(list: readonly T[]) => list[Math.floor(next() * list.length)],
  })
}
