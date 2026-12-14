import { cross, dot, vec3 } from './math'
import { commandForThrustFraction, thrustFractionForCommand } from './motors'
import type { DroneProfile } from './types'

/**
 * Per-motor mixing coefficients, derived from the airframe geometry instead of
 * a hard-coded Betaflight motor table. For a thrust T at hub (x, 0, z) the body
 * torque is r × (0, T, 0) = (−z·T, 0, x·T), and the rotor reaction torque about
 * +y is −spin·k·T. Normalising by the largest arm makes the mix unitless, so a
 * command of +1 on an axis asks for the most torque that axis can make.
 *
 * Axes here are BODY axes (x, y, z), not pilot axes; `sim.ts` does the mapping.
 */
export type MixTable = {
  x: [number, number, number, number]
  y: [number, number, number, number]
  z: [number, number, number, number]
}

export function buildMixTable(profile: DroneProfile): MixTable {
  const arm = Math.max(...profile.motors.map((m) => Math.max(Math.abs(m.x), Math.abs(m.z))))
  const table: MixTable = { x: [0, 0, 0, 0], y: [0, 0, 0, 0], z: [0, 0, 0, 0] }
  profile.motors.forEach((m, i) => {
    table.x[i] = -m.z / arm
    table.y[i] = -m.spin
    table.z[i] = m.x / arm
  })
  // The moment rows are not orthogonal on a deadcat. For each demand
  // cancel the other two moments while preserving its on-axis gain.
  // Eliminate motor 4 by imposing zero total differential thrust.
  const difference = (row: MixTable['x']) => vec3(row[0] - row[3], row[1] - row[3], row[2] - row[3])
  const isolate = (row: MixTable['x'], b: MixTable['x'], c: MixTable['x']): MixTable['x'] => {
    const v = cross(vec3(), difference(b), difference(c))
    const gain = dot(difference(row), v)
    if (Math.abs(gain) < 1e-10) return row
    const scale = row.reduce((sum, a) => sum + a * a, 0) / gain
    return [v.x * scale, v.y * scale, v.z * scale, -(v.x + v.y + v.z) * scale]
  }
  const { x, y, z } = table
  return { x: isolate(x, y, z), y: isolate(y, z, x), z: isolate(z, x, y) }
}

/**
 * Mix throttle and body-axis torque demands into four motor commands in
 * [0, 1], with airmode: when the demand does not fit, the torque part is
 * scaled down to fit first, then throttle is slid so every motor stays in
 * range. Attitude authority therefore survives zero throttle (flips, dives)
 * and full throttle (punch-outs) — the Betaflight airmode behaviour.
 */
export function mix(
  table: MixTable,
  throttle: number,
  tx: number,
  ty: number,
  tz: number,
  out: [number, number, number, number],
): [number, number, number, number] {
  mixInto(table, throttle, tx, ty, tz, out)
  return out
}

/** Returns whether differential demand itself exceeded available range. */
function mixInto(
  table: MixTable, throttle: number, tx: number, ty: number, tz: number, out: MixTable['x'],
): boolean {
  let lo = Infinity
  let hi = -Infinity
  for (let i = 0; i < 4; i++) {
    const d = table.x[i]! * tx + table.y[i]! * ty + table.z[i]! * tz
    out[i] = d
    if (d < lo) lo = d
    if (d > hi) hi = d
  }
  const range = hi - lo
  if (range > 1) {
    for (let i = 0; i < 4; i++) out[i]! /= range
    lo /= range
    hi /= range
  }
  // Slide throttle so min(out) ≥ 0 and max(out) ≤ 1.
  const t = Math.min(Math.max(throttle, -lo), 1 - hi)
  for (let i = 0; i < 4; i++) out[i] = out[i]! + t
  return range > 1
}

/**
 * Allocate differential thrust in the usable interval [Q(idle), 1].
 * Adding PID outputs directly to ESC commands would introduce cross-axis
 * torques when the quadratic term squares a sum of multiple demands.
 */
export function mixMotorCommands(
  profile: DroneProfile, table: MixTable, hoverSlope: number,
  throttle: number, tx: number, ty: number, tz: number, out: MixTable['x'],
): boolean {
  const { motorIdle: idle, thrustExpo } = profile
  const floor = thrustFractionForCommand(idle, thrustExpo)
  const available = 1 - floor
  const collective = thrustFractionForCommand(idle + (1 - idle) * throttle, thrustExpo)
  const k = hoverSlope / available
  const saturated = mixInto(table, (collective - floor) / available, k * tx, k * ty, k * tz, out)
  for (let i = 0; i < 4; i++) {
    const w = commandForThrustFraction(floor + available * out[i]!, thrustExpo)
    out[i] = Math.min(1, Math.max(0, (w - idle) / (1 - idle)))
  }
  return saturated
}
