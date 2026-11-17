/** A snapshot of one controller: axes −1 … 1, button values 0 … 1. */
export type RawPad = { axes: readonly number[]; buttons: readonly number[] }

/**
 * A physical axis mapped to one stick channel — the per-channel row of
 * Liftoff's calibration "Fine-tune" screen. The raw value is mapped piecewise
 * through `min → mid → max`, so an off-centre gimbal still reads exactly
 * centre (and exactly 50 % throttle) at its mid point.
 */
export type AxisBinding = {
  axis: number
  /** Raw value at one end of travel. */
  min: number
  /** Raw value that reads as stick centre (throttle: 50 %). */
  mid: number
  /** Raw value at the other end of travel. */
  max: number
  /** Flip the channel direction. */
  invert: boolean
  /**
   * 0 … 0.25 of travel ignored: around centre for roll / pitch / yaw, at the
   * bottom for throttle. The rest of the travel is rescaled so full stick is
   * still full rate — no step at the deadzone edge.
   */
  deadzone: number
  /** Widen min / max live whenever the stick travels past them (endpoint drift). */
  auto: boolean
}

/**
 * An arm / mode switch. Radios expose switches as axes (a 2- or 3-position
 * switch jumps between −1, 0, 1); gamepads only have buttons, which act as
 * toggles so a momentary button can hold "armed".
 */
export type SwitchBinding =
  | { kind: 'axis'; axis: number; threshold: number; invert: boolean }
  | { kind: 'button'; button: number; toggle: boolean }

export type ControllerCalibration = {
  /** `Gamepad.id` this calibration was made on. */
  id: string
  throttle: AxisBinding
  roll: AxisBinding
  pitch: AxisBinding
  yaw: AxisBinding
  arm: SwitchBinding | null
  /** ON = angle (self-level), OFF = acro. */
  angleMode: SwitchBinding | null
}

export const STICK_CHANNELS = ['throttle', 'roll', 'pitch', 'yaw'] as const

export const MAX_DEADZONE = 0.25

export type StickChannel = (typeof STICK_CHANNELS)[number]
