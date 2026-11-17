import { type AnyNodeId, sceneRegistry } from '@pascal-app/core'
import { DoubleSide, type InstancedMesh, type Material, type Mesh, type Object3D, Ray, Sphere, Vector3 } from 'three'
import { type BreakableWorld, breakableGlass, isGlassLike, isMaterialInvisible } from '../collision/breakable-world'
import { BvhWorld } from '../collision/bvh-world'
import { compositeWorld } from '../collision/composite-world'
import { floorWorld } from '../collision/simple-worlds'
import type { FlightWorld, Vec3 } from '../flight'
import { isOperableDoor, SceneDoors } from './doors'

/**
 * Node kinds a drone can hit. Each contributes only its OWN meshes (see
 * `ownMeshes`), so `site` brings the terrain without dragging in the
 * buildings, zones and guides nested in it. Scans are in — flying LiDAR
 * captures of real sites is the point — but only draw (and so only collide)
 * while the viewer's "show scans" is on. `trees:tree` is the Nature plugin.
 * Environment ground cover and water are deliberately absent: you fly
 * through grass and over ponds.
 */
export const SOLID_KINDS = [
  'site',
  'wall',
  'slab',
  'ceiling',
  'roof',
  'roof-segment',
  'stair',
  'stair-segment',
  'column',
  'door',
  'window',
  'skylight',
  'dormer',
  'chimney',
  'elevator',
  'fence',
  'block',
  'item',
  'procedural-item',
  'imported-mesh',
  'shelf',
  'cabinet',
  'solar-panel',
  'duct-segment',
  'duct-fitting',
  'pipe-segment',
  'pipe-fitting',
  'hvac-equipment',
  'scan',
  'trees:tree',
] as const

/** Kinds whose glass-like sub-meshes break instead of blocking (panes, glass furniture). Operable doors are handled whole by `SceneDoors`. */
const GLASS_KINDS = new Set<string>(['window', 'door', 'skylight', 'item', 'procedural-item', 'cabinet', 'shelf'])

/**
 * Where plugins draw scenery that is not scene nodes: the Environment
 * plugin's surroundings (exterior terrain and its ground replacement,
 * neighbour houses, street trees, fences, parked cars, roads, boulders).
 */
const SCENERY_ROOTS = ['environment-surroundings-root']

/**
 * Scenery you fly through, by object or material name: water, grass and
 * flowers, birds, far-forest billboards, light pools and soft shadows on the
 * ground, and tree canopies (their trunks stay solid).
 */
const PASS_THROUGH = /sea|water|river|grass|flower|bird|impostor|pool|shadow|beam|leaves|foliage|canopy/i

/**
 * Scenery wholly farther than this from the site's origin (m) stays out of
 * the collision world: the skyline ring and far forests are kilometres of
 * triangles no drone reaches on one pack.
 */
const SCENERY_REACH = 600

/** Helper meshes the host keeps inside solid nodes (boolean cut-outs, collision proxies). */
const SKIPPED_MESH_NAMES = new Set(['cutout', 'collision-mesh'])

export type SolidRoot = { id: AnyNodeId; object: Object3D; kind: string }

/**
 * Have all catalog items finished loading their models? Items are GLBs loaded
 * after the scene mounts (`userData.itemModelSettled` flips when done); a
 * flight world baked before that would miss them — furniture you fly through,
 * windows that are neither glass nor wall.
 */
export function itemsSettled(): boolean {
  for (const id of sceneRegistry.byType.item ?? []) {
    const root = sceneRegistry.nodes.get(id)
    if (root && (root.userData as { itemModelSettled?: boolean }).itemModelSettled === false) return false
  }
  return true
}

/**
 * Is this Pascal mesh a glass pane? Parametric windows tag their panes with
 * `userData.slotId = 'glass'`. Catalog items (windows, glass doors) are
 * GLBs whose pane material is named "glass"; the item renderer swaps it for a
 * shared transparent glass — but in the editor's monochrome shading every
 * material becomes the same opaque clay. The authored material survives in
 * `userData.pascalItemMaterialCapture`, so trust its name first, then fall
 * back to "looks like glass" (parametric windows, coloured mode).
 */
function isPaneGlass(mesh: Mesh, rootKind: string): boolean {
  // Parametric windows (and doors) tag each part with its paint slot.
  const slot = (mesh.userData as { slotId?: unknown }).slotId
  if (slot === 'glass') return true
  if (Array.isArray(slot) && slot.length > 0 && slot.every((s) => s === 'glass')) return true
  const captured = (mesh.userData as { pascalItemMaterialCapture?: { authoredMaterials?: Material | Material[] } })
    .pascalItemMaterialCapture
  const authored = captured?.authoredMaterials
  const list = Array.isArray(authored) ? authored : authored ? [authored] : []
  if (list.length > 0) return list.every((m) => m?.name?.toLowerCase() === 'glass')
  // No authored record: only trust transparency on kinds that carry glazing
  // (a wall in a see-through display mode is not a window).
  return GLASS_KINDS.has(rootKind) && isGlassLike(mesh)
}

/** Registered roots of the solid kinds. */
export function solidRoots(): SolidRoot[] {
  const roots: SolidRoot[] = []
  for (const kind of SOLID_KINDS) {
    for (const id of sceneRegistry.byType[kind] ?? []) {
      const object = sceneRegistry.nodes.get(id)
      if (object) roots.push({ id: id as AnyNodeId, object, kind })
    }
  }
  return roots
}

/**
 * A node's own visible meshes: its subtree, stopping at any child that is
 * another registered node's root (a wall's hosted windows, a site's
 * buildings). Every mesh is claimed by exactly one node — no double
 * geometry, and a hosted window's glass is judged as the window's.
 */
function ownMeshes(root: Object3D, registered: ReadonlySet<Object3D>, out: Mesh[]): void {
  const walk = (object: Object3D) => {
    if (!object.visible) return
    const mesh = object as Mesh
    if (mesh.isMesh) out.push(mesh)
    for (const child of object.children) if (!registered.has(child)) walk(child)
  }
  walk(root)
}

function materialNames(mesh: Mesh): string {
  const material = mesh.material
  return (Array.isArray(material) ? material : [material]).map((m) => m?.name ?? '').join(' ')
}

/**
 * The solid meshes of the plugin scenery under `scene` (see `SCENERY_ROOTS`):
 * visible, and not something you fly through.
 */
export function sceneryMeshes(scene: Object3D): Mesh[] {
  const out: Mesh[] = []
  const sphere = new Sphere()
  const inReach = (mesh: Mesh) => {
    const instanced = mesh as unknown as InstancedMesh
    if (instanced.isInstancedMesh) {
      if (!instanced.boundingSphere) instanced.computeBoundingSphere()
      sphere.copy(instanced.boundingSphere!)
    } else {
      if (!mesh.geometry.boundingSphere) mesh.geometry.computeBoundingSphere()
      sphere.copy(mesh.geometry.boundingSphere!)
    }
    mesh.updateWorldMatrix(true, false)
    sphere.applyMatrix4(mesh.matrixWorld)
    return sphere.center.length() - sphere.radius < SCENERY_REACH
  }
  const walk = (object: Object3D) => {
    if (!object.visible || PASS_THROUGH.test(object.name)) return
    const mesh = object as Mesh
    const solid = mesh.isMesh && !mesh.userData.noCollide && !isNonSolid(mesh) && !PASS_THROUGH.test(materialNames(mesh))
    if (solid && inReach(mesh)) out.push(mesh)
    for (const child of object.children) walk(child)
  }
  for (const name of SCENERY_ROOTS) for (const root of scene.getObjectsByProperty('name', name)) walk(root)
  return out
}

/**
 * Meshes that must never collide: helpers, hitboxes whose material is
 * invisible (Pascal windows carry full-size ones — they would turn every open
 * window into a wall), and presentation-only backdrops.
 */
function isNonSolid(mesh: Mesh): boolean {
  return SKIPPED_MESH_NAMES.has(mesh.name) || isMaterialInvisible(mesh) || (mesh.userData as { pascalExport?: string }).pascalExport === 'strip'
}

export type SceneWorld = {
  world: FlightWorld
  bvh: BvhWorld
  /** Window glass and other panes that break. */
  glass: BreakableWorld
  /** Doors: their own collision, following the leaves as they open and close. */
  doors: SceneDoors
  /** Plugin scenery meshes baked in (Environment surroundings), for the dev trace. */
  scenery: number
  /** Surface below `from` (straight down), or null when there is none. */
  groundBelow(from: Vec3): Vec3 | null
  /**
   * Take-off spot: the ground under `target` if a drone-sized bubble above it
   * is clear, else the nearest clear ground on a spiral around it — the orbit
   * target often sits right on a wall or inside a piece of furniture.
   */
  clearGroundNear(target: Vec3): Vec3
  dispose(): void
}

/**
 * Snapshot the scene into a flight world: every solid node's own visible
 * meshes baked into one BVH (terrain included), glass panes as breakable
 * surfaces, doors as parts that move, plus a fallback floor under everything
 * so leaving the site does not mean falling forever. `scene` (the viewer's
 * three.js scene) adds plugin scenery that is not scene nodes — the
 * Environment surroundings, whose ground replaces the site's. A snapshot —
 * edits made while flying are not seen until the next take-off (door swings
 * are).
 * Glazed doors are solid, not breakable: their panes move with the leaf.
 * `breakSpeed` (m/s) is read at every hit on glass.
 */
export function buildSceneWorld(breakSpeed: () => number, scene?: Object3D): SceneWorld {
  const registered = new Set<Object3D>(sceneRegistry.nodes.values())
  const solid: Mesh[] = []
  const panes: Mesh[] = []
  const own: Mesh[] = []
  const doors: { id: AnyNodeId; root: Object3D; meshes: () => Mesh[] }[] = []
  const collidable = (root: Object3D) => {
    const out: Mesh[] = []
    ownMeshes(root, registered, out)
    return out.filter((mesh) => !mesh.userData.noCollide && !isNonSolid(mesh))
  }
  for (const { id, object, kind } of solidRoots()) {
    if (kind === 'door' && isOperableDoor(id)) {
      doors.push({ id, root: object, meshes: () => collidable(object) })
      continue
    }
    own.length = 0
    ownMeshes(object, registered, own)
    for (const mesh of own) {
      if (mesh.userData.noCollide || isNonSolid(mesh)) continue
      if (isPaneGlass(mesh, kind)) panes.push(mesh)
      else solid.push(mesh)
    }
  }
  const scenery = scene ? sceneryMeshes(scene) : []
  solid.push(...scenery)
  const bvh = BvhWorld.fromMeshes(solid)
  const glass = breakableGlass(panes, breakSpeed)
  const sceneDoors = new SceneDoors(doors)
  // Fallback floor just under the lowest geometry: y = 0 for a flat site,
  // lower where terrain is sculpted (ponds and rivers dig below zero).
  const lowest = solid.length > 0 ? Math.min(0, bvh.bounds.min.y) : 0
  const ray = new Ray(new Vector3(), new Vector3(0, -1, 0))
  const world = compositeWorld([bvh, glass, sceneDoors.world, floorWorld(lowest - 0.05)])
  const surfaceBelow = (from: Vec3): Vec3 | null => {
    ray.origin.set(from.x, from.y, from.z)
    const hit = bvh.bvh.raycastFirst(ray, DoubleSide, 0, 1000)
    return hit ? { x: hit.point.x, y: hit.point.y, z: hit.point.z } : null
  }
  const groundBelow = (from: Vec3): Vec3 | null => surfaceBelow(from) ?? (from.y > 0 ? { x: from.x, y: 0, z: from.z } : null)
  // Take-off ground under (x, z): from just above the target — indoors that
  // finds the floor, not the ceiling or roof (both are thin sheets, so no
  // "is something above me" test tells them from a hillside). Only when that
  // finds nothing at all — the probe started inside raised terrain, which is
  // a single sheet — look again from high above.
  const groundAt = (x: number, z: number, targetY: number): Vec3 =>
    surfaceBelow({ x, y: targetY + 1.5, z }) ?? surfaceBelow({ x, y: targetY + 300, z }) ?? { x, y: 0, z }
  const contact = { normal: { x: 0, y: 0, z: 0 }, depth: 0 }
  const clearance = 0.4
  const isClear = (ground: Vec3) => {
    const bubble = { x: ground.x, y: ground.y + clearance + 0.05, z: ground.z }
    world.beginFrame?.(bubble, clearance)
    return !world.contact(bubble, clearance, contact)
  }
  return {
    bvh,
    glass,
    doors: sceneDoors,
    scenery: scenery.length,
    world,
    groundBelow,
    clearGroundNear(target) {
      for (let r = 0; r <= 15; r += 0.5) {
        const steps = r === 0 ? 1 : Math.ceil((2 * Math.PI * r) / 0.5)
        for (let k = 0; k < steps; k++) {
          const a = (k / steps) * Math.PI * 2
          const x = target.x + Math.cos(a) * r
          const z = target.z + Math.sin(a) * r
          const ground = groundAt(x, z, target.y)
          if (isClear(ground)) return ground
        }
      }
      return groundAt(target.x, target.z, target.y)
    },
    dispose: () => {
      glass.restoreAll() // the host's panes must be visible again after landing
      glass.dispose()
      sceneDoors.dispose() // and its doors as the project has them
      bvh.dispose()
    },
  }
}
