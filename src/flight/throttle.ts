import type { ThrottleCurve } from './types'

/** Betaflight's defaults: linear, full range. */
export const LINEAR_THROTTLE: ThrottleCurve = { mid: 0.5, expo: 0, limit: 1 }

/**
 * Stick throttle → mixer throttle. Around `mid` the curve is a cubic expo
 * blend, x·(1 − expo) + x³·expo, scaled separately below and above `mid` so
 * both ends still reach 0 and 1; then `limit` scales the result. With `mid`
 * at your hover point, expo widens the stick travel that means "hold
 * altitude" — the easiest single change for a new pilot. Re-derived from the
 * behaviour Betaflight documents for thr_mid / thr_expo / throttle_limit.
 */
export function applyThrottleCurve(stick: number, c: ThrottleCurve): number {
  const t = stick < 0 ? 0 : stick > 1 ? 1 : stick
  const mid = Math.min(0.99, Math.max(0.01, c.mid))
  const range = t >= mid ? 1 - mid : mid
  const x = (t - mid) / range
  const shaped = mid + range * (x * (1 - c.expo) + x * x * x * c.expo)
  return shaped * c.limit
}
