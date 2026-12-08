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

/** Actuator-disk inflow parameters derived from rotor disc area and pitch speed. */
function inflowParams(profile: DroneProfile): { B: number; k: number } {
  const area = Math.PI * profile.propRadius * profile.propRadius
  const B = Math.sqrt(profile.maxThrustPerMotor / (2 * AIR_DENSITY * area))
  const P = Math.max(profile.propPitchSpeed, B + 1)
  return { B, k: B / (P - B) }
}

/**
 * Forward positive-spin rotor thrust with actuator-disk axial inflow and
 * ground effect, N. Reduces identically to `groundEffect * maxThrust * speed²`
 * at zero axial inflow (`inflow = 0`).
 */
export function rotorThrust(
  profile: DroneProfile,
  speed: number,
  groundEffect: number,
  inflow: number,
): number {
  if (speed <= 0) return 0
  const { B, k } = inflowParams(profile)
  const b = B * speed
  const diff = inflow - k * b
  const disc = Math.sqrt(diff * diff + 4 * (1 + k) * b * b)
  const D = 0.5 * (diff + disc)
  const lift = Math.max(0, Math.min(1.25, 1 + k - (k * D) / b))
  return groundEffect * profile.maxThrustPerMotor * speed * speed * lift
}

/**
 * Exact inverse of `4 * rotorThrust(...)`: normalised per-rotor speed needed
 * to produce `totalThrustDesired` N at the given `groundEffect` and `inflow`.
 */
export function rotorSpeedForThrust(
  profile: DroneProfile,
  totalThrustDesired: number,
  groundEffect: number,
  inflow: number,
): number {
  const q = totalThrustDesired / (4 * Math.max(1e-6, groundEffect) * profile.maxThrustPerMotor)
  if (!(q > 0)) return 0
  const { B, k } = inflowParams(profile)
  const Dq = 0.5 * (inflow + Math.sqrt(inflow * inflow + 4 * B * B * q))
  const h = (k * Dq) / B
  const sQuad = (h + Math.sqrt(h * h + 4 * (1 + k) * q)) / (2 * (1 + k))
  return Math.max(Math.sqrt(q / 1.25), sQuad)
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
