import { describe, expect, test } from 'bun:test'
import { DEG, quat, quatFromAxisAngle } from '../flight'
import { heading, projectHorizon } from './horizon'

const W = 1000
const H = 600

describe('horizon', () => {
  test('level quad, no uptilt: a flat line through the centre', () => {
    const pts: number[] = []
    const n = projectHorizon(quat(), 0, 120, W, H, pts)
    expect(n).toBeGreaterThan(10)
    for (let i = 0; i < n; i++) expect(pts[2 * i + 1]).toBeCloseTo(H / 2, 6)
  })

  test('uptilt pushes the horizon down by f·tan(tilt)', () => {
    const pts: number[] = []
    projectHorizon(quat(), 20, 120, W, H, pts)
    const f = W / 2 / Math.tan(60 * DEG)
    const mid = pts.length / 2 / 2
    const i = Math.floor(mid)
    expect(pts[2 * i + 1]).toBeCloseTo(H / 2 + f * Math.tan(20 * DEG), 3)
  })

  test('banking right, the horizon rises on the right of the screen (as from a cockpit)', () => {
    const pts: number[] = []
    const rollRight = quatFromAxisAngle({ x: 0, y: 0, z: 1 }, -30 * DEG)
    const n = projectHorizon(rollRight, 0, 120, W, H, pts)
    const leftY = pts[1]!
    const rightY = pts[2 * (n - 1) + 1]!
    // The camera rolls clockwise, so the world appears to roll counter-clockwise.
    expect(rightY).toBeLessThan(leftY)
  })

  test('heading: nose toward −z is north, +x is east', () => {
    expect(heading(quat())).toBeCloseTo(0)
    expect(heading(quatFromAxisAngle({ x: 0, y: 1, z: 0 }, -90 * DEG))).toBeCloseTo(90)
  })
})
