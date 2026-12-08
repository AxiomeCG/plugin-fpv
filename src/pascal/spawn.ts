import { type Object3D, Quaternion, Vector3 } from 'three'
import { type Vec3, vec3 } from '../flight'
import type { Spawn } from '../runtime/session'
import type { SceneWorld } from './scene-world'

export type SpawnCandidate = {
  id: string
  name: string
  position: Vec3
  heading: number
  visible: boolean
}

type RawSpawnNode = {
  id: string
  type: string
  name?: unknown
  position?: unknown
  rotation?: unknown
  visible?: unknown
}

function isSpawnNode(value: unknown): value is RawSpawnNode {
  if (!value || typeof value !== 'object') return false
  const v = value as Record<string, unknown>
  return v.type === 'spawn' && typeof v.id === 'string'
}

/**
 * Find all placed `spawn` nodes in the Pascal scene, deterministically sorted by
 * node id (matching Pascal's own first-person walkthrough spawn selection).
 */
export function findSceneSpawns(
  nodes: Readonly<Record<string, unknown>>,
  registryNodes: ReadonlyMap<string, Object3D>,
): SpawnCandidate[] {
  const spawnNodes = Object.values(nodes)
    .filter(isSpawnNode)
    .sort((a, b) => a.id.localeCompare(b.id))

  const worldPos = new Vector3()
  const worldQuat = new Quaternion()
  const forward = new Vector3()

  return spawnNodes.map((node) => {
    const obj = registryNodes.get(node.id)
    let position: Vec3
    let heading: number
    if (obj) {
      obj.updateWorldMatrix(true, false)
      obj.getWorldPosition(worldPos)
      obj.getWorldQuaternion(worldQuat)
      // Spawn arrow in Pascal's SpawnVisual points along local -Z.
      forward.set(0, 0, -1).applyQuaternion(worldQuat)
      position = vec3(worldPos.x, worldPos.y, worldPos.z)
      heading = Math.atan2(-forward.x, -forward.z)
    } else {
      const p = Array.isArray(node.position) ? node.position : [0, 0, 0]
      position = vec3(
        typeof p[0] === 'number' ? p[0] : 0,
        typeof p[1] === 'number' ? p[1] : 0,
        typeof p[2] === 'number' ? p[2] : 0,
      )
      heading = typeof node.rotation === 'number' ? node.rotation : 0
    }

    return {
      id: node.id,
      name: typeof node.name === 'string' && node.name.trim() ? node.name.trim() : 'Spawn point',
      position,
      heading,
      visible: node.visible !== false,
    }
  })
}

/**
 * Resolve takeoff pad & heading:
 *  - when `preferSpawnPoint` is true and the scene has at least one spawn node,
 *    take off cleanly from the placed Spawn point facing its arrow orientation;
 *  - otherwise take off on clear ground near the editor camera target.
 */
export function resolveFlightSpawn(opts: {
  spawns: readonly SpawnCandidate[]
  preferSpawnPoint: boolean
  scene: Pick<SceneWorld, 'clearGroundNear' | 'groundBelow'>
  cameraTarget: Vec3
  cameraQuaternion: Quaternion
}): { spawn: Spawn; usedSpawnPoint: boolean } {
  if (opts.preferSpawnPoint && opts.spawns.length > 0) {
    const chosen = opts.spawns.find((s) => s.visible) ?? opts.spawns[0]!
    const hit = opts.scene.groundBelow({
      x: chosen.position.x,
      y: chosen.position.y + 0.5,
      z: chosen.position.z,
    })
    const pad = hit && Math.abs(hit.y - chosen.position.y) <= 0.5 ? hit : chosen.position
    return {
      spawn: {
        position: vec3(pad.x, pad.y + 0.05, pad.z),
        heading: chosen.heading,
      },
      usedSpawnPoint: true,
    }
  }

  const ground = opts.scene.clearGroundNear(opts.cameraTarget)
  const forward = new Vector3(0, 0, -1).applyQuaternion(opts.cameraQuaternion)
  return {
    spawn: {
      position: vec3(ground.x, ground.y + 0.05, ground.z),
      heading: Math.atan2(-forward.x, -forward.z),
    },
    usedSpawnPoint: false,
  }
}
