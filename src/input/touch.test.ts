import { expect, test } from 'bun:test'
import { mapSoftThrottlePickup, TouchSticks } from './touch'

for (const layout of ['mode1', 'mode2'] as const) {
  test(layout + ' maps both pads and retains released throttle', () => {
    const t = new TouchSticks()
    t.layout = layout
    t.setLeft(0.4, 0.8, true)
    t.setRight(-0.2, -0.5, true)
    const throttle = layout === 'mode1' ? 0.25 : 0.9
    expect(t.sticks).toEqual({ roll: -0.2, yaw: 0.4, pitch: layout === 'mode1' ? 0.8 : -0.5, throttle })
    t.setLeft(0, 0, false)
    t.setRight(0, 0, false)
    expect(t.active).toBe(false)
    expect(t.consumeMoved()).toBe(true)
    expect(t.consumeMoved()).toBe(false)
    expect(t.sticks).toEqual({ roll: 0, pitch: 0, yaw: 0, throttle })
    t.throttleSpring = 'center'
    t.setLeft(0, 1, false)
    t.setRight(0, 1, false)
    expect(t.sticks.throttle).toBe(0.5)
    t.cutThrottle()
    expect(t.sticks.throttle).toBe(0)
    t.reset(true)
    expect(t.sticks.throttle).toBe(0.5)
  })
}

test('switching layout cancels active gestures against previous mapping', () => {
  const t = new TouchSticks()
  t.setRight(0, 1, true)
  expect(t.sticks.pitch).toBe(1)
  t.setLayout('mode1')
  t.setRight(0, 0, false)
  expect(t.active).toBe(false)
  expect(t.sticks.pitch).toBe(0)
})

test('switching layout while idle does not request control from the radio', () => {
  const t = new TouchSticks()
  t.setLayout('mode1')
  expect(t.consumeMoved()).toBe(false)
})

test('a changing hover detent follows a released spring only, in either layout', () => {
  for (const layout of ['mode1', 'mode2'] as const) {
    const t = new TouchSticks()
    t.layout = layout
    const throttle = layout === 'mode1' ? 'setRight' : 'setLeft'
    t.throttleSpring = 'center'
    t.centerThrottle = 0.21
    t[throttle](0, 0, false)
    t.centerThrottle = 0.32
    expect(t.sticks.throttle).toBe(0.32)
    t[throttle](0, -0.8, true)
    t.centerThrottle = 0.45
    expect(t.sticks.throttle).toBeCloseTo(0.1)
    t[throttle](0, 0, false)
    expect(t.sticks.throttle).toBe(0.45)
    t.throttleSpring = 'held'
    t.centerThrottle = 0.5
    expect(t.sticks.throttle).toBe(0.45)
  }
})

test('center-spring throttle respects custom centerThrottle while defaulting to 0.5', () => {
  const t = new TouchSticks()
  expect(t.centerThrottle).toBe(0.5)
  t.throttleSpring = 'center'
  t.centerThrottle = 0.28
  t.setLeft(0, 0.8, true)
  expect(t.sticks.throttle).toBeCloseTo(0.9, 6)
  t.setLeft(0, 0, false)
  expect(t.sticks.throttle).toBeCloseTo(0.28, 6)
  t.setLeft(0, 0.4, true)
  t.releaseAll()
  expect(t.sticks.throttle).toBeCloseTo(0.28, 6)
  t.reset(false)
  expect(t.sticks.throttle).toBeCloseTo(0.28, 6)
  t.reset(true)
  expect(t.sticks.throttle).toBe(0.5)
})

test('mapSoftThrottlePickup prevents endpoint snaps on pointerdown and reaches rails smoothly', () => {
  const cy = 200
  const maxR = 40
  const topY = cy - maxR
  const bottomY = cy + maxR
  // Partial throttle held near +40% (v0 = -0.2); grabbing inside, at, or beyond rails preserves v0.
  expect(mapSoftThrottlePickup(topY, topY, -0.2, cy, maxR)).toBe(-0.2)
  expect(mapSoftThrottlePickup(topY - 6, topY - 6, -0.2, cy, maxR)).toBe(-0.2)
  expect(mapSoftThrottlePickup(bottomY + 6, bottomY + 6, 0.3, cy, maxR)).toBe(0.3)

  // Normal inside grab at startY = 180 moves smoothly from v0 = -0.2 to +1 at top rail and -1 at bottom rail.
  expect(mapSoftThrottlePickup(180, 180, -0.2, cy, maxR)).toBe(-0.2)
  expect(mapSoftThrottlePickup(topY, 180, -0.2, cy, maxR)).toBeCloseTo(1, 6)
  expect(mapSoftThrottlePickup(bottomY, 180, -0.2, cy, maxR)).toBeCloseTo(-1, 6)
})
