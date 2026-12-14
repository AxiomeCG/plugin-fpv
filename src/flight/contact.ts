import { addScaled, copyVec3, cross, dot, rotateInverse, setVec3, type Vec3, vec3 } from './math'
import type { DroneProfile, FlightState } from './types'

/** One constraint direction in world space, with the angular terms in body space. */
function axis() {
  return { direction: vec3(), torque: vec3(), spin: vec3(), mass: 0, impulse: 0 }
}

type Axis = ReturnType<typeof axis>

function prepare(a: Axis, r: Vec3, s: FlightState, p: DroneProfile) {
  // A unit impulse along d produces torque r × d and spin I⁻¹(r × d).
  const t = cross(a.torque, r, a.direction)
  rotateInverse(t, s.attitude, t)
  const I = p.inertia
  setVec3(a.spin, t.x / I.x, t.y / I.y, t.z / I.z)
  a.mass = 1 / (1 / p.mass + dot(t, a.spin))
  a.impulse = 0
}

function speed(a: Axis, s: FlightState) {
  return dot(s.velocity, a.direction) + dot(s.angularVelocity, a.torque)
}

function apply(a: Axis, s: FlightState, invMass: number, impulse: number) {
  const change = impulse - a.impulse
  a.impulse = impulse
  addScaled(s.velocity, a.direction, change * invMass)
  addScaled(s.angularVelocity, a.spin, change)
}

/** Reused for one sphere. Geometry and effective masses are fixed during a solve. */
export class ContactConstraint {
  private readonly n = axis()
  private readonly u = axis()
  private readonly v = axis()
  private rebound = 0
  private tangentMass = 0

  prepare(r: Vec3, normal: Vec3, s: FlightState, p: DroneProfile, rebound: number) {
    this.rebound = rebound
    copyVec3(this.n.direction, normal)
    // Orthonormal basis of the tangent plane, including horizontal surfaces.
    const { x, y, z } = normal
    const u = this.u.direction
    if (Math.abs(x) > Math.abs(y)) setVec3(u, -z, 0, x)
    else setVec3(u, 0, z, -y)
    const length = Math.sqrt(dot(u, u))
    setVec3(u, u.x / length, u.y / length, u.z / length)
    cross(this.v.direction, normal, u)
    prepare(this.n, r, s, p)
    prepare(this.u, r, s, p)
    prepare(this.v, r, s, p)
    // Use the same step along both tangents so sliding friction opposes
    // slip. Bound the largest eigenvalue by the largest absolute row sum.
    const coupling = Math.abs(dot(this.u.torque, this.v.spin))
    this.tangentMass = 1 / (1 / Math.min(this.u.mass, this.v.mass) + coupling)
  }

  solve(s: FlightState, invMass: number, friction: number) {
    const { n, u, v } = this
    const j = Math.max(0, n.impulse + (this.rebound - speed(n, s)) * n.mass)
    apply(n, s, invMass, j)

    // Project the accumulated friction impulse onto the Coulomb disk.
    const a = u.impulse - speed(u, s) * this.tangentMass
    const b = v.impulse - speed(v, s) * this.tangentMass
    const limit = friction * j
    const squared = a * a + b * b
    const k = squared > limit * limit ? limit / Math.sqrt(squared) : 1
    apply(u, s, invMass, a * k)
    apply(v, s, invMass, b * k)
  }
}
