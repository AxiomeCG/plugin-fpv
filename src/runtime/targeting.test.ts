import { describe, expect, test } from 'bun:test'
import { pickAhead } from './targeting'

const from = { x: 0, y: 1, z: 0 }
const north = { x: 0, y: 0, z: -1 } // the nose, level

describe('pickAhead', () => {
  test('finds the door in front, not the one behind', () => {
    const doors = [
      { x: 0, y: 1, z: 2 }, // behind
      { x: 0.3, y: 1, z: -1.5 }, // ahead, slightly right
    ]
    expect(pickAhead(doors, from, north)).toBe(1)
  })

  test('nearest wins inside the cone; out of reach or cone is nothing', () => {
    const doors = [
      { x: 0, y: 1, z: -2.2 },
      { x: 0, y: 1, z: -1.2 },
    ]
    expect(pickAhead(doors, from, north)).toBe(1)
    expect(pickAhead([{ x: 0, y: 1, z: -3 }], from, north)).toBe(-1) // beyond 2.5 m
    expect(pickAhead([{ x: 2, y: 1, z: -1 }], from, north)).toBe(-1) // 63° off the nose
  })

  test('pitching or tilting the nose does not lose the door', () => {
    const pitched = { x: 0, y: -0.7, z: -0.7 } // diving at 45°
    expect(pickAhead([{ x: 0, y: 1, z: -1.5 }], from, pitched)).toBe(0)
  })

  test('a door on another floor is not ahead', () => {
    expect(pickAhead([{ x: 0, y: 3.8, z: -1.5 }], from, north)).toBe(-1)
  })

  test('in the doorway any angle counts; nose straight up only sees that', () => {
    const doorway = [{ x: 0.5, y: 1, z: 0.2 }]
    expect(pickAhead(doorway, from, north)).toBe(0)
    const up = { x: 0, y: 1, z: 0 }
    expect(pickAhead(doorway, from, up)).toBe(0)
    expect(pickAhead([{ x: 0, y: 1, z: -1.5 }], from, up)).toBe(-1)
  })
})
