import type { AxisBinding, ControllerCalibration, RawPad, StickChannel, SwitchBinding } from './types'

/**
 * Calibration wizard, as a pure state machine the UI drives: feed it controller
 * snapshots every frame, show `instruction` and `candidate`, call `next()` when
 * the pilot confirms. No DOM, so it is tested with synthetic axes.
 *
 * Flow — the same one Liftoff / Velocidrone walk you through:
 *   extents → rest → throttle → yaw → pitch → roll → arm → angleMode → done
 * Channel steps detect "which axis moved furthest from rest, and which way",
 * so any radio in USB-joystick mode (EdgeTX, OpenTX, Crossfire, ELRS) maps
 * itself, whatever its axis order.
 */
export type CalibrationStep = 'extents' | 'rest' | StickChannel | 'arm' | 'angleMode' | 'done'

const STEPS: readonly CalibrationStep[] = ['extents', 'rest', 'throttle', 'yaw', 'pitch', 'roll', 'arm', 'angleMode', 'done']

export const INSTRUCTIONS: Record<CalibrationStep, string> = {
  extents: 'Move both sticks around their full circles and flip every switch, then Next.',
  rest: 'Centre roll, pitch and yaw, throttle all the way DOWN, switches OFF, then Next.',
  throttle: 'Hold throttle all the way UP.',
  yaw: 'Hold yaw fully RIGHT.',
  pitch: 'Hold pitch fully FORWARD (nose down).',
  roll: 'Hold roll fully RIGHT.',
  arm: 'Flip your ARM switch on (or press the button you want to arm with). Skip to arm with the keyboard.',
  angleMode: 'Flip the switch you want for LEVEL mode (self-level). Skip to stay in acro.',
  done: 'Calibration complete.',
}

/** Smallest deflection from rest that counts as "this is the axis". */
const DETECT_THRESHOLD = 0.35
/** Starting stick deadzone; radios are precise, fine-tune raises it for worn gimbals. */
const DEFAULT_DEADZONE = 0.02

export type Candidate =
  | { kind: 'axis'; axis: number; deviation: number }
  | { kind: 'button'; button: number }
  | null

export class CalibrationWizard {
  step: CalibrationStep = 'extents'
  private min: number[] = []
  private max: number[] = []
  private rest: number[] = []
  private restButtons: number[] = []
  private latest: RawPad = { axes: [], buttons: [] }
  private readonly assigned = new Set<number>()
  private readonly channels: Partial<Record<StickChannel, AxisBinding>> = {}
  private arm: SwitchBinding | null = null
  private angleMode: SwitchBinding | null = null

  constructor(readonly id: string) {}

  get instruction(): string {
    return INSTRUCTIONS[this.step]
  }

  get canSkip(): boolean {
    return this.step === 'arm' || this.step === 'angleMode'
  }

  feed(raw: RawPad): void {
    this.latest = { axes: [...raw.axes], buttons: [...raw.buttons] }
    if (this.step !== 'extents') return
    raw.axes.forEach((v, i) => {
      this.min[i] = Math.min(this.min[i] ?? v, v)
      this.max[i] = Math.max(this.max[i] ?? v, v)
    })
  }

  /** What the current step would bind if confirmed now. */
  candidate(): Candidate {
    if (this.step === 'extents' || this.step === 'rest' || this.step === 'done') return null
    let best: Candidate = null
    let bestAbs = DETECT_THRESHOLD
    const axes = this.latest.axes
    for (let i = 0; i < axes.length; i++) {
      if (this.assigned.has(i)) continue
      const deviation = axes[i]! - (this.rest[i] ?? 0)
      if (Math.abs(deviation) > bestAbs) {
        bestAbs = Math.abs(deviation)
        best = { kind: 'axis', axis: i, deviation }
      }
    }
    if (best || (this.step !== 'arm' && this.step !== 'angleMode')) return best
    const button = this.latest.buttons.findIndex((b, i) => b > 0.5 && (this.restButtons[i] ?? 0) <= 0.5)
    return button >= 0 ? { kind: 'button', button } : null
  }

  /** Confirm the current step. Returns false if there is nothing to confirm yet. */
  next(): boolean {
    switch (this.step) {
      case 'extents':
        if (this.min.length === 0) return false
        break
      case 'rest':
        this.rest = [...this.latest.axes]
        this.restButtons = [...this.latest.buttons]
        break
      case 'throttle':
      case 'yaw':
      case 'pitch':
      case 'roll': {
        const c = this.candidate()
        if (c?.kind !== 'axis') return false
        this.channels[this.step] = this.bindAxis(this.step, c.axis, c.deviation)
        this.assigned.add(c.axis)
        break
      }
      case 'arm':
      case 'angleMode': {
        const c = this.candidate()
        if (!c) return false
        const binding = this.bindSwitch(c)
        if (this.step === 'arm') this.arm = binding
        else this.angleMode = binding
        if (c.kind === 'axis') this.assigned.add(c.axis)
        break
      }
      case 'done':
        return false
    }
    this.advance()
    return true
  }

  skip(): void {
    if (this.canSkip) this.advance()
  }

  /** The finished calibration, once `step === 'done'`. */
  result(): ControllerCalibration | null {
    const { throttle, yaw, pitch, roll } = this.channels
    if (this.step !== 'done' || !throttle || !yaw || !pitch || !roll) return null
    return { id: this.id, throttle, yaw, pitch, roll, arm: this.arm, angleMode: this.angleMode }
  }

  private advance(): void {
    this.step = STEPS[STEPS.indexOf(this.step) + 1] ?? 'done'
  }

  private bindAxis(channel: StickChannel, axis: number, deviation: number): AxisBinding {
    const min = this.min[axis] ?? -1
    const max = this.max[axis] ?? 1
    return {
      axis,
      min,
      // Sprung sticks read centre where they rest. Throttle rests at the
      // bottom, so its mid (50 %) is the middle of its travel instead.
      mid: channel === 'throttle' ? (min + max) / 2 : (this.rest[axis] ?? (min + max) / 2),
      max,
      // Pushing up / right / forward should read positive; flip if it went down.
      invert: deviation < 0,
      deadzone: channel === 'throttle' ? 0 : DEFAULT_DEADZONE,
      auto: false,
    }
  }

  private bindSwitch(c: NonNullable<Candidate>): SwitchBinding {
    if (c.kind === 'button') return { kind: 'button', button: c.button, toggle: false }
    const off = this.rest[c.axis] ?? 0
    const on = off + c.deviation
    return { kind: 'axis', axis: c.axis, threshold: (off + on) / 2, invert: on < off }
  }
}
