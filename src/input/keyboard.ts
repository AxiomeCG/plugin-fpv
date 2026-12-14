import type { Sticks } from '../flight'

/** Keys that fly (as opposed to arm / reset / mode commands). */
const FLIGHT_KEYS = new Set(['KeyW', 'KeyS', 'KeyA', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'])

/**
 * Keyboard fallback for demos without a controller. Keys are binary, so the
 * stick channels slew toward their target instead of snapping (a snap is a
 * full-rate step every time a key is pressed). Throttle is incremental —
 * W/S move it and it stays put — because a sprung keyboard throttle cannot hover.
 *
 *   W / S       throttle up / down        A / D   yaw left / right
 *   ↑ / ↓       pitch forward / back      ← / →   roll left / right
 */
export class KeyboardSticks {
  private readonly down = new Set<string>()
  readonly sticks: Sticks = { throttle: 0, roll: 0, pitch: 0, yaw: 0 }
  /** Base stick travel per second while a key is held (0.8× out, 1.5× return to centre). */
  slew = 4
  springThrottle = false
  get gimbalRate(): number { return Number(this.down.has('KeyQ')) - Number(this.down.has('KeyZ')) }
  get throttleDown(): boolean { return this.down.has('KeyS') }
  /** Throttle change per second base rate while W / S is held (ramps 0.7× → 2.3× over 250 ms). */
  throttleRate = 0.6
  private throttleHold = 0
  private lastClimb = 0
  private lowerRequested = false

  keyDown(code: string): void {
    if (code === 'KeyS' && !this.throttleDown) this.lowerRequested = true
    this.down.add(code)
  }

  /** One arming gesture per press, even if S stays held through a disarm. */
  consumeThrottleDown(): boolean {
    const requested = this.lowerRequested
    this.lowerRequested = false
    return requested
  }

  keyUp(code: string): void {
    this.down.delete(code)
    if (code === 'KeyS') this.lowerRequested = false
    if (code === 'KeyW' || code === 'KeyS') {
      this.throttleHold = 0
      this.lastClimb = 0
    }
  }

  /** Any flight key held right now. */
  get active(): boolean {
    for (const code of this.down) if (FLIGHT_KEYS.has(code)) return true
    return false
  }

  releaseAll(): void {
    this.down.clear()
    this.lowerRequested = false
    this.throttleHold = 0
    this.lastClimb = 0
  }

  update(dt: number): Sticks {
    const has = (code: string) => (this.down.has(code) ? 1 : 0)
    const s = this.sticks
    const toward = (value: number, target: number, neutral = 0) => {
      const returning = target === neutral
      const step = (returning ? this.slew * 1.5 : this.slew * 0.8) * dt
      return Math.abs(target - value) <= step ? target : value + Math.sign(target - value) * step
    }
    const climb = has('KeyW') - has('KeyS')
    if (this.springThrottle) {
      this.throttleHold = 0
      this.lastClimb = 0
      s.throttle = toward(s.throttle, (1 + climb) / 2, 0.5)
    } else {
      if (climb === 0 || climb !== this.lastClimb) this.throttleHold = 0
      this.lastClimb = climb
      // Integrate the linear part with its mean rate, including a frame
      // that crosses from the ramp into the constant-rate portion.
      const ramp = Math.min(dt, 0.25 - this.throttleHold)
      const mean = 0.7 + 1.6 * (this.throttleHold + ramp / 2) / 0.25
      this.throttleHold += ramp
      const travel = this.throttleRate * (mean * ramp + 2.3 * (dt - ramp))
      s.throttle = Math.min(1, Math.max(0, s.throttle + climb * travel))
    }
    s.roll = toward(s.roll, has('ArrowRight') - has('ArrowLeft'))
    s.pitch = toward(s.pitch, has('ArrowUp') - has('ArrowDown'))
    s.yaw = toward(s.yaw, has('KeyD') - has('KeyA'))
    return s
  }
}
