import type { TelemetrySample } from './types'

const blank = (): TelemetrySample => ({
  t: 0,
  setpoint: [0, 0, 0],
  gyro: [0, 0, 0],
  motors: [0, 0, 0, 0],
  throttle: 0,
  speed: 0,
  groundEffect: 1,
  voltage: 0,
})

/**
 * Fixed-size ring of telemetry samples, preallocated so recording at a few
 * hundred Hz produces no garbage. The lab graph reads it oldest → newest.
 */
export class Telemetry {
  private readonly samples: TelemetrySample[]
  private head = 0
  private count = 0

  constructor(readonly capacity: number) {
    this.samples = Array.from({ length: capacity }, blank)
  }

  /** Claim the next slot (overwriting the oldest when full) and return it for writing. */
  next(): TelemetrySample {
    const sample = this.samples[this.head]!
    this.head = (this.head + 1) % this.capacity
    if (this.count < this.capacity) this.count++
    return sample
  }

  clear(): void {
    this.head = 0
    this.count = 0
  }

  get size(): number {
    return this.count
  }

  latest(): TelemetrySample | undefined {
    if (this.count === 0) return undefined
    return this.samples[(this.head - 1 + this.capacity) % this.capacity]
  }

  forEach(fn: (sample: TelemetrySample, index: number) => void): void {
    const start = (this.head - this.count + this.capacity) % this.capacity
    for (let i = 0; i < this.count; i++) fn(this.samples[(start + i) % this.capacity]!, i)
  }
}
