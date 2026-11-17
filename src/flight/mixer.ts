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
  return table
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
  return out
}
