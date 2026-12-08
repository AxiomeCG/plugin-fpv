import type { Quat, Vec3 } from './math'

/**
 * Body frame (three.js-native so the FPV camera can be parented directly):
 *   +x = right, +y = up (thrust axis), −z = forward (nose / camera).
 * World frame is Pascal's: metres, Y-up.
 *
 * Pilot conventions used everywhere a human-facing axis appears:
 *   roll  +1 = roll right, pitch +1 = nose down (stick forward),
 *   yaw   +1 = nose right, throttle 0 … 1.
 */

/** 'angle' is Betaflight's name; the UI calls it Level, as Liftoff does. */
export type FlightMode = 'acro' | 'angle' | 'gps'
export type DroneCategory = 'fpv' | 'cinematic'
export type CinematicMode = 'cine' | 'normal' | 'sport'
export type GimbalMode = 'follow' | 'fpv'
export type CinematicModeSpec = {
  maxHorizSpeed: number
  maxAscent: number
  maxDescent: number
  maxTiltDeg: number
  maxYawDeg: number
  accelTime: number
  brakeDecel: number
  stickExpo: number
  obstacleBrake: boolean
}
export type GimbalSpec = { minPitchDeg: number; maxPitchDeg: number; maxSpeedDeg: number; supportsVertical: boolean }
export type CinematicSpec = {
  modes: Record<CinematicMode, CinematicModeSpec>
  gimbal: GimbalSpec
  obstacleStopDist: number
  obstacleWarnDist: number
}
export type ObstacleReadings = Record<'front' | 'back' | 'left' | 'right' | 'up' | 'down', number>

/** Normalised stick positions after calibration. */
export type Sticks = {
  /** 0 (bottom) … 1 (top). */
  throttle: number
  /** −1 … 1, +1 = right. */
  roll: number
  /** −1 … 1, +1 = forward (nose down). */
  pitch: number
  /** −1 … 1, +1 = right. */
  yaw: number
}

export type RateCurve =
  | {
      kind: 'betaflight'
      /** RC rate, 0.01 … 2.55 (Betaflight "RC Rate" / 100). */
      rcRate: number
      /** Super rate, 0 … 0.99 (Betaflight "Rate" / 100). */
      superRate: number
      /** RC expo, 0 … 1. */
      expo: number
    }
  | {
      kind: 'actual'
      /** Slope at stick centre, deg/s per full stick. */
      centerSensitivity: number
      /** Rotation rate at full stick deflection, deg/s. */
      maxRate: number
      /** 0 … 1 — how much of the curve is pushed toward the stick ends. */
      expo: number
    }
  | {
      kind: 'kiss'
      /** KISS "RC Rate", 0.01 … 2.55. */
      rcRate: number
      /** KISS "Rate" (a.k.a. super rate), 0 … 0.99. */
      rate: number
      /** KISS "RC Curve", 0 … 1. */
      curve: number
    }

export type RateProfile = { roll: RateCurve; pitch: RateCurve; yaw: RateCurve }

export type PidAxisGains = {
  /** Proportional gain: normalised mixer command per rad/s of rate error. */
  p: number
  /** Integral gain: command per rad of accumulated error. */
  i: number
  /** Derivative-on-measurement gain: command per rad/s² of angular acceleration. */
  d: number
  /** Feed-forward gain: command per rad/s² of setpoint change. */
  ff: number
}

export type PidGains = { roll: PidAxisGains; pitch: PidAxisGains; yaw: PidAxisGains }

/** One motor in the body frame. */
export type MotorSpec = {
  /** Hub position, body frame (y ignored — thrust is applied in the rotor plane). */
  x: number
  z: number
  /** +1 = spins counter-clockwise seen from above, −1 = clockwise. */
  spin: 1 | -1
}

/**
 * Flight pack. Sag is what makes a whoop "get tired": full throttle pulls the
 * voltage down (current × internal resistance), and motor speed — so thrust —
 * follows the voltage.
 */
export type BatterySpec = {
  /** Cells in series (1S whoop, 6S five-inch). */
  cells: number
  /** Capacity, mAh. */
  capacity: number
  /** Pack + wiring + connector resistance, Ω. */
  resistance: number
  /** Current at full motor speed on a full pack, A. */
  maxCurrent: number
}

/**
 * Betaflight-style throttle shaping, applied by the flight controller between
 * the stick and the mixer: `mid` + `expo` flatten the curve around the hover
 * point for finer altitude control, `limit` scales the whole range down.
 */
export type ThrottleCurve = {
  /** Stick position the expo is centred on, 0 … 1 (set it near your hover). */
  mid: number
  /** 0 = linear; 1 = flattest around `mid`. */
  expo: number
  /** Output at full stick, 0.2 … 1. */
  limit: number
}

/** A collision sphere, body frame, m. */
export type Collider = { x: number; y: number; z: number; radius: number }

/**
 * Physical description of an airframe. Everything here is SI (kg, m, s, N).
 * Profiles are estimates cross-checked against published data (Crazyflie
 * system identification for the whoop class); see `profiles.ts`.
 */
export type DroneProfile = {
  id: string
  label: string
  mass: number
  /** Principal moments of inertia about body x / y / z, kg·m². */
  inertia: Vec3
  motors: readonly [MotorSpec, MotorSpec, MotorSpec, MotorSpec]
  /** Static thrust of ONE motor at full command, N. */
  maxThrustPerMotor: number
  /** Yaw reaction torque per newton of thrust, m (≈ kQ / kT). */
  torqueToThrust: number
  /** Propeller radius, m — drives ground effect. */
  propRadius: number
  /**
   * Propeller pitch speed at full rotor speed, m/s (pitch × rev/s). Thrust
   * fades as the inflow along the thrust axis approaches it — this, not body
   * drag alone, is what caps a quad's top speed.
   */
  propPitchSpeed: number
  /** Motor speed time constants, s (spool up is faster than spool down). */
  motorTauUp: number
  motorTauDown: number
  /** Minimum motor command while armed (Betaflight "motor idle"), 0 … 1. */
  motorIdle: number
  /**
   * ESC command-to-thrust curve coefficient e ∈ [0, 1]:
   * Q_e(w) = (1 − e)·w + e·w², default 1 (pure quadratic).
   */
  thrustExpo?: number
  /**
   * Rotor drag (blade flapping + induced drag), linear in velocity and
   * proportional to rotor speed — Faessler et al. 2018. Mass-normalised, 1/s,
   * at full rotor speed. `xz` acts in the rotor plane, `y` along the thrust axis.
   */
  rotorDrag: { xz: number; y: number }
  /** Body parasitic drag area Cd·A, m², per body axis (x = side, y = top, z = front). */
  dragArea: Vec3
  /** Aerodynamic rotational damping, N·m per rad/s. */
  angularDamping: number
  /**
   * Collision shape: spheres in the body frame (one per duct / prop disc, plus
   * the body). A single sphere would sit a flat whoop far too high off the
   * floor and could never tip onto one duct.
   */
  colliders: readonly Collider[]
  /** Bounciness against walls, 0 … 1. */
  restitution: number
  /** Coulomb friction coefficient against surfaces. */
  friction: number
  /** Impact speed along the contact normal that counts as a crash, m/s. */
  crashSpeed: number
  /** Camera uptilt, degrees. */
  cameraTilt: number
  /** Default rate profile shipped with the frame. */
  rates: RateProfile
  /** Default throttle shaping shipped with the frame (omitted = linear). */
  defaultThrottle?: ThrottleCurve
  battery: BatterySpec
  /** Look of the third-person model: props in ducts, open X, Armattan Ti cage, or cinematic. */
  category: DroneCategory
  fov: number
  cinematic?: CinematicSpec
  style: 'ducted' | 'open' | 'armattan' | 'cinematic'
  /** Optional manufacturer / series label (e.g. 'Armattan', 'DJI'). */
  brand?: string
  /** Concise airframe subtitle shown in selector cards. */
  summary?: string
  /** Accent colour of the model (ducts / arms / titanium hardware). */
  color: string
  /** Level ("angle") mode: max tilt, degrees, and self-level strength, 1/s. */
  angleLimit: number
  angleStrength: number
}

export type FlightState = {
  /** Position, world, m. */
  position: Vec3
  /** Velocity, world, m/s. */
  velocity: Vec3
  /** Attitude: rotates body → world. */
  attitude: Quat
  /** Angular velocity, body frame, rad/s. */
  angularVelocity: Vec3
  /** Normalised rotor speeds 0 … 1, same order as `DroneProfile.motors`. */
  motorSpeed: [number, number, number, number]
}

/** A contact against static geometry. */
export type Contact = {
  /** Unit normal pointing from the surface toward the drone. */
  normal: Vec3
  /** Penetration depth, m (≥ 0). */
  depth: number
  /**
   * Set by worlds with breakable surfaces (window glass): which one was hit.
   * Undefined for solid geometry. Worlds must reset it on every contact.
   */
  surface?: number
}

/** What hit a breakable surface, for the world to decide whether it gives. */
export type Impact = {
  /** Speed into the surface along its normal, m/s. */
  speed: number
  /** Kinetic energy of the whole drone, J. */
  energy: number
  normal: Vec3
  /** Drone position and velocity at the hit (world). */
  position: Vec3
  velocity: Vec3
}

/**
 * The static world the drone flies through. Implemented outside the core
 * (three-mesh-bvh in `src/collision`, flat planes in tests) so the core never
 * learns what a mesh is.
 */
export type FlightWorld = {
  /**
   * Called once per rendered frame, before the fixed substeps. `reach` is how
   * far the drone can travel this frame: an implementation can use it as a
   * broad phase and skip per-substep queries when nothing is near.
   */
  beginFrame?(center: Vec3, reach: number): void
  /** Sphere-vs-world query. Writes the deepest contact into `out`. */
  contact(center: Vec3, radius: number, out: Contact): boolean
  /**
   * Distance from `center` straight down to the nearest surface, m, or
   * `Infinity` if none. Drives ground effect; may be evaluated per substep.
   */
  groundDistance?(center: Vec3): number
  /**
   * Called when the drone hits a breakable surface (`contact.surface` set).
   * Return true if it breaks: the sim then flies through it — slowed, not
   * crashed — instead of bouncing off.
   */
  shatter?(surface: number, impact: Impact): boolean
  /** Undo anything flying changed (broken panes come back). Called on the session's reset. */
  reset?(): void
  /**
   * Distance along a unit `direction` from `origin` to the first surface, m,
   * or Infinity within `far`. Used by the chase camera to stay out of walls.
   */
  raycast?(origin: Vec3, direction: Vec3, far: number): number
}

export type CrashEvent = { speed: number; normal: Vec3 }

/** Per-step snapshot for the lab telemetry graph. */
export type TelemetrySample = {
  t: number
  /** Rate setpoint (pilot axes, deg/s): roll, pitch, yaw. */
  setpoint: [number, number, number]
  /** Measured body rate (pilot axes, deg/s). */
  gyro: [number, number, number]
  motors: [number, number, number, number]
  throttle: number
  speed: number
  groundEffect: number
  /** Pack voltage, V. */
  voltage: number
}
