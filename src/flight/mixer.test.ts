import { describe, expect, test } from 'bun:test'
import { buildMixTable, mix, mixMotorCommands } from './mixer'
import { stepMotors, thrustFractionForCommand } from './motors'
import { hoverThrustSlope } from './pid'
import { PROFILES, WHOOP_65 } from './profiles'

const table = buildMixTable(WHOOP_65)
const torqueOf = (out: number[]) => {
  // Body torque from normalised thrusts, using the same geometry as the sim.
  let x = 0
  let y = 0
  let z = 0
  WHOOP_65.motors.forEach((m, i) => {
    x += -m.z * out[i]!
    y += -m.spin * out[i]!
    z += m.x * out[i]!
  })
  return { x, y, z }
}

describe('mixer', () => {
  test('airmode preserves mixed torque ratios after the ESC curve at idle and full collective', () => {
    for (const thrustExpo of [0, 0.52, 1]) {
      const p = { ...WHOOP_65, thrustExpo }
      const slope = hoverThrustSlope(p)
      for (const throttle of [0, 0.05, 0.5, 1]) {
        for (const demand of [0.08, 1]) {
          const out: [number, number, number, number] = [0, 0, 0, 0]
          const saturated = mixMotorCommands(p, table, slope, throttle, demand, 0, demand / 2, out)
          expect(saturated).toBe(demand === 1)
          expect(Math.min(...out)).toBeGreaterThanOrEqual(0)
          expect(Math.max(...out)).toBeLessThanOrEqual(1)
          const speeds: typeof out = [0, 0, 0, 0]
          stepMotors(p, out, true, speeds, 1)
          const q = speeds.map(s => s * s)
          const torque = torqueOf(q)
          expect(torque.x).toBeGreaterThan(0)
          expect(torque.y).toBeCloseTo(0, 10)
          expect(torque.z).toBeCloseTo(torque.x / 2, 10)
          if (throttle === 0) expect(Math.min(...q)).toBeCloseTo(thrustFractionForCommand(p.motorIdle, thrustExpo), 10)
          if (throttle === 1) expect(Math.max(...q)).toBeCloseTo(1, 10)
        }
      }
    }
  })

  test('the geometry of every frame isolates all three torque axes, including deadcat yaw', () => {
    for (const p of PROFILES) {
      const table = buildMixTable(p)
      for (const axis of ['x', 'y', 'z'] as const) {
        const row = table[axis]
        const moment = (arm: (m: typeof p.motors[number]) => number) =>
          p.motors.reduce((sum, m, i) => sum + arm(m) * row[i]!, 0)
        expect(moment(() => 1)).toBeCloseTo(0, 10)
        const torque = { x: moment(m => -m.z), y: moment(m => -m.spin), z: moment(m => m.x) }
        expect(torque[axis]).toBeGreaterThan(0)
        torque[axis] = 0
        expect(Math.hypot(torque.x, torque.y, torque.z)).toBeLessThan(1e-10)
      }
    }
  })

  test('each axis command produces torque on that axis only', () => {
    const out: [number, number, number, number] = [0, 0, 0, 0]
    const tx = torqueOf(mix(table, 0.5, 0.2, 0, 0, out))
    expect(tx.x).toBeGreaterThan(0)
    expect(tx.y).toBeCloseTo(0)
    expect(tx.z).toBeCloseTo(0)
    const ty = torqueOf(mix(table, 0.5, 0, 0.2, 0, out))
    expect(ty.y).toBeGreaterThan(0)
    expect(ty.x).toBeCloseTo(0)
    const tz = torqueOf(mix(table, 0.5, 0, 0, 0.2, out))
    expect(tz.z).toBeGreaterThan(0)
    expect(tz.x).toBeCloseTo(0)
  })

  test('airmode keeps authority at zero throttle', () => {
    const out = mix(table, 0, 0, 0, 0.4, [0, 0, 0, 0])
    expect(Math.min(...out)).toBeCloseTo(0)
    expect(Math.max(...out) - Math.min(...out)).toBeCloseTo(0.8)
  })

  test('saturated demand is scaled into [0, 1] keeping its direction', () => {
    const out = mix(table, 0.9, 1, 0, 1, [0, 0, 0, 0])
    for (const v of out) {
      expect(v).toBeGreaterThanOrEqual(-1e-12)
      expect(v).toBeLessThanOrEqual(1 + 1e-12)
    }
    const t = torqueOf(out)
    expect(t.x).toBeGreaterThan(0)
    expect(t.z).toBeGreaterThan(0)
  })
})
