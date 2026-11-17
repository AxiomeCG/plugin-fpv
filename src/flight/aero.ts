import { rotate, rotateInverse, type Vec3 } from './math'
import type { DroneProfile, FlightState } from './types'

export const AIR_DENSITY = 1.225

/**
 * Cap on the ground-effect ratio R/(4z). The Cheeseman–Bennett model blows up
 * as z → R/4 and is only validated down to roughly z/R ≈ 0.5, so thrust gain
 * is limited to 1/(1 − 0.5²) ≈ +33 %.
 */
const MAX_GROUND_RATIO = 0.5

/**
 * Cheeseman & Bennett (1955) in-ground-effect thrust multiplier:
 * T_IGE / T_OGE = 1 / (1 − (R / 4z)²), z = rotor height above the surface.
 * `alignment` (0 … 1, body-up · world-up) fades it out as the drone tilts,
 * since the wake no longer hits the ground under the rotor.
 */
export function groundEffectFactor(propRadius: number, height: number, alignment: number): number {
  if (!(height > 0) || !Number.isFinite(height) || alignment <= 0) return 1
  const ratio = Math.min(propRadius / (4 * height), MAX_GROUND_RATIO)
  const full = 1 / (1 - ratio * ratio)
  return 1 + (full - 1) * alignment
}

const vBody: Vec3 = { x: 0, y: 0, z: 0 }
const fBody: Vec3 = { x: 0, y: 0, z: 0 }

/**
 * Aerodynamic drag, written into `out` as a world-frame force (N).
 *
 * Two terms, because a whoop is not a brick:
 *   - rotor drag (Faessler, Franchi & Scaramuzza, RA-L 2018): blade flapping
 *     and induced drag make a force LINEAR in velocity, proportional to rotor
 *     speed. It dominates at the low speeds whoops fly indoors and is why they
 *     stop so quickly when you level out.
 *   - parasitic body drag: ½ ρ Cd·A |v| v per body axis, which takes over at
 *     speed and sets the top speed.
 */
export function dragForce(profile: DroneProfile, state: FlightState, out: Vec3): Vec3 {
  rotateInverse(vBody, state.attitude, state.velocity)
  const s = state.motorSpeed
  const rotor = (s[0] + s[1] + s[2] + s[3]) / 4
  const kxz = profile.mass * profile.rotorDrag.xz * rotor
  const ky = profile.mass * profile.rotorDrag.y * rotor
  const speed = Math.sqrt(vBody.x * vBody.x + vBody.y * vBody.y + vBody.z * vBody.z)
  const q = 0.5 * AIR_DENSITY * speed
  const a = profile.dragArea
  fBody.x = -(kxz + q * a.x) * vBody.x
  fBody.y = -(ky + q * a.y) * vBody.y
  fBody.z = -(kxz + q * a.z) * vBody.z
  return rotate(out, state.attitude, fBody)
}
