import { describe, expect, test } from 'bun:test'
import { BoxGeometry, Group, Mesh, MeshBasicMaterial } from 'three'
import { type Contact, FlightSim, hoverThrottle, vec3, WHOOP_65 } from '../flight'
import { BvhWorld } from './bvh-world'

/** A 6 × 3 × 6 m room built from 10 cm thick boxes, like Pascal walls/slabs. */
function room(): Group {
  const group = new Group()
  const material = new MeshBasicMaterial()
  const box = (w: number, h: number, d: number, x: number, y: number, z: number) => {
    const mesh = new Mesh(new BoxGeometry(w, h, d), material)
    mesh.position.set(x, y, z)
    group.add(mesh)
  }
  box(6, 0.1, 6, 0, -0.05, 0) // floor, top face at y = 0
  box(6, 0.1, 6, 0, 3.05, 0) // ceiling
  box(0.1, 3, 6, -3.05, 1.5, 0)
  box(0.1, 3, 6, 3.05, 1.5, 0)
  box(6, 3, 0.1, 0, 1.5, -3.05)
  box(6, 3, 0.1, 0, 1.5, 3.05)
  return group
}

describe('BvhWorld', () => {
  const world = BvhWorld.fromObjects([room()])
  const contact: Contact = { normal: vec3(), depth: 0 }

  test('sphere touching the floor gets an upward normal and the right depth', () => {
    world.beginFrame(vec3(0, 0.01, 0), 1)
    expect(world.contact(vec3(0, 0.01, 0), 0.02, contact)).toBe(true)
    expect(contact.normal.y).toBeCloseTo(1)
    expect(contact.depth).toBeCloseTo(0.01)
  })

  test('nothing within reach → broad phase skips the sphere queries', () => {
    world.beginFrame(vec3(0, 1.5, 0), 0.5)
    expect(world.contact(vec3(0, 1.5, 0), 0.02, contact)).toBe(false)
  })

  test('ground distance follows the floor under the drone', () => {
    expect(world.groundDistance(vec3(1, 0.3, 1))).toBeCloseTo(0.3)
    expect(world.groundDistance(vec3(1, 2, 1))).toBe(Infinity) // beyond the probe
  })

  test('the sim lands on a meshed floor and bounces off a meshed wall', () => {
    const sim = new FlightSim(WHOOP_65)
    sim.reset(vec3(0, 1, 0))
    sim.setSticks({ throttle: 0, roll: 0, pitch: 0, yaw: 0 })
    for (let i = 0; i < 240; i++) sim.step(1 / 120, world)
    expect(sim.state.position.y).toBeCloseTo(WHOOP_65.colliders[0]!.radius, 2)

    sim.reset(vec3(2.8, 1.5, 0))
    sim.setArmed(true)
    sim.state.velocity.x = 3
    sim.setSticks({ throttle: hoverThrottle(WHOOP_65), roll: 0, pitch: 0, yaw: 0 })
    for (let i = 0; i < 30; i++) sim.step(1 / 120, world)
    expect(sim.state.velocity.x).toBeLessThan(0)
    expect(sim.state.position.x).toBeLessThan(3)
  })
})
