import { MathUtils, type PerspectiveCamera, Vector3 } from 'three'
import { boundingRadius, type DroneProfile, type FlightState, type FlightWorld, rotate, vec3 } from '../flight'

/** How far behind / above the frame the camera sits, in frame sizes. */
const BACK = 9
const UP = 3.2
/** Follow stiffness, 1/s: higher = tighter. Position lags a little for a sense of motion. */
const FOLLOW = 7
/** Keep this far off any wall between the drone and the camera, m. */
const WALL_MARGIN = 0.06

const FORWARD = { x: 0, y: 0, z: -1 }

/**
 * Third-person chase camera. It follows the drone's heading (not its roll or
 * pitch — a camera that rolls with an acro flip is unwatchable), trails
 * behind and above by a distance scaled to the airframe, eases toward its
 * target so speed reads as motion, and pulls in when a wall would come
 * between it and the drone — a whoop indoors lives a few centimetres from one.
 */
export class ChaseCamera {
  private readonly position = new Vector3()
  private readonly target = new Vector3()
  private readonly desired = new Vector3()
  private readonly look = new Vector3()
  private readonly dir = vec3()
  private readonly origin = vec3()
  private readonly forward = vec3()
  private primed = false

  /** Snap to the target on the next update (after a reset or a view switch). */
  reset(): void {
    this.primed = false
  }

  update(camera: PerspectiveCamera, state: FlightState, profile: DroneProfile, world: FlightWorld, dt: number, fovDeg: number): void {
    const size = boundingRadius(profile)
    const p = state.position
    // Heading only: flatten the nose direction onto the ground plane.
    const f = rotate(this.forward, state.attitude, FORWARD)
    let fx = f.x
    let fz = f.z
    const flat = Math.hypot(fx, fz)
    if (flat < 0.2) {
      // Nose straight up or down: keep the last good heading.
      fx = this.target.x - this.position.x
      fz = this.target.z - this.position.z
    }
    const l = Math.hypot(fx, fz) || 1
    fx /= l
    fz /= l

    this.target.set(p.x, p.y + size * 0.6, p.z)
    this.desired.set(p.x - fx * size * BACK, p.y + size * UP, p.z - fz * size * BACK)

    // Pull in if a surface is between the drone and where the camera wants to be.
    this.origin.x = this.target.x
    this.origin.y = this.target.y
    this.origin.z = this.target.z
    const dx = this.desired.x - this.target.x
    const dy = this.desired.y - this.target.y
    const dz = this.desired.z - this.target.z
    const dist = Math.hypot(dx, dy, dz)
    if (world.raycast && dist > 1e-6) {
      this.dir.x = dx / dist
      this.dir.y = dy / dist
      this.dir.z = dz / dist
      const hit = world.raycast(this.origin, this.dir, dist)
      if (hit < dist) {
        const keep = Math.max(size * 1.5, hit - WALL_MARGIN)
        this.desired.set(this.target.x + this.dir.x * keep, this.target.y + this.dir.y * keep, this.target.z + this.dir.z * keep)
      }
    }

    if (!this.primed) {
      this.position.copy(this.desired)
      this.primed = true
    } else {
      this.position.lerp(this.desired, 1 - Math.exp(-FOLLOW * dt))
    }
    camera.position.copy(this.position)
    camera.lookAt(this.look.copy(this.target))

    const halfH = (fovDeg * MathUtils.DEG2RAD) / 2
    const vfov = 2 * Math.atan(Math.tan(halfH) / camera.aspect) * MathUtils.RAD2DEG
    if (Math.abs(camera.fov - vfov) > 1e-3) {
      camera.fov = vfov
      camera.updateProjectionMatrix()
    }
    camera.updateMatrixWorld()
  }
}
