import { describe, expect, test } from 'bun:test'
import { Group, Object3D, Quaternion } from 'three'
import { vec3 } from '../flight'
import { findSceneSpawns, resolveFlightSpawn } from './spawn'

describe('Pascal spawn point resolution', () => {
  test('reads world position and heading from mounted spawn Object3D in a rotated building/level', () => {
    const parent = new Group()
    parent.position.set(10, 3, -5)
    parent.rotation.y = Math.PI / 2

    const spawnObj = new Object3D()
    spawnObj.position.set(2, 0, 1)
    spawnObj.rotation.y = Math.PI / 4
    parent.add(spawnObj)

    const registry = new Map<string, Object3D>([
      ['spawn_b', spawnObj],
      ['spawn_a', new Object3D()],
    ])
    const nodes = {
      spawn_b: { id: 'spawn_b', type: 'spawn', name: 'Courtyard Pad', position: [2, 0, 1], rotation: 0 },
      spawn_a: { id: 'spawn_a', type: 'spawn', position: [0, 0, 0], rotation: 1.2 },
      wall_1: { id: 'wall_1', type: 'wall' },
    }

    const found = findSceneSpawns(nodes, registry)
    expect(found.map((s) => s.id)).toEqual(['spawn_a', 'spawn_b'])
    const b = found[1]!
    // Parent at (10, 3, -5) rotated +90 deg around Y maps local (2, 0, 1) -> world (11, 3, -7)
    expect(b.position.x).toBeCloseTo(11, 4)
    expect(b.position.y).toBeCloseTo(3, 4)
    expect(b.position.z).toBeCloseTo(-7, 4)
    // Combined yaw 90 deg + 45 deg = 135 deg
    expect(b.heading).toBeCloseTo((3 * Math.PI) / 4, 4)
  })

  test('falls back to node position/rotation when Object3D is not mounted', () => {
    const nodes = {
      spawn_1: { id: 'spawn_1', type: 'spawn', position: [4, 1.5, -2], rotation: -0.8 },
    }
    const found = findSceneSpawns(nodes, new Map())
    expect(found).toHaveLength(1)
    expect(found[0]!.position).toEqual(vec3(4, 1.5, -2))
    expect(found[0]!.heading).toBe(-0.8)
  })

  test('resolveFlightSpawn uses spawn point when preferred and snaps near floor', () => {
    const world = {
      clearGroundNear: () => vec3(99, 0, 99),
      groundBelow: () => vec3(4, 1.48, -2),
    }
    const res = resolveFlightSpawn({
      spawns: [{ id: 'spawn_1', name: 'Pad', position: vec3(4, 1.5, -2), heading: 1.1, visible: true }],
      preferSpawnPoint: true,
      scene: world,
      cameraTarget: vec3(0, 0, 0),
      cameraQuaternion: new Quaternion(),
    })
    expect(res.usedSpawnPoint).toBe(true)
    expect(res.spawn.position.x).toBe(4)
    expect(res.spawn.position.y).toBeCloseTo(1.53, 4)
    expect(res.spawn.position.z).toBe(-2)
    expect(res.spawn.heading).toBe(1.1)
  })

  test('resolveFlightSpawn falls back to camera target when preferSpawnPoint is false', () => {
    const world = {
      clearGroundNear: () => vec3(7, 0.2, 8),
      groundBelow: () => vec3(4, 1.5, -2),
    }
    const res = resolveFlightSpawn({
      spawns: [{ id: 'spawn_1', name: 'Pad', position: vec3(4, 1.5, -2), heading: 1.1, visible: true }],
      preferSpawnPoint: false,
      scene: world,
      cameraTarget: vec3(6, 0, 6),
      cameraQuaternion: new Quaternion(),
    })
    expect(res.usedSpawnPoint).toBe(false)
    expect(res.spawn.position.x).toBe(7)
    expect(res.spawn.position.y).toBeCloseTo(0.25, 4)
    expect(res.spawn.position.z).toBe(8)
    expect(res.spawn.heading).toBeCloseTo(0, 4)
  })
})
