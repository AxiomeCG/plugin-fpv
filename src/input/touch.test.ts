import { expect, test } from 'bun:test'
import { TouchSticks } from './touch'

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
