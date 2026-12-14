import { describe, expect, test } from 'bun:test'
import { EMPTY_WORLD } from '../collision/simple-worlds'
import { Battery, cellRestingVoltage } from './battery'
import { vec3 } from './math'
import { hoverThrottle, hoverThrottleForBattery } from './motors'
import { FPV_PROFILES, FREESTYLE_5, PROFILES, WHOOP_65 } from './profiles'
import { FlightSim } from './sim'
import { applyThrottleCurve, LINEAR_THROTTLE, stickForThrottle } from './throttle'
import type { DroneProfile, ThrottleCurve } from './types'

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
  test('the last partial step cannot supply more charge than remains, and motors coast to rest', () => {
    const sim = new FlightSim(WHOOP_65)
    sim.batterySag = true
    sim.battery.soc = 1e-6
    sim.battery.used = (1 - sim.battery.soc) * sim.battery.spec.capacity
    sim.state.motorSpeed.fill(0.8)
    sim.setArmed(true)
    sim.setSticks({ throttle: 1, roll: 0, pitch: 0, yaw: 0 })
    sim.step(sim.dt, EMPTY_WORLD)
    expect(sim.battery.soc).toBe(0)
    expect(sim.state.motorSpeed[0]).toBeGreaterThan(0.7)
    for (let i = 0; i < 10; i++) sim.step(0.1, EMPTY_WORLD)
    expect(sim.battery.used).toBeCloseTo(sim.battery.spec.capacity, 10)
    expect(sim.battery.current).toBe(0)
    expect(sim.battery.speedScale).toBe(0)
    expect(hoverThrottleForBattery(WHOOP_65, sim.battery.soc, true)).toBe(1)
    expect(sim.state.motorSpeed[0]).toBeLessThan(1e-8)
    expect(sim.state.velocity.y).toBeLessThan(0)
    sim.battery.refill()
    sim.step(0.1, EMPTY_WORLD)
    expect(sim.state.motorSpeed[0]).toBeGreaterThan(0.8)
  })

  test('turning sag off reports ideal voltage while preserving the charge for later', () => {
    const sim = new FlightSim(WHOOP_65)
    sim.batterySag = true
    sim.battery.soc = 0.5
    sim.step(0.01, EMPTY_WORLD)
    expect(sim.telemetry.latest()!.voltage).toBeCloseTo(3.82)
    sim.batterySag = false
    sim.step(0.01, EMPTY_WORLD)
    expect(sim.telemetry.latest()!.voltage).toBeCloseTo(4.2)
    expect(sim.battery.soc).toBe(0.5)
  })

  test('all frames settle at the predicted hover stick after a punch at fixed charge', () => {
    for (const p of PROFILES) {
      for (const soc of [1, 0.5, 0.15]) {
        // Isolate sag from depletion. Hold the frame on a static thrust
        // stand until the rotors settle, then release it into free air.
        const sim = new FlightSim({ ...p, battery: { ...p.battery, capacity: Infinity } })
        sim.mode = 'acro'
        sim.batterySag = true
        sim.battery.soc = soc
        sim.throttleCurve = p.defaultThrottle ?? LINEAR_THROTTLE
        sim.setSticks({ throttle: 0, roll: 0, pitch: 0, yaw: 0 })
        sim.setArmed(true)
        const settle = (throttle: number) => {
          sim.setSticks({ throttle, roll: 0, pitch: 0, yaw: 0 })
          for (let i = 0; i < 1500; i++) {
            sim.step(sim.dt, EMPTY_WORLD)
            sim.state.velocity.y = 0
          }
        }
        settle(1)
        const punch = sim.battery.cellVoltage
        const output = hoverThrottleForBattery(p, soc)
        settle(stickForThrottle(output, sim.throttleCurve))
        expect(sim.battery.cellVoltage).toBeGreaterThan(punch)
        expect(sim.battery.cellVoltage).toBeLessThan(cellRestingVoltage(soc))
        for (let i = 0; i < 10; i++) sim.step(0.1, EMPTY_WORLD)
        expect(sim.state.velocity.y).toBeCloseTo(0, 8)
      }
    }
  })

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

  test('hoverThrottleForBattery compensates terminal sag so whoop holds altitude across SoC', () => {
    for (const soc of [1.0, 0.5, 0.2]) {
      const sim = new FlightSim(WHOOP_65)
      sim.batterySag = true
      sim.mode = 'acro'
      sim.reset(vec3(0, 50, 0))
      sim.setArmed(true)
      const hover = hoverThrottleForBattery(WHOOP_65, soc, true)
      for (let i = 0; i < 480; i++) {
        sim.battery.soc = soc
        sim.setSticks({ throttle: hover, roll: 0, pitch: 0, yaw: 0 })
        sim.step(1 / 120, EMPTY_WORLD)
      }
      expect(Math.abs(sim.state.velocity.y)).toBeLessThan(0.08)
    }
    expect(hoverThrottleForBattery(WHOOP_65, 0.5, false)).toBeCloseTo(hoverThrottle(WHOOP_65), 8)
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
  test('the live hover mark responds to sag, remaining charge and an unreachable limit', () => {
    const sim = new FlightSim(WHOOP_65)
    sim.throttleCurve = { ...WHOOP_65.defaultThrottle!, limit: 0.3 }
    for (const soc of [1, 0.5, 0.15]) {
      sim.battery.soc = soc
      for (const sag of [false, true]) {
        sim.batterySag = sag
        expect(applyThrottleCurve(sim.hoverStick!, sim.throttleCurve))
          .toBeCloseTo(hoverThrottleForBattery(WHOOP_65, soc, sag), 10)
      }
    }
    sim.battery.soc = 0.05
    expect(sim.hoverStick).toBeNull()
    sim.throttleCurve.limit = 1
    expect(sim.hoverStick).not.toBeNull()
    sim.battery.soc = 0
    expect(sim.hoverStick).toBeNull()
    sim.batterySag = false
    expect(sim.hoverStick).not.toBeNull()
  })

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

  test('stickForThrottle is the exact inverse across defaults, extreme expo, and limit < 1', () => {
    const curves: ThrottleCurve[] = [
      LINEAR_THROTTLE,
      ...FPV_PROFILES.map((p) => p.defaultThrottle ?? LINEAR_THROTTLE),
      { mid: 0.42, expo: 0.85, limit: 1 },
      { mid: 0.35, expo: 1.0, limit: 1 },
      { mid: 0.2, expo: 0.5, limit: 1 },
      { mid: 0.8, expo: 0.5, limit: 1 },
      { mid: 0.55, expo: 0.45, limit: 0.75 },
      { mid: 0.3, expo: 0.4, limit: 0.6 },
    ]
    for (const c of curves) {
      let prevStick = -1
      for (let i = 0; i <= 20; i++) {
        const y = (i / 20) * c.limit
        const s = stickForThrottle(y, c)
        expect(s).toBeGreaterThanOrEqual(0)
        expect(s).toBeLessThanOrEqual(1)
        expect(s).toBeGreaterThan(prevStick)
        prevStick = s
        expect(applyThrottleCurve(s, c)).toBeCloseTo(y, 8)
      }
      expect(stickForThrottle(c.mid * c.limit, c)).toBeCloseTo(c.mid, 8)
      expect(stickForThrottle(0, c)).toBe(0)
      expect(stickForThrottle(-0.2, c)).toBe(0)
      expect(stickForThrottle(c.limit, c)).toBe(1)
      expect(stickForThrottle(c.limit + 0.15, c)).toBe(1)
    }
    expect(stickForThrottle(0.5, { mid: 0.5, expo: 0.4, limit: 0 })).toBe(1)
  })
})
