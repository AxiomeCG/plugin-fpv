import { describe, expect, test } from 'bun:test'
import { integrateBodyRate, quat, quatFromAxisAngle, rotate, rotateInverse, vec3 } from './math'

const close = (a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }) => {
  expect(a.x).toBeCloseTo(b.x, 9)
  expect(a.y).toBeCloseTo(b.y, 9)
  expect(a.z).toBeCloseTo(b.z, 9)
}

describe('math', () => {
  test('rotateInverse undoes rotate', () => {
    const q = quatFromAxisAngle({ x: 0.6, y: 0.8, z: 0 }, 1.234)
    const v = vec3(0.3, -2, 5)
    const out = rotateInverse(vec3(), q, rotate(vec3(), q, v))
    close(out, v)
  })

  test('rotation about +y by 90° takes −z (forward) to −x', () => {
    const q = quatFromAxisAngle({ x: 0, y: 1, z: 0 }, Math.PI / 2)
    close(rotate(vec3(), q, vec3(0, 0, -1)), vec3(-1, 0, 0))
  })

  test('integrating a body rate for one second rotates by rate radians', () => {
    const q = quat()
    const w = vec3(0, 0, Math.PI / 2) // 90°/s about body z
    for (let i = 0; i < 1000; i++) integrateBodyRate(q, w, 0.001)
    close(rotate(vec3(), q, vec3(1, 0, 0)), vec3(0, 1, 0))
    expect(Math.hypot(q.x, q.y, q.z, q.w)).toBeCloseTo(1, 12)
  })
})
