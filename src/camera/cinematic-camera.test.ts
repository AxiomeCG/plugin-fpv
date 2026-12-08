import { describe, expect, test } from 'bun:test'
import { Euler, MathUtils, PerspectiveCamera, Quaternion, Vector3 } from 'three'
import type { FlightState } from '../flight'
import { applyCinematicCamera, CinematicCamera } from './cinematic-camera'

function makeState(eulerXYZ: [number, number, number]): FlightState {
  const q = new Quaternion().setFromEuler(new Euler(eulerXYZ[0], eulerXYZ[1], eulerXYZ[2], 'YXZ'))
  return {
    position: { x: 1, y: 2, z: 3 },
    velocity: { x: 0, y: 0, z: 0 },
    attitude: { x: q.x, y: q.y, z: q.z, w: q.w },
    angularVelocity: { x: 0, y: 0, z: 0 },
    motorSpeed: [0, 0, 0, 0],
  }
}

describe('cinematic camera', () => {
  test('follow mode keeps the horizon level regardless of drone pitch and roll', () => {
    const cam = new PerspectiveCamera(50, 16 / 9, 0.01, 500)
    // Drone pitched 25° nose-down, rolled 20° right, yawed 40° left.
    const state = makeState([-25 * MathUtils.DEG2RAD, 40 * MathUtils.DEG2RAD, -20 * MathUtils.DEG2RAD])
    applyCinematicCamera(cam, state, { pitchDeg: 0, fov: 74, zoom: 1, gimbalMode: 'follow' })

    const camRight = new Vector3(1, 0, 0).applyQuaternion(cam.quaternion)
    const camUp = new Vector3(0, 1, 0).applyQuaternion(cam.quaternion)
    expect(camRight.y).toBeCloseTo(0, 5)
    expect(camUp.y).toBeCloseTo(1, 5)
  })

  test('gimbal pitch looks straight down at -90° and up at +60°', () => {
    const cam = new PerspectiveCamera(50, 16 / 9, 0.01, 500)
    const state = makeState([0, 0, 0])

    applyCinematicCamera(cam, state, { pitchDeg: -90, fov: 74, zoom: 1, gimbalMode: 'follow' })
    const downLook = new Vector3(0, 0, -1).applyQuaternion(cam.quaternion)
    expect(downLook.y).toBeCloseTo(-1, 5)

    applyCinematicCamera(cam, state, { pitchDeg: 60, fov: 74, zoom: 1, gimbalMode: 'follow' })
    const upLook = new Vector3(0, 0, -1).applyQuaternion(cam.quaternion)
    expect(upLook.y).toBeCloseTo(Math.sin(60 * MathUtils.DEG2RAD), 5)
  })

  test('fpv gimbal mode blends body roll into the horizon', () => {
    const cam = new PerspectiveCamera(50, 16 / 9, 0.01, 500)
    // Rolled 20° right (negative Z rotation in Three.js).
    const state = makeState([0, 0, -20 * MathUtils.DEG2RAD])
    applyCinematicCamera(cam, state, { pitchDeg: 0, fov: 74, zoom: 1, gimbalMode: 'fpv' })

    const camRight = new Vector3(1, 0, 0).applyQuaternion(cam.quaternion)
    // Right side drops (negative Y) by sin(0.45 * 20°) = sin(9°).
    expect(camRight.y).toBeCloseTo(-Math.sin(9 * MathUtils.DEG2RAD), 3)
  })

  test('zoom scales optical magnification linearly (tan half-FOV)', () => {
    const cam = new PerspectiveCamera(50, 16 / 9, 0.01, 500)
    const state = makeState([0, 0, 0])

    applyCinematicCamera(cam, state, { pitchDeg: 0, fov: 74, zoom: 1, gimbalMode: 'follow' })
    const t1 = Math.tan((cam.fov * MathUtils.DEG2RAD) / 2)

    applyCinematicCamera(cam, state, { pitchDeg: 0, fov: 74, zoom: 2, gimbalMode: 'follow' })
    const t2 = Math.tan((cam.fov * MathUtils.DEG2RAD) / 2)

    applyCinematicCamera(cam, state, { pitchDeg: 0, fov: 74, zoom: 3, gimbalMode: 'follow' })
    const t3 = Math.tan((cam.fov * MathUtils.DEG2RAD) / 2)

    expect(t1 / t2).toBeCloseTo(2.0, 3)
    expect(t1 / t3).toBeCloseTo(3.0, 3)
  })

  test('heading stays continuous when pitching across ±90° in both directions', () => {
    const cam = new PerspectiveCamera(50, 16 / 9, 0.01, 500)
    const rig = new CinematicCamera()
    const yawRad = 40 * MathUtils.DEG2RAD
    const rollRad = -20 * MathUtils.DEG2RAD
    const sequence = [80, 89.999, 90, 90.001, 90, 89.999, 80]
    for (const pDeg of sequence) {
      rig.update(cam, makeState([pDeg * MathUtils.DEG2RAD, yawRad, rollRad]), {
        pitchDeg: 0,
        fov: 74,
        zoom: 1,
        gimbalMode: 'follow',
      })
      const look = new Vector3(0, 0, -1).applyQuaternion(cam.quaternion)
      const camYaw = Math.atan2(-look.x, -look.z) * MathUtils.RAD2DEG
      expect(camYaw).toBeCloseTo(40, 1)
    }
  })
})
