import { dragForce, groundEffectFactor } from './aero'
import { Battery } from './battery'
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
import { buildMixTable, type MixTable, mix } from './mixer'
import { motorThrust, stepMotors } from './motors'
import { autoGains, createPidAxis, type PidAxisState, resetPidAxis, updatePidAxis } from './pid'
import { boundingRadius } from './profiles'
import { rateSetpoint } from './rates'
import { Telemetry } from './telemetry'
import { applyThrottleCurve, LINEAR_THROTTLE } from './throttle'
import type {
  Contact,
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

const WORLD_UP: Vec3 = { x: 0, y: 1, z: 0 }
/** Body-up · world-up above which turtle mode considers the frame righted. */
const TURTLE_UPRIGHT = 0.85
/** Give up a flip that is not happening (stuck in a corner), s. */
const TURTLE_TIMEOUT = 4
/** Props spinning backwards push far less than forwards. */
const REVERSE_EFFICIENCY = 0.6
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
  private readonly arm = vec3()
  private readonly probe = vec3()
  private readonly r = vec3()
  private readonly tangent = vec3()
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
    this.rcSmoothing = options.rcSmoothing ?? 0.02
    this.telemetryEvery = options.telemetryEvery ?? 4
    this.telemetry = new Telemetry(1024)
    this.setProfile(profile)
  }

  /** Swap airframe. Re-derives the mixer and a model-based PID tune. */
  setProfile(profile: DroneProfile, rates: RateProfile = profile.rates): void {
    this.profile = profile
    this.rates = rates
    this.table = buildMixTable(profile)
    this.gains = autoGains(profile)
    this.bounding = boundingRadius(profile)
    this.maxAccel = (profile.motors.length * profile.maxThrustPerMotor) / profile.mass
    if (this.battery?.spec !== profile.battery) this.battery = new Battery(profile.battery)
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
      return false
    }
    if (this.armed) return true
    if (this.sticks.throttle > 0.05 || this.crash) return false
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
    // Self-level: current roll / pitch from where world-up sits in the body
    // frame (atan2 keeps it meaningful upside down, so the quad rights itself).
    const up = rotateInverse(this.upBody, this.state.attitude, WORLD_UP)
    const roll = Math.atan2(-up.x, up.y)
    const pitch = Math.atan2(up.z, up.y)
    const limit = this.profile.angleLimit * DEG
    const k = this.profile.angleStrength / DEG
    const maxRate = 800
    this.target[0] = clamp(k * (this.sticks.roll * limit - roll), -maxRate, maxRate)
    this.target[1] = clamp(k * (this.sticks.pitch * limit - pitch), -maxRate, maxRate)
  }

  private substep(dt: number, world: FlightWorld): void {
    const p = this.profile
    const s = this.state
    const w = s.angularVelocity

    // 1. Setpoint: sticks → rates → first-order RC smoothing.
    this.computeTarget()
    const a = 1 - Math.exp(-dt / this.rcSmoothing)
    for (let i = 0; i < 3; i++) this.setpoint[i]! += (this.target[i]! - this.setpoint[i]!) * a

    // 2. Rate PID per body axis. Pilot → body: pitch ↔ −x, yaw ↔ −y, roll ↔ −z.
    const [spRoll, spPitch, spYaw] = this.setpoint
    const integrate = this.armed && !this.inContact
    const tx = updatePidAxis(this.gains.pitch, this.pid.x, -spPitch * DEG, w.x, dt, integrate)
    const ty = updatePidAxis(this.gains.yaw, this.pid.y, -spYaw * DEG, w.y, dt, integrate)
    const tz = updatePidAxis(this.gains.roll, this.pid.z, -spRoll * DEG, w.z, dt, integrate)

    // 3. Mixer (airmode) and motors.
    const throttle = applyThrottleCurve(this.sticks.throttle, this.throttleCurve)
    if (this.turtle) this.turtleMix(dt)
    else if (this.armed) mix(this.table, throttle, tx, ty, tz, this.commands)
    else {
      this.commands.fill(0)
      this.resetControllers()
    }
    stepMotors(p, this.commands, this.armed, s.motorSpeed, dt, this.batterySag ? this.battery.speedScale : 1)
    if (this.batterySag) this.battery.step(s.motorSpeed, dt)

    // 4. Thrust, with ground effect and inflow (prop pitch speed) losses.
    const up = rotate(this.upBody, s.attitude, WORLD_UP)
    const height = world.groundDistance ? world.groundDistance(s.position) : Infinity
    this.groundEffect = groundEffectFactor(p.propRadius, height, up.y)
    const inflow = dot(s.velocity, up)
    let thrust = 0
    let tauX = 0
    let tauY = 0
    let tauZ = 0
    for (let i = 0; i < 4; i++) {
      const m = p.motors[i]!
      const speed = s.motorSpeed[i]!
      const pitchSpeed = p.propPitchSpeed * Math.max(speed, 0.05)
      const inflowLoss = clamp(1 - inflow / pitchSpeed, 0, 1.25)
      const sign = this.motorSign[i]!
      const t = motorThrust(p, speed) * (sign > 0 ? this.groundEffect * inflowLoss : -REVERSE_EFFICIENCY)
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
   * Sequential impulses, one collider sphere at a time: push the body out of
   * the surface, then apply a normal impulse at the contact point (restitution
   * only for real impacts, so resting contact does not jitter) and a Coulomb
   * friction impulse capped at μ·jₙ. Because the impulse acts at the duct, not
   * the centre, clipping a wall or landing on one duct tips the frame the way a
   * real whoop does.
   */
  private resolveContacts(world: FlightWorld): boolean {
    const p = this.profile
    const s = this.state
    let touched = false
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

      touched = true
      addScaled(s.position, n, this.contact.depth)
      if (vn >= 0) continue
      const impact = -vn
      if (this.armed && !this.invincible && impact > p.crashSpeed) {
        this.crash = { speed: impact, normal: { x: n.x, y: n.y, z: n.z } }
        this.armed = false
        this.onCrash?.(this.crash)
      }
      const e = impact > IMPACT_THRESHOLD ? p.restitution : 0
      const jn = (-(1 + e) * vn) / this.inverseEffectiveMass(this.r, n)
      this.applyImpulse(this.r, n, jn)

      const vp = this.pointVelocity(this.r)
      const vn2 = dot(vp, n)
      const t = setVec3(this.tangent, vp.x - vn2 * n.x, vp.y - vn2 * n.y, vp.z - vn2 * n.z)
      const slip = Math.sqrt(dot(t, t))
      if (slip < 1e-6) continue
      setVec3(t, t.x / slip, t.y / slip, t.z / slip)
      const jt = Math.min(slip / this.inverseEffectiveMass(this.r, t), p.friction * jn)
      this.applyImpulse(this.r, t, -jt)
    }
    return touched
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

  /** World-frame I⁻¹·v, via the body frame where the inertia is diagonal. */
  private inverseInertiaWorld(out: Vec3, v: Vec3): Vec3 {
    const I = this.profile.inertia
    rotateInverse(out, this.state.attitude, v)
    setVec3(out, out.x / I.x, out.y / I.y, out.z / I.z)
    return rotate(out, this.state.attitude, out)
  }

  /** 1/m + d · ((I⁻¹ (r × d)) × r): how hard it is to change the point's speed along d. */
  private inverseEffectiveMass(r: Vec3, d: Vec3): number {
    cross(this.scratch, r, d)
    this.inverseInertiaWorld(this.scratch, this.scratch)
    cross(this.scratch, this.scratch, r)
    return 1 / this.profile.mass + dot(d, this.scratch)
  }

  /** Impulse of magnitude `j` along unit `d`, applied at `r`. */
  private applyImpulse(r: Vec3, d: Vec3, j: number): void {
    const s = this.state
    const I = this.profile.inertia
    addScaled(s.velocity, d, j / this.profile.mass)
    cross(this.scratch, r, d)
    rotateInverse(this.scratch, s.attitude, this.scratch)
    s.angularVelocity.x += (this.scratch.x * j) / I.x
    s.angularVelocity.y += (this.scratch.y * j) / I.y
    s.angularVelocity.z += (this.scratch.z * j) / I.z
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
    sample.voltage = this.battery.voltage
  }
}
