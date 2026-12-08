import { MathUtils, type PerspectiveCamera, Quaternion, Vector3 } from 'three'
import type { FlightState, GimbalMode } from '../flight'

export type CinematicCameraSettings = {
  /** Gimbal pitch, degrees (−90 straight down, 0 level, +60 up). */
  pitchDeg: number
  /** Horizontal field of view at 1× zoom, degrees (rectilinear lens). */
  fov: number
  /** Digital zoom factor (1, 2, 3). */
  zoom: number
  /** 'follow' keeps the horizon level; 'fpv' blends a subtle bank roll. */
  gimbalMode: GimbalMode
}

const X_AXIS = new Vector3(1, 0, 0)
const Y_AXIS = new Vector3(0, 1, 0)
const Z_AXIS = new Vector3(0, 0, 1)
const RIGHT = new Vector3(1, 0, 0)
const FORWARD = new Vector3(0, 0, -1)
const WORLD_UP = new Vector3(0, 1, 0)

/** Gimbal lens position in the Mini 4 Pro body frame (metres). */
const LENS_OFFSET = new Vector3(0, -0.011, -0.071)

// Module-level scratch objects — zero per-frame allocations.
const bodyQ = new Quaternion()
const invBodyQ = new Quaternion()
const yawQ = new Quaternion()
const pitchQ = new Quaternion()
const rollQ = new Quaternion()
const forward = new Vector3()
const rightVec = new Vector3()
const upBody = new Vector3()
const offset = new Vector3()

export type HeadingMemory = { yaw: number | null }

/**
 * Resolve continuous heading across near-vertical pitch poles: updates `memory.yaw`
 * whenever the nose has clear horizontal projection, and holds it through the
 * ±90° pitch cone so heading neither drops to 0° nor flips 180°.
 */
function resolveYaw(q: Quaternion, memory?: HeadingMemory): number {
  forward.copy(FORWARD).applyQuaternion(q)
  const hLen = Math.hypot(forward.x, forward.z)
  if (hLen >= 0.08) {
    const yaw = Math.atan2(-forward.x, -forward.z)
    if (memory) memory.yaw = yaw
    return yaw
  }
  if (memory && memory.yaw !== null) return memory.yaw
  if (hLen > 1e-6) {
    const yaw = Math.atan2(-forward.x, -forward.z)
    if (memory) memory.yaw = yaw
    return yaw
  }
  rightVec.copy(RIGHT).applyQuaternion(q)
  const yaw = Math.hypot(rightVec.x, rightVec.z) > 1e-6 ? Math.atan2(-rightVec.z, rightVec.x) : 0
  if (memory) memory.yaw = yaw
  return yaw
}

/**
 * 3-axis stabilized cinematic camera. Follows the aircraft's world heading
 * (ignoring body pitch and roll in 'follow' mode) and applies the articulated
 * gimbal pitch angle. In 'fpv' gimbal mode, blends 45% of the body bank roll
 * for a gentle banking horizon feel.
 */
export function applyCinematicCamera(
  camera: PerspectiveCamera,
  state: FlightState,
  settings: CinematicCameraSettings,
  memory?: HeadingMemory,
): void {
  const a = state.attitude
  bodyQ.set(a.x, a.y, a.z, a.w)

  const yaw = resolveYaw(bodyQ, memory)

  yawQ.setFromAxisAngle(Y_AXIS, yaw)
  pitchQ.setFromAxisAngle(X_AXIS, settings.pitchDeg * MathUtils.DEG2RAD)
  camera.quaternion.copy(yawQ).multiply(pitchQ)

  if (settings.gimbalMode === 'fpv') {
    invBodyQ.copy(bodyQ).invert()
    upBody.copy(WORLD_UP).applyQuaternion(invBodyQ)
    const bodyRoll = Math.atan2(-upBody.x, upBody.y)
    // Rolling right (+bodyRoll) is a negative rotation about local +z.
    rollQ.setFromAxisAngle(Z_AXIS, -0.45 * bodyRoll)
    camera.quaternion.multiply(rollQ)
  }

  offset.copy(LENS_OFFSET).applyQuaternion(bodyQ)
  camera.position.set(state.position.x + offset.x, state.position.y + offset.y, state.position.z + offset.z)

  // Optical zoom scales focal length linearly: tan(halfFov_zoom) = tan(halfFov_1x) / zoom.
  const zoom = Math.max(1, settings.zoom)
  const halfH = Math.atan(Math.tan((settings.fov * MathUtils.DEG2RAD) / 2) / zoom)
  const vfov = 2 * Math.atan(Math.tan(halfH) / camera.aspect) * MathUtils.RAD2DEG
  if (Math.abs(camera.fov - vfov) > 1e-3) {
    camera.fov = vfov
    camera.updateProjectionMatrix()
  }
  camera.updateMatrixWorld()
}

/** Stateful wrapper preserving heading continuity through ±90° pitch flips. */
export class CinematicCamera {
  private readonly memory: HeadingMemory = { yaw: null }

  reset(): void {
    this.memory.yaw = null
  }

  update(camera: PerspectiveCamera, state: FlightState, settings: CinematicCameraSettings): void {
    applyCinematicCamera(camera, state, settings, this.memory)
  }
}
