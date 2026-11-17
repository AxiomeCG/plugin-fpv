import { afterEach, describe, expect, test } from 'bun:test'
import { floorWorld } from '../collision/simple-worlds'
import { vec3, WHOOP_65 } from '../flight'
import { standardGamepadCalibration } from '../input'
import { FlightSession } from './session'

/** A fake W3C "standard" gamepad the session polls through navigator.getGamepads(). */
const pad = { axes: [0, 1, 0, 0], buttons: [] as number[] }
const original = navigator.getGamepads
function plugPad() {
  Object.defineProperty(navigator, 'getGamepads', {
    configurable: true,
    value: () => [{ index: 0, id: 'pad', mapping: 'standard', connected: true, axes: pad.axes, buttons: pad.buttons.map((value) => ({ value })) }],
  })
}
afterEach(() => {
  Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: original })
  pad.axes = [0, 1, 0, 0] // left stick fully down = zero throttle
})

const floor = floorWorld(0)
const frame = (s: FlightSession, n = 1) => {
  for (let i = 0; i < n; i++) s.frame(1 / 60, floor)
}

describe('arming', () => {
  test('auto (Liftoff): arms by itself with the throttle down', () => {
    const s = new FlightSession(WHOOP_65, { position: vec3(0, 0.02, 0), heading: 0 })
    frame(s)
    expect(s.sim.armed).toBe(true)
  })

  test('auto: a latched crash blocks re-arming until reset', () => {
    const s = new FlightSession(WHOOP_65)
    s.sim.crash = { speed: 9, normal: vec3(0, 1, 0) }
    frame(s, 3)
    expect(s.sim.armed).toBe(false)
    s.reset()
    frame(s)
    expect(s.sim.armed).toBe(true)
  })

  test('switch (Betaflight): nothing until Space', () => {
    const s = new FlightSession(WHOOP_65)
    s.armMode = 'switch'
    frame(s, 3)
    expect(s.sim.armed).toBe(false)
    expect(s.toggleArm()).toBe(true)
    frame(s)
    expect(s.sim.armed).toBe(true)
  })

  test('a radio arm switch sitting OFF does not cancel Space', () => {
    plugPad()
    const c = standardGamepadCalibration('pad')
    c.arm = { kind: 'axis', axis: 2, threshold: 0.5, invert: false } // right stick X as a stand-in switch, OFF at 0
    const s = new FlightSession(WHOOP_65)
    s.armMode = 'switch'
    s.setController(0, c)
    frame(s, 2)
    expect(s.toggleArm()).toBe(true)
    frame(s, 5)
    expect(s.sim.armed).toBe(true)
  })
})

describe('radio + keyboard', () => {
  test('whichever was used last flies', () => {
    plugPad()
    const s = new FlightSession(WHOOP_65)
    s.setController(0, standardGamepadCalibration('pad'))
    pad.axes = [0, 1, 0.8, 0] // radio: roll right
    frame(s)
    expect(s.source).toBe('gamepad')
    expect(s.sticks.roll).toBeGreaterThan(0.7)

    s.keyboard.keyDown('ArrowLeft') // keyboard takes over
    frame(s, 20)
    expect(s.source).toBe('keyboard')
    expect(s.sticks.roll).toBeLessThan(0)

    s.keyboard.keyUp('ArrowLeft')
    frame(s, 3)
    expect(s.source).toBe('keyboard') // radio untouched: keyboard keeps it

    pad.axes = [0, 1, 0.2, 0] // gimbal moves → radio back in charge
    frame(s)
    expect(s.source).toBe('gamepad')
    expect(s.sticks.roll).toBeCloseTo(0.16, 1)
  })

  test('T flips an inverted quad; T again cancels', () => {
    const s = new FlightSession(WHOOP_65)
    expect(s.toggleTurtle()).toBe(false) // upright: refused
    Object.assign(s.sim.state.attitude, { x: 0, y: 0, z: 1, w: 0 })
    expect(s.toggleTurtle()).toBe(true)
    expect(s.sim.turtle).toBe(true)
    expect(s.toggleTurtle()).toBe(false)
    expect(s.sim.turtle).toBe(false)
  })
})
