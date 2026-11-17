import type { Contact, FlightWorld, Vec3 } from '../flight'

/**
 * Several worlds as one: the deepest contact wins, the nearest ground wins.
 * Used to put a fallback floor under a Pascal scene, whose own geometry may
 * end at the building's walls.
 */
export function compositeWorld(worlds: readonly FlightWorld[]): FlightWorld {
  const probe: Contact = { normal: { x: 0, y: 0, z: 0 }, depth: 0 }
  return {
    beginFrame(center: Vec3, reach: number) {
      for (const w of worlds) w.beginFrame?.(center, reach)
    },
    contact(center: Vec3, radius: number, out: Contact): boolean {
      let hit = false
      for (const w of worlds) {
        probe.surface = undefined
        if (!w.contact(center, radius, probe) || (hit && probe.depth <= out.depth)) continue
        hit = true
        out.depth = probe.depth
        out.normal.x = probe.normal.x
        out.normal.y = probe.normal.y
        out.normal.z = probe.normal.z
        out.surface = probe.surface
      }
      return hit
    },
    shatter(surface, impact) {
      return worlds.some((w) => w.shatter?.(surface, impact) === true)
    },
    reset() {
      for (const w of worlds) w.reset?.()
    },
    raycast(origin, direction, far) {
      let nearest = Number.POSITIVE_INFINITY
      for (const w of worlds) if (w.raycast) nearest = Math.min(nearest, w.raycast(origin, direction, far))
      return nearest
    },
    groundDistance(center: Vec3): number {
      let nearest = Infinity
      for (const w of worlds) if (w.groundDistance) nearest = Math.min(nearest, w.groundDistance(center))
      return nearest
    },
  }
}
