import { describe, expect, test } from 'bun:test'
import { BoxGeometry, Group, Mesh } from 'three'
import type { Contact } from '../flight'
import { PartsWorld } from './parts-world'

/**
 * A 0.9 × 2 m door leaf hinged at x = 0, closed across the z = 0 plane.
 * Swinging it 90° lays it along the x = 0 wall, out of the opening.
 */
function door() {
  const hinge = new Group()
  const leaf = new Mesh(new BoxGeometry(0.9, 2, 0.04))
  leaf.position.set(0.45, 1, 0)
  hinge.add(leaf)
  return { hinge, meshes: () => [leaf] }
}

const contact = (): Contact => ({ normal: { x: 0, y: 0, z: 0 }, depth: 0 })
// A whoop-sized sphere in the middle of the doorway.
const doorway = { x: 0.45, y: 1, z: 0.03 }

describe('PartsWorld', () => {
  test('a part collides where its meshes are', () => {
    const { meshes } = door()
    const world = new PartsWorld([['door', meshes]])
    world.beginFrame(doorway, 0.1)
    expect(world.contact(doorway, 0.03, contact())).toBe(true)
    expect(world.raycast({ x: 0.45, y: 1, z: 1 }, { x: 0, y: 0, z: -1 }, 2)).toBeCloseTo(0.98, 2)
  })

  test('a moved part keeps its old shape until rebuilt, then follows', () => {
    const { hinge, meshes } = door()
    const world = new PartsWorld([['door', meshes]])
    hinge.rotation.y = -Math.PI / 2 // open
    hinge.updateMatrixWorld(true)
    world.beginFrame(doorway, 0.1)
    expect(world.contact(doorway, 0.03, contact())).toBe(true) // stale: still the closed leaf
    world.rebuild('door')
    world.beginFrame(doorway, 0.1)
    expect(world.contact(doorway, 0.03, contact())).toBe(false) // the doorway is clear
    expect(world.raycast({ x: 0.45, y: 1, z: 1 }, { x: 0, y: 0, z: -1 }, 2)).toBe(Number.POSITIVE_INFINITY)
  })

  test('the deepest contact across parts wins and carries no breakable surface', () => {
    const a = new Mesh(new BoxGeometry(1, 1, 1))
    const b = new Mesh(new BoxGeometry(1, 1, 1))
    b.position.x = 1.04
    const world = new PartsWorld([
      ['a', () => [a]],
      ['b', () => [b]],
    ])
    const out = contact()
    const centre = { x: 0.53, y: 0, z: 0 } // 3 cm off a's face, 1 cm off b's
    world.beginFrame(centre, 0.1)
    expect(world.contact(centre, 0.05, out)).toBe(true)
    expect(out.depth).toBeCloseTo(0.04, 3)
    expect(out.normal.x).toBeCloseTo(-1, 3) // pushed away from b
    expect(out.surface).toBeUndefined()
  })
})
