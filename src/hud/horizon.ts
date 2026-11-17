import { DEG, type Quat, quatFromAxisAngle, rotate, rotateInverse, type Vec3, vec3 } from '../flight'

const tilted: Quat = { x: 0, y: 0, z: 0, w: 1 }
const dir: Vec3 = vec3()
const cam: Vec3 = vec3()
const FORWARD: Vec3 = { x: 0, y: 0, z: -1 }
const X: Vec3 = { x: 1, y: 0, z: 0 }

/** Camera attitude = airframe attitude ⊗ uptilt about body +x (same as applyFpvCamera). */
export function cameraAttitude(body: Quat, tiltDeg: number, out: Quat = tilted): Quat {
  const t = quatFromAxisAngle(X, tiltDeg * DEG)
  out.x = body.w * t.x + body.x * t.w + body.y * t.z - body.z * t.y
  out.y = body.w * t.y - body.x * t.z + body.y * t.w + body.z * t.x
  out.z = body.w * t.z + body.x * t.y - body.y * t.x + body.z * t.w
  out.w = body.w * t.w - body.x * t.x - body.y * t.y - body.z * t.z
  return out
}

/** Compass heading of the airframe's nose, degrees: 0 = N (−z), 90 = E (+x). */
export function heading(body: Quat): number {
  const f = rotate(dir, body, FORWARD)
  const deg = Math.atan2(f.x, -f.z) / DEG
  return (deg + 360) % 360
}

/**
 * The real horizon as seen through the FPV camera: world-horizontal directions
 * around the view are projected with the camera's own pinhole model, so the
 * dotted line sits exactly where the ground meets the sky — uptilt, roll and
 * pitch included. Writes screen-space [x, y, x, y, …] for directions in front
 * of the lens and returns the point count.
 */
export function projectHorizon(
  body: Quat,
  tiltDeg: number,
  hfovDeg: number,
  width: number,
  height: number,
  out: number[],
  spreadDeg = 80,
  stepDeg = 2.5,
): number {
  const q = cameraAttitude(body, tiltDeg)
  const f = (width / 2) / Math.tan((hfovDeg * DEG) / 2)
  // Centre the sweep on where the camera looks, in azimuth.
  const look = rotate(dir, q, FORWARD)
  const centre = Math.atan2(look.x, -look.z)
  let n = 0
  for (let a = -spreadDeg; a <= spreadDeg; a += stepDeg) {
    const az = centre + a * DEG
    dir.x = Math.sin(az)
    dir.y = 0
    dir.z = -Math.cos(az)
    rotateInverse(cam, q, dir)
    if (cam.z > -0.05) continue // behind (or grazing) the lens
    out[2 * n] = width / 2 + (cam.x / -cam.z) * f
    out[2 * n + 1] = height / 2 - (cam.y / -cam.z) * f
    n++
  }
  out.length = 2 * n
  return n
}
