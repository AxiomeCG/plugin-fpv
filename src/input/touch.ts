import { clamp, type Sticks } from '../flight'

export class TouchSticks {
  readonly sticks: Sticks = { throttle: 0, roll: 0, pitch: 0, yaw: 0 }
  leftActive = false
  rightActive = false
  layout: 'mode2' | 'mode1' = 'mode2'
  throttleSpring: 'held' | 'center' = 'held'
  private center = 0.5
  private moved = false

  get active(): boolean { return this.leftActive || this.rightActive }

  /** Follow changes to the detent only while the sprung throttle is released. */
  get centerThrottle(): number { return this.center }
  set centerThrottle(value: number) {
    this.center = value
    const active = this.layout === 'mode2' ? this.leftActive : this.rightActive
    if (this.throttleSpring === 'center' && !active) this.sticks.throttle = value
  }

  consumeMoved(): boolean {
    const moved = this.moved
    this.moved = false
    return moved
  }

  private vertical(y: number, active: boolean, throttle: boolean): void {
    this.moved = true
    y = clamp(y, -1, 1)
    if (!throttle) this.sticks.pitch = active ? y : 0
    else if (active) this.sticks.throttle = (y + 1) / 2
    else if (this.throttleSpring === 'center') this.sticks.throttle = this.centerThrottle
  }

  setLeft(x: number, y: number, active: boolean): void {
    this.leftActive = active
    this.sticks.yaw = active ? clamp(x, -1, 1) : 0
    this.vertical(y, active, this.layout === 'mode2')
  }

  setRight(x: number, y: number, active: boolean): void {
    this.rightActive = active
    this.sticks.roll = active ? clamp(x, -1, 1) : 0
    this.vertical(y, active, this.layout === 'mode1')
  }

  releaseAll(): void {
    this.leftActive = false
    this.rightActive = false
    this.sticks.roll = 0
    this.sticks.pitch = 0
    this.sticks.yaw = 0
    if (this.throttleSpring === 'center') this.sticks.throttle = this.centerThrottle
    this.moved = true
  }

  setLayout(layout: 'mode2' | 'mode1'): void {
    if (this.layout === layout) return
    if (this.active) this.releaseAll()
    this.layout = layout
  }

  cutThrottle(): void {
    this.sticks.throttle = 0
    this.moved = true
  }

  reset(cinematic: boolean): void {
    this.leftActive = this.rightActive = this.moved = false
    this.sticks.roll = this.sticks.pitch = this.sticks.yaw = 0
    this.sticks.throttle = cinematic ? 0.5 : this.throttleSpring === 'center' ? this.centerThrottle : 0
  }
}

/**
 * Piecewise-linear soft-pickup mapping for held FPV throttle: preserves exact `v0`
 * when the pointer lands on `startY` (even right at/near a rail edge), while keeping
 * full [-1, +1] travel reachable in a single swipe toward top/bottom rails.
 */
export function mapSoftThrottlePickup(
  effY: number,
  startY: number,
  v0: number,
  cy: number,
  maxR: number,
): number {
  if (Math.abs(effY - startY) <= 1e-3) return v0
  const upEdge = Math.min(cy - maxR, startY - 4)
  const downEdge = Math.max(cy + maxR, startY + 4)
  if (effY < startY) {
    const t = clamp((startY - effY) / (startY - upEdge), 0, 1)
    return v0 + (1 - v0) * t
  }
  const t = clamp((effY - startY) / (downEdge - startY), 0, 1)
  return v0 - (v0 + 1) * t
}
