import { describe, expect, test } from 'bun:test'
import { KeyboardSticks } from './keyboard'

const step = (kb: KeyboardSticks, seconds: number, dt = 1 / 120) => {
  const frames = Math.round(seconds / dt)
  for (let i = 0; i < frames; i++) kb.update(dt)
}

describe('KeyboardSticks', () => {
  test('the same 300 ms throttle command has equal travel across frame rates', () => {
    for (const hz of [20, 30, 60, 90, 120, 240]) {
      const kb = new KeyboardSticks()
      kb.keyDown('KeyW')
      step(kb, 0.3, 1 / hz)
      // 250 ms linear ramp from 0.7× to 2.3×, then 50 ms at 2.3×.
      expect(kb.sticks.throttle).toBeCloseTo(kb.throttleRate * (0.25 * 1.5 + 0.05 * 2.3), 10)
      kb.keyUp('KeyW')
      kb.keyDown('KeyS')
      step(kb, 0.3, 1 / hz)
      expect(kb.sticks.throttle).toBeCloseTo(0, 10)
    }
  })

  test('progressive W/S ramp keeps short taps fine and sustained holds fast', () => {
    const kb = new KeyboardSticks()
    kb.sticks.throttle = 0.3

    // 50 ms micro-tap: fine indoor hover trim.
    kb.keyDown('KeyW')
    step(kb, 0.05)
    const tapDelta = kb.sticks.throttle - 0.3
    expect(tapDelta).toBeGreaterThan(0.015)
    expect(tapDelta).toBeLessThan(0.035)

    // Sustained 400 ms hold from fresh start: fast dive-catch punch.
    kb.releaseAll()
    kb.sticks.throttle = 0.25
    kb.keyDown('KeyW')
    step(kb, 0.4)
    const holdDelta = kb.sticks.throttle - 0.25
    expect(holdDelta).toBeGreaterThan(0.32)
  })

  test('direction reversal and releaseAll reset the throttle hold ramp', () => {
    const kb = new KeyboardSticks()
    kb.sticks.throttle = 0.2
    kb.keyDown('KeyW')
    step(kb, 0.35) // ramp fully built up
    const peak = kb.sticks.throttle

    // Reverse to KeyS for 50 ms: should start back at gentle tap speed.
    kb.keyUp('KeyW')
    kb.keyDown('KeyS')
    step(kb, 0.05)
    const reverseDelta = peak - kb.sticks.throttle
    expect(reverseDelta).toBeGreaterThan(0.015)
    expect(reverseDelta).toBeLessThan(0.035)

    // Between-frame keyUp + keyDown on the SAME direction also resets the hold ramp.
    step(kb, 0.35)
    const afterHold = kb.sticks.throttle
    kb.keyUp('KeyS')
    kb.keyDown('KeyS')
    step(kb, 0.05)
    const freshSameDirDelta = afterHold - kb.sticks.throttle
    expect(freshSameDirDelta).toBeGreaterThan(0.015)
    expect(freshSameDirDelta).toBeLessThan(0.035)
  })

  test('springThrottle deflects symmetrically for W and S and returns faster to 0.5', () => {
    const kbUp = new KeyboardSticks()
    kbUp.springThrottle = true
    kbUp.sticks.throttle = 0.5
    kbUp.keyDown('KeyW')
    step(kbUp, 0.08)

    const kbDown = new KeyboardSticks()
    kbDown.springThrottle = true
    kbDown.sticks.throttle = 0.5
    kbDown.keyDown('KeyS')
    step(kbDown, 0.08)

    const upDeflect = kbUp.sticks.throttle - 0.5
    const downDeflect = 0.5 - kbDown.sticks.throttle
    expect(upDeflect).toBeCloseTo(downDeflect, 6)

    kbDown.keyUp('KeyS')
    step(kbDown, 0.04)
    const returnSpeed = (kbDown.sticks.throttle - (0.5 - downDeflect)) / 0.04
    const outSpeed = downDeflect / 0.08
    expect(returnSpeed).toBeGreaterThan(outSpeed * 1.4)
  })

  test('roll, pitch, and yaw return to centre faster than they deflect out', () => {
    const kb = new KeyboardSticks()
    kb.keyDown('ArrowRight')
    step(kb, 0.1)
    const outDeflection = kb.sticks.roll
    expect(outDeflection).toBeCloseTo(kb.slew * 0.8 * 0.1, 2)

    kb.keyUp('ArrowRight')
    step(kb, 0.05)
    const returned = outDeflection - kb.sticks.roll
    // Return speed (1.5×) exceeds out speed (0.8×) over equal duration.
    expect(returned / 0.05).toBeGreaterThan(outDeflection / 0.1)
  })
})
