import { clamp } from './math'
import { buildMixTable } from './mixer'
import { hoverThrottle } from './motors'
import type { DroneProfile, PidAxisGains, PidGains } from './types'

/** dQ/dcommand at hover. Mixer and controller must use the same linearisation. */
export function hoverThrustSlope(profile: DroneProfile, gravity = 9.81): number {
  const w = profile.motorIdle + (1 - profile.motorIdle) * hoverThrottle(profile, gravity)
  const e = clamp(profile.thrustExpo ?? 1, 0, 1)
  return (1 - e + 2 * e * w) * (1 - profile.motorIdle)
}

/**
 * Plant gain per body axis: angular acceleration (rad/s²) produced by a unit
 * mixer command, linearised around hover. Pure geometry + motor data, so the
 * same code tunes a 25 g whoop and a 650 g five-inch.
 */
export function plantGains(profile: DroneProfile, gravity = 9.81): { x: number; y: number; z: number } {
  const table = buildMixTable(profile)
  const g = profile.maxThrustPerMotor * hoverThrustSlope(profile, gravity)
  let x = 0
  let y = 0
  let z = 0
  profile.motors.forEach((m, i) => {
    x += -m.z * table.x[i]! * g
    y += -m.spin * profile.torqueToThrust * table.y[i]! * g
    z += m.x * table.z[i]! * g
  })
  return { x: x / profile.inertia.x, y: y / profile.inertia.y, z: z / profile.inertia.z }
}

/**
 * Model-based rate-loop tuning. Each axis is an integrator (inertia) behind a
 * first-order lag (motor τ): G(s) = K / (s(τs + 1)). With P on error and D on
 * measurement the closed loop is τs² + (1 + K·Kd)s + K·Kp, so we pick the
 * D share and a damping ratio and solve for Kp — no hand-tuned magic numbers,
 * and every profile starts from a sane, slightly under-damped tune.
 */
export function autoGains(profile: DroneProfile, options: { damping?: number; dShare?: number } = {}): PidGains {
  const zeta = options.damping ?? 0.7
  const dShare = options.dShare ?? 0.3
  const tau = (profile.motorTauUp + profile.motorTauDown) / 2
  const k = plantGains(profile)
  const axis = (K: number): PidAxisGains => {
    const d = dShare / K
    const p = ((1 + dShare) * (1 + dShare)) / (4 * zeta * zeta * tau * K)
    const wn = Math.sqrt((K * p) / tau)
    // Keep the PI zero a decade below the rate-loop frequency. A faster
    // integrator stores the motor lag during a snap and overshoots on release.
    return { p, d, i: p * 0.1 * wn, ff: 0.7 / K }
  }
  // Pilot axes ← body axes: pitch ↔ x, yaw ↔ y, roll ↔ z.
  return { pitch: axis(k.x), yaw: axis(k.y), roll: axis(k.z) }
}

export type PidAxisState = { integral: number; prevGyro: number; prevSetpoint: number }

export const createPidAxis = (): PidAxisState => ({ integral: 0, prevGyro: 0, prevSetpoint: 0 })

export function resetPidAxis(s: PidAxisState, gyro = 0, setpoint = 0): void {
  s.integral = 0
  s.prevGyro = gyro
  s.prevSetpoint = setpoint
}

/** Integral authority cap, in normalised mixer command. */
const I_LIMIT = 0.3

/**
 * One rate-loop update (rad/s in, normalised torque command out). D acts on the
 * measurement, not the error, so stick snaps do not kick the motors; the
 * stick's speed is handled by feed-forward instead — the Betaflight split.
 */
export function updatePidAxis(
  gains: PidAxisGains,
  s: PidAxisState,
  setpoint: number,
  gyro: number,
  dt: number,
  integrate: boolean,
): number {
  const error = setpoint - gyro
  if (integrate) s.integral = clamp(s.integral + gains.i * error * dt, -I_LIMIT, I_LIMIT)
  const dGyro = (gyro - s.prevGyro) / dt
  const dSetpoint = (setpoint - s.prevSetpoint) / dt
  s.prevGyro = gyro
  s.prevSetpoint = setpoint
  return gains.p * error + s.integral - gains.d * dGyro + gains.ff * dSetpoint
}
