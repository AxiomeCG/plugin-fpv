import { Box3, type Material, type Mesh, Sphere, Vector3 } from 'three'
import type { Contact, FlightWorld, Impact, Vec3 } from '../flight'
import { shatterEvents } from '../fx/events'
import { BvhWorld } from './bvh-world'

/** One breakable pane: its own small BVH, so it can leave the world alone. */
export type Pane = {
  id: number
  mesh: Mesh
  /** World-space bounds, for the broad phase and for spawning shards. */
  box: Box3
  intact: boolean
  bvh: BvhWorld
  sphere: Sphere
}

export type BreakableOptions = {
  /** Impact speed into the pane that breaks it, m/s. Read at every hit. */
  breakSpeed: () => number
  /** The pane gave way: hide it, spawn shards, play a sound. */
  onShatter: (pane: Pane, impact: Impact) => void
  /** The pane is back (reset): show it again. */
  onRestore?: (pane: Pane) => void
}

/**
 * Window glass as a flight world: solid like anything else until something
 * hits it fast enough, then gone. Contacts carry the pane id in
 * `contact.surface`, and the sim calls `shatter` to ask whether it breaks.
 */
export class BreakableWorld implements FlightWorld {
  readonly panes: Pane[]
  private readonly probe: Contact = { normal: { x: 0, y: 0, z: 0 }, depth: 0 }
  private readonly point = new Vector3()

  constructor(
    meshes: readonly Mesh[],
    private readonly options: BreakableOptions,
  ) {
    this.panes = meshes.map((mesh, id) => {
      mesh.updateWorldMatrix(true, false)
      const box = new Box3().setFromObject(mesh)
      return { id, mesh, box, intact: true, bvh: BvhWorld.fromObjects([mesh]), sphere: box.getBoundingSphere(new Sphere()) }
    })
  }

  beginFrame(center: Vec3, reach: number): void {
    this.point.set(center.x, center.y, center.z)
    for (const pane of this.panes) {
      if (pane.intact && pane.sphere.distanceToPoint(this.point) <= reach) pane.bvh.beginFrame(center, reach)
    }
  }

  contact(center: Vec3, radius: number, out: Contact): boolean {
    this.point.set(center.x, center.y, center.z)
    let hit = false
    for (const pane of this.panes) {
      if (!pane.intact || pane.sphere.distanceToPoint(this.point) > radius) continue
      if (!pane.bvh.contact(center, radius, this.probe) || (hit && this.probe.depth <= out.depth)) continue
      hit = true
      out.depth = this.probe.depth
      out.normal.x = this.probe.normal.x
      out.normal.y = this.probe.normal.y
      out.normal.z = this.probe.normal.z
      out.surface = pane.id
    }
    return hit
  }

  shatter(surface: number, impact: Impact): boolean {
    const pane = this.panes[surface]
    if (!pane?.intact || impact.speed < this.options.breakSpeed()) return false
    pane.intact = false
    this.options.onShatter(pane, impact)
    return true
  }

  raycast(origin: Vec3, direction: Vec3, far: number): number {
    let nearest = Number.POSITIVE_INFINITY
    for (const pane of this.panes) if (pane.intact) nearest = Math.min(nearest, pane.bvh.raycast(origin, direction, far))
    return nearest
  }

  /** Put every pane back (a reset, or landing). */
  restoreAll(onRestore: ((pane: Pane) => void) | undefined = this.options.onRestore): void {
    for (const pane of this.panes) {
      if (pane.intact) continue
      pane.intact = true
      onRestore?.(pane)
    }
  }

  reset(): void {
    this.restoreAll()
  }

  dispose(): void {
    for (const pane of this.panes) pane.bvh.dispose()
  }
}

/**
 * Is this mesh glass? Transparent with opacity under 0.95, or physically
 * transmissive (same test plugin-boots uses to find window panes).
 */
export function isGlassLike(mesh: Mesh): boolean {
  const material = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material
  if (!material) return false
  const m = material as { transparent?: boolean; opacity?: number; transmission?: number }
  return Boolean((m.transparent && (m.opacity ?? 1) < 0.95) || (m.transmission ?? 0) > 0.2)
}

/** Is a single material slot invisible (hidden, zero color write, or zero opacity)? */
export function isSingleMaterialInvisible(material: Material | null | undefined): boolean {
  if (!material || material.visible === false || material.colorWrite === false) return true
  const m = material as { transparent?: boolean; opacity?: number }
  return Boolean(m.transparent && (m.opacity ?? 1) <= 0.01)
}

/**
 * Meshes that draw nothing: every material flagged invisible. Pascal windows
 * carry full-size interaction hitboxes like this — collide with them and an
 * open window becomes a wall.
 */
export function isMaterialInvisible(mesh: Mesh): boolean {
  const material = mesh.material
  if (Array.isArray(material)) return material.length === 0 || material.every(isSingleMaterialInvisible)
  return isSingleMaterialInvisible(material)
}

/**
 * Breakable glass with the standard effects: the pane mesh hides when it
 * breaks (and shows again on reset), and a shatter event goes out for the
 * shards and the sound. `breakSpeed` is read at every hit, so a settings
 * change applies mid-flight; return Infinity to make glass unbreakable.
 */
export function breakableGlass(meshes: readonly Mesh[], breakSpeed: () => number): BreakableWorld {
  return new BreakableWorld(meshes, {
    breakSpeed,
    onShatter(pane, impact) {
      pane.mesh.visible = false
      shatterEvents.emit({
        min: { x: pane.box.min.x, y: pane.box.min.y, z: pane.box.min.z },
        max: { x: pane.box.max.x, y: pane.box.max.y, z: pane.box.max.z },
        normal: impact.normal,
        velocity: impact.velocity,
        energy: impact.energy,
      })
    },
    onRestore(pane) {
      pane.mesh.visible = true
    },
  })
}
