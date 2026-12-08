import type { Collider, DroneProfile, MotorSpec } from './types'

/**
 * Quad-X motor layout from the diagonal motor-to-motor distance ("wheelbase").
 * Order follows Betaflight's QUADX numbering — 1 rear-right, 2 front-right,
 * 3 rear-left, 4 front-left — with diagonal pairs sharing a spin direction.
 * Body frame: +x right, −z forward.
 */
export function quadX(wheelbase: number): DroneProfile['motors'] {
  const a = wheelbase / 2 / Math.SQRT2
  const rr: MotorSpec = { x: a, z: a, spin: -1 }
  const fr: MotorSpec = { x: a, z: -a, spin: 1 }
  const rl: MotorSpec = { x: -a, z: a, spin: 1 }
  const fl: MotorSpec = { x: -a, z: -a, spin: -1 }
  return [rr, fr, rl, fl]
}

/**
 * Collision spheres for a quad: one disc per motor (duct or prop tips) plus a
 * body sphere for the stack / canopy, lifted slightly so the frame lands on
 * its ducts rather than its belly.
 */
export function quadColliders(
  motors: DroneProfile['motors'],
  discRadius: number,
  body: { radius: number; lift: number },
): Collider[] {
  return [
    ...motors.map((m) => ({ x: m.x, y: 0, z: m.z, radius: discRadius })),
    { x: 0, y: body.lift, z: 0, radius: body.radius },
  ]
}

/** Largest distance from the centre of mass to any collider surface, m. */
export const boundingRadius = (profile: DroneProfile): number =>
  Math.max(...profile.colliders.map((c) => Math.hypot(c.x, c.y, c.z) + c.radius))

const WHOOP_MOTORS = quadX(0.065)
const CINEWHOOP_MOTORS = quadX(0.136)
const FREESTYLE_MOTORS = quadX(0.225)

/**
 * 65 mm, 1S Tiny Whoop class (≈ 26 g with a 300 mAh cell, 31 mm props in
 * ducts). Mass and inertia are scaled from the Crazyflie 2.0 system
 * identification (Förster, ETH 2015: 27 g, Ixx ≈ Iyy ≈ 1.4e-5 kg·m²) to the
 * smaller 65 mm frame; thrust-to-weight ≈ 3 is typical for 0702 motors on 1S.
 */
export const WHOOP_65: DroneProfile = {
  id: 'whoop-65',
  label: 'Tiny Whoop 65 mm (1S)',
  mass: 0.026,
  inertia: { x: 1.1e-5, y: 2.0e-5, z: 1.1e-5 },
  motors: WHOOP_MOTORS,
  maxThrustPerMotor: (0.026 * 9.81 * 3.3) / 4,
  torqueToThrust: 0.008,
  propRadius: 0.0155,
  propPitchSpeed: 24,
  motorTauUp: 0.018,
  motorTauDown: 0.03,
  motorIdle: 0.05,
  rotorDrag: { xz: 1.4, y: 0.4 },
  dragArea: { x: 0.0022, y: 0.0045, z: 0.0022 },
  angularDamping: 3e-6,
  // 31 mm props in ducts with ~2.5 mm walls → 18 mm discs, ~90 mm overall.
  colliders: quadColliders(WHOOP_MOTORS, 0.018, { radius: 0.02, lift: 0.005 }),
  restitution: 0.35,
  friction: 0.4,
  crashSpeed: 8,
  cameraTilt: 15,
  category: 'fpv',
  fov: 120,
  style: 'ducted',
  color: '#ff5fa2',
  // 300 mAh 1S LiHV; the PH2.0 lead is a good share of the resistance.
  battery: { cells: 1, capacity: 300, resistance: 0.07, maxCurrent: 10 },
  // Beginner-friendly: 400 °/s roll / pitch and 300 °/s yaw at full stick,
  // with expo so the centre is calm and the end of travel does not explode.
  rates: {
    roll: { kind: 'betaflight', rcRate: 0.9, superRate: 0.55, expo: 0.25 },
    pitch: { kind: 'betaflight', rcRate: 0.9, superRate: 0.55, expo: 0.25 },
    yaw: { kind: 'betaflight', rcRate: 0.9, superRate: 0.4, expo: 0.2 },
  },
  angleLimit: 55,
  angleStrength: 5,
}

/**
 * 3" cinewhoop on 4S (≈ 280 g with a 650 mAh pack, 136 mm wheelbase, 3"
 * props in ducts) — the real-estate / indoor-tour airframe: heavier, calmer
 * and steadier than a whoop, happy to fly through a house and out into the
 * garden. Tuned for smooth footage: low rates, soft self-level, little uptilt.
 */
export const CINEWHOOP_3: DroneProfile = {
  id: 'cinewhoop-3',
  label: 'Cinewhoop 3" (4S)',
  mass: 0.28,
  inertia: { x: 2.0e-4, y: 3.5e-4, z: 1.8e-4 },
  motors: CINEWHOOP_MOTORS,
  maxThrustPerMotor: (0.28 * 9.81 * 4.5) / 4,
  torqueToThrust: 0.01,
  propRadius: 0.038,
  propPitchSpeed: 33,
  motorTauUp: 0.022,
  motorTauDown: 0.04,
  motorIdle: 0.05,
  rotorDrag: { xz: 0.9, y: 0.3 },
  dragArea: { x: 0.006, y: 0.012, z: 0.006 },
  angularDamping: 4e-5,
  // 3" props in ~6 mm ducts.
  colliders: quadColliders(CINEWHOOP_MOTORS, 0.045, { radius: 0.045, lift: 0.012 }),
  restitution: 0.3,
  friction: 0.45,
  crashSpeed: 6,
  cameraTilt: 10,
  category: 'fpv',
  fov: 115,
  style: 'ducted',
  color: '#3fb8ff',
  battery: { cells: 4, capacity: 650, resistance: 0.06, maxCurrent: 45 },
  rates: {
    roll: { kind: 'betaflight', rcRate: 0.8, superRate: 0.5, expo: 0.3 },
    pitch: { kind: 'betaflight', rcRate: 0.8, superRate: 0.5, expo: 0.3 },
    yaw: { kind: 'betaflight', rcRate: 0.7, superRate: 0.4, expo: 0.3 },
  },
  angleLimit: 40,
  angleStrength: 4,
}

/**
 * 5" freestyle on 6S (≈ 650 g ready to fly, 225 mm wheelbase, 2207 motors,
 * thrust-to-weight ≈ 9). Inertia estimated from a point-mass build-up:
 * four 30 g motors on the arms plus a 200 g battery on top of the stack.
 */
export const FREESTYLE_5: DroneProfile = {
  id: 'freestyle-5',
  label: '5" freestyle (6S)',
  mass: 0.65,
  inertia: { x: 1.2e-3, y: 2.1e-3, z: 1.0e-3 },
  motors: FREESTYLE_MOTORS,
  maxThrustPerMotor: 14.3,
  torqueToThrust: 0.012,
  propRadius: 0.0635,
  propPitchSpeed: 50,
  motorTauUp: 0.025,
  motorTauDown: 0.045,
  motorIdle: 0.045,
  rotorDrag: { xz: 0.32, y: 0.14 },
  dragArea: { x: 0.0085, y: 0.013, z: 0.0052 },
  angularDamping: 1e-4,
  // Unducted 5.1" props: the discs are the prop tips.
  colliders: quadColliders(FREESTYLE_MOTORS, 0.065, { radius: 0.05, lift: 0.015 }),
  restitution: 0.2,
  friction: 0.5,
  crashSpeed: 4,
  cameraTilt: 30,
  category: 'fpv',
  fov: 125,
  style: 'open',
  color: '#ff8a3d',
  battery: { cells: 6, capacity: 1300, resistance: 0.04, maxCurrent: 120 },
  rates: {
    roll: { kind: 'betaflight', rcRate: 1, superRate: 0.75, expo: 0.1 },
    pitch: { kind: 'betaflight', rcRate: 1, superRate: 0.75, expo: 0.1 },
    yaw: { kind: 'betaflight', rcRate: 1, superRate: 0.65, expo: 0 },
  },
  angleLimit: 55,
  angleStrength: 8,
}

const miniMotors: DroneProfile['motors'] = [
  { x: 0.1105, z: 0.073, spin: -1 }, { x: 0.1105, z: -0.073, spin: 1 },
  { x: -0.1105, z: 0.073, spin: 1 }, { x: -0.1105, z: -0.073, spin: -1 },
]

export const MINI_4_PRO: DroneProfile = {
  id: 'mini-4-pro', label: 'DJI Mini 4 Pro', category: 'cinematic', style: 'cinematic', color: '#bfc4c8',
  mass: 0.249, inertia: { x: 4.8e-4, y: 5.8e-4, z: 2.2e-4 }, motors: miniMotors,
  propRadius: 0.076, maxThrustPerMotor: 0.249 * 9.81 * 2.4 / 4, propPitchSpeed: 28,
  motorTauUp: 0.032, motorTauDown: 0.055, motorIdle: 0.06, torqueToThrust: 0.011,
  rotorDrag: { xz: 0.25, y: 0.15 }, dragArea: { x: 0.005, y: 0.009, z: 0.0035 }, angularDamping: 5e-5,
  colliders: [
    ...[-0.1105, 0.1105].map(x => ({ x, y: -0.018, z: -0.083, radius: 0.020 })),
    ...[-0.015, 0.015].map(x => ({ x, y: -0.020, z: 0.055, radius: 0.018 })),
    ...miniMotors.map(m => ({ x: m.x, y: 0.040, z: m.z, radius: 0.042 })),
    { x: 0, y: 0.004, z: 0, radius: 0.036 },
  ],
  restitution: 0.15, friction: 0.6, crashSpeed: 6, cameraTilt: 0, fov: 74,
  battery: { cells: 2, capacity: 2590, resistance: 0.08, maxCurrent: 12 },
  rates: {
    roll: { kind: 'actual', centerSensitivity: 80, maxRate: 130, expo: 0.3 },
    pitch: { kind: 'actual', centerSensitivity: 80, maxRate: 130, expo: 0.3 },
    yaw: { kind: 'actual', centerSensitivity: 60, maxRate: 130, expo: 0.3 },
  },
  angleLimit: 35, angleStrength: 5,
  cinematic: {
    modes: {
      cine: { maxHorizSpeed: 6, maxAscent: 3, maxDescent: 3, maxTiltDeg: 20, maxYawDeg: 45, accelTime: 0.55, brakeDecel: 4.5, stickExpo: 0.45, obstacleBrake: true },
      normal: { maxHorizSpeed: 12, maxAscent: 5, maxDescent: 5, maxTiltDeg: 25, maxYawDeg: 100, accelTime: 0.30, brakeDecel: 7, stickExpo: 0.25, obstacleBrake: true },
      sport: { maxHorizSpeed: 16, maxAscent: 5, maxDescent: 5, maxTiltDeg: 35, maxYawDeg: 130, accelTime: 0.18, brakeDecel: 9.5, stickExpo: 0.15, obstacleBrake: false },
    },
    gimbal: { minPitchDeg: -90, maxPitchDeg: 60, maxSpeedDeg: 100, supportsVertical: true },
    obstacleStopDist: 1.2, obstacleWarnDist: 5,
  },
}

export const FPV_PROFILES = [WHOOP_65, CINEWHOOP_3, FREESTYLE_5]
export const CINEMATIC_PROFILES = [MINI_4_PRO]
export const PROFILES: readonly DroneProfile[] = [...FPV_PROFILES, ...CINEMATIC_PROFILES]

export const profileById = (id: string): DroneProfile | undefined => PROFILES.find((p) => p.id === id)
