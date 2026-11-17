import type { Sticks } from '../flight'
import { type AxisBinding, type ControllerCalibration, MAX_DEADZONE, type RawPad, type SwitchBinding } from './types'

const clamp1 = (v: number) => (v < -1 ? -1 : v > 1 ? 1 : v)

/**
 * Raw axis → −1 … 1, piecewise-linear through min → mid → max, then inverted
 * if asked. Each side of `mid` scales on its own, so a gimbal whose centre
 * sits off the geometric middle still reads 0 when centred and ±1 at the ends.
 * This is the pre-deadzone value the fine-tune screen shows.
 */
export function normalizedAxis(raw: RawPad, b: AxisBinding): number {
  const v = raw.axes[b.axis] ?? b.mid
  const span = v >= b.mid ? b.max - b.mid : b.mid - b.min
  const n = span > 1e-6 ? clamp1((v - b.mid) / span) : 0
  return b.invert ? -n : n
}

/** Deadzone with rescale: |n| ≤ dz reads 0, and full stick still reads 1. */
function applyDeadzone(n: number, dz: number): number {
  const a = Math.abs(n)
  if (a <= dz) return 0
  return (Math.sign(n) * (a - dz)) / (1 - dz)
}

/** Roll / pitch / yaw → −1 … 1 with the deadzone around centre. */
export function centeredAxis(raw: RawPad, b: AxisBinding): number {
  return applyDeadzone(normalizedAxis(raw, b), b.deadzone)
}

/** Throttle → 0 … 1 (mid = 50 %), with the deadzone at the bottom of travel. */
export function throttleAxis(raw: RawPad, b: AxisBinding): number {
  const t = (normalizedAxis(raw, b) + 1) / 2
  if (t <= b.deadzone) return 0
  return (t - b.deadzone) / (1 - b.deadzone)
}

export function readSticks(raw: RawPad, c: ControllerCalibration, out: Sticks): Sticks {
  out.throttle = throttleAxis(raw, c.throttle)
  out.roll = centeredAxis(raw, c.roll)
  out.pitch = centeredAxis(raw, c.pitch)
  out.yaw = centeredAxis(raw, c.yaw)
  return out
}

/**
 * "Auto" channels: push min / max outward when the stick travels past them,
 * never inward. Handles gimbals whose endpoints drift or were not reached
 * during calibration. Mutates `b`; returns true when it changed.
 */
export function autoWiden(raw: RawPad, b: AxisBinding): boolean {
  if (!b.auto) return false
  const v = raw.axes[b.axis]
  if (v === undefined) return false
  if (v < b.min) {
    b.min = v
    return true
  }
  if (v > b.max) {
    b.max = v
    return true
  }
  return false
}

/** Problems that make a binding unusable; empty when it is fine. */
export function bindingIssues(b: AxisBinding): string[] {
  const issues: string[] = []
  if (!(b.min < b.mid)) issues.push('Min must be below Mid')
  if (!(b.mid < b.max)) issues.push('Mid must be below Max')
  if (b.deadzone < 0 || b.deadzone > MAX_DEADZONE) issues.push(`Dead zone must be 0 – ${MAX_DEADZONE}`)
  return issues
}

/**
 * Reads a switch binding over time. Button bindings flagged `toggle` flip on
 * each press edge, so it needs memory — one reader per switch.
 */
export class SwitchReader {
  private toggled = false
  private wasPressed = false

  constructor(public binding: SwitchBinding | null) {}

  read(raw: RawPad): boolean {
    const b = this.binding
    if (!b) return false
    if (b.kind === 'axis') {
      const v = raw.axes[b.axis] ?? 0
      return b.invert ? v < b.threshold : v > b.threshold
    }
    const pressed = (raw.buttons[b.button] ?? 0) > 0.5
    if (!b.toggle) return pressed
    if (pressed && !this.wasPressed) this.toggled = !this.toggled
    this.wasPressed = pressed
    return this.toggled
  }

  reset(): void {
    this.toggled = false
    this.wasPressed = false
  }
}

const standardAxis = (axis: number, invert: boolean, deadzone = 0.05): AxisBinding => ({
  axis,
  min: -1,
  mid: 0,
  max: 1,
  invert,
  deadzone,
  auto: false,
})

/**
 * Mode 2 on a W3C "standard" gamepad (Xbox / PlayStation layout): left stick
 * throttle + yaw, right stick pitch + roll, Start toggles arm, Select toggles
 * angle mode. The throttle stick springs back to the middle, so centred = 50 %.
 */
export function standardGamepadCalibration(id: string): ControllerCalibration {
  return {
    id,
    throttle: standardAxis(1, true, 0),
    yaw: standardAxis(0, false),
    pitch: standardAxis(3, true),
    roll: standardAxis(2, false),
    arm: { kind: 'button', button: 9, toggle: true },
    angleMode: { kind: 'button', button: 8, toggle: true },
  }
}

/** Calibrations saved before per-channel fine-tuning (store version 1). */
type LegacyAxis = { axis: number; min: number; center: number; max: number; invert: boolean }
export type LegacyCalibration = Omit<ControllerCalibration, 'throttle' | 'roll' | 'pitch' | 'yaw'> & {
  throttle: LegacyAxis
  roll: LegacyAxis
  pitch: LegacyAxis
  yaw: LegacyAxis
  deadband: number
}

/**
 * v1 → v2: the global deadband becomes each stick's deadzone, and throttle's
 * old "centre" (its low end) becomes a true mid point of travel.
 */
export function migrateCalibration(old: LegacyCalibration): ControllerCalibration {
  const stick = (a: LegacyAxis): AxisBinding => ({
    axis: a.axis,
    min: a.min,
    mid: a.center,
    max: a.max,
    invert: a.invert,
    deadzone: old.deadband,
    auto: false,
  })
  const { deadband: _deadband, ...rest } = old
  return {
    ...rest,
    throttle: { ...stick(old.throttle), mid: (old.throttle.min + old.throttle.max) / 2, deadzone: 0 },
    roll: stick(old.roll),
    pitch: stick(old.pitch),
    yaw: stick(old.yaw),
  }
}
