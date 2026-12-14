import { dragForce, groundEffectFactor, rotorSpeedForThrust, rotorThrust } from './aero'
import { Battery } from './battery'
import { ContactConstraint } from './contact'
import {
  addScaled,
  clamp,
  copyVec3,
  cross,
  DEG,
  dot,
  integrateBodyRate,
  quat,
  quatFromAxisAngle,
  rotate,
  rotateInverse,
  setVec3,
  type Vec3,
  vec3,
} from './math'
import { buildMixTable, type MixTable, mixMotorCommands } from './mixer'
import { commandForThrustFraction, hoverThrottleForBattery, motorThrust, stepMotors } from './motors'
import { autoGains, createPidAxis, hoverThrustSlope, type PidAxisState, resetPidAxis, updatePidAxis } from './pid'
import { boundingRadius } from './profiles'
import { rateSetpoint } from './rates'
import { Telemetry } from './telemetry'
import { applyThrottleCurve, LINEAR_THROTTLE, stickForThrottle } from './throttle'
import type {
  CinematicMode,
  Contact,
  GimbalMode,
  ObstacleReadings,
  CrashEvent,
  DroneProfile,
  FlightMode,
  FlightState,
  FlightWorld,
  PidGains,
  RateProfile,
  Sticks,
  ThrottleCurve,
} from './types'

export type FlightSimOptions = {
  /** Physics rate, Hz. Betaflight runs its rate loop at 1–8 kHz; 1 kHz is plenty here. */
  stepHz?: number
  /** Longest frame we try to catch up on, s. Beyond this, time is dropped. */
  maxFrameTime?: number
  gravity?: number
  /**
   * RC smoothing time constant, s. Sticks arrive at the display rate
   * (60–144 Hz) but the loop runs at 1 kHz: without smoothing, every new stick
   * sample is a step the feed-forward turns into a motor spike.
   */
  rcSmoothing?: number
  /** Record a telemetry sample every N physics steps. */
  telemetryEvery?: number
}

const FORWARD = vec3(0, 0, -1)
const SENSORS = ['front', 'back', 'right', 'left', 'up', 'down'] as const
function pilotAxis(raw: number, deadband: number, expo: number): number {
  const s = Math.sign(raw) * Math.max(0, Math.abs(raw) - deadband) / (1 - deadband)
  return s * (1 - expo + expo * s * s)
}
function safeSpeed(distance: number, stop: number, decel: number): number {
  // Reserve time for the velocity loop and the airframe to reverse tilt.
  const gap = Math.max(0, distance - stop)
  return Math.sqrt(decel * decel + 2 * decel * gap) - decel
}
const WORLD_UP: Vec3 = { x: 0, y: 1, z: 0 }
/** Body-up · world-up above which turtle mode considers the frame righted. */
const TURTLE_UPRIGHT = 0.85
/** Give up a flip that is not happening (stuck in a corner), s. */
const TURTLE_TIMEOUT = 4
/** Props spinning backwards push far less than forwards. */
const REVERSE_EFFICIENCY = 0.55
/** Motor pairs turtle mode can drive: the two motors on one side. */
const TURTLE_SIDES = ['left', 'right', 'front', 'back'] as const
type TurtleSide = (typeof TURTLE_SIDES)[number]

/** Speed kept after punching through a breakable pane (glass soaks up the rest). */
const BREAK_THROUGH_KEEP = 0.7
/** Fraction of the speed lost through a pane that turns into tumble. */
const BREAK_OFF_CENTRE = 0.1

/** Normal speed below which a contact is resting/sliding rather than an impact. */
const IMPACT_THRESHOLD = 0.3

/**
 * The flight simulation: one rigid body, a Betaflight-style rate controller,
 * airmode mixer, first-order motors, rotor + body drag, ground effect, and
 * sphere collisions against a pluggable static world. Deterministic for a
 * given sequence of `setSticks`/`step` calls.
 *
 * Owns no timers and touches no DOM: the host calls `step(frameDt, world)`
 * once per rendered frame and reads `state` back.
 */
export class FlightSim {
  profile!: DroneProfile
  gains!: PidGains
  rates!: RateProfile
  mode: FlightMode = 'acro'
  readonly state: FlightState = {
    position: vec3(),
    velocity: vec3(),
    attitude: quat(),
    angularVelocity: vec3(),
    motorSpeed: [0, 0, 0, 0],
  }
  cinematicMode: CinematicMode = 'normal'
  obstacleAvoidance = true
  gimbalPitch = 0
  gimbalTargetPitch = 0
  gimbalVertical = false
  gimbalMode: GimbalMode = 'follow'
  readonly homePosition = vec3()
  rthActive = false
  autoTakeoffTarget: number | null = null
  autoLanding = false
  obstacleBraking = false
  readonly obstacles: ObstacleReadings = { front: Infinity, back: Infinity, left: Infinity, right: Infinity, up: Infinity, down: Infinity }
  private readonly clearance = { ...this.obstacles }
  private holdAlt = NaN
  private holdX = NaN
  private holdZ = NaN
  private verticalIntegral = 0
  private touchdown = 0
  private returnHeight = 0
  private returnClimb = false
  private sensorTime = 0
  private readonly demand = vec3()
  armed = false
  /**
   * Impacts never count as crashes: the frame still bounces and tumbles, but
   * stays armed. For practising lines without resetting after every clip.
   */
  invincible = false
  /**
   * Model the pack: voltage sags under load and over the flight, and motor
   * speed follows it. Off = an ideal battery that never tires (the unit tests
   * use that so hover and response checks stay exact).
   */
  batterySag = false
  /**
   * Turtle mode (Betaflight's "flip over after crash"): the motors on one
   * side spin backwards to push that side up and roll the frame onto its
   * feet. Ends by itself once upright, leaving the quad disarmed.
   */
  turtle = false
  private turtleTime = 0
  /** +1 = normal rotation, −1 = reversed (turtle). */
  private readonly motorSign: [number, number, number, number] = [1, 1, 1, 1]
  /** Stick → mixer throttle shaping (mid / expo / limit). */
  throttleCurve: ThrottleCurve = LINEAR_THROTTLE
  battery!: Battery

  /** Voltage of the selected supply, including the ideal-battery setting. */
  get packVoltage(): number {
    return this.batterySag ? this.battery.voltage : this.battery.fullVoltage
  }

  /** Live FPV hover reference for the HUD and touch spring. No mark if unreachable. */
  get hoverStick(): number | null {
    if (this.profile.category === 'cinematic' || (this.batterySag && this.battery.soc <= 0)) return null
    const output = hoverThrottleForBattery(this.profile, this.battery.soc, this.batterySag, this.gravity)
    return output > this.throttleCurve.limit ? null : stickForThrottle(output, this.throttleCurve)
  }

  /** Set when an impact exceeded the profile's crash speed; cleared by `reset`. */
  crash: CrashEvent | null = null
  /** Touching geometry during the last physics step. */
  inContact = false
  /** Simulated time, s. */
  time = 0
  readonly telemetry: Telemetry
  onCrash: ((event: CrashEvent) => void) | null = null

  readonly dt: number
  private readonly maxFrameTime: number
  private readonly gravity: number
  private readonly rcSmoothing: number
  private readonly telemetryEvery: number

  private table!: MixTable
  private hoverSlope = 0
  private accumulator = 0
  private stepCount = 0
  private readonly sticks: Sticks = { throttle: 0, roll: 0, pitch: 0, yaw: 0 }
  /** Smoothed pilot-axis setpoint, °/s: roll, pitch, yaw. */
  private readonly setpoint: [number, number, number] = [0, 0, 0]
  private readonly target: [number, number, number] = [0, 0, 0]
  private readonly pid: { x: PidAxisState; y: PidAxisState; z: PidAxisState } = {
    x: createPidAxis(),
    y: createPidAxis(),
    z: createPidAxis(),
  }
  private readonly commands: [number, number, number, number] = [0, 0, 0, 0]
  private groundEffect = 1

  // Scratch vectors — the step loop allocates nothing.
  private readonly force = vec3()
  private readonly drag = vec3()
  private readonly torque = vec3()
  private readonly iw = vec3()
  private readonly gyroscopic = vec3()
  private readonly upBody = vec3()
  private readonly contact: Contact = { normal: vec3(), depth: 0 }
  private contacts: ContactConstraint[] = []
  private sideContactOnly = false
  private readonly correction = vec3()
  private readonly arm = vec3()
  private readonly probe = vec3()
  private readonly r = vec3()
  private readonly omegaWorld = vec3()
  private readonly pointVel = vec3()
  private readonly scratch = vec3()
  private bounding = 0
  /** Full-thrust acceleration, m/s²; with gravity, the most the drone can speed up by. */
  private maxAccel = 0

  constructor(profile: DroneProfile, options: FlightSimOptions = {}) {
    this.dt = 1 / (options.stepHz ?? 1000)
    this.maxFrameTime = options.maxFrameTime ?? 0.1
    this.gravity = options.gravity ?? 9.81
    // Sticks arrive once per rendered frame (16.7 ms at 60 Hz): smooth over
    // about a frame so the setpoint ramps instead of stair-stepping.
    this.rcSmoothing = options.rcSmoothing ?? 0.012
    this.telemetryEvery = options.telemetryEvery ?? 4
    this.telemetry = new Telemetry(1024)
    this.setProfile(profile)
  }

  /** Swap airframe. Re-derives the mixer and a model-based PID tune. */
  setProfile(profile: DroneProfile, rates: RateProfile = profile.rates): void {
    if (this.profile === profile) {
      this.rates = rates
      return
    }
    if (profile.category === 'cinematic') this.mode = 'gps'
    else if (this.mode === 'gps') this.mode = 'acro'
    this.sticks.throttle = this.mode === 'gps' ? 0.5 : 0
    this.clearNavigation()
    this.profile = profile
    this.rates = rates
    this.table = buildMixTable(profile)
    this.hoverSlope = hoverThrustSlope(profile)
    this.gains = autoGains(profile)
    this.bounding = boundingRadius(profile)
    this.contacts = profile.colliders.map(() => new ContactConstraint())
    this.maxAccel = (profile.motors.length * profile.maxThrustPerMotor) / profile.mass
    if (this.battery?.spec !== profile.battery) this.battery = new Battery(profile.battery)
  }

  private clearNavigation(): void {
    this.rthActive = this.autoLanding = this.obstacleBraking = false
    this.autoTakeoffTarget = null
    this.holdX = this.holdZ = this.holdAlt = NaN
    this.verticalIntegral = this.touchdown = this.sensorTime = 0
    this.gimbalPitch = this.gimbalTargetPitch = 0
    setVec3(this.demand, 0, 0, 0)
    for (const key of SENSORS) this.obstacles[key] = Infinity
  }

  setGimbalPitch(deg: number): void {
    const g = this.profile.cinematic?.gimbal
    if (g) this.gimbalTargetPitch = clamp(deg, g.minPitchDeg, g.maxPitchDeg)
  }

  nudgeGimbal(rateNormalized: number, dt: number): void {
    const g = this.profile.cinematic?.gimbal
    if (g) this.setGimbalPitch(this.gimbalTargetPitch + clamp(rateNormalized, -1, 1) * g.maxSpeedDeg * dt * (this.cinematicMode === 'cine' ? 0.5 : 1))
  }

  toggleGimbalVertical(): boolean {
    if (this.profile.cinematic?.gimbal.supportsVertical) this.gimbalVertical = !this.gimbalVertical
    return this.gimbalVertical
  }

  requestTakeoff(height = 1.2): boolean {
    if (this.mode !== 'gps' || !this.setArmed(true)) return false
    this.rthActive = this.autoLanding = false
    this.autoTakeoffTarget = this.state.position.y + height
    return true
  }

  requestLand(): void {
    if (this.mode !== 'gps' || !this.armed) return
    this.rthActive = false
    this.autoTakeoffTarget = null
    this.autoLanding = true
  }

  toggleRth(): boolean {
    if (this.mode !== 'gps' || !this.armed) return false
    this.rthActive = !this.rthActive
    this.autoTakeoffTarget = null
    this.autoLanding = false
    const p = this.state.position
    this.returnClimb = Math.hypot(p.x - this.homePosition.x, p.z - this.homePosition.z) > 2
    this.returnHeight = this.returnClimb ? Math.max(p.y, this.homePosition.y + 6) : p.y
    return this.rthActive
  }

  setSticks(sticks: Sticks): void {
    this.sticks.throttle = clamp(sticks.throttle, 0, 1)
    this.sticks.roll = clamp(sticks.roll, -1, 1)
    this.sticks.pitch = clamp(sticks.pitch, -1, 1)
    this.sticks.yaw = clamp(sticks.yaw, -1, 1)
  }

  /**
   * Arm or disarm. Like a real flight controller, arming is refused with the
   * throttle up or while a crash is latched. Returns the resulting armed state.
   */
  setArmed(armed: boolean): boolean {
    if (!armed) {
      this.armed = false
      this.rthActive = this.autoLanding = this.obstacleBraking = false
      this.autoTakeoffTarget = null
      return false
    }
    if (this.armed) return true
    if ((this.mode !== 'gps' && this.sticks.throttle > 0.05) || this.crash) return false
    this.armed = true
    this.resetControllers()
    return true
  }

  /**
   * Start turtle mode. Refused while the frame is already upright. Clears a
   * latched crash: flipping over is how pilots recover without walking out.
   */
  startTurtle(): boolean {
    const up = rotate(this.upBody, this.state.attitude, WORLD_UP)
    if (up.y > TURTLE_UPRIGHT) return false
    this.crash = null
    this.turtle = true
    this.turtleTime = 0
    this.armed = true
    this.resetControllers()
    return true
  }

  stopTurtle(): void {
    this.turtle = false
    this.armed = false
    this.motorSign.fill(1)
    this.commands.fill(0)
  }

  /** Place the drone at rest, level, facing `heading` (radians about +y; 0 = −z). */
  reset(position: Vec3, heading = 0): void {
    const s = this.state
    copyVec3(this.homePosition, position)
    this.clearNavigation()
    if (this.mode === 'gps') this.sticks.throttle = 0.5
    copyVec3(s.position, position)
    setVec3(s.velocity, 0, 0, 0)
    setVec3(s.angularVelocity, 0, 0, 0)
    const q = quatFromAxisAngle(WORLD_UP, heading)
    s.attitude.x = q.x
    s.attitude.y = q.y
    s.attitude.z = q.z
    s.attitude.w = q.w
    s.motorSpeed.fill(0)
    this.turtle = false
    this.motorSign.fill(1)
    this.battery.refill()
    this.armed = false
    this.crash = null
    this.inContact = false
    this.sideContactOnly = false
    this.accumulator = 0
    this.setpoint.fill(0)
    this.resetControllers()
    this.telemetry.clear()
  }

  /**
   * Advance by one rendered frame. Runs as many fixed physics steps as fit;
   * the remainder carries into the next frame. Returns the steps taken.
   */
  step(frameDt: number, world: FlightWorld): number {
    const frame = Math.min(Math.max(frameDt, 0), this.maxFrameTime)
    const s = this.state
    // Everything the drone can reach this frame: coasting, plus a full-power
    // punch from rest (½·a·t²) — a long frame must not outrun the broad phase.
    const speed = Math.sqrt(dot(s.velocity, s.velocity))
    world.beginFrame?.(s.position, speed * frame + 0.5 * (this.maxAccel + this.gravity) * frame * frame + this.bounding)
    this.accumulator += frame
    let steps = 0
    while (this.accumulator >= this.dt) {
      this.substep(this.dt, world)
      this.accumulator -= this.dt
      steps++
    }
    return steps
  }

  private resetControllers(): void {
    const w = this.state.angularVelocity
    resetPidAxis(this.pid.x, w.x)
    resetPidAxis(this.pid.y, w.y)
    resetPidAxis(this.pid.z, w.z)
  }

  /**
   * Turtle mixing: full power, reversed, on one pair. With the sticks centred
   * the pair is chosen by physics — the side whose reversed thrust best turns
   * body-up toward world-up; a deflected stick picks the flip direction
   * instead, as in Betaflight (roll right → flip to the right).
   */
  private turtleMix(dt: number): void {
    this.turtleTime += dt
    const up = rotate(this.upBody, this.state.attitude, WORLD_UP)
    if (up.y > TURTLE_UPRIGHT || this.turtleTime > TURTLE_TIMEOUT) {
      this.stopTurtle()
      return
    }
    const side = this.turtleSide(up)
    this.profile.motors.forEach((m, i) => {
      const on =
        side === 'left' ? m.x < 0 : side === 'right' ? m.x > 0 : side === 'front' ? m.z < 0 : m.z > 0
      this.commands[i] = on ? 1 : 0
      this.motorSign[i] = on ? -1 : 1
    })
  }

  private turtleSide(up: Vec3): TurtleSide {
    const { roll, pitch } = this.sticks
    if (Math.abs(roll) > 0.3 || Math.abs(pitch) > 0.3) {
      if (Math.abs(roll) >= Math.abs(pitch)) return roll > 0 ? 'left' : 'right'
      return pitch > 0 ? 'back' : 'front'
    }
    // Wanted rotation axis: body-up × world-up. Fully inverted it vanishes, so
    // fall back to rolling about the nose axis.
    const axis = cross(this.scratch, up, WORLD_UP)
    let n = Math.sqrt(dot(axis, axis))
    if (n < 0.1) {
      rotate(axis, this.state.attitude, { x: 0, y: 0, z: -1 })
      n = Math.sqrt(dot(axis, axis))
    }
    setVec3(axis, axis.x / n, axis.y / n, axis.z / n)
    let best: TurtleSide = 'left'
    let bestScore = -Infinity
    for (const side of TURTLE_SIDES) {
      // Torque of a reversed (−up) push at the pair's centre: r × (−up).
      const cx = side === 'left' ? -1 : side === 'right' ? 1 : 0
      const cz = side === 'front' ? -1 : side === 'back' ? 1 : 0
      const r = rotate(this.probe, this.state.attitude, { x: cx, y: 0, z: cz })
      const score = dot(cross(this.r, r, { x: -up.x, y: -up.y, z: -up.z }), axis)
      if (score > bestScore) {
        bestScore = score
        best = side
      }
    }
    return best
  }

  /** Pilot-axis rate target, °/s, before smoothing. */
  private computeTarget(): void {
    rateSetpoint(this.sticks, this.rates, this.target)
    if (this.mode !== 'angle') return
    // Measure tilt as one rotation about a horizontal axis. Independent
    // roll/pitch limits let the corners of a square gate exceed angleLimit.
    const up = rotateInverse(this.upBody, this.state.attitude, WORLD_UP)
    const horizontal = Math.hypot(up.x, up.z)
    const tilt = Math.atan2(horizontal, up.y)
    // Exactly inverted has no preferred axis. Roll to recover.
    const roll = horizontal > 1e-9 ? -up.x * tilt / horizontal : tilt
    const pitch = horizontal > 1e-9 ? up.z * tilt / horizontal : 0
    const limit = this.profile.angleLimit * DEG / Math.max(1, Math.hypot(this.sticks.roll, this.sticks.pitch))
    const k = this.profile.angleStrength / DEG
    const maxRate = 800
    this.target[0] = clamp(k * (this.sticks.roll * limit - roll), -maxRate, maxRate)
    this.target[1] = clamp(k * (this.sticks.pitch * limit - pitch), -maxRate, maxRate)
  }

  private sense(world: FlightWorld, fx: number, fz: number, warning: number, far: number): void {
    for (const key of SENSORS) {
      switch (key) {
        case 'front': setVec3(this.probe, fx, 0, fz); break
        case 'back': setVec3(this.probe, -fx, 0, -fz); break
        case 'right': setVec3(this.probe, -fz, 0, fx); break
        case 'left': setVec3(this.probe, fz, 0, -fx); break
        case 'up': setVec3(this.probe, 0, 1, 0); break
        case 'down': setVec3(this.probe, 0, -1, 0); break
      }
      const distance = world.raycast?.(this.state.position, this.probe, far) ?? Infinity
      this.clearance[key] = distance
      this.obstacles[key] = distance <= warning ? distance : Infinity
    }
  }

  private gpsTarget(dt: number, world: FlightWorld, inflow: number): number {
    const p = this.profile
    const spec = p.cinematic!
    const mode = spec.modes[this.cinematicMode]
    const { velocity: v, position: pos, attitude } = this.state
    const nose = rotate(this.probe, attitude, FORWARD)
    const length = Math.max(1e-8, Math.hypot(nose.x, nose.z))
    const fx = nose.x / length, fz = nose.z / length
    if ((this.sensorTime -= dt) <= 0) {
      // Include attitude response time and tilt-limited stopping distance at cruise.
      const speed = Math.hypot(v.x, v.y, v.z)
      const braking = Math.min(mode.brakeDecel, this.gravity * Math.tan(mode.maxTiltDeg * DEG))
      const warn = spec.obstacleWarnDist + 1
      this.sense(world, fx, fz, warn, Math.max(warn, spec.obstacleStopDist + 2 * speed + speed * speed / braking))
      this.sensorTime += 0.03
    }
    const slew = spec.gimbal.maxSpeedDeg * dt
    this.gimbalPitch += clamp(this.gimbalTargetPitch - this.gimbalPitch, -slew, slew)
    const climb = pilotAxis(2 * this.sticks.throttle - 1, 0.06, 0)
    const fwd = pilotAxis(this.sticks.pitch, 0.04, mode.stickExpo)
    const right = pilotAxis(this.sticks.roll, 0.04, mode.stickExpo)
    const yaw = pilotAxis(this.sticks.yaw, 0.04, mode.stickExpo)
    if (Math.max(Math.abs(climb), Math.abs(this.sticks.pitch), Math.abs(this.sticks.roll), Math.abs(this.sticks.yaw)) > 0.15) {
      this.rthActive = this.autoLanding = false
      this.autoTakeoffTarget = null
    }
    const manualLand = climb < -0.7
    if (this.armed && (this.autoLanding || manualLand) && this.inContact && Math.abs(v.y) < (manualLand ? 0.2 : 0.15)) {
      this.touchdown += dt
      if (this.touchdown >= (manualLand ? 0.7 : 0.4)) {
        this.setArmed(false)
        this.autoLanding = false
      }
    } else this.touchdown = 0
    if (!this.armed) {
      this.obstacleBraking = false
      this.holdAlt = this.holdX = this.holdZ = NaN
      this.verticalIntegral = 0
      this.target.fill(0)
      setVec3(this.demand, 0, 0, 0)
      return 0
    }

    const norm = Math.max(1, Math.hypot(fwd, right))
    let vf = fwd * mode.maxHorizSpeed / norm, vr = right * mode.maxHorizSpeed / norm
    let vu = climb * (1 - mode.stickExpo + mode.stickExpo * climb * climb) * (climb >= 0 ? mode.maxAscent : mode.maxDescent)
    if (this.rthActive) {
      const dx = this.homePosition.x - pos.x, dz = this.homePosition.z - pos.z
      const distance = Math.hypot(dx, dz)
      if (pos.y >= this.returnHeight - 0.15) this.returnClimb = false
      const gain = this.returnClimb ? 0 : Math.min(0.65, Math.min(8, mode.maxHorizSpeed) / Math.max(distance, 0.01))
      vf = gain * (dx * fx + dz * fz)
      vr = gain * (-dx * fz + dz * fx)
      vu = (this.returnHeight - pos.y) * 2
      this.holdX = this.holdAlt = NaN
      if (distance < 0.4 && !this.returnClimb && Math.hypot(v.x, v.z) < 0.4) {
        this.requestLand()
        this.holdX = this.homePosition.x
        this.holdZ = this.homePosition.z
      }
    } else {
      if (fwd || right) this.holdX = NaN
      else {
        if (!Number.isFinite(this.holdX) && Math.hypot(v.x, v.z) < 0.25) {
          this.holdX = pos.x
          this.holdZ = pos.z
        }
        if (Number.isFinite(this.holdX)) {
          const dx = this.holdX - pos.x, dz = this.holdZ - pos.z
          vf = dx * fx + dz * fz
          vr = -dx * fz + dz * fx
        }
      }
      if (this.autoLanding) vu = this.obstacles.down < 1 ? -0.6 : -1.5
      else if (this.autoTakeoffTarget !== null) {
        this.holdAlt = this.autoTakeoffTarget
        vu = (this.holdAlt - pos.y) * 1.8
        if (Math.abs(this.holdAlt - pos.y) < 0.1) this.autoTakeoffTarget = null
      } else if (climb) this.holdAlt = NaN
      else {
        if (!Number.isFinite(this.holdAlt) && Math.abs(v.y) < 0.25) this.holdAlt = pos.y
        if (Number.isFinite(this.holdAlt)) vu = (this.holdAlt - pos.y) * 2.5
      }
    }
    // A held descent stick is also the landing command. Taper sink speed
    // above the skids so the touchdown timer sees a settled contact.
    if (manualLand && Number.isFinite(this.obstacles.down)) {
      vu = Math.max(vu, -Math.max(0.45, this.obstacles.down * 0.9))
    }
    vu = clamp(vu, -mode.maxDescent, mode.maxAscent)
    const a = 1 - Math.exp(-dt / mode.accelTime)
    this.demand.x += (vr - this.demand.x) * a
    this.demand.z += (vf - this.demand.z) * a
    vf = this.demand.z
    vr = this.demand.x
    if (this.obstacleAvoidance && mode.obstacleBrake) {
      const vf0 = vf, vr0 = vr, vu0 = vu
      const stop = spec.obstacleStopDist
      const decel = Math.min(mode.brakeDecel, this.gravity * Math.tan(mode.maxTiltDeg * DEG) * 0.65)
      const clearance = this.clearance
      vf = clamp(vf, -safeSpeed(clearance.back, stop, decel), safeSpeed(clearance.front, stop, decel))
      vr = clamp(vr, -safeSpeed(clearance.left, stop, decel), safeSpeed(clearance.right, stop, decel))
      vu = Math.min(vu, safeSpeed(clearance.up, stop, decel))
      this.obstacleBraking = Math.abs(vf - vf0) > 0.05 || Math.abs(vr - vr0) > 0.05 || Math.abs(vu - vu0) > 0.05
    } else {
      this.obstacleBraking = false
    }
    const drag = dragForce(p, this.state, this.drag)
    const ay = clamp((vu - v.y) * 4.5, -0.6 * this.gravity, 1.4 * this.gravity)
    if (!this.inContact) this.verticalIntegral = clamp(this.verticalIntegral + (vu - v.y) * dt, -3, 3)
    const vertical = Math.max(1, this.gravity + ay + this.verticalIntegral - drag.y / p.mass)
    const af = clamp((vf - v.x * fx - v.z * fz) * 2.6, -mode.brakeDecel, mode.brakeDecel) - (drag.x * fx + drag.z * fz) / p.mass
    const ar = clamp((vr + v.x * fz - v.z * fx) * 2.6, -mode.brakeDecel, mode.brakeDecel) - (-drag.x * fz + drag.z * fx) / p.mass
    const pitch = Math.atan2(af, vertical), roll = Math.atan2(ar, vertical)
    const scale = Math.min(1, mode.maxTiltDeg * DEG / Math.max(1e-8, Math.hypot(pitch, roll)))
    const up = rotateInverse(this.upBody, attitude, WORLD_UP)
    this.target[0] = (roll * scale - Math.atan2(-up.x, up.y)) * p.angleStrength / DEG
    this.target[1] = (pitch * scale - Math.atan2(up.z, up.y)) * p.angleStrength / DEG
    this.target[2] = yaw * mode.maxYawDeg
    const thrust = p.mass * vertical / Math.max(0.5, up.y)
    // Invert the exact actuator-disk inflow and ESC thrust-curve model used by the rotor dynamics.
    const S = this.batterySag ? this.battery.speedScale : 1
    if (!(S > 1e-4)) return 1
    const rotor = rotorSpeedForThrust(p, thrust, this.groundEffect, inflow)
    const speed = rotor / S
    const w = commandForThrustFraction(speed * speed, p.thrustExpo ?? 1)
    return clamp((w - p.motorIdle) / (1 - p.motorIdle), 0, 1)
  }

  private substep(dt: number, world: FlightWorld): void {
    const p = this.profile
    const s = this.state
    const w = s.angularVelocity

    // Sample ground effect and axial inflow up front so gpsTarget and rotor thrust share them.
    const up0 = rotate(this.upBody, s.attitude, WORLD_UP)
    const upright = up0.y > Math.SQRT1_2
    const height = world.groundDistance ? world.groundDistance(s.position) : Infinity
    this.groundEffect = groundEffectFactor(p.propRadius, height, up0.y)
    const inflow = dot(s.velocity, up0)

    // 1. Setpoint: sticks → rates → first-order RC smoothing.
    let throttle: number
    if (this.mode === 'gps' && p.cinematic) throttle = this.gpsTarget(dt, world, inflow)
    else {
      this.obstacleBraking = false
      this.computeTarget()
      throttle = applyThrottleCurve(this.sticks.throttle, this.throttleCurve)
    }
    const a = 1 - Math.exp(-dt / this.rcSmoothing)
    for (let i = 0; i < 3; i++) this.setpoint[i]! += (this.target[i]! - this.setpoint[i]!) * a

    // 2. Rate PID per body axis. Pilot → body: pitch ↔ −x, yaw ↔ −y, roll ↔ −z.
    const [spRoll, spPitch, spYaw] = this.setpoint
    // A wall pressing on a banked duct applies sustained roll/pitch torque.
    // Keep rejecting that load while upright. Freeze on supports, when
    // tumbling, and for yaw against any surface that can pin the frame.
    const active = this.armed && !this.turtle
    const stabilize = active && (!this.inContact || (this.sideContactOnly && upright))
    const ix = this.pid.x.integral, iy = this.pid.y.integral, iz = this.pid.z.integral
    const tx = updatePidAxis(this.gains.pitch, this.pid.x, -spPitch * DEG, w.x, dt, stabilize)
    const ty = updatePidAxis(this.gains.yaw, this.pid.y, -spYaw * DEG, w.y, dt, active && !this.inContact)
    const tz = updatePidAxis(this.gains.roll, this.pid.z, -spRoll * DEG, w.z, dt, stabilize)

    // 3. Mixer (airmode) and motors.
    if (this.turtle) this.turtleMix(dt)
    else if (this.armed) {
      const saturated = mixMotorCommands(p, this.table, this.hoverSlope, throttle, tx, ty, tz, this.commands)
      // A collective shift still delivers all requested torque. Only stop
      // winding up when torque was scaled, and allow each axis to unwind.
      if (saturated) {
        if (tx * (this.pid.x.integral - ix) > 0) this.pid.x.integral = ix
        if (ty * (this.pid.y.integral - iy) > 0) this.pid.y.integral = iy
        if (tz * (this.pid.z.integral - iz) > 0) this.pid.z.integral = iz
      }
    } else {
      this.commands.fill(0)
      this.resetControllers()
    }
    stepMotors(p, this.commands, this.armed, s.motorSpeed, dt, this.batterySag ? this.battery.speedScale : 1)
    if (this.batterySag) this.battery.step(s.motorSpeed, dt)

    // 4. Thrust, with ground effect and actuator-disk axial inflow losses.
    // Recompute `up` in case gpsTarget / computeTarget / turtleMix reused `this.upBody`.
    const up = rotate(this.upBody, s.attitude, WORLD_UP)
    let thrust = 0
    let tauX = 0
    let tauY = 0
    let tauZ = 0
    for (let i = 0; i < 4; i++) {
      const m = p.motors[i]!
      const speed = s.motorSpeed[i]!
      const sign = this.motorSign[i]!
      const t =
        sign > 0
          ? rotorThrust(p, speed, this.groundEffect, inflow)
          : -motorThrust(p, speed) * REVERSE_EFFICIENCY
      thrust += t
      tauX += -m.z * t
      tauY += -m.spin * p.torqueToThrust * t
      tauZ += m.x * t
    }

    // 5. Linear dynamics (semi-implicit Euler).
    setVec3(this.force, 0, 0, 0)
    addScaled(this.force, up, thrust)
    this.force.y -= p.mass * this.gravity
    addScaled(this.force, dragForce(p, s, this.drag), 1)
    addScaled(s.velocity, this.force, dt / p.mass)
    addScaled(s.position, s.velocity, dt)

    // 6. Angular dynamics: τ − damping·ω − ω × Iω, body frame.
    const I = p.inertia
    setVec3(this.iw, I.x * w.x, I.y * w.y, I.z * w.z)
    cross(this.gyroscopic, w, this.iw)
    setVec3(
      this.torque,
      tauX - p.angularDamping * w.x - this.gyroscopic.x,
      tauY - p.angularDamping * w.y - this.gyroscopic.y,
      tauZ - p.angularDamping * w.z - this.gyroscopic.z,
    )
    w.x += (this.torque.x / I.x) * dt
    w.y += (this.torque.y / I.y) * dt
    w.z += (this.torque.z / I.z) * dt
    integrateBodyRate(s.attitude, w, dt)

    // 7. Collisions.
    this.inContact = this.resolveContacts(world)

    this.time += dt
    if (++this.stepCount % this.telemetryEvery === 0) this.record()
  }

  /**
   * Gather all contacts at the same pose and pre-impact velocity. Moving the
   * frame after the first duct hides the other duct against a flat wall and
   * turns even a square impact into an off-centre hit.
   */
  private resolveContacts(world: FlightWorld): boolean {
    const p = this.profile
    const s = this.state
    let count = 0
    let impactDetected = false
    let supported = false
    const correction = setVec3(this.correction, 0, 0, 0)
    for (const collider of p.colliders) {
      const arm = rotate(this.arm, s.attitude, collider)
      setVec3(this.probe, s.position.x + arm.x, s.position.y + arm.y, s.position.z + arm.z)
      this.contact.surface = undefined
      if (!world.contact(this.probe, collider.radius, this.contact)) continue
      const n = this.contact.normal
      // Contact point relative to the centre of mass, world frame.
      setVec3(this.r, arm.x - n.x * collider.radius, arm.y - n.y * collider.radius, arm.z - n.z * collider.radius)
      const vn = dot(this.pointVelocity(this.r), n)

      // A breakable surface (glass) may give way: fly through it, slowed.
      if (this.contact.surface !== undefined && vn < 0 && world.shatter && this.breakThrough(world, -vn)) continue

      if (Math.abs(n.y) >= Math.SQRT1_2) supported = true
      // Coplanar contacts share one penetration correction.
      const depth = this.contact.depth - dot(correction, n)
      if (depth > 0) addScaled(correction, n, depth)
      const impact = -vn
      if (this.armed && !this.invincible && impact > p.crashSpeed) {
        this.crash = { speed: impact, normal: { x: n.x, y: n.y, z: n.z } }
        this.armed = false
        this.onCrash?.(this.crash)
      }
      const rebound = impact > IMPACT_THRESHOLD ? p.restitution * impact : 0
      if (rebound > 0) impactDetected = true
      this.contacts[count++]!.prepare(this.r, n, s, p, rebound)
    }
    this.sideContactOnly = count > 0 && !supported
    if (!count) return false
    addScaled(s.position, correction, 1)

    // Iterations redistribute load between the supports. A hard impact
    // needs tighter convergence than the small impulses of resting contact.
    const passes = impactDetected ? 40 : 6
    for (let pass = 0; pass < passes; pass++) {
      for (let i = 0; i < count; i++) this.contacts[i]!.solve(s, 1 / p.mass, p.friction)
    }
    return true
  }

  /**
   * Ask the world whether the surface just hit breaks. If it does, the drone
   * keeps going with part of its speed and a small tumble from the impact —
   * and it is not a crash, whatever the speed.
   */
  private breakThrough(world: FlightWorld, speed: number): boolean {
    const s = this.state
    const v = s.velocity
    const broke = world.shatter!(this.contact.surface!, {
      speed,
      energy: 0.5 * this.profile.mass * dot(v, v),
      normal: { x: this.contact.normal.x, y: this.contact.normal.y, z: this.contact.normal.z },
      position: { x: s.position.x, y: s.position.y, z: s.position.z },
      velocity: { x: v.x, y: v.y, z: v.z },
    })
    if (!broke) return false
    setVec3(v, v.x * BREAK_THROUGH_KEEP, v.y * BREAK_THROUGH_KEEP, v.z * BREAK_THROUGH_KEEP)
    // The pane catches the frame slightly off-centre: part of the speed lost
    // becomes a nose-up kick, Δω ≈ Δv / k with k the radius of gyration.
    const lost = speed * (1 - BREAK_THROUGH_KEEP)
    const k = Math.sqrt(this.profile.inertia.x / this.profile.mass)
    s.angularVelocity.x += (BREAK_OFF_CENTRE * lost) / k
    return true
  }

  /** Velocity of the body point at `r` (world, from the centre of mass): v + ω × r. */
  private pointVelocity(r: Vec3): Vec3 {
    const s = this.state
    const w = rotate(this.omegaWorld, s.attitude, s.angularVelocity)
    return setVec3(
      this.pointVel,
      s.velocity.x + w.y * r.z - w.z * r.y,
      s.velocity.y + w.z * r.x - w.x * r.z,
      s.velocity.z + w.x * r.y - w.y * r.x,
    )
  }

  private record(): void {
    const s = this.state
    const w = s.angularVelocity
    const sample = this.telemetry.next()
    sample.t = this.time
    sample.setpoint[0] = this.setpoint[0]
    sample.setpoint[1] = this.setpoint[1]
    sample.setpoint[2] = this.setpoint[2]
    sample.gyro[0] = -w.z / DEG
    sample.gyro[1] = -w.x / DEG
    sample.gyro[2] = -w.y / DEG
    for (let i = 0; i < 4; i++) sample.motors[i] = s.motorSpeed[i]!
    sample.throttle = this.sticks.throttle
    sample.speed = Math.sqrt(dot(s.velocity, s.velocity))
    sample.groundEffect = this.groundEffect
    sample.voltage = this.packVoltage
  }
}
