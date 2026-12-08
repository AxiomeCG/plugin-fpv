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
  /** Stick travel per second while a key is held. */
  slew = 4
  /** Throttle change per second while W / S is held. */
  springThrottle = false
  get gimbalRate(): number { return Number(this.down.has('KeyQ')) - Number(this.down.has('KeyZ')) }
  get throttleDown(): boolean { return this.down.has('KeyS') }
  throttleRate = 0.6

  keyDown(code: string): void {
    this.down.add(code)
  }

  keyUp(code: string): void {
    this.down.delete(code)
  }

  /** Any flight key held right now. */
  get active(): boolean {
    for (const code of this.down) if (FLIGHT_KEYS.has(code)) return true
    return false
  }

  releaseAll(): void {
    this.down.clear()
  }

  update(dt: number): Sticks {
    const has = (code: string) => (this.down.has(code) ? 1 : 0)
    const s = this.sticks
    const toward = (value: number, target: number) => {
      const step = this.slew * dt
      return Math.abs(target - value) <= step ? target : value + Math.sign(target - value) * step
    }
    const climb = has('KeyW') - has('KeyS')
    s.throttle = this.springThrottle
      ? toward(s.throttle, (1 + climb) / 2)
      : Math.min(1, Math.max(0, s.throttle + climb * this.throttleRate * dt))
    s.roll = toward(s.roll, has('ArrowRight') - has('ArrowLeft'))
    s.pitch = toward(s.pitch, has('ArrowUp') - has('ArrowDown'))
    s.yaw = toward(s.yaw, has('KeyD') - has('KeyA'))
    return s
  }
}
