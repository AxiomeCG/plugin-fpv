import type { Contact, FlightWorld, Vec3 } from '../flight'

/** Open sky: nothing to hit. */
export const EMPTY_WORLD: FlightWorld = {
  contact: () => false,
}

/** An infinite horizontal floor at `height`. */
export function floorWorld(height = 0): FlightWorld {
  return {
    contact(center: Vec3, radius: number, out: Contact): boolean {
      const depth = radius - (center.y - height)
      if (depth <= 0) return false
      out.normal.x = 0
      out.normal.y = 1
      out.normal.z = 0
      out.depth = depth
      return true
    },
    groundDistance: (center: Vec3) => (center.y >= height ? center.y - height : Infinity),
    raycast(origin: Vec3, direction: Vec3, far: number) {
      if (direction.y >= 0 || origin.y < height) return Infinity
      const t = (height - origin.y) / direction.y
      return t <= far ? t : Infinity
    },
  }
}

/**
 * The inside of an axis-aligned box (floor, ceiling, four walls). Reports the
 * deepest face contact, which is what a sphere in a room corner needs to slide
 * out along one face at a time.
 */
const AXES = ['x', 'y', 'z'] as const

export function boxRoomWorld(min: Vec3, max: Vec3): FlightWorld {
  return {
    raycast(origin, direction, far) {
      let distance = Infinity
      for (const axis of AXES) {
        const d = direction[axis]
        if (d !== 0) distance = Math.min(distance, ((d > 0 ? max : min)[axis] - origin[axis]) / d)
      }
      return distance >= 0 && distance <= far ? distance : Infinity
    },
    contact(c: Vec3, r: number, out: Contact): boolean {
      let best = 0
      const test = (depth: number, nx: number, ny: number, nz: number) => {
        if (depth > best) {
          best = depth
          out.normal.x = nx
          out.normal.y = ny
          out.normal.z = nz
          out.depth = depth
        }
      }
      test(r - (c.x - min.x), 1, 0, 0)
      test(r - (max.x - c.x), -1, 0, 0)
      test(r - (c.y - min.y), 0, 1, 0)
      test(r - (max.y - c.y), 0, -1, 0)
      test(r - (c.z - min.z), 0, 0, 1)
      test(r - (max.z - c.z), 0, 0, -1)
      return best > 0
    },
    groundDistance: (c: Vec3) => (c.y >= min.y ? c.y - min.y : Infinity),
  }
}
