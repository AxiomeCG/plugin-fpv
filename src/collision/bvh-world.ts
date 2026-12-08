import {
  type Box3,
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  type InstancedMesh,
  Matrix4,
  type Mesh,
  type Object3D,
  Ray,
  Triangle,
  Vector3,
} from 'three'
import { type HitPointInfo, MeshBVH } from 'three-mesh-bvh'
import type { Contact, FlightWorld, Vec3 } from '../flight'
import { isSingleMaterialInvisible } from './breakable-world'

/** Ground-effect probe length: nothing below this matters to a 5" prop. */
const GROUND_PROBE = 0.5

/**
 * The flight world backed by a three-mesh-bvh over static, world-space
 * triangles — the same library Pascal already uses for first-person walking.
 *
 * Collision is sphere vs closest triangle point. `beginFrame` runs one query
 * with the frame's full reach as a broad phase; when nothing is within reach
 * the ~5 000 per-second sphere queries of the fixed step become free.
 */
export class BvhWorld implements FlightWorld {
  private near = true
  private readonly hit: HitPointInfo = { point: new Vector3(), distance: 0, faceIndex: 0 }
  private readonly p = new Vector3()
  private readonly ray = new Ray(new Vector3(), new Vector3(0, -1, 0))
  private readonly tri = new Triangle()
  private readonly faceNormal = new Vector3()

  constructor(readonly bvh: MeshBVH) {}

  /**
   * Bake the world-space geometry of `roots` (visible meshes only) into one
   * BVH. The positions are copied into a fresh geometry, so building the BVH
   * never reorders a host's own index buffers. `accept` can drop meshes a host
   * uses for helpers (cut-outs, selection proxies).
   */
  static fromObjects(roots: readonly Object3D[], accept: (mesh: Mesh) => boolean = () => true): BvhWorld {
    const meshes: Mesh[] = []
    for (const root of roots) {
      root.traverseVisible((object) => {
        const mesh = object as Mesh
        if (mesh.isMesh && !mesh.userData.noCollide && accept(mesh)) meshes.push(mesh)
      })
    }
    return BvhWorld.fromMeshes(meshes)
  }

  /**
   * Bake exactly these meshes (no traversal) into one world-space BVH.
   * Instanced meshes contribute every instance; drawRange, invisible material
   * groups, and degenerate/zero-scale triangles are skipped so placeholder and
   * interaction meshes never become phantom colliders.
   */
  static fromMeshes(meshes: readonly Mesh[]): BvhWorld {
    const positions: number[] = []
    const va = new Vector3()
    const vb = new Vector3()
    const vc = new Vector3()
    const ab = new Vector3()
    const ac = new Vector3()
    const cross = new Vector3()
    const instance = new Matrix4()
    const world = new Matrix4()
    const ranges: Array<[number, number]> = []

    for (const mesh of meshes) {
      mesh.updateWorldMatrix(true, false)
      const geometry = mesh.geometry
      const position = geometry?.getAttribute('position')
      if (!position) continue
      const index = geometry.getIndex()
      const totalCount = index ? index.count : position.count
      const drawStart = Math.max(0, geometry.drawRange.start)
      const drawEnd = Number.isFinite(geometry.drawRange.count)
        ? Math.min(totalCount, drawStart + Math.max(0, geometry.drawRange.count))
        : totalCount
      if (drawEnd - drawStart < 3) continue

      ranges.length = 0
      const material = mesh.material
      if (Array.isArray(material)) {
        if (geometry.groups.length > 0) {
          for (const g of geometry.groups) {
            if (isSingleMaterialInvisible(material[g.materialIndex ?? 0])) continue
            const rStart = Math.max(drawStart, g.start)
            const rEnd = Math.min(drawEnd, g.start + g.count)
            if (rEnd - rStart >= 3) ranges.push([rStart, rEnd])
          }
        } else {
          if (material.length === 0 || material.every(isSingleMaterialInvisible)) continue
          ranges.push([drawStart, drawEnd])
        }
      } else {
        if (material && isSingleMaterialInvisible(material)) continue
        ranges.push([drawStart, drawEnd])
      }
      if (ranges.length === 0) continue

      const instanced = mesh as unknown as InstancedMesh
      const copies = instanced.isInstancedMesh ? instanced.count : 1
      for (let c = 0; c < copies; c++) {
        if (instanced.isInstancedMesh) {
          instanced.getMatrixAt(c, instance)
          world.multiplyMatrices(mesh.matrixWorld, instance)
        } else {
          world.copy(mesh.matrixWorld)
        }
        for (const [rStart, rEnd] of ranges) {
          for (let i = rStart; i + 2 < rEnd; i += 3) {
            va.fromBufferAttribute(position, index ? index.getX(i) : i).applyMatrix4(world)
            vb.fromBufferAttribute(position, index ? index.getX(i + 1) : i + 1).applyMatrix4(world)
            vc.fromBufferAttribute(position, index ? index.getX(i + 2) : i + 2).applyMatrix4(world)
            ab.subVectors(vb, va)
            ac.subVectors(vc, va)
            cross.crossVectors(ab, ac)
            if (cross.lengthSq() < 1e-12) continue
            positions.push(va.x, va.y, va.z, vb.x, vb.y, vb.z, vc.x, vc.y, vc.z)
          }
        }
      }
    }
    // An empty scene still needs a valid BVH: one degenerate triangle far below.
    if (positions.length === 0) positions.push(0, -1e6, 0, 0, -1e6, 0, 0, -1e6, 0)
    const merged = new BufferGeometry()
    merged.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3))
    return new BvhWorld(new MeshBVH(merged, { maxDepth: 64 }))
  }

  /** World-space bounds of everything baked in. */
  get bounds(): Box3 {
    const geometry = this.bvh.geometry
    if (!geometry.boundingBox) geometry.computeBoundingBox()
    return geometry.boundingBox!
  }

  beginFrame(center: Vec3, reach: number): void {
    this.p.set(center.x, center.y, center.z)
    const hit = this.bvh.closestPointToPoint(this.p, this.hit, 0, reach)
    this.near = hit !== null && hit.distance <= reach
  }

  contact(center: Vec3, radius: number, out: Contact): boolean {
    if (!this.near) return false
    this.p.set(center.x, center.y, center.z)
    const hit = this.bvh.closestPointToPoint(this.p, this.hit, 0, radius)
    if (!hit || hit.distance >= radius) return false
    const n = out.normal
    if (hit.distance > 1e-6) {
      n.x = (this.p.x - hit.point.x) / hit.distance
      n.y = (this.p.y - hit.point.y) / hit.distance
      n.z = (this.p.z - hit.point.z) / hit.distance
    } else {
      // Centre exactly on the surface: the only direction left is the face's.
      // Winding decides the side, so this trusts outward-facing triangles.
      this.triangleNormal(hit.faceIndex)
      n.x = this.faceNormal.x
      n.y = this.faceNormal.y
      n.z = this.faceNormal.z
    }
    // The closest-point normal also resolves a centre that went INTO a thick
    // wall: it points out of the nearest face, which at 1 kHz is the entry face.
    // A paper-thin surface can still be tunnelled if a sphere moves more than
    // its radius in one 1 ms step (> 18 m/s for a whoop duct); Pascal walls and
    // slabs have thickness, so that needs half a wall per step instead.
    out.depth = radius - hit.distance
    return true
  }

  raycast(origin: Vec3, direction: Vec3, far: number): number {
    const ray = new Ray(new Vector3(origin.x, origin.y, origin.z), new Vector3(direction.x, direction.y, direction.z))
    const hit = this.bvh.raycastFirst(ray, DoubleSide, 0, far)
    return hit ? hit.distance : Number.POSITIVE_INFINITY
  }

  groundDistance(center: Vec3): number {
    this.ray.origin.set(center.x, center.y, center.z)
    const hit = this.bvh.raycastFirst(this.ray, DoubleSide, 0, GROUND_PROBE)
    return hit ? hit.distance : Infinity
  }

  dispose(): void {
    this.bvh.geometry.dispose()
  }

  private triangleNormal(faceIndex: number): void {
    const geometry = this.bvh.geometry
    const position = geometry.getAttribute('position')
    const index = geometry.getIndex()
    const i0 = index ? index.getX(faceIndex * 3) : faceIndex * 3
    const i1 = index ? index.getX(faceIndex * 3 + 1) : faceIndex * 3 + 1
    const i2 = index ? index.getX(faceIndex * 3 + 2) : faceIndex * 3 + 2
    this.tri.a.fromBufferAttribute(position, i0)
    this.tri.b.fromBufferAttribute(position, i1)
    this.tri.c.fromBufferAttribute(position, i2)
    this.tri.getNormal(this.faceNormal)
  }
}
