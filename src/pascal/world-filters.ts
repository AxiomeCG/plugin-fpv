import type { Mesh, Object3D } from 'three'
import { isMaterialInvisible } from '../collision/breakable-world'

/**
 * Scenery you fly through, by object or material name: water, grass and
 * flowers, birds, far-forest billboards, shrubs/hedges/bushes, light pools
 * and soft shadows on the ground, occluders, weather, sky/clouds, and tree canopies.
 */
export const PASS_THROUGH =
  /sea|water|river|grass|flower|bird|impostor|distant-forest|shrub|hedge|bush|occlud|weather|snow|rain|lightning|sky|cloud|fog|pool|shadow|beam|leaves|foliage|canopy/i

/** Helper meshes the host keeps inside solid nodes (boolean cut-outs, collision proxies, hitboxes). */
export const SKIPPED_MESH_RE = /(?:cutout|collision[-_]?mesh|hitbox|proxy|helper)/i

const SCENE_LAYER = 0
const BATCHED_LAYER = 5

/** True only if `object` and every ancestor in its parent chain are visible. */
export function isTreeVisible(object: Object3D): boolean {
  for (let p: Object3D | null = object; p; p = p.parent) {
    if (!p.visible) return false
  }
  return true
}

/**
 * True for Pascal's solid outer-horizon ground disc (`site/renderer.tsx`),
 * tagged `pascalExport: 'strip'` only to stay out of GLB exports.
 */
export function isSolidSiteHorizon(mesh: Mesh): boolean {
  const ud = mesh.userData as { siteGround?: unknown; siteHorizon?: unknown }
  return ud.siteGround === 'solid' && ud.siteHorizon === true
}

/**
 * True when `mesh` belongs to a rendered surface layer (scene or batched wall)
 * and neither it nor any ancestor opts out (`noCollide`, `wallHidden`, `pascalExport: 'strip'`).
 */
export function isRenderedSurface(mesh: Mesh): boolean {
  if (!mesh.layers.isEnabled(SCENE_LAYER) && !mesh.layers.isEnabled(BATCHED_LAYER)) return false
  if ((mesh.userData as { wallHidden?: boolean }).wallHidden === true) return false
  const horizonSolid = isSolidSiteHorizon(mesh)
  for (let p: Object3D | null = mesh; p; p = p.parent) {
    const ud = p.userData as { noCollide?: boolean; pascalExport?: string }
    if (ud.noCollide) return false
    if (ud.pascalExport === 'strip' && !(horizonSolid && p === mesh)) return false
  }
  return true
}

/**
 * Meshes that must never collide: helpers, hitboxes whose material is
 * invisible (Pascal windows carry full-size ones — they would turn every open
 * window into a wall), and presentation-only backdrops.
 */
export function isNonSolid(mesh: Mesh): boolean {
  return (
    SKIPPED_MESH_RE.test(mesh.name) ||
    isMaterialInvisible(mesh) ||
    ((mesh.userData as { pascalExport?: string }).pascalExport === 'strip' && !isSolidSiteHorizon(mesh))
  )
}
