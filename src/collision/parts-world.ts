import { type Mesh, Sphere, Vector3 } from 'three'
import type { Contact, FlightWorld, Vec3 } from '../flight'
import { BvhWorld } from './bvh-world'

/** One moving part (a door): its own small BVH, rebaked from its meshes when it moves. */
type Part = {
  /** The part's collidable meshes as they are now; read again at every rebuild. */
  readonly meshes: () => readonly Mesh[]
  bvh: BvhWorld
  sphere: Sphere
}

/**
 * Parts of the scene that move while flying — doors — as a flight world.
 * The static scene is one BVH baked at take-off; a door cannot live in it,
 * or its closed leaf would stay behind as an invisible wall once it opens.
 * Here each part has its own BVH, and `rebuild(key)` rebakes it from the
 * part's current meshes (every frame while it moves: a few hundred
 * triangles, well under a millisecond).
 */
export class PartsWorld implements FlightWorld {
  private readonly parts = new Map<string, Part>()
  private readonly probe: Contact = { normal: { x: 0, y: 0, z: 0 }, depth: 0 }
  private readonly point = new Vector3()

  constructor(parts: Iterable<readonly [key: string, meshes: () => readonly Mesh[]]>) {
    for (const [key, meshes] of parts) {
      const bvh = BvhWorld.fromMeshes(meshes())
      this.parts.set(key, { meshes, bvh, sphere: bvh.bounds.getBoundingSphere(new Sphere()) })
    }
  }

  get size(): number {
    return this.parts.size
  }

  has(key: string): boolean {
    return this.parts.has(key)
  }

  /** Rebake one part from its meshes where they are now. */
  rebuild(key: string): void {
    const part = this.parts.get(key)
    if (!part) return
    part.bvh.dispose()
    part.bvh = BvhWorld.fromMeshes(part.meshes())
    part.bvh.bounds.getBoundingSphere(part.sphere)
  }

  beginFrame(center: Vec3, reach: number): void {
    this.point.set(center.x, center.y, center.z)
    for (const part of this.parts.values()) {
      if (part.sphere.distanceToPoint(this.point) <= reach) part.bvh.beginFrame(center, reach)
    }
  }

  contact(center: Vec3, radius: number, out: Contact): boolean {
    this.point.set(center.x, center.y, center.z)
    let hit = false
    for (const part of this.parts.values()) {
      if (part.sphere.distanceToPoint(this.point) > radius) continue
      if (!part.bvh.contact(center, radius, this.probe) || (hit && this.probe.depth <= out.depth)) continue
      hit = true
      out.depth = this.probe.depth
      out.normal.x = this.probe.normal.x
      out.normal.y = this.probe.normal.y
      out.normal.z = this.probe.normal.z
    }
    return hit
  }

  raycast(origin: Vec3, direction: Vec3, far: number): number {
    let nearest = Number.POSITIVE_INFINITY
    for (const part of this.parts.values()) nearest = Math.min(nearest, part.bvh.raycast(origin, direction, far))
    return nearest
  }

  groundDistance(center: Vec3): number {
    this.point.set(center.x, center.y, center.z)
    let nearest = Number.POSITIVE_INFINITY
    for (const part of this.parts.values()) {
      if (part.sphere.distanceToPoint(this.point) <= 0.5) nearest = Math.min(nearest, part.bvh.groundDistance(center))
    }
    return nearest
  }

  dispose(): void {
    for (const part of this.parts.values()) part.bvh.dispose()
    this.parts.clear()
  }
}
