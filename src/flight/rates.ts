import { clamp } from './math'
import type { RateCurve, RateProfile, Sticks } from './types'

/** Betaflight caps the commanded rate at 1998 °/s; so do we. */
export const MAX_RATE_DEG = 1998

/**
 * Betaflight "classic" rates. The math is the publicly documented curve
 * (RC Rate × 200 °/s, cubic expo blend, super-rate hyperbolic boost toward the
 * stick ends); it is re-derived here, not copied from the GPL source.
 */
export function betaflightRate(stick: number, rcRate: number, superRate: number, expo: number): number {
  const abs = Math.abs(stick)
  const shaped = stick * abs * abs * abs * expo + stick * (1 - expo)
  // Above 2.0 Betaflight steepens the RC Rate so 2.55 reaches ~1000 °/s at centre.
  const effectiveRcRate = rcRate > 2 ? rcRate + 14.54 * (rcRate - 2) : rcRate
  let rate = 200 * effectiveRcRate * shaped
  if (superRate > 0) rate /= clamp(1 - abs * superRate, 0.01, 1)
  return clamp(rate, -MAX_RATE_DEG, MAX_RATE_DEG)
}

/** KISS rates: cubic "RC Curve" blend, then the same hyperbolic super-rate boost. */
export function kissRate(stick: number, rcRate: number, rate: number, curve: number): number {
  const abs = Math.abs(stick)
  const boost = 1 / clamp(1 - abs * rate, 0.01, 1)
  const shaped = (stick * stick * stick * curve + stick * (1 - curve)) * (rcRate / 10)
  return clamp(2000 * boost * shaped, -MAX_RATE_DEG, MAX_RATE_DEG)
}

/**
 * Actual rates (Betaflight ≥ 4.2, the Liftoff/Velocidrone default for many
 * pilots): you set the feel at centre and the top rate directly, in °/s.
 *
 * Contract (checked by `rates.test.ts`, run `bun test --todo`):
 *   - odd:            f(−s) = −f(s), f(0) = 0
 *   - centre:         slope at s = 0 is `centerSensitivity` (°/s per full stick)
 *   - ends:           f(±1) = ±maxRate
 *   - monotonic:      never decreases as the stick moves out
 *   - expo ∈ [0, 1]:  0 = the extra rate (maxRate − centerSensitivity) grows
 *                     early; 1 = it is held back until the very end of travel
 *
 * @param stick              −1 … 1
 * @param centerSensitivity  °/s, slope at centre
 * @param maxRate            °/s at full deflection (≥ centerSensitivity)
 * @param expo               0 … 1
 * @returns rotation rate, °/s
 */
export function actualRate(stick: number, centerSensitivity: number, maxRate: number, expo: number): number {
  // TODO(human): implement the Actual rates curve.
  //
  // Shape it as: a straight line through the centre with slope
  // `centerSensitivity`, plus the remaining `maxRate − centerSensitivity`
  // blended in by a curve g(stick) with g(0) = 0, g'(0) = 0, g(±1) = ±1.
  // How g depends on `expo` is the pilot-feel decision: a higher power of
  // |stick| keeps the centre calm longer. Clamp to ±MAX_RATE_DEG like the others.
  void stick
  void centerSensitivity
  void maxRate
  void expo
  throw new Error('actualRate: TODO(human) — see src/flight/rates.ts')
}

export function curveRate(stick: number, curve: RateCurve): number {
  switch (curve.kind) {
    case 'betaflight':
      return betaflightRate(stick, curve.rcRate, curve.superRate, curve.expo)
    case 'kiss':
      return kissRate(stick, curve.rcRate, curve.rate, curve.curve)
    case 'actual':
      return actualRate(stick, curve.centerSensitivity, curve.maxRate, curve.expo)
  }
}

/** Stick deflections → rate setpoint in pilot axes (°/s): [roll, pitch, yaw]. */
export function rateSetpoint(sticks: Sticks, rates: RateProfile, out: [number, number, number]): [number, number, number] {
  out[0] = curveRate(sticks.roll, rates.roll)
  out[1] = curveRate(sticks.pitch, rates.pitch)
  out[2] = curveRate(sticks.yaw, rates.yaw)
  return out
}
