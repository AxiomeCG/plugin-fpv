import type { FlightSim } from '../flight'

/**
 * Motor sound, synthesised with Web Audio (no samples). Kept soft on purpose:
 * two slightly detuned triangle oscillators for the motors (a gentle chorus,
 * no harsh sawtooth buzz, no musical interval), a low, unresonant filter,
 * and filtered noise for the prop wash — which carries most of the sense of
 * power. Pitch follows mean rotor speed; small fast motors sit higher
 * (whoop), big ones lower (5"), scaling with the inverse square root of mass.
 *
 * Browsers only allow audio after a user gesture, so `start()` is idempotent
 * and meant to be called from the first key press or click.
 */
export class MotorSound {
  private ctx: AudioContext | null = null
  private master: GainNode | null = null
  private oscA: OscillatorNode | null = null
  private oscB: OscillatorNode | null = null
  private whine: BiquadFilterNode | null = null
  private whineGain: GainNode | null = null
  private wash: BiquadFilterNode | null = null
  private washGain: GainNode | null = null
  private glassBuffer: AudioBuffer | null = null

  get started(): boolean {
    return this.ctx !== null
  }

  private createGlassBuffer(ctx: AudioContext): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * 0.45)
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate)
    const data = buffer.getChannelData(0)
    for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / length) ** 3
    return buffer
  }

  start(): void {
    if (this.ctx || typeof AudioContext === 'undefined') {
      void this.ctx?.resume()
      return
    }
    const ctx = new AudioContext()
    const master = ctx.createGain()
    master.gain.value = 0
    master.connect(ctx.destination)

    const whine = ctx.createBiquadFilter()
    whine.type = 'lowpass'
    whine.Q.value = 0.7
    const whineGain = ctx.createGain()
    whineGain.gain.value = 0.5
    whine.connect(whineGain)
    whineGain.connect(master)
    const oscA = ctx.createOscillator()
    const oscB = ctx.createOscillator()
    oscA.type = 'triangle'
    oscB.type = 'triangle'
    oscA.detune.value = -7
    oscB.detune.value = 7 // four motors never quite agree: a slow, soft beat
    oscA.connect(whine)
    oscB.connect(whine)

    // Two seconds of brown-ish noise (integrated white), looped, for the prop wash.
    const noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate)
    const data = noise.getChannelData(0)
    let last = 0
    for (let i = 0; i < data.length; i++) {
      last = (last + 0.04 * (Math.random() * 2 - 1)) / 1.02
      data[i] = last * 3
    }
    const source = ctx.createBufferSource()
    source.buffer = noise
    source.loop = true
    const wash = ctx.createBiquadFilter()
    wash.type = 'lowpass'
    wash.Q.value = 0.5
    const washGain = ctx.createGain()
    washGain.gain.value = 0
    source.connect(wash)
    wash.connect(washGain)
    washGain.connect(master)

    oscA.start()
    oscB.start()
    source.start()
    const glassBuffer = this.createGlassBuffer(ctx)
    Object.assign(this, { ctx, master, oscA, oscB, whine, whineGain, wash, washGain, glassBuffer })
  }

  /** Follow the motors. `volume` 0 … 1; 0 fades out without tearing the graph down. */
  update(sim: FlightSim, volume: number): void {
    const ctx = this.ctx
    if (!ctx || !this.master || !this.oscA || !this.oscB || !this.whine || !this.wash || !this.washGain) return
    const s = sim.state.motorSpeed
    const w = (s[0] + s[1] + s[2] + s[3]) / 4
    const scale = Math.max(0.4, 1 / Math.sqrt(sim.profile.mass / 0.026)) // whoop = 1
    const pitch = (90 + 520 * w) * scale
    const t = ctx.currentTime
    const smooth = 0.05
    this.oscA.frequency.setTargetAtTime(pitch, t, smooth)
    this.oscB.frequency.setTargetAtTime(pitch, t, smooth)
    this.whine.frequency.setTargetAtTime(pitch * 2.2, t, smooth)
    this.wash.frequency.setTargetAtTime(300 + 1500 * w, t, smooth)
    this.washGain.gain.setTargetAtTime(0.9 * w, t, smooth)
    const level = volume > 0 && w > 0.01 ? (0.025 + 0.07 * w) * volume : 0
    this.master.gain.setTargetAtTime(level, t, 0.08)
  }

  /**
   * Breaking glass: a burst of bright noise (the crash) plus a few high
   * pings with fast decays (the tinkle of falling pieces). Independent of the
   * motor level; `intensity` 0 … 1 scales it with the impact energy.
   */
  glass(intensity: number): void {
    const ctx = this.ctx
    if (!ctx) return
    const t = ctx.currentTime
    const safeIntensity = Number.isFinite(intensity) ? intensity : 0.5
    const level = 0.15 + 0.35 * Math.min(1, Math.max(0, safeIntensity))
    const out = ctx.createGain()
    out.gain.value = level
    out.connect(ctx.destination)

    const buffer = this.glassBuffer ?? (this.glassBuffer = this.createGlassBuffer(ctx))
    const crash = ctx.createBufferSource()
    crash.buffer = buffer
    const bright = ctx.createBiquadFilter()
    bright.type = 'highpass'
    bright.frequency.value = 1800
    crash.connect(bright)
    bright.connect(out)
    crash.start(t)

    for (let i = 0; i < 7; i++) {
      const start = t + Math.random() * 0.18
      const ping = ctx.createOscillator()
      ping.type = 'sine'
      ping.frequency.value = 2400 + Math.random() * 4200
      const env = ctx.createGain()
      env.gain.setValueAtTime(0, start)
      env.gain.linearRampToValueAtTime(0.25, start + 0.004)
      env.gain.exponentialRampToValueAtTime(0.0001, start + 0.12 + Math.random() * 0.25)
      ping.connect(env)
      env.connect(out)
      ping.start(start)
      ping.stop(start + 0.5)
    }
  }

  dispose(): void {
    void this.ctx?.close()
    this.ctx = null
    this.glassBuffer = null
  }
}
