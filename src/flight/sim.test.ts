import { describe, expect, test } from 'bun:test'
import { boxRoomWorld, EMPTY_WORLD, floorWorld } from '../collision/simple-worlds'
import { groundEffectFactor, rotorSpeedForThrust, rotorThrust } from './aero'
import { DEG, quatFromAxisAngle, rotate, vec3 } from './math'
import { commandForThrustFraction, hoverThrottle, thrustFractionForCommand } from './motors'
import {
  ARMATTAN_CHAMELEON_TI_5,
  ARMATTAN_MARMOTTE_5,
  ARMATTAN_TADPOLE_3,
  CINEWHOOP_3,
  FREESTYLE_5,
  PROFILES,
  WHOOP_65,
} from './profiles'
import { curveRate } from './rates'
import { FlightSim } from './sim'
import { LINEAR_THROTTLE, stickForThrottle } from './throttle'
import type { DroneProfile, FlightWorld, Sticks } from './types'

const FRAME = 1 / 120

function fly(sim: FlightSim, world: FlightWorld, seconds: number, sticks: Partial<Sticks>, each?: (t: number) => void) {
  sim.setSticks({ throttle: 0, roll: 0, pitch: 0, yaw: 0, ...sticks })
  const frames = Math.round(seconds / FRAME)
  for (let i = 0; i < frames; i++) {
    sim.step(FRAME, world)
    each?.(i * FRAME)
  }
}

/** Armed in open sky at 10 m, level. */
function airborne(profile: DroneProfile = WHOOP_65): FlightSim {
  const sim = new FlightSim(profile)
  sim.mode = 'acro'
  sim.reset(vec3(0, 10, 0))
  sim.setSticks({ throttle: 0, roll: 0, pitch: 0, yaw: 0 })
  expect(sim.setArmed(true)).toBe(true)
  return sim
}

const bodyAxis = (sim: FlightSim, x: number, y: number, z: number) => rotate(vec3(), sim.state.attitude, vec3(x, y, z))

describe('hover', () => {
  for (const profile of PROFILES) {
    test(`${profile.label} holds altitude at the computed hover throttle`, () => {
      const sim = airborne(profile)
      const throttle = hoverThrottle(profile)
      // Spool up, then let the sink picked up while spooling decay (only
      // inflow and rotor drag damp vertical speed at fixed throttle).
      fly(sim, EMPTY_WORLD, 4, { throttle })
      const y0 = sim.state.position.y
      fly(sim, EMPTY_WORLD, 2, { throttle })
      expect(Math.abs(sim.state.velocity.y)).toBeLessThan(0.05)
      expect(Math.abs(sim.state.position.y - y0)).toBeLessThan(0.15)
    })
  }

  test('whoop hovers in the modern 1S brushless band, higher than a 5", and aligned with defaultThrottle', () => {
    const t = hoverThrottle(WHOOP_65)
    expect(t).toBeGreaterThan(0.18)
    expect(t).toBeLessThan(0.35)
    expect(t).toBeGreaterThan(hoverThrottle(FREESTYLE_5))
    const curve = WHOOP_65.defaultThrottle!
    const stick = stickForThrottle(t, curve)
    expect(stick).toBeGreaterThan(0.18)
    expect(stick).toBeLessThan(0.35)
    expect(Math.abs(stick - curve.mid)).toBeLessThan(0.08)
  })

  test('motor thrust curve and actuator-disk inflow inverses round-trip accurately', () => {
    for (const e of [0, 0.25, 0.52, 0.58, 1]) {
      for (const w of [0, 0.1, 0.35, 0.7, 1]) {
        const y = thrustFractionForCommand(w, e)
        expect(commandForThrustFraction(y, e)).toBeCloseTo(w, 10)
      }
    }
    for (const profile of [WHOOP_65, CINEWHOOP_3, FREESTYLE_5]) {
      for (const inflow of [-4, 0, 5]) {
        const desired = profile.mass * 9.81 * 1.4
        const speed = rotorSpeedForThrust(profile, desired, 1.08, inflow)
        const actual = 4 * rotorThrust(profile, speed, 1.08, inflow)
        expect(actual).toBeCloseTo(desired, 5)
      }
    }
  })
})

describe('stick response (acro)', () => {
  for (const profile of PROFILES) {
    test(`${profile.label}: full roll reaches 90 % of the setpoint quickly, without big overshoot`, () => {
      const sim = airborne(profile)
      fly(sim, EMPTY_WORLD, 0.3, { throttle: hoverThrottle(profile) })
      const targetRate = curveRate(1, profile.rates.roll)
      let reached = Infinity
      let peak = 0
      fly(sim, EMPTY_WORLD, 0.25, { throttle: hoverThrottle(profile), roll: 1 }, (t) => {
        const roll = -sim.state.angularVelocity.z / DEG
        peak = Math.max(peak, roll)
        if (roll >= 0.9 * targetRate && t < reached) reached = t
      })
      expect(reached).toBeLessThan(profile === FREESTYLE_5 ? 0.1 : 0.12)
      expect(peak).toBeLessThan(targetRate * (profile.category === 'fpv' ? 1.2 : 1.25))
    })
  }

  test('roll right drops the right side', () => {
    const sim = airborne()
    fly(sim, EMPTY_WORLD, 0.3, { throttle: hoverThrottle(WHOOP_65) })
    fly(sim, EMPTY_WORLD, 0.1, { throttle: hoverThrottle(WHOOP_65), roll: 1 })
    expect(bodyAxis(sim, 1, 0, 0).y).toBeLessThan(-0.3)
  })

  test('pitch forward tilts the nose down and flies forward (−z)', () => {
    const sim = airborne()
    fly(sim, EMPTY_WORLD, 0.3, { throttle: hoverThrottle(WHOOP_65) })
    fly(sim, EMPTY_WORLD, 0.1, { throttle: hoverThrottle(WHOOP_65), pitch: 1 })
    expect(bodyAxis(sim, 0, 0, -1).y).toBeLessThan(-0.3)
    fly(sim, EMPTY_WORLD, 0.8, { throttle: 0.75 })
    expect(sim.state.velocity.z).toBeLessThan(-0.5)
  })

  test('yaw right turns the nose clockwise seen from above', () => {
    const sim = airborne()
    fly(sim, EMPTY_WORLD, 0.3, { throttle: hoverThrottle(WHOOP_65) })
    fly(sim, EMPTY_WORLD, 0.1, { throttle: hoverThrottle(WHOOP_65), yaw: 0.6 })
    expect(bodyAxis(sim, 0, 0, -1).x).toBeGreaterThan(0.1)
  })
})

describe('angle mode', () => {
  test('full roll settles at the angle limit, centred sticks level out', () => {
    const sim = airborne()
    sim.mode = 'angle'
    const throttle = hoverThrottle(WHOOP_65) * 1.3
    fly(sim, EMPTY_WORLD, 1, { throttle, roll: 1 })
    const tilt = Math.acos(bodyAxis(sim, 0, 1, 0).y) / DEG
    expect(tilt).toBeGreaterThan(WHOOP_65.angleLimit - 4)
    expect(tilt).toBeLessThan(WHOOP_65.angleLimit + 4)
    fly(sim, EMPTY_WORLD, 1, { throttle })
    expect(Math.acos(Math.min(1, bodyAxis(sim, 0, 1, 0).y)) / DEG).toBeLessThan(2)
  })

  test('recovers from upside down', () => {
    const sim = airborne()
    fly(sim, EMPTY_WORLD, 0.3, { throttle: 0.5 })
    fly(sim, EMPTY_WORLD, 0.27, { throttle: 0.5, roll: 1 }) // ~180° in acro
    sim.mode = 'angle'
    fly(sim, EMPTY_WORLD, 1.5, { throttle: 0.6 })
    expect(bodyAxis(sim, 0, 1, 0).y).toBeGreaterThan(0.99)
  })
})

describe('aerodynamics', () => {
  test('ground effect: noticeable under one prop radius, gone by four', () => {
    const r = WHOOP_65.propRadius
    expect(groundEffectFactor(r, 0.5 * r, 1)).toBeGreaterThan(1.3)
    expect(groundEffectFactor(r, r, 1)).toBeGreaterThan(1.05)
    expect(groundEffectFactor(r, 4 * r, 1)).toBeLessThan(1.005)
    expect(groundEffectFactor(r, 0.5 * r, 0)).toBe(1)
  })

  test('a whoop just below hover throttle floats in ground effect but sinks in free air', () => {
    // −0.5 % throttle ≈ −1.6 % thrust: Cheeseman–Bennett makes that up at ~2 R.
    const throttle = hoverThrottle(WHOOP_65) - 0.005
    const resting = WHOOP_65.colliders[0]!.radius
    const near = new FlightSim(WHOOP_65)
    near.reset(vec3(0, resting, 0))
    near.setArmed(true)
    fly(near, floorWorld(0), 3, { throttle })
    expect(near.state.position.y).toBeGreaterThan(resting + 0.005)
    expect(near.state.position.y).toBeLessThan(0.08)

    const far = airborne()
    fly(far, EMPTY_WORLD, 2, { throttle })
    expect(far.state.velocity.y).toBeLessThan(-0.05)
  })

  test('free fall with motors off reaches a bounded terminal velocity', () => {
    const sim = new FlightSim(WHOOP_65)
    sim.mode = 'acro'
  sim.reset(vec3(0, 1000, 0))
    fly(sim, EMPTY_WORLD, 10, {})
    const v = -sim.state.velocity.y
    expect(v).toBeGreaterThan(5)
    expect(v).toBeLessThan(15)
  })

  test('forward speed at full throttle at angleLimit is in the whoop range (5–25 m/s)', () => {
    const sim = airborne()
    sim.mode = 'angle'
    fly(sim, EMPTY_WORLD, 6, { throttle: 1, pitch: 1 })
    const horizontal = Math.hypot(sim.state.velocity.x, sim.state.velocity.z)
    expect(horizontal).toBeGreaterThan(5)
    expect(horizontal).toBeLessThan(25)
  })

  test('5" is much faster than a whoop', () => {
    const top = (profile: DroneProfile) => {
      const sim = airborne(profile)
      sim.mode = 'angle'
      fly(sim, EMPTY_WORLD, 6, { throttle: 1, pitch: 1 })
      return Math.hypot(sim.state.velocity.x, sim.state.velocity.z)
    }
    expect(top(FREESTYLE_5)).toBeGreaterThan(top(WHOOP_65) * 1.5)
  })
})

describe('arming and collisions', () => {
  test('arming is refused with throttle up', () => {
    const sim = new FlightSim(WHOOP_65)
    sim.reset(vec3(0, 1, 0))
    sim.setSticks({ throttle: 0.4, roll: 0, pitch: 0, yaw: 0 })
    expect(sim.setArmed(true)).toBe(false)
  })

  test('sits on the floor without sinking or bouncing forever', () => {
    const sim = new FlightSim(WHOOP_65)
    sim.reset(vec3(0, 0.5, 0))
    fly(sim, floorWorld(0), 2, {})
    expect(sim.state.position.y).toBeCloseTo(WHOOP_65.colliders[0]!.radius, 2)
    expect(Math.abs(sim.state.velocity.y)).toBeLessThan(0.05)
  })

  test('a gentle wall bump bounces and stays armed; a hard hit is a crash', () => {
    const world = boxRoomWorld(vec3(-5, 0, -5), vec3(5, 3, 5))
    const bump = airborne()
    bump.reset(vec3(0, 1.5, -4.8))
    bump.setArmed(true)
    bump.state.velocity.z = -2
    fly(bump, world, 0.3, { throttle: hoverThrottle(WHOOP_65) })
    expect(bump.armed).toBe(true)
    expect(bump.state.velocity.z).toBeGreaterThan(0)

    const hard = airborne()
    hard.reset(vec3(0, 1.5, -4.8))
    hard.setArmed(true)
    hard.state.velocity.z = -12
    let crashed = 0
    hard.onCrash = () => crashed++
    fly(hard, world, 0.3, { throttle: hoverThrottle(WHOOP_65) })
    expect(crashed).toBe(1)
    expect(hard.armed).toBe(false)
    expect(hard.setArmed(true)).toBe(false) // latched until reset
  })

  test('invincible: a hard hit still bounces but never disarms', () => {
    const world = boxRoomWorld(vec3(-5, 0, -5), vec3(5, 3, 5))
    const sim = airborne()
    sim.invincible = true
    sim.reset(vec3(0, 1.5, -4.8))
    sim.setArmed(true)
    sim.state.velocity.z = -12
    let crashed = 0
    sim.onCrash = () => crashed++
    fly(sim, world, 0.3, { throttle: hoverThrottle(WHOOP_65) })
    expect(crashed).toBe(0)
    expect(sim.armed).toBe(true)
    expect(sim.state.velocity.z).toBeGreaterThan(0)
  })

  test('turtle mode flips an upside-down whoop back onto its feet', () => {
    const sim = new FlightSim(WHOOP_65)
    sim.reset(vec3(0, 0.1, 0))
    const inverted = quatFromAxisAngle({ x: 0, y: 0, z: 1 }, Math.PI * 0.97)
    Object.assign(sim.state.attitude, inverted)
    fly(sim, floorWorld(0), 1, {}) // settle on its back
    expect(bodyAxis(sim, 0, 1, 0).y).toBeLessThan(-0.9)
    sim.crash = { speed: 9, normal: vec3(0, 1, 0) }
    expect(sim.startTurtle()).toBe(true)
    expect(sim.crash).toBeNull()
    fly(sim, floorWorld(0), 3, {})
    expect(bodyAxis(sim, 0, 1, 0).y).toBeGreaterThan(0.8)
    expect(sim.turtle).toBe(false)
    expect(sim.armed).toBe(false)
  })

  test('turtle mode is refused when already upright', () => {
    const sim = new FlightSim(WHOOP_65)
    sim.reset(vec3(0, 0.1, 0))
    expect(sim.startTurtle()).toBe(false)
  })

  test('ten minutes of aggressive flying in a room: finite and inside the walls', () => {
    const min = vec3(-6, 0, -4)
    const max = vec3(6, 3, 4)
    const world = boxRoomWorld(min, max)
    const sim = new FlightSim(WHOOP_65)
    sim.reset(vec3(0, 0.5, 0))
    sim.setArmed(true)
    const frames = Math.round(600 / FRAME)
    for (let i = 0; i < frames; i++) {
      const t = i * FRAME
      sim.setSticks({
        throttle: 0.55 + 0.4 * Math.sin(t * 1.3),
        roll: Math.sin(t * 2.1),
        pitch: 0.8 * Math.sin(t * 0.7 + 1),
        yaw: 0.5 * Math.sin(t * 0.37),
      })
      if (!sim.armed) {
        sim.reset(vec3(0, 0.5, 0))
        sim.setSticks({ throttle: 0, roll: 0, pitch: 0, yaw: 0 })
        sim.setArmed(true)
      }
      sim.step(FRAME, world)
    }
    const { position, velocity, attitude } = sim.state
    for (const v of [position.x, position.y, position.z, velocity.x, velocity.y, velocity.z, attitude.w]) {
      expect(Number.isFinite(v)).toBe(true)
    }
    // The centre of mass never leaves the room, whatever the attitude.
    for (const axis of ['x', 'y', 'z'] as const) {
      expect(position[axis]).toBeGreaterThan(min[axis])
      expect(position[axis]).toBeLessThan(max[axis])
    }
  })
})

test('full-throttle level-flight envelope and freestyle nose-down free fall', () => {
  const topSpeed = (profile: DroneProfile) => {
    // Bisect pitch until the equilibrium vertical speed is zero.
    let low = 0
    let high = 90
    let kmh = 0
    for (let i = 0; i < 10; i++) {
      const sim = airborne(profile)
      const angle = (low + high) / 2
      Object.assign(sim.state.attitude, quatFromAxisAngle(vec3(1, 0, 0), -angle * DEG))
      fly(sim, EMPTY_WORLD, 10, { throttle: 1 })
      if (sim.state.velocity.y > 0) low = angle
      else high = angle
      kmh = -sim.state.velocity.z * 3.6
    }
    return kmh
  }
  const speeds = new Map<DroneProfile, number>()
  for (const [profile, min, max] of [
    [WHOOP_65, 38, 45],
    [CINEWHOOP_3, 72, 82],
    [ARMATTAN_TADPOLE_3, 82, 115],
    [FREESTYLE_5, 132, 155],
  ] as const) {
    const kmh = topSpeed(profile)
    speeds.set(profile, kmh)
    expect(kmh).toBeGreaterThan(min)
    expect(kmh).toBeLessThan(max)
  }
  expect(speeds.get(WHOOP_65)!).toBeLessThan(speeds.get(CINEWHOOP_3)!)
  expect(speeds.get(CINEWHOOP_3)!).toBeLessThan(speeds.get(ARMATTAN_TADPOLE_3)!)
  expect(speeds.get(ARMATTAN_TADPOLE_3)!).toBeLessThan(speeds.get(FREESTYLE_5)!)

  const sim = new FlightSim(FREESTYLE_5)
  Object.assign(sim.state.attitude, quatFromAxisAngle(vec3(1, 0, 0), -Math.PI / 2))
  fly(sim, EMPTY_WORLD, 30, {})
  expect(-sim.state.velocity.y * 3.6).toBeGreaterThan(140)
})

test('Armattan Liftoff profiles stay CG-balanced, responsive, and within freestyle envelopes', () => {
  for (const [profile, minKmh, maxKmh] of [
    [ARMATTAN_MARMOTTE_5, 132, 162],
    [ARMATTAN_CHAMELEON_TI_5, 130, 158],
    [ARMATTAN_TADPOLE_3, 82, 115],
  ] as const) {
    // Geometric CG balance ensures zero static hover roll/pitch drift even for deadcat arms.
    const sumX = profile.motors.reduce((acc, m) => acc + m.x, 0)
    const sumZ = profile.motors.reduce((acc, m) => acc + m.z, 0)
    const sumSpin = profile.motors.reduce((acc, m) => acc + m.spin, 0)
    expect(Math.abs(sumX)).toBeLessThan(1e-9)
    expect(Math.abs(sumZ)).toBeLessThan(1e-9)
    expect(sumSpin).toBe(0)

    // Hover cleanly with centred sticks.
    const hover = airborne(profile)
    hover.mode = 'acro'
    fly(hover, EMPTY_WORLD, 2, { throttle: hoverThrottle(profile) })
    expect(Math.abs(hover.state.velocity.x)).toBeLessThan(0.05)
    expect(Math.abs(hover.state.velocity.y)).toBeLessThan(0.2)
    expect(Math.abs(hover.state.velocity.z)).toBeLessThan(0.05)

    // Level cruise envelope bisect.
    let low = 0
    let high = 90
    let kmh = 0
    for (let i = 0; i < 10; i++) {
      const sim = airborne(profile)
      const angle = (low + high) / 2
      Object.assign(sim.state.attitude, quatFromAxisAngle(vec3(1, 0, 0), -angle * DEG))
      fly(sim, EMPTY_WORLD, 8, { throttle: 1 })
      if (sim.state.velocity.y > 0) low = angle
      else high = angle
      kmh = -sim.state.velocity.z * 3.6
    }
    expect(kmh).toBeGreaterThan(minKmh)
    expect(kmh).toBeLessThan(maxKmh)
  }
})

describe('indoor flyability', () => {
  const INDOOR_PROFILES = [WHOOP_65, CINEWHOOP_3, ARMATTAN_TADPOLE_3] as const

  for (const profile of INDOOR_PROFILES) {
    test(`${profile.label}: hover stability & gentle ±3% stick perturbation calmer than linear`, () => {
      const curve = profile.defaultThrottle ?? LINEAR_THROTTLE
      const hoverOut = hoverThrottle(profile)
      const hoverStick = stickForThrottle(hoverOut, curve)

      const runPerturb = (useCurve: typeof curve, deltaStick: number) => {
        const sim = airborne(profile)
        sim.mode = 'angle'
        sim.throttleCurve = useCurve
        const baseStick = stickForThrottle(hoverOut, useCurve)
        fly(sim, EMPTY_WORLD, 3, { throttle: baseStick })
        expect(Math.abs(sim.state.velocity.y)).toBeLessThan(0.05)
        const y0 = sim.state.position.y
        fly(sim, EMPTY_WORLD, 0.5, { throttle: baseStick + deltaStick })
        return { dy: sim.state.position.y - y0, vy: sim.state.velocity.y }
      }

      const up = runPerturb(curve, 0.03)
      const down = runPerturb(curve, -0.03)
      const upLinear = runPerturb(LINEAR_THROTTLE, 0.03)

      expect(hoverStick).toBeGreaterThan(0.1)
      expect(hoverStick).toBeLessThan(0.5)
      // Gentle, controllable climb & descent indoors without pogo-sticking.
      expect(up.vy).toBeGreaterThan(0.1)
      expect(up.vy).toBeLessThan(0.95)
      expect(up.dy).toBeGreaterThan(0.02)
      expect(up.dy).toBeLessThan(0.32)
      expect(down.vy).toBeLessThan(-0.1)
      expect(down.vy).toBeGreaterThan(-0.95)
      expect(-down.dy).toBeLessThan(0.32)
      // Default throttle expo measurably calms hover perturbations vs linear.
      expect(up.dy).toBeLessThan(upLinear.dy * 0.8)
    })

    test(`${profile.label}: forward indoor cruise in angle mode & crisp self-level braking`, () => {
      const curve = profile.defaultThrottle ?? LINEAR_THROTTLE
      const hoverOut = hoverThrottle(profile)
      const hoverStick = stickForThrottle(hoverOut, curve)
      const sim = airborne(profile)
      sim.mode = 'angle'
      sim.throttleCurve = curve
      fly(sim, EMPTY_WORLD, 2, { throttle: hoverStick })

      const cruiseThrottle = stickForThrottle(hoverOut * 1.05, curve)
      fly(sim, EMPTY_WORLD, 2, { throttle: cruiseThrottle, pitch: 0.5 })
      const cruiseSpeed = -sim.state.velocity.z
      const tilt = Math.acos(Math.min(1, bodyAxis(sim, 0, 1, 0).y)) / DEG
      expect(cruiseSpeed).toBeGreaterThan(1.5)
      expect(cruiseSpeed).toBeLessThan(profile === ARMATTAN_TADPOLE_3 ? 9.5 : 7.5)
      expect(Math.abs(sim.state.velocity.y)).toBeLessThan(1.5)
      expect(Math.abs(tilt - 0.5 * profile.angleLimit)).toBeLessThan(4)

      fly(sim, EMPTY_WORLD, 0.5, { throttle: hoverStick, pitch: 0 })
      const levelTilt = Math.acos(Math.min(1, bodyAxis(sim, 0, 1, 0).y)) / DEG
      expect(levelTilt).toBeLessThan(2)
      fly(sim, EMPTY_WORLD, 0.5, { throttle: hoverStick, pitch: 0 })
      // Passive drag measurably slows a level coast without feeling like syrup.
      expect(-sim.state.velocity.z).toBeLessThan(cruiseSpeed * 0.9)
      expect(-sim.state.velocity.z).toBeGreaterThan(cruiseSpeed * 0.4)
    })

    test(`${profile.label}: arrests a -4 m/s sink cleanly under battery sag`, () => {
      const curve = profile.defaultThrottle ?? LINEAR_THROTTLE
      const hoverStick = stickForThrottle(hoverThrottle(profile), curve)
      const sim = airborne(profile)
      sim.mode = 'angle'
      sim.batterySag = true
      sim.throttleCurve = curve
      fly(sim, EMPTY_WORLD, 1, { throttle: hoverStick })

      sim.state.velocity.y = -4
      const y0 = sim.state.position.y
      let minY = y0
      let tCatch = Infinity
      fly(sim, EMPTY_WORLD, 1.5, { throttle: 0.95 }, (t) => {
        if (sim.state.position.y < minY) minY = sim.state.position.y
        if (sim.state.velocity.y >= 0 && t < tCatch) tCatch = t
      })
      const drop = y0 - minY
      expect(tCatch).toBeLessThan(profile === WHOOP_65 ? 0.7 : 0.55)
      expect(drop).toBeLessThan(profile === WHOOP_65 ? 1.15 : 0.9)
    })
  }

  test('Tiny Whoop 65 mm still arrests a -4 m/s sink at mid-pack 1S SoC (50%)', () => {
    const curve = WHOOP_65.defaultThrottle ?? LINEAR_THROTTLE
    const hoverStick = stickForThrottle(hoverThrottle(WHOOP_65), curve)
    const sim = airborne(WHOOP_65)
    sim.mode = 'angle'
    sim.batterySag = true
    sim.throttleCurve = curve
    fly(sim, EMPTY_WORLD, 1, { throttle: hoverStick })

    sim.battery.soc = 0.5
    sim.state.velocity.y = -4
    const y0 = sim.state.position.y
    let minY = y0
    let tCatch = Infinity
    fly(sim, EMPTY_WORLD, 1.5, { throttle: 1 }, (t) => {
      if (sim.state.position.y < minY) minY = sim.state.position.y
      if (sim.state.velocity.y >= 0 && t < tCatch) tCatch = t
    })
    expect(tCatch).toBeLessThan(0.95)
    expect(y0 - minY).toBeLessThan(1.55)
  })
})
