import { describe, expect, test } from 'bun:test'
import type { Sticks } from '../flight'
import { CalibrationWizard } from './calibration'
import {
  autoWiden,
  bindingIssues,
  centeredAxis,
  migrateCalibration,
  readSticks,
  standardGamepadCalibration,
  SwitchReader,
  throttleAxis,
} from './mapping'
import type { AxisBinding, RawPad } from './types'

/**
 * A radio in USB-joystick mode with a deliberately awkward layout:
 *   0 roll, 1 pitch (forward = −1), 2 throttle, 3 yaw, 4 arm switch,
 *   5 three-position mode switch, 6 a slider left alone, 7 a noisy pot.
 * Throttle only reaches 0.92 at the top, like an uncalibrated gimbal.
 */
type Radio = { roll: number; pitch: number; throttle: number; yaw: number; arm: number; mode: number }
const rest: Radio = { roll: 0, pitch: 0, throttle: -1, yaw: 0, arm: -1, mode: -1 }
const radio = (r: Partial<Radio>): RawPad => {
  const v = { ...rest, ...r }
  return { axes: [v.roll, -v.pitch, v.throttle, v.yaw, v.arm, v.mode, 0.1, 0.02], buttons: [0, 0] }
}

function calibrate(): CalibrationWizard {
  const w = new CalibrationWizard('EdgeTX RadioMaster TX16S Joystick')
  for (const s of [-1, 1]) {
    w.feed(radio({ roll: s, pitch: s, yaw: s, throttle: s === 1 ? 0.92 : -1, arm: s, mode: s }))
  }
  expect(w.next()).toBe(true) // extents
  w.feed(radio({}))
  expect(w.next()).toBe(true) // rest
  const hold = (r: Partial<Radio>) => {
    w.feed(radio(r))
    expect(w.next()).toBe(true)
  }
  hold({ throttle: 0.92 })
  hold({ yaw: 1 })
  hold({ pitch: 1 })
  hold({ roll: 1 })
  hold({ arm: 1 })
  hold({ mode: 0 }) // middle position of the 3-pos switch = angle
  expect(w.step).toBe('done')
  return w
}

describe('calibration wizard', () => {
  test('maps an arbitrary radio layout, including inverted pitch', () => {
    const c = calibrate().result()!
    expect(c.throttle.axis).toBe(2)
    expect(c.yaw.axis).toBe(3)
    expect(c.pitch.axis).toBe(1)
    expect(c.pitch.invert).toBe(true)
    expect(c.roll.axis).toBe(0)
    expect(c.arm).toEqual({ kind: 'axis', axis: 4, threshold: 0, invert: false })
    expect(c.angleMode).toMatchObject({ kind: 'axis', axis: 5, threshold: -0.5 })
  })

  test('calibrated sticks read in pilot conventions', () => {
    const c = calibrate().result()!
    const out: Sticks = { throttle: 0, roll: 0, pitch: 0, yaw: 0 }
    readSticks(radio({}), c, out)
    expect(out).toEqual({ throttle: 0, roll: 0, pitch: 0, yaw: 0 })
    readSticks(radio({ throttle: 0.92, roll: 1, pitch: 1, yaw: -1 }), c, out)
    expect(out.throttle).toBeCloseTo(1)
    expect(out.roll).toBeCloseTo(1)
    expect(out.pitch).toBeCloseTo(1)
    expect(out.yaw).toBeCloseTo(-1)
  })

  test('refuses to bind a channel nobody moved', () => {
    const w = new CalibrationWizard('pad')
    w.feed(radio({ roll: 1 }))
    w.next()
    w.feed(radio({}))
    w.next()
    w.feed(radio({ throttle: -0.9 })) // barely moved
    expect(w.candidate()).toBeNull()
    expect(w.next()).toBe(false)
    expect(w.step).toBe('throttle')
  })

  test('arm and angle mode can be skipped', () => {
    const w = new CalibrationWizard('pad')
    for (const s of [-1, 1]) w.feed(radio({ roll: s, pitch: s, yaw: s, throttle: s }))
    w.next()
    w.feed(radio({}))
    w.next()
    for (const r of [{ throttle: 1 }, { yaw: 1 }, { pitch: 1 }, { roll: 1 }]) {
      w.feed(radio(r))
      w.next()
    }
    w.skip()
    w.skip()
    const c = w.result()!
    expect(c.arm).toBeNull()
    expect(c.angleMode).toBeNull()
  })
})

describe('mapping', () => {
  test('deadband zeroes the centre and rescales the rest', () => {
    const c = standardGamepadCalibration('Xbox')
    const pad = (x: number): RawPad => ({ axes: [0, 0, x, 0], buttons: [] })
    const out: Sticks = { throttle: 0, roll: 0, pitch: 0, yaw: 0 }
    expect(readSticks(pad(0.04), c, out).roll).toBe(0)
    expect(readSticks(pad(1), c, out).roll).toBeCloseTo(1)
    expect(readSticks(pad(0.525), c, out).roll).toBeCloseTo(0.5)
  })

  test('standard gamepad: left stick up is full throttle, released is half', () => {
    const c = standardGamepadCalibration('Xbox')
    const out: Sticks = { throttle: 0, roll: 0, pitch: 0, yaw: 0 }
    expect(readSticks({ axes: [0, -1, 0, 0], buttons: [] }, c, out).throttle).toBeCloseTo(1)
    expect(readSticks({ axes: [0, 0, 0, 0], buttons: [] }, c, out).throttle).toBeCloseTo(0.5)
    expect(readSticks({ axes: [0, 0, 0, -1], buttons: [] }, c, out).pitch).toBeCloseTo(1)
  })

  test('toggle buttons flip on the press edge only', () => {
    const r = new SwitchReader({ kind: 'button', button: 0, toggle: true })
    const press = (v: number): RawPad => ({ axes: [], buttons: [v] })
    expect(r.read(press(1))).toBe(true)
    expect(r.read(press(1))).toBe(true) // held
    expect(r.read(press(0))).toBe(true)
    expect(r.read(press(1))).toBe(false)
  })
})

describe('fine-tune mapping', () => {
  const axis = (over: Partial<AxisBinding> = {}): AxisBinding => ({
    axis: 0,
    min: -1,
    mid: 0,
    max: 1,
    invert: false,
    deadzone: 0,
    auto: false,
    ...over,
  })
  const at = (v: number): RawPad => ({ axes: [v], buttons: [] })

  test('an off-centre mid reads exactly 0, each side still reaches ±1', () => {
    const b = axis({ min: -0.9, mid: 0.1, max: 0.8 })
    expect(centeredAxis(at(0.1), b)).toBeCloseTo(0)
    expect(centeredAxis(at(0.8), b)).toBeCloseTo(1)
    expect(centeredAxis(at(-0.9), b)).toBeCloseTo(-1)
    expect(centeredAxis(at(0.45), b)).toBeCloseTo(0.5)
    expect(centeredAxis(at(-0.4), b)).toBeCloseTo(-0.5)
  })

  test('throttle: mid is 50 %, the deadzone sits at the bottom', () => {
    const b = axis({ mid: 0, deadzone: 0.1 })
    expect(throttleAxis(at(-1), b)).toBe(0)
    expect(throttleAxis(at(-0.85), b)).toBe(0) // 7.5 % raw, inside the deadzone
    expect(throttleAxis(at(1), b)).toBeCloseTo(1)
    expect(throttleAxis(at(0), axis())).toBeCloseTo(0.5)
  })

  test('each channel has its own deadzone and inversion', () => {
    const c = { ...standardGamepadCalibration('pad') }
    c.roll = { ...c.roll, deadzone: 0.2 }
    c.yaw = { ...c.yaw, deadzone: 0, invert: true }
    const out = { throttle: 0, roll: 0, pitch: 0, yaw: 0 }
    readSticks({ axes: [0.1, 0, 0.1, 0], buttons: [] }, c, out)
    expect(out.roll).toBe(0)
    expect(out.yaw).toBeCloseTo(-0.1)
  })

  test('auto widens min / max only outward, and only when enabled', () => {
    const off = axis({ min: -0.8, max: 0.8 })
    expect(autoWiden(at(0.95), off)).toBe(false)
    expect(off.max).toBe(0.8)
    const on = axis({ min: -0.8, max: 0.8, auto: true })
    expect(autoWiden(at(0.95), on)).toBe(true)
    expect(on.max).toBe(0.95)
    expect(autoWiden(at(0.5), on)).toBe(false)
    expect(on.max).toBe(0.95)
    autoWiden(at(-0.99), on)
    expect(on.min).toBe(-0.99)
  })

  test('flags unusable bindings', () => {
    expect(bindingIssues(axis())).toEqual([])
    expect(bindingIssues(axis({ mid: 1 }))).toContain('Mid must be below Max')
    expect(bindingIssues(axis({ min: 0.2 }))).toContain('Min must be below Mid')
    expect(bindingIssues(axis({ deadzone: 0.5 })).length).toBe(1)
  })

  test('v1 calibrations migrate without changing what the sticks read', () => {
    const legacy = {
      id: 'radio',
      throttle: { axis: 2, min: -1, center: -1, max: 0.92, invert: false },
      roll: { axis: 0, min: -1, center: 0, max: 1, invert: false },
      pitch: { axis: 1, min: -1, center: 0, max: 1, invert: true },
      yaw: { axis: 3, min: -1, center: 0, max: 1, invert: false },
      arm: null,
      angleMode: null,
      deadband: 0.02,
    }
    const c = migrateCalibration(legacy)
    expect(c.roll.deadzone).toBe(0.02)
    expect(c.throttle.deadzone).toBe(0)
    const out = { throttle: 0, roll: 0, pitch: 0, yaw: 0 }
    for (const t of [-1, -0.5, 0, 0.46, 0.92]) {
      readSticks({ axes: [0, 0, t, 0], buttons: [] }, c, out)
      expect(out.throttle).toBeCloseTo((t + 1) / 1.92) // the old linear min → max mapping
    }
  })
})
