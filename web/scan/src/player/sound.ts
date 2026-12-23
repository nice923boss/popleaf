/** One audio graph for ambience, effects and recordings. */
export interface PlayOptions {
  volume?: number
  rate?: number
  loop?: boolean
  delay?: number
}

export class Sound {
  private ctx?: AudioContext
  private master?: GainNode
  private tap?: MediaStreamAudioDestinationNode
  private playing = new Set<AudioBufferSourceNode>()
  muted = false
  private ducked = false

  /** Must run inside a tap; browsers keep audio locked until then. */
  unlock() {
    this.ctx ??= new AudioContext()
    if (!this.master) {
      this.master = this.ctx.createGain()
      this.master.connect(this.ctx.destination)
    }
    this.level(0.05)
    void this.ctx.resume()
  }

  decode(data: ArrayBuffer): Promise<AudioBuffer> {
    // Decoding works before the first tap, on a context that is never heard.
    const c = this.ctx ?? new OfflineAudioContext(1, 1, 44100)
    return c.decodeAudioData(data)
  }

  play(buffer: AudioBuffer, o: PlayOptions = {}): { stop(fade?: number): void } {
    const { ctx, master } = this
    if (!ctx || !master) return { stop() {} }
    const source = new AudioBufferSourceNode(ctx, { buffer, loop: o.loop, playbackRate: o.rate ?? 1 })
    const gain = new GainNode(ctx, { gain: o.loop ? 0 : (o.volume ?? 1) })
    if (o.loop) gain.gain.linearRampToValueAtTime(o.volume ?? 1, ctx.currentTime + 1.2)
    source.connect(gain).connect(master)
    source.start(ctx.currentTime + (o.delay ?? 0))
    this.playing.add(source)
    source.onended = () => this.playing.delete(source)
    return {
      stop: (fade = 0.4) => {
        gain.gain.cancelScheduledValues(ctx.currentTime)
        gain.gain.setValueAtTime(gain.gain.value, ctx.currentTime)
        gain.gain.linearRampToValueAtTime(0, ctx.currentTime + fade)
        source.stop(ctx.currentTime + fade)
      },
    }
  }

  /** Three soft bell notes, for the hint sticker. */
  chime() {
    const { ctx, master } = this
    if (!ctx || !master) return
    ;[784, 1046.5, 1318.5].forEach((note, i) => {
      const at = ctx.currentTime + i * 0.1
      ;[[1, 0.16, 1.1], [2.76, 0.035, 0.45]].forEach(([ratio, loud, long]) => {
        const tone = new OscillatorNode(ctx, { frequency: note * ratio })
        const gain = new GainNode(ctx, { gain: 0 })
        gain.gain.setValueAtTime(0, at)
        gain.gain.linearRampToValueAtTime(loud, at + 0.008)
        gain.gain.exponentialRampToValueAtTime(0.0001, at + long)
        tone.connect(gain).connect(master)
        tone.start(at)
        tone.stop(at + long)
      })
    })
  }

  /** Lets a video element play through the same volume and recording. */
  attach(video: HTMLVideoElement) {
    if (!this.ctx || !this.master) return
    this.ctx.createMediaElementSource(video).connect(this.master)
    video.muted = false
  }

  setMuted(on: boolean) {
    this.muted = on
    this.level(0.05)
  }

  /** Quieter while the picture is out of sight. */
  duck(on: boolean) {
    this.ducked = on
    this.level(0.25)
  }

  private level(time: number) {
    if (this.ctx && this.master) this.master.gain.setTargetAtTime(this.muted ? 0 : this.ducked ? 0.18 : 1, this.ctx.currentTime, time)
  }

  pause(on: boolean) {
    if (on) void this.ctx?.suspend()
    else void this.ctx?.resume()
  }

  /** Audio track for a recording. */
  record(): MediaStreamTrack | undefined {
    if (!this.ctx || !this.master) return
    if (!this.tap) {
      this.tap = this.ctx.createMediaStreamDestination()
      this.master.connect(this.tap)
    }
    return this.tap.stream.getAudioTracks()[0]
  }

  dispose() {
    this.playing.forEach((s) => s.stop())
    void this.ctx?.close()
  }
}
