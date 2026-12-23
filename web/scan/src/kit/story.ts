/** Stage directions written as plain async code that follow the scene's clock and can be cut short. */
import { clamp } from './ease.ts'

export interface Cue {
  /** Waits for a number of seconds, or for something like a walk. Never continues once another performance has begun. */
  (what: number | Promise<unknown>): Promise<void>
  /** Runs `step` with 0 to 1 over a number of seconds. */
  run(seconds: number, step: (k: number) => void): Promise<void>
}

export class Story {
  private take = 0
  private waits: { take: number; left: number; length: number; step?: (k: number) => void; done: () => void }[] = []

  /** Starts a performance and drops the one before it. */
  perform = (fn: (cue: Cue) => Promise<void> | void): void => {
    const take = ++this.take
    this.waits = this.waits.filter((w) => w.step)
    const time = (length: number, step?: (k: number) => void) => new Promise<void>((done) => {
      if (take === this.take) this.waits.push({ take, left: length, length, step, done })
    })
    const cue = Object.assign(
      (what: number | Promise<unknown>) => (typeof what === 'number' ? time(what) : new Promise<void>((done) => void what.then(() => take === this.take && done()))),
      { run: (seconds: number, step: (k: number) => void) => time(seconds, step) },
    )
    void Promise.resolve(fn(cue)).catch((e) => console.error('perform', e))
  }

  update(dt: number) {
    for (const w of [...this.waits]) {
      w.left -= dt
      w.step?.(clamp(1 - w.left / w.length))
      if (w.left > 0) continue
      this.waits.splice(this.waits.indexOf(w), 1)
      if (w.take === this.take) w.done()
    }
  }
}
