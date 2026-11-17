import { describe, expect, test } from 'bun:test'
import { vec3 } from '../flight'
import { crosses, type Gate, lapClock, RaceTracker } from './race'

const gate = (x: number, z: number, nx: number, nz: number): Gate => ({
  center: vec3(x, 1.5, z),
  normal: vec3(nx, 0, nz),
  width: 2,
  height: 2,
})

describe('race gates', () => {
  const g = gate(0, 0, 0, -1) // fly toward −z through z = 0

  test('counts a forward pass through the opening', () => {
    expect(crosses(g, vec3(0, 1.5, 1), vec3(0, 1.5, -1))).toBe(true)
  })
  test('ignores going backwards, round the side, or over the top', () => {
    expect(crosses(g, vec3(0, 1.5, -1), vec3(0, 1.5, 1))).toBe(false)
    expect(crosses(g, vec3(1.5, 1.5, 1), vec3(1.5, 1.5, -1))).toBe(false)
    expect(crosses(g, vec3(0, 3, 1), vec3(0, 3, -1))).toBe(false)
  })

  test('laps: start, every gate in order, back through start', () => {
    const course = [gate(0, 0, 0, -1), gate(0, -10, 0, -1), gate(0, -20, 0, -1)]
    const race = new RaceTracker(course)
    const pass = (z: number, t: number) => race.update(vec3(0, 1.5, z + 0.5), vec3(0, 1.5, z - 0.5), t)
    expect(pass(0, 1)).toBe('start')
    expect(pass(-20, 2)).toBe(null) // gate 2 skipped: gate 1 still next
    expect(pass(-10, 3)).toBe('gate')
    expect(pass(-20, 4)).toBe('gate')
    expect(pass(0, 13)).toBe('lap')
    expect(race.lap).toBe(1)
    expect(race.lastLap).toBe(12)
    expect(race.best).toBe(12)
    expect(race.current(15)).toBe(2)
  })

  test('clock format', () => {
    expect(lapClock(83.46)).toBe('1:23.5')
    expect(lapClock(7.02)).toBe('0:07.0')
  })
})
