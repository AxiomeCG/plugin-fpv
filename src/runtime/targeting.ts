import type { Vec3 } from '../flight'

export type AheadOptions = {
  /** Farthest target, m (horizontal). */
  reach?: number
  /** Half-angle of the cone around the nose's heading, degrees. */
  coneDeg?: number
  /** Largest height difference, m — a door on the floor above is not "ahead". */
  maxRise?: number
  /** Closer than this (m) a target counts whatever the angle: the drone is in the doorway. */
  inside?: number
}

/**
 * Index of the target the drone is facing, or -1: within `reach`, inside a
 * cone around the nose's heading, and roughly at the drone's height. The
 * cone is horizontal, so a door is found the same with the camera uptilted
 * or the quad pitched forward; with the nose straight up or down there is no
 * heading and only `inside` applies. Nearest wins.
 */
export function pickAhead(targets: readonly Vec3[], from: Vec3, forward: Vec3, options: AheadOptions = {}): number {
  const { reach = 2.5, coneDeg = 35, maxRise = 1.6, inside = 0.8 } = options
  const flat = Math.hypot(forward.x, forward.z)
  const fx = flat > 0.2 ? forward.x / flat : 0
  const fz = flat > 0.2 ? forward.z / flat : 0
  const cos = Math.cos((coneDeg * Math.PI) / 180)
  let best = -1
  let bestDistance = Number.POSITIVE_INFINITY
  targets.forEach((t, i) => {
    const dx = t.x - from.x
    const dz = t.z - from.z
    const d = Math.hypot(dx, dz)
    if (d > reach || Math.abs(t.y - from.y) > maxRise || d >= bestDistance) return
    const facing = flat > 0.2 && d > 1e-6 && (dx * fx + dz * fz) / d >= cos
    if (!facing && d > inside) return
    best = i
    bestDistance = d
  })
  return best
}
