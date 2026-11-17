import { describe, expect, test } from 'bun:test'
import { buildMixTable, mix } from './mixer'
import { WHOOP_65 } from './profiles'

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
