/**
 * Minimal allocation-free vector / quaternion math for the flight core.
 *
 * The core deliberately does not import three.js: it runs at 1 kHz, must stay
 * unit-testable under `bun test` without a DOM, and must be portable to a
 * worker. Conventions match three.js so poses can be copied straight onto an
 * `Object3D`: right-handed, Y-up, quaternions are `{ x, y, z, w }` and rotate
 * body-frame vectors into the world frame.
 */

export type Vec3 = { x: number; y: number; z: number }
export type Quat = { x: number; y: number; z: number; w: number }

export const vec3 = (x = 0, y = 0, z = 0): Vec3 => ({ x, y, z })
export const quat = (x = 0, y = 0, z = 0, w = 1): Quat => ({ x, y, z, w })

export function copyVec3(out: Vec3, a: Vec3): Vec3 {
  out.x = a.x
  out.y = a.y
  out.z = a.z
  return out
}

export function copyQuat(out: Quat, a: Quat): Quat {
  out.x = a.x
  out.y = a.y
  out.z = a.z
  out.w = a.w
  return out
}

export function setVec3(out: Vec3, x: number, y: number, z: number): Vec3 {
  out.x = x
  out.y = y
  out.z = z
  return out
}

export const dot = (a: Vec3, b: Vec3): number => a.x * b.x + a.y * b.y + a.z * b.z

export const length = (a: Vec3): number => Math.sqrt(dot(a, a))

export function cross(out: Vec3, a: Vec3, b: Vec3): Vec3 {
  const x = a.y * b.z - a.z * b.y
  const y = a.z * b.x - a.x * b.z
  const z = a.x * b.y - a.y * b.x
  out.x = x
  out.y = y
  out.z = z
  return out
}

/** out += a * s */
export function addScaled(out: Vec3, a: Vec3, s: number): Vec3 {
  out.x += a.x * s
  out.y += a.y * s
  out.z += a.z * s
  return out
}

/** Rotate `v` by unit quaternion `q` (body → world when `q` is the attitude). */
export function rotate(out: Vec3, q: Quat, v: Vec3): Vec3 {
  // t = 2 * cross(q.xyz, v); out = v + w * t + cross(q.xyz, t)
  const tx = 2 * (q.y * v.z - q.z * v.y)
  const ty = 2 * (q.z * v.x - q.x * v.z)
  const tz = 2 * (q.x * v.y - q.y * v.x)
  const x = v.x + q.w * tx + (q.y * tz - q.z * ty)
  const y = v.y + q.w * ty + (q.z * tx - q.x * tz)
  const z = v.z + q.w * tz + (q.x * ty - q.y * tx)
  out.x = x
  out.y = y
  out.z = z
  return out
}

/** Rotate `v` by the inverse of unit quaternion `q` (world → body). */
export function rotateInverse(out: Vec3, q: Quat, v: Vec3): Vec3 {
  const tx = 2 * (-q.y * v.z + q.z * v.y)
  const ty = 2 * (-q.z * v.x + q.x * v.z)
  const tz = 2 * (-q.x * v.y + q.y * v.x)
  const x = v.x + q.w * tx + (-q.y * tz + q.z * ty)
  const y = v.y + q.w * ty + (-q.z * tx + q.x * tz)
  const z = v.z + q.w * tz + (-q.x * ty + q.y * tx)
  out.x = x
  out.y = y
  out.z = z
  return out
}

export function normalizeQuat(q: Quat): Quat {
  const n = Math.sqrt(q.x * q.x + q.y * q.y + q.z * q.z + q.w * q.w)
  if (n === 0) {
    q.x = 0
    q.y = 0
    q.z = 0
    q.w = 1
    return q
  }
  q.x /= n
  q.y /= n
  q.z /= n
  q.w /= n
  return q
}

/**
 * Integrate attitude by a body-frame angular velocity over `dt`:
 * q ← q ⊗ exp(ω dt / 2). Uses the exact axis-angle increment rather than the
 * first-order `q += ½ q ⊗ ω dt`, so a 1000 °/s flip stays unit-length and
 * does not drift even before renormalisation.
 */
export function integrateBodyRate(q: Quat, w: Vec3, dt: number): Quat {
  const rate = length(w)
  if (rate < 1e-12) return q
  const half = 0.5 * rate * dt
  const s = Math.sin(half) / rate
  const dx = w.x * s
  const dy = w.y * s
  const dz = w.z * s
  const dw = Math.cos(half)
  const x = q.w * dx + q.x * dw + q.y * dz - q.z * dy
  const y = q.w * dy - q.x * dz + q.y * dw + q.z * dx
  const z = q.w * dz + q.x * dy - q.y * dx + q.z * dw
  const ww = q.w * dw - q.x * dx - q.y * dy - q.z * dz
  q.x = x
  q.y = y
  q.z = z
  q.w = ww
  return normalizeQuat(q)
}

/** Quaternion for a rotation of `angle` radians about unit `axis`. */
export function quatFromAxisAngle(axis: Vec3, angle: number): Quat {
  const s = Math.sin(angle / 2)
  return { x: axis.x * s, y: axis.y * s, z: axis.z * s, w: Math.cos(angle / 2) }
}

export const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v)

export const DEG = Math.PI / 180
