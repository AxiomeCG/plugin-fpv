import { MathUtils, type PerspectiveCamera, Quaternion, Vector3 } from 'three'
import type { FlightState } from '../flight'

export type FpvCameraSettings = {
  /** Uptilt, degrees: the camera looks up from the frame's nose. */
  tilt: number
  /** Horizontal field of view, degrees (FPV cameras are quoted horizontally). */
  fov: number
}

const X_AXIS = new Vector3(1, 0, 0)
const tiltQ = new Quaternion()
const bodyQ = new Quaternion()
/** Lens sits a little ahead of and above the centre of mass. */
const LENS_OFFSET = new Vector3(0, 0.006, -0.012)
const offset = new Vector3()

/**
 * Bolt the render camera to the airframe. Uptilt is a rotation about body +x,
 * so at speed — nose down — the camera still looks at the horizon, which is
 * why fast frames run 30–40° and whoops 10–20°.
 *
 * three.js takes a VERTICAL fov; FPV lenses are specified horizontally, so it
 * is converted for the current aspect (a 110° lens stays 110° across whatever
 * window shape).
 */
export function applyFpvCamera(camera: PerspectiveCamera, state: FlightState, settings: FpvCameraSettings): void {
  const a = state.attitude
  bodyQ.set(a.x, a.y, a.z, a.w)
  tiltQ.setFromAxisAngle(X_AXIS, settings.tilt * MathUtils.DEG2RAD)
  camera.quaternion.copy(bodyQ).multiply(tiltQ)
  offset.copy(LENS_OFFSET).applyQuaternion(bodyQ)
  camera.position.set(state.position.x + offset.x, state.position.y + offset.y, state.position.z + offset.z)

  const halfH = (settings.fov * MathUtils.DEG2RAD) / 2
  const vfov = 2 * Math.atan(Math.tan(halfH) / camera.aspect) * MathUtils.RAD2DEG
  if (Math.abs(camera.fov - vfov) > 1e-3) {
    camera.fov = vfov
    camera.updateProjectionMatrix()
  }
  camera.updateMatrixWorld()
}
