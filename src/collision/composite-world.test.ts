import { expect, test } from 'bun:test'
import { vec3 } from '../flight'
import { compositeWorld } from './composite-world'
import { boxRoomWorld, floorWorld } from './simple-worlds'

test('deepest contact and nearest ground win', () => {
  const world = compositeWorld([floorWorld(0), boxRoomWorld(vec3(-1, -5, -1), vec3(1, 5, 1))])
  const out = { normal: vec3(), depth: 0 }
  expect(world.contact(vec3(0.99, 0.01, 0), 0.02, out)).toBe(true)
  expect(out.depth).toBeCloseTo(0.01) // floor (0.01) and wall (0.01): either is fine…
  expect(world.contact(vec3(0.995, 0.015, 0), 0.02, out)).toBe(true)
  expect(out.normal.x).toBeCloseTo(-1) // …here the wall is deeper (0.015 vs 0.005)
  expect(world.groundDistance!(vec3(0, 2, 0))).toBeCloseTo(2)
})
