import type { Vec3 } from '../flight'

/** A race gate: an upright rectangle the drone must cross along `normal`. */
export type Gate = {
  /** Centre of the opening, world. */
  center: Vec3
  /** Unit direction of travel through the gate (horizontal). */
  normal: Vec3
  /** Opening size, m. */
  width: number
  height: number
}

export type RaceEvent = 'start' | 'gate' | 'lap' | null

/**
 * Lap timing over an ordered course. Gate 0 is start/finish: crossing it
 * starts the clock, crossing it again after every other gate closes a lap. A
 * gate only counts when the drone crosses its plane in the direction of
 * travel AND inside the opening — clipping the frame or going round it does
 * not. Missed gates simply stay "next" until flown.
 */
export class RaceTracker {
  next = 0
  lap = 0
  lapStart: number | null = null
  lastLap: number | null = null
  best: number | null = null

  constructor(readonly gates: readonly Gate[]) {}

  /** Time on the current lap, s (0 before the start gate). */
  current(time: number): number {
    return this.lapStart === null ? 0 : time - this.lapStart
  }

  reset(): void {
    this.next = 0
    this.lap = 0
    this.lapStart = null
    this.lastLap = null
  }

  /** Feed one movement segment (previous → current position) at `time`. */
  update(prev: Vec3, curr: Vec3, time: number): RaceEvent {
    const gate = this.gates[this.next]
    if (!gate || !crosses(gate, prev, curr)) return null
    let event: RaceEvent = 'gate'
    if (this.next === 0) {
      if (this.lapStart === null) event = 'start'
      else {
        this.lastLap = time - this.lapStart
        this.best = this.best === null ? this.lastLap : Math.min(this.best, this.lastLap)
        this.lap++
        event = 'lap'
      }
      this.lapStart = time
    }
    this.next = (this.next + 1) % this.gates.length
    return event
  }
}

/** Did the segment prev → curr pass through the gate's opening, forwards? */
export function crosses(gate: Gate, prev: Vec3, curr: Vec3): boolean {
  const n = gate.normal
  const c = gate.center
  const d0 = (prev.x - c.x) * n.x + (prev.y - c.y) * n.y + (prev.z - c.z) * n.z
  const d1 = (curr.x - c.x) * n.x + (curr.y - c.y) * n.y + (curr.z - c.z) * n.z
  if (!(d0 < 0 && d1 >= 0)) return false
  const t = d0 / (d0 - d1)
  const px = prev.x + (curr.x - prev.x) * t - c.x
  const py = prev.y + (curr.y - prev.y) * t - c.y
  const pz = prev.z + (curr.z - prev.z) * t - c.z
  // Right = up × normal for an upright gate.
  const rx = n.z
  const rz = -n.x
  const across = px * rx + pz * rz
  return Math.abs(across) <= gate.width / 2 && Math.abs(py) <= gate.height / 2
}

/** Format seconds as m:ss.t for a HUD. */
export function lapClock(seconds: number): string {
  const m = Math.floor(seconds / 60)
  const s = seconds - m * 60
  return `${m}:${s.toFixed(1).padStart(4, '0')}`
}
