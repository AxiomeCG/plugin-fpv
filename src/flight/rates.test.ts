import { describe, expect, test } from 'bun:test'
import { actualRate, betaflightRate, kissRate, curveRate, RATE_PRESETS, MAX_RATE_DEG } from './rates'

describe('betaflight rates', () => {
  test('RC rate 1.0, no super rate, no expo is linear to 200 °/s', () => {
    expect(betaflightRate(1, 1, 0, 0)).toBeCloseTo(200)
    expect(betaflightRate(0.5, 1, 0, 0)).toBeCloseTo(100)
  })

  test('super rate 0.7 boosts full stick to 200 / 0.3 ≈ 667 °/s', () => {
    expect(betaflightRate(1, 1, 0.7, 0)).toBeCloseTo(666.67, 1)
    expect(betaflightRate(-1, 1, 0.7, 0)).toBeCloseTo(-666.67, 1)
  })

  test('expo softens the centre without changing the end point', () => {
    expect(Math.abs(betaflightRate(0.3, 1, 0.7, 0.5))).toBeLessThan(Math.abs(betaflightRate(0.3, 1, 0.7, 0)))
    expect(betaflightRate(1, 1, 0.7, 0.5)).toBeCloseTo(betaflightRate(1, 1, 0.7, 0))
  })

  test('is clamped to the Betaflight maximum', () => {
    expect(betaflightRate(1, 2.55, 0.99, 0)).toBe(MAX_RATE_DEG)
  })
})

describe('kiss rates', () => {
  test('full stick at RC rate 1, rate 0.7, curve 0.4', () => {
    expect(kissRate(1, 1, 0.7, 0.4)).toBeCloseTo(666.67, 1)
    expect(kissRate(0, 1, 0.7, 0.4)).toBe(0)
  })
})

describe('actual rates', () => {
  const center = 200
  const max = 670
  const sticks = Array.from({ length: 41 }, (_, i) => -1 + i * 0.05)

  test('is odd and zero at centre', () => {
    for (const expo of [0, 0.5, 1]) {
      expect(actualRate(0, center, max, expo)).toBeCloseTo(0)
      for (const s of sticks) expect(actualRate(-s, center, max, expo)).toBeCloseTo(-actualRate(s, center, max, expo))
    }
  })

  test('hits maxRate at full deflection', () => {
    for (const expo of [0, 0.5, 1]) {
      expect(actualRate(1, center, max, expo)).toBeCloseTo(max)
      expect(actualRate(-1, center, max, expo)).toBeCloseTo(-max)
    }
  })

  test('has slope centerSensitivity at centre', () => {
    const h = 1e-4
    for (const expo of [0, 0.5, 1]) {
      expect(actualRate(h, center, max, expo) / h).toBeCloseTo(center, 0)
    }
  })

  test('is monotonic', () => {
    for (const expo of [0, 0.5, 1]) {
      let previous = -Infinity
      for (const s of sticks) {
        const r = actualRate(s, center, max, expo)
        expect(r).toBeGreaterThanOrEqual(previous - 1e-9)
        previous = r
      }
    }
  })

  test('more expo keeps half stick calmer', () => {
    expect(actualRate(0.5, center, max, 0.8)).toBeLessThan(actualRate(0.5, center, max, 0))
  })
})

test('Actual rate limits and freestyle presets', () => {
  expect(actualRate(0.5, 200, 150, 0.5)).toBe(100)
  expect(actualRate(-1, 200, 4000, 0)).toBe(-MAX_RATE_DEG)
  expect(actualRate(0.5, 200, 670, -1)).toBe(217.5)
  expect(actualRate(0.5, 200, 670, 0.8)).toBeCloseTo(129.375)
  expect(curveRate(1, RATE_PRESETS[1]!.rates.roll)).toBe(750)
  expect(curveRate(1, RATE_PRESETS[2]!.rates.yaw)).toBe(700)
})
