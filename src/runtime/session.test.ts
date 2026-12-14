import { afterEach, describe, expect, test } from 'bun:test'
import { floorWorld } from '../collision/simple-worlds'
import { MINI_4_PRO, vec3, WHOOP_65 } from '../flight'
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
  test('the UI arm button rejects high touch or radio input arriving between frames', () => {
    plugPad()
    for (const source of ['touch', 'gamepad']) {
      const s = new FlightSession(WHOOP_65)
      s.armMode = 'switch'
      if (source === 'gamepad') s.setController(0, standardGamepadCalibration('pad'))
      frame(s)
      if (source === 'touch') {
        s.touch.setLeft(0, 1, true)
        s.touch.setLeft(0, 0, false)
      } else pad.axes[1] = -1
      expect(s.toggleArm()).toBe(false)
      frame(s)
      expect(s.sim.armed).toBe(false)
      expect(s.sticks.throttle).toBe(1)
    }
  })

  test('a radio initially sitting off does not swallow the first S press', () => {
    plugPad()
    const s = new FlightSession(WHOOP_65)
    s.armMode = 'switch'
    s.setController(0, standardGamepadCalibration('pad'))
    s.keyboard.keyDown('KeyS')
    frame(s)
    expect(s.sim.armed).toBe(true)
  })

  test('a radio arm edge checks the current throttle sample, including the first 6% of travel', () => {
    plugPad()
    for (const throttle of [0.055, 1]) {
      const s = new FlightSession(WHOOP_65)
      s.armMode = 'switch'
      const c = standardGamepadCalibration('pad')
      c.arm = { kind: 'axis', axis: 4, threshold: 0.5, invert: false }
      s.setController(0, c)
      pad.axes = [0, 1, 0, 0, 0]
      frame(s)
      pad.axes = [0, 1 - 2 * throttle, 0, 0, 1]
      frame(s)
      expect(s.sim.armed).toBe(false)
      pad.axes = [0, 1, 0, 0, 0]
      frame(s)
      expect(s.sim.armed).toBe(false)
      pad.axes[4] = 1
      frame(s)
      expect(s.sim.armed).toBe(true)
    }
  })

  test('manual disarm while S is held requires a new press before rearming', () => {
    for (const mode of ['switch', 'auto'] as const) {
      const s = new FlightSession(WHOOP_65)
      s.armMode = mode
      s.keyboard.keyDown('KeyS')
      frame(s)
      expect(s.sim.armed).toBe(true)
      s.toggleArm()
      frame(s, 3)
      expect(s.sim.armed).toBe(false)
      s.keyboard.keyUp('KeyS')
      s.keyboard.keyDown('KeyS')
      frame(s)
      expect(s.sim.armed).toBe(true)
    }
  })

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

  test('switch mode: raising then lowering throttle arms the quad', () => {
    plugPad()
    const s = new FlightSession(WHOOP_65)
    s.armMode = 'switch'
    s.setController(0, standardGamepadCalibration('pad'))
    pad.axes = [0, 0, 0, 0] // centered = 50% throttle
    frame(s, 2)
    expect(s.sim.armed).toBe(false)
    pad.axes = [0, 1, 0, 0] // lowered to zero throttle
    frame(s)
    expect(s.sim.armed).toBe(true)
  })

  test('switch mode: holding KeyS throttle down arms on keyboard', () => {
    const s = new FlightSession(WHOOP_65)
    s.armMode = 'switch'
    frame(s, 2)
    expect(s.sim.armed).toBe(false)
    s.keyboard.keyDown('KeyS')
    frame(s)
    expect(s.sim.armed).toBe(true)
  })

  test('auto mode: Space disarms and holds disarmed until throttle down', () => {
    const s = new FlightSession(WHOOP_65)
    s.armMode = 'auto'
    frame(s)
    expect(s.sim.armed).toBe(true)
    expect(s.toggleArm()).toBe(false)
    frame(s, 3)
    expect(s.sim.armed).toBe(false)
    s.keyboard.keyDown('KeyS')
    frame(s)
    expect(s.sim.armed).toBe(true)
  })
})

describe('radio + keyboard', () => {
  test('taking over with the pitch pad preserves keyboard and radio throttle in held mode', () => {
    plugPad()
    for (const layout of ['mode1', 'mode2'] as const) {
      const s = new FlightSession(WHOOP_65)
      s.touch.setLayout(layout)
      s.keyboard.keyDown('KeyW')
      frame(s, 15)
      s.keyboard.releaseAll()
      const throttle = s.sticks.throttle
      const pitch = layout === 'mode1' ? 'setLeft' : 'setRight'
      s.touch[pitch](0, 0.1, true)
      frame(s)
      expect(s.sticks.throttle).toBe(throttle)
      s.touch[pitch](0, 0, false)
      frame(s)
      s.setController(0, standardGamepadCalibration('pad'))
      pad.axes[1] = -0.5
      frame(s)
      s.touch[pitch](0, 0.2, true)
      frame(s)
      expect(s.sticks.throttle).toBe(0.75)
    }
  })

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

test('touch release retains throttle through keyboard and radio takeover', () => {
  plugPad()
  const s = new FlightSession(WHOOP_65)
  s.setController(0, standardGamepadCalibration('pad'))
  s.touch.setLeft(0, 0.6, true)
  frame(s)
  s.touch.setLeft(0, 0, false)
  frame(s, 3)
  expect(s.source).toBe('touch')
  s.keyboard.keyDown('KeyA')
  frame(s)
  expect(s.source).toBe('keyboard')
  expect(s.sticks.throttle).toBe(0.8)
  s.keyboard.releaseAll()
  pad.axes[2] = 0.7
  frame(s)
  expect(s.source).toBe('gamepad')
})

test('cinematic keys spring to hover, arm on climb and slew the gimbal', () => {
  const s = new FlightSession(MINI_4_PRO)
  frame(s)
  expect(s.sim.armed).toBe(false)
  expect(s.sticks.throttle).toBe(0.5)
  s.keyboard.keyDown('KeyW')
  s.keyboard.keyDown('KeyQ')
  frame(s, 20)
  expect(s.sim.armed).toBe(true)
  expect(s.sim.gimbalPitch).toBeGreaterThan(25)
  s.keyboard.releaseAll()
  frame(s, 20)
  expect(s.sticks.throttle).toBe(0.5)
  s.sim.setProfile(WHOOP_65)
  frame(s)
  expect(s.sticks.throttle).toBe(0)
  expect(s.touch.throttleSpring).toBe('held')
})

test('cinematic climb stick still arms even if FPV armMode is switch', () => {
  const s = new FlightSession(MINI_4_PRO)
  s.armMode = 'switch'
  frame(s)
  expect(s.sim.armed).toBe(false)
  s.keyboard.keyDown('KeyW')
  frame(s, 15)
  expect(s.sim.armed).toBe(true)
})
