import type { BatterySpec } from './types'

/** Full-charge cell voltage the motors' top speed is referenced to (LiPo). */
export const CELL_FULL = 4.2

/**
 * Resting (open-circuit) LiPo cell voltage vs state of charge: a quick drop
 * off the charger, a long plateau around 3.8 V, then the knee below ~15 %
 * that pilots feel as the quad suddenly going soft.
 */
const OCV: readonly [number, number][] = [
  [0, 3.3],
  [0.05, 3.5],
  [0.15, 3.68],
  [0.3, 3.75],
  [0.5, 3.82],
  [0.7, 3.92],
  [0.9, 4.08],
  [1, 4.2],
]

export function cellRestingVoltage(soc: number): number {
  const s = soc < 0 ? 0 : soc > 1 ? 1 : soc
  for (let i = 1; i < OCV.length; i++) {
    const [s1, v1] = OCV[i]!
    if (s <= s1) {
      const [s0, v0] = OCV[i - 1]!
      return v0 + ((v1 - v0) * (s - s0)) / (s1 - s0)
    }
  }
  return CELL_FULL
}

/**
 * The pack under load. Current follows propeller power (∝ rotor speed³), the
 * terminal voltage sags by I·R, and the sim scales motor top speed by
 * voltage / full voltage — thrust (∝ speed²) therefore drops with the square
 * of the sag, which is exactly why punch-outs fade on a small 1S pack.
 */
export class Battery {
  /** State of charge, 0 … 1. */
  soc = 1
  /** Terminal voltage under the present load, V. */
  voltage: number
  /** Present draw, A. */
  current = 0
  /** Charge used since the pack was fitted, mAh. */
  used = 0

  constructor(readonly spec: BatterySpec) {
    this.voltage = spec.cells * CELL_FULL
  }

  get fullVoltage(): number {
    return this.spec.cells * CELL_FULL
  }

  /** Average cell voltage under load, V — what an OSD warns on. */
  get cellVoltage(): number {
    return this.voltage / this.spec.cells
  }

  /** Exhaustion cuts motor power even though open-circuit voltage recovers. */
  get speedScale(): number {
    return this.soc > 0 ? this.voltage / this.fullVoltage : 0
  }

  refill(): void {
    this.soc = 1
    this.current = 0
    this.used = 0
    this.voltage = this.fullVoltage
  }

  step(motorSpeeds: readonly number[], dt: number): void {
    let power = 0
    for (const w of motorSpeeds) power += w * w * w
    this.current = (this.spec.maxCurrent * power) / motorSpeeds.length
    const remaining = this.soc > 0 ? this.soc * this.spec.capacity : 0
    const drawn = Math.min(remaining, (this.current * dt) / 3.6) // A·s → mAh
    this.used += drawn
    if (drawn >= remaining) {
      this.soc = 0
      this.current = 0
    } else this.soc -= drawn / this.spec.capacity
    this.voltage = Math.max(0, this.spec.cells * cellRestingVoltage(this.soc) - this.current * this.spec.resistance)
  }
}
