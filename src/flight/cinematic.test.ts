import { expect, test } from 'bun:test'
import { boxRoomWorld, floorWorld } from '../collision/simple-worlds'
import { FlightSim, MINI_4_PRO, vec3, type FlightWorld } from './index'

const floor = floorWorld()
function mini(y = 0.038) {
  const sim = new FlightSim(MINI_4_PRO)
  sim.reset(vec3(0, y, 0))
  sim.batterySag = true
  return sim
}
function fly(sim: FlightSim, seconds: number, throttle = 0.5, pitch = 0, world: FlightWorld = floor) {
  sim.setSticks({ throttle, roll: 0, pitch, yaw: 0 })
  for (let frame = 0; frame < Math.round(seconds * 120); frame++) sim.step(1 / 120, world)
}

test('skid height, takeoff and altitude hold under load', () => {
  const sim = mini(0.3)
  fly(sim, 2)
  expect(sim.state.position.y).toBeCloseTo(0.038, 3)
  expect(sim.requestTakeoff()).toBe(true)
  fly(sim, 8)
  expect(sim.autoTakeoffTarget).toBeNull()
  expect(Math.abs(sim.state.position.y - 1.238)).toBeLessThan(0.05)
  expect(sim.battery.speedScale).toBeLessThan(1)
})
for (const [mode, cruise, climb] of [['cine', 6, 3], ['normal', 12, 5], ['sport', 16, 5]] as const) {
  test(mode + ' cruise, brake, position hold, climb and descent', () => {
    const sim = mini(50)
    sim.cinematicMode = mode
    sim.setArmed(true)
    fly(sim, 18, 0.5, 1)
    expect(Math.abs(-sim.state.velocity.z - cruise)).toBeLessThan(1)
    fly(sim, 10)
    const stopped = sim.state.position.z
    fly(sim, 4)
    expect(Math.abs(sim.state.position.z - stopped)).toBeLessThan(0.05)
    fly(sim, 10, 1)
    expect(Math.abs(sim.state.velocity.y - climb)).toBeLessThan(0.5)
    fly(sim, 10, 0)
    expect(Math.abs(sim.state.velocity.y + climb)).toBeLessThan(0.5)
  })
}
test('Normal brakes from cruise while Sport permits impact', () => {
  const world = boxRoomWorld(vec3(-10, 0, -60), vec3(10, 12, 10))
  for (const mode of ['normal', 'sport'] as const) {
    const sim = mini(3)
    sim.cinematicMode = mode
    sim.setArmed(true)
    let nearest = Infinity
    for (let frame = 0; frame < 1800; frame++) {
      fly(sim, 1 / 120, 0.5, 1, world)
      nearest = Math.min(nearest, sim.state.position.z + 60)
    }
    if (mode === 'normal') {
      expect(nearest).toBeGreaterThan(0.8)
      expect(sim.obstacles.front).toBeLessThan(1.5)
      expect(sim.crash).toBeNull()
    } else expect(sim.crash).not.toBeNull()
  }
})
test('return climbs, comes home and lands on the skids', () => {
  const sim = mini()
  sim.requestTakeoff(2)
  fly(sim, 4)
  fly(sim, 4, 0.5, 1)
  expect(sim.toggleRth()).toBe(true)
  let peak = 0
  for (let second = 0; second < 50; second++) {
    fly(sim, 1)
    peak = Math.max(peak, sim.state.position.y)
  }
  expect(peak).toBeGreaterThan(5.8)
  expect(sim.armed).toBe(false)
  expect(sim.crash).toBeNull()
  expect(Math.hypot(sim.state.position.x, sim.state.position.z)).toBeLessThan(0.4)
  expect(sim.state.position.y).toBeCloseTo(0.038, 3)
})
test('gimbal slews to both endpoints', () => {
  const sim = mini()
  sim.setGimbalPitch(-200)
  fly(sim, 0.25)
  expect(sim.gimbalPitch).toBeCloseTo(-25, 0)
  fly(sim, 1)
  expect(sim.gimbalPitch).toBe(-90)
  sim.setGimbalPitch(200)
  fly(sim, 2)
  expect(sim.gimbalPitch).toBe(60)
  expect(sim.toggleGimbalVertical()).toBe(true)
})

test('manual descent cancels takeoff and disarms after sustained skid contact', () => {
  const sim = mini()
  sim.requestTakeoff(4)
  fly(sim, 0.9)
  fly(sim, 6, 0)
  expect(sim.autoTakeoffTarget).toBeNull()
  expect(sim.crash).toBeNull()
  expect(sim.armed).toBe(false)
})

test('obstacle queries run at 33 Hz independently of the physics rate', () => {
  const sim = mini()
  let rays = 0
  fly(sim, 1, 0.5, 0, { ...floor, raycast() { rays++; return Infinity } })
  expect(rays).toBeGreaterThanOrEqual(33 * 6)
  expect(rays).toBeLessThanOrEqual(34 * 6)
})
