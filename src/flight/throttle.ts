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
  const expo = Math.min(1, Math.max(0, c.expo))
  const limit = Math.max(0, c.limit)
  const range = t >= mid ? 1 - mid : mid
  const x = (t - mid) / range
  const shaped = mid + range * (x * (1 - expo) + x * x * x * expo)
  return shaped * limit
}

/**
 * Exact inverse of `applyThrottleCurve`: returns the physical stick position
 * in [0, 1] whose shaped output equals `targetThrottle`. Clamps to 0 for
 * `targetThrottle <= 0` and to 1 when `c.limit <= 0` or `targetThrottle >= c.limit`.
 */
export function stickForThrottle(targetThrottle: number, c: ThrottleCurve): number {
  if (targetThrottle <= 0) return 0
  if (c.limit <= 0 || targetThrottle >= c.limit) return 1
  const y = targetThrottle / c.limit
  const mid = Math.min(0.99, Math.max(0.01, c.mid))
  const expo = Math.min(1, Math.max(0, c.expo))
  if (Math.abs(y - mid) < 1e-12) return mid
  const above = y > mid
  const range = above ? 1 - mid : mid
  const u = Math.abs(y - mid) / range
  if (expo <= 0) return mid + (above ? u : -u) * range
  let lo = 0
  let hi = 1
  for (let i = 0; i < 48; i++) {
    const m = 0.5 * (lo + hi)
    if (m * (1 - expo + expo * m * m) < u) lo = m
    else hi = m
  }
  const x = 0.5 * (lo + hi)
  return mid + (above ? x : -x) * range
}
