import { describe, expect, test } from 'bun:test'
import { EMPTY_WORLD } from '../collision/simple-worlds'
import { Battery, cellRestingVoltage } from './battery'
import { vec3 } from './math'
import { hoverThrottle } from './motors'
import { FREESTYLE_5, WHOOP_65 } from './profiles'
import { FlightSim } from './sim'
import { applyThrottleCurve, LINEAR_THROTTLE } from './throttle'
import type { DroneProfile } from './types'

function climb(profile: DroneProfile, sag: boolean, seconds = 1.5): number {
  const sim = new FlightSim(profile)
  sim.batterySag = sag
  sim.reset(vec3(0, 50, 0))
  sim.setSticks({ throttle: 0, roll: 0, pitch: 0, yaw: 0 })
  sim.setArmed(true)
  sim.setSticks({ throttle: 1, roll: 0, pitch: 0, yaw: 0 })
  for (let i = 0; i < seconds * 120; i++) sim.step(1 / 120, EMPTY_WORLD)
  return sim.state.position.y - 50
}

describe('battery', () => {
  test('resting cell voltage: 4.2 V full, plateau ~3.8 V, 3.3 V empty', () => {
    expect(cellRestingVoltage(1)).toBeCloseTo(4.2)
    expect(cellRestingVoltage(0.5)).toBeCloseTo(3.82)
    expect(cellRestingVoltage(0)).toBeCloseTo(3.3)
  })

  test('full throttle sags a 1S whoop to roughly 3.6–3.8 V', () => {
    const b = new Battery(WHOOP_65.battery)
    for (let i = 0; i < 200; i++) b.step([0.88, 0.88, 0.88, 0.88], 0.001)
    expect(b.cellVoltage).toBeGreaterThan(3.5)
    expect(b.cellVoltage).toBeLessThan(3.85)
    expect(b.used).toBeGreaterThan(0)
  })

  test('sag takes the edge off a punch-out', () => {
    for (const profile of [WHOOP_65, FREESTYLE_5]) {
      const ideal = climb(profile, false)
      const real = climb(profile, true)
      expect(real).toBeLessThan(ideal * 0.9)
      expect(real).toBeGreaterThan(ideal * 0.5)
    }
  })

  test('a draining pack needs more throttle to hover', () => {
    const sim = new FlightSim(WHOOP_65)
    sim.batterySag = true
    sim.reset(vec3(0, 50, 0))
    sim.setArmed(true)
    const holdAt = (soc: number) => {
      sim.battery.soc = soc
      sim.state.velocity.y = 0
      sim.setSticks({ throttle: hoverThrottle(WHOOP_65), roll: 0, pitch: 0, yaw: 0 })
      for (let i = 0; i < 120; i++) sim.step(1 / 120, EMPTY_WORLD)
      return sim.state.velocity.y
    }
    expect(holdAt(0.1)).toBeLessThan(holdAt(1) - 0.2) // same stick, sinks on a tired pack
  })

  test('reset fits a fresh pack', () => {
    const sim = new FlightSim(WHOOP_65)
    sim.batterySag = true
    sim.battery.soc = 0.2
    sim.battery.used = 240
    sim.reset(vec3(0, 1, 0))
    expect(sim.battery.soc).toBe(1)
    expect(sim.battery.used).toBe(0)
  })
})

describe('throttle curve', () => {
  const sticks = Array.from({ length: 21 }, (_, i) => i / 20)

  test('defaults are the identity', () => {
    for (const s of sticks) expect(applyThrottleCurve(s, LINEAR_THROTTLE)).toBeCloseTo(s)
  })

  test('expo flattens around mid but keeps the ends and the mid point', () => {
    const c = { mid: 0.55, expo: 0.5, limit: 1 }
    expect(applyThrottleCurve(0, c)).toBeCloseTo(0)
    expect(applyThrottleCurve(1, c)).toBeCloseTo(1)
    expect(applyThrottleCurve(0.55, c)).toBeCloseTo(0.55)
    // 10 % of stick above hover moves the output less than 10 %.
    expect(applyThrottleCurve(0.65, c) - 0.55).toBeLessThan(0.1)
    let previous = -1
    for (const s of sticks) {
      const v = applyThrottleCurve(s, c)
      expect(v).toBeGreaterThanOrEqual(previous)
      previous = v
    }
  })

  test('limit scales the whole range', () => {
    expect(applyThrottleCurve(1, { ...LINEAR_THROTTLE, limit: 0.8 })).toBeCloseTo(0.8)
    expect(applyThrottleCurve(0.5, { ...LINEAR_THROTTLE, limit: 0.8 })).toBeCloseTo(0.4)
  })
})
