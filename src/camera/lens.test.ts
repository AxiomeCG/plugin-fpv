import { describe, expect, test } from 'bun:test'
import { distortPoint, sourceScale } from './lens'

describe('lens', () => {
  test('k = 0 is the identity', () => {
    const p = { x: 0.7, y: -0.3 }
    distortPoint(p, 0)
    expect(p).toEqual({ x: 0.7, y: -0.3 })
  })

  test('distortPoint inverts sourceScale', () => {
    for (const k of [0.2, 0.45, 0.8]) {
      for (const [x, y] of [
        [0.1, 0.05],
        [0.6, 0.2],
        [-0.9, 0.4],
      ] as const) {
        const d = { x, y }
        distortPoint(d, k)
        const s = sourceScale(d.x * d.x + d.y * d.y, k)
        expect(d.x * s).toBeCloseTo(x, 9)
        expect(d.y * s).toBeCloseTo(y, 9)
      }
    }
  })

  test('the horizontal edge stays put, the centre is magnified by 1 + k', () => {
    const edge = { x: 1, y: 0 }
    distortPoint(edge, 0.45)
    expect(edge.x).toBeCloseTo(1)
    const near = { x: 0.01, y: 0 }
    distortPoint(near, 0.45)
    expect(near.x / 0.01).toBeCloseTo(1.45, 2)
  })
})
