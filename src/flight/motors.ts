import { CELL_FULL, cellRestingVoltage } from './battery'
import { clamp } from './math'
import type { DroneProfile } from './types'

/**
 * ESC command-to-thrust fraction Q_e(w) = (1 − e)·w + e·w², e ∈ [0, 1].
 * With e = 1 thrust is quadratic in command; lower e linearises low-throttle
 * response like real BLHeli/Betaflight active-braking ESC + prop curves.
 */
export function thrustFractionForCommand(w: number, thrustExpo = 1): number {
  const e = clamp(thrustExpo, 0, 1)
  return (1 - e) * w + e * w * w
}

/**
 * Exact inverse of `thrustFractionForCommand`: returns idle-adjusted command w
 * whose thrust fraction equals `y`.
 */
export function commandForThrustFraction(y: number, thrustExpo = 1): number {
  if (y <= 0) return 0
  const e = clamp(thrustExpo, 0, 1)
  if (e <= 0) return y
  const b = 1 - e
  return (2 * y) / (b + Math.sqrt(b * b + 4 * e * y))
}

/**
 * First-order motor + ESC response. Rotor speed chases the command with a
 * time constant that is shorter spooling up than spooling down (a spinning
 * prop is only braked by drag). Uses the exact discrete step
 * s += (target − s)(1 − e^(−dt/τ)) so behaviour does not depend on the substep.
 *
 * Thrust ∝ s², so a motor at normalised RPM `s` (0 … 1) makes maxThrust · s².
 * `speedScale` is the pack voltage over full voltage: motor rpm ∝ volts × KV,
 * so a sagging battery lowers every target speed.
 */
export function stepMotors(
  profile: DroneProfile,
  commands: readonly number[],
  armed: boolean,
  speeds: [number, number, number, number],
  dt: number,
  speedScale = 1,
): void {
  const idle = profile.motorIdle
  const e = profile.thrustExpo ?? 1
  const kUp = 1 - Math.exp(-dt / profile.motorTauUp)
  const kDown = 1 - Math.exp(-dt / profile.motorTauDown)
  for (let i = 0; i < 4; i++) {
    const w = idle + (1 - idle) * commands[i]!
    const q = thrustFractionForCommand(w, e)
    const target = armed ? speedScale * Math.sqrt(Math.max(0, q)) : 0
    const s = speeds[i]!
    speeds[i] = s + (target - s) * (target > s ? kUp : kDown)
  }
}

export const motorThrust = (profile: DroneProfile, speed: number): number =>
  profile.maxThrustPerMotor * speed * speed

/** Throttle command that hovers in free air (ignores drag and ground effect). */
export function hoverThrottle(profile: DroneProfile, gravity = 9.81): number {
  const y = (profile.mass * gravity) / (4 * profile.maxThrustPerMotor)
  const w = commandForThrustFraction(y, profile.thrustExpo ?? 1)
  return (w - profile.motorIdle) / (1 - profile.motorIdle)
}

/**
 * Free-air hover mixer throttle accounting for battery terminal voltage at
 * hover current (`I_h = maxCurrent * s_h^3`) for a given pack state of charge.
 * Returns maximum command for a depleted pack. With sag off, returns
 * ideal `hoverThrottle(profile, gravity)`.
 */
export function hoverThrottleForBattery(
  profile: DroneProfile,
  soc = 0.65,
  batterySag = true,
  gravity = 9.81,
): number {
  if (!batterySag) return hoverThrottle(profile, gravity)
  if (soc <= 0) return 1
  const idealY = (profile.mass * gravity) / (4 * profile.maxThrustPerMotor)
  const sh = Math.sqrt(Math.max(0, idealY))
  const b = profile.battery
  const ih = b.maxCurrent * sh * sh * sh
  const vh = b.cells * cellRestingVoltage(soc) - ih * b.resistance
  const speedScale = vh / (b.cells * CELL_FULL)
  if (!(speedScale > 1e-3)) return 1
  const y = idealY / (speedScale * speedScale)
  const w = commandForThrustFraction(y, profile.thrustExpo ?? 1)
  return (w - profile.motorIdle) / (1 - profile.motorIdle)
}
