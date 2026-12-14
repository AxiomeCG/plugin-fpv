import { copyVec3, type DroneProfile, FlightSim, type FlightWorld, type Sticks, type Vec3, vec3 } from '../flight'
import type { RaceTracker } from '../race/race'
import {
  autoWiden,
  type ControllerCalibration,
  KeyboardSticks,
  TouchSticks,
  pollGamepad,
  type RawPad,
  readSticks,
  STICK_CHANNELS,
  SwitchReader,
} from '../input'

export type Spawn = { position: Vec3; heading: number }
export type InputSource = 'gamepad' | 'keyboard' | 'touch'

/** Something in the scene the pilot can act on with E — the door ahead. */
export type Interactable = {
  /** What it is, for the HUD prompt ("Door 4"). */
  label: string
  /** What E would do to it ("open", "close"). */
  verb: string
  interact(): void
}

/**
 * One flight: the sim plus everything between the pilot's hands and it.
 * Framework-free so the lab sandbox and the Pascal plugin drive it the same
 * way — call `frame(dt, world)` once per rendered frame and read `sim.state`.
 */
/**
 * How the quad arms:
 *   'auto'   — Liftoff style: it arms by itself whenever the throttle is down
 *              and no crash is latched. Nothing to remember as a beginner.
 *   'switch' — Betaflight style: an arm switch on the radio (OFF → ON edge),
 *              or Space on the keyboard, with the throttle down.
 */
export type ArmMode = 'auto' | 'switch'

/** How far a pad stick must move from its last reading to take control back from the keyboard. */
const PAD_TAKEOVER = 0.06

/**
 * One flight: the sim plus everything between the pilot's hands and it.
 * Framework-free so the lab sandbox and the Pascal plugin drive it the same
 * way — call `frame(dt, world)` once per rendered frame and read `sim.state`.
 *
 * Radio and keyboard are both live: whichever was used last flies. Pressing a
 * flight key hands control to the keyboard; moving a gimbal takes it back.
 */
export class FlightSession {
  readonly sim: FlightSim
  readonly touch = new TouchSticks()
  private cinematicInput = false
  private fpvSpring: 'held' | 'center' = 'held'
  readonly keyboard = new KeyboardSticks()
  readonly sticks: Sticks = { throttle: 0, roll: 0, pitch: 0, yaw: 0 }
  source: InputSource = 'keyboard'
  armMode: ArmMode = 'auto'
  padIndex: number | null = null
  /** Set by an angle-mode switch; null = no switch bound, the settings decide. */
  switchMode: 'acro' | 'angle' | null = null
  /** Barrel distortion the lens pass is rendering with (0 = none); the HUD matches it. */
  lensK = 0
  /** Lap timing when the map has a race course. */
  race: RaceTracker | null = null
  /** What E acts on right now; the host scene sets it every frame (null = nothing in reach). */
  interactable: Interactable | null = null
  private readonly lastPosition = vec3()

  /** The saved calibration, as handed in — used to detect changes. */
  private savedCalibration: ControllerCalibration | null = null
  /** Working copy: "Auto" channels widen it in flight without touching the saved one. */
  private calibration: ControllerCalibration | null = null
  private readonly armSwitch = new SwitchReader(null)
  private readonly modeSwitch = new SwitchReader(null)
  private armWasOn: boolean | null = null
  private throttleWasUp = false
  private manualDisarm = false
  /** Set by `reset()`; the world gets its own reset on the next frame (it is only known there). */
  private worldResetPending = false
  private readonly raw = { axes: [] as number[], buttons: [] as number[] }
  private readonly padSticks: Sticks = { throttle: 0, roll: 0, pitch: 0, yaw: 0 }
  private readonly lastPad: Sticks = { throttle: 0, roll: 0, pitch: 0, yaw: 0 }

  constructor(
    profile: DroneProfile,
    public spawn: Spawn = { position: vec3(0, 0.1, 0), heading: 0 },
  ) {
    this.sim = new FlightSim(profile)
    this.reset()
  }

  setController(padIndex: number | null, calibration: ControllerCalibration | null): void {
    if (padIndex === this.padIndex && calibration === this.savedCalibration) return
    this.padIndex = padIndex
    this.savedCalibration = calibration
    this.calibration = calibration ? structuredClone(calibration) : null
    // Sample a newly selected pad even inside the takeover deadband,
    // which is wider than the arming threshold.
    if (padIndex !== null && calibration) this.source = 'gamepad'
    this.armSwitch.binding = calibration?.arm ?? null
    this.modeSwitch.binding = calibration?.angleMode ?? null
    this.armSwitch.reset()
    this.modeSwitch.reset()
    // Never inherit "armed" across a controller change.
    this.armWasOn = null
    this.throttleWasUp = false
    this.manualDisarm = false
    this.sim.setArmed(false)
  }

  /** Fresh start at the spawn: level, disarmed, full pack, broken glass back. */
  reset(): void {
    this.worldResetPending = true
    this.race?.reset()
    this.sim.reset(this.spawn.position, this.spawn.heading)
    this.resetInput()
    // A still-on arm switch must be cycled before the next arm, like a real FC.
    this.armWasOn = null
    this.throttleWasUp = false
    this.manualDisarm = false
  }

  /**
   * Freeze the flight for a frame (a dialog is open, sticks are being moved
   * for calibration): motors off, and the arm switch must be cycled after,
   * so flipping it during calibration cannot arm on close.
   */
  hold(): void {
    this.sim.setArmed(false)
    if (this.sim.turtle) this.sim.stopTurtle()
    this.armWasOn = null
    this.throttleWasUp = false
    this.manualDisarm = false
  }

  /** Keyboard / UI arm toggle — toggles arming in both auto and switch modes. */
  toggleArm(): boolean {
    if (this.sim.armed) {
      this.manualDisarm = true
      this.throttleWasUp = false
      return this.sim.setArmed(false)
    }
    // A button event can arrive between frames, after the throttle moved.
    this.sampleInput(0)
    const armed = this.sim.setArmed(true)
    if (armed) {
      this.manualDisarm = false
      this.throttleWasUp = false
    }
    return armed
  }

  /** T: flip over (turtle mode), or cancel a flip in progress. */
  /** E: act on whatever is in front of the drone. */
  interact(): void {
    this.interactable?.interact()
  }

  toggleTurtle(): boolean {
    if (this.sim.turtle) {
      this.sim.stopTurtle()
      return false
    }
    return this.sim.startTurtle()
  }

  private resetInput(): void {
    if (!this.cinematicInput) this.fpvSpring = this.touch.throttleSpring
    this.cinematicInput = this.sim.profile.category === 'cinematic'
    this.keyboard.springThrottle = this.cinematicInput
    this.touch.throttleSpring = this.cinematicInput ? 'center' : this.fpvSpring
    this.touch.reset(this.cinematicInput)
    this.keyboard.sticks.throttle = this.cinematicInput ? 0.5 : 0
    Object.assign(this.sticks, this.keyboard.sticks)
    this.sim.setSticks(this.sticks)
  }

  /** Read the active source before any arming decision. A zero dt polls without slewing. */
  private sampleInput(dt: number): RawPad | null {
    const raw = this.padIndex !== null && this.calibration ? pollGamepad(this.padIndex, this.raw) : null
    if (this.cinematicInput !== (this.sim.profile.category === 'cinematic')) this.resetInput()
    const touchMoved = this.touch.consumeMoved()
    if (this.keyboard.active) this.source = 'keyboard'
    else if (this.touch.active || touchMoved) this.source = 'touch'
    const keys = this.keyboard.update(dt)

    if (raw && this.calibration) {
      for (const channel of STICK_CHANNELS) autoWiden(raw, this.calibration[channel])
      readSticks(raw, this.calibration, this.padSticks)
      const p = this.padSticks
      const l = this.lastPad
      const moved = Math.max(
        Math.abs(p.throttle - l.throttle),
        Math.abs(p.roll - l.roll),
        Math.abs(p.pitch - l.pitch),
        Math.abs(p.yaw - l.yaw),
      )
      if (!this.keyboard.active && !this.touch.active && !touchMoved && moved > PAD_TAKEOVER) this.source = 'gamepad'
      if (moved > PAD_TAKEOVER || this.source === 'gamepad') Object.assign(this.lastPad, p)
    } else if (this.source === 'gamepad') this.source = 'keyboard'

    if (this.source === 'gamepad') {
      Object.assign(this.sticks, this.padSticks)
      // Keep the keyboard throttle where the radio left it: no jump on hand-over.
      this.keyboard.sticks.throttle = this.padSticks.throttle
    } else if (this.source === 'touch') {
      Object.assign(this.sticks, this.touch.sticks)
      this.keyboard.sticks.throttle = this.sticks.throttle
    } else Object.assign(this.sticks, keys)
    if (this.source !== 'touch' && !this.touch.active && this.touch.throttleSpring === 'held') {
      this.touch.sticks.throttle = this.sticks.throttle
    }

    this.sim.setSticks(this.sticks)
    return raw
  }

  frame(dt: number, world: FlightWorld): void {
    if (this.worldResetPending) {
      this.worldResetPending = false
      world.reset?.()
    }
    const raw = this.sampleInput(dt)
    let disarmEdge = false
    if (raw) {
      if (this.armSwitch.binding) {
        const on = this.armSwitch.read(raw)
        // The first sample only establishes state. Space and S still work
        // when the radio is sitting off, and a switch left on must cycle.
        if (on && this.armWasOn === false && (this.cinematicInput || this.padSticks.throttle <= 0.05)) {
          if (this.sim.setArmed(true)) this.manualDisarm = false
        } else if (!on && this.armWasOn === true) {
          disarmEdge = true
          if (this.sim.armed) this.manualDisarm = true
          this.sim.setArmed(false)
          this.throttleWasUp = false
        }
        this.armWasOn = on
      }
      this.switchMode = this.modeSwitch.binding ? (this.modeSwitch.read(raw) ? 'angle' : 'acro') : null
    } else this.switchMode = null

    if (this.cinematicInput) {
      const rate = raw && this.source === 'gamepad' && !this.keyboard.gimbalRate
        ? (raw.buttons[5] ?? 0) - (raw.buttons[4] ?? 0) : this.keyboard.gimbalRate
      this.sim.nudgeGimbal(rate, dt)
    }

    const loweredByKey = (this.sim.armed || this.sticks.throttle <= 0.05) && this.keyboard.consumeThrottleDown()
    if (this.sim.armed) {
      this.throttleWasUp = false
    } else if (!this.sim.crash && !this.sim.turtle) {
      if (this.sim.mode === 'gps') {
        if (this.sticks.throttle > 0.56) this.sim.setArmed(true)
      } else {
        if (this.sticks.throttle > 0.12) this.throttleWasUp = true
        const throttleLowered =
          this.sticks.throttle <= 0.05 &&
          (this.throttleWasUp || (this.source === 'keyboard' && loweredByKey && !disarmEdge))
        const shouldArm =
          (this.armMode === 'auto' && this.sticks.throttle <= 0.05 && (!this.manualDisarm || throttleLowered)) ||
          (this.armMode === 'switch' && throttleLowered)
        if (shouldArm && this.sim.setArmed(true)) {
          this.manualDisarm = false
          this.throttleWasUp = false
        }
      }
    }
    copyVec3(this.lastPosition, this.sim.state.position)
    this.sim.step(dt, world)
    this.race?.update(this.lastPosition, this.sim.state.position, this.sim.time)
  }
}
