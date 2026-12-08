import { clamp, type Sticks } from '../flight'

export class TouchSticks {
  readonly sticks: Sticks = { throttle: 0, roll: 0, pitch: 0, yaw: 0 }
  leftActive = false
  rightActive = false
  layout: 'mode2' | 'mode1' = 'mode2'
  throttleSpring: 'held' | 'center' = 'held'
  private moved = false

  get active(): boolean { return this.leftActive || this.rightActive }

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
    else if (this.throttleSpring === 'center') this.sticks.throttle = 0.5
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
    if (this.throttleSpring === 'center') this.sticks.throttle = 0.5
    this.moved = true
  }

  setLayout(layout: 'mode2' | 'mode1'): void {
    if (this.layout === layout) return
    this.releaseAll()
    this.layout = layout
  }

  cutThrottle(): void {
    this.sticks.throttle = 0
    this.moved = true
  }

  reset(cinematic: boolean): void {
    this.leftActive = this.rightActive = this.moved = false
    this.sticks.roll = this.sticks.pitch = this.sticks.yaw = 0
    this.sticks.throttle = cinematic || this.throttleSpring === 'center' ? 0.5 : 0
  }
}
