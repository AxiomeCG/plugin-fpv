'use client'

import {
  type AxisBinding,
  autoWiden,
  bindingIssues,
  type ControllerCalibration,
  centeredAxis,
  MAX_DEADZONE,
  type RawPad,
  STICK_CHANNELS,
  type StickChannel,
  type SwitchBinding,
  SwitchReader,
  throttleAxis,
} from '@pascal-app/plugin-fpv'
import { useMemo, useRef, useState } from 'react'
import { usePadPoll } from './use-pad-poll'

const NAMES: Record<StickChannel, string> = { throttle: 'Throttle', roll: 'Roll', pitch: 'Pitch', yaw: 'Yaw' }

/** Raw −1 … 1 → track position, %. */
const pct = (v: number) => `${Math.min(100, Math.max(0, ((v + 1) / 2) * 100))}%`
const round = (v: number) => Math.round(v * 1000) / 1000

function Channel(props: {
  channel: StickChannel
  binding: AxisBinding
  raw: RawPad
  axisCount: number
  onChange: (patch: Partial<AxisBinding>) => void
}) {
  const { channel, binding: b, raw, onChange } = props
  const value = raw.axes[b.axis]
  const live = value ?? b.mid
  const output =
    channel === 'throttle'
      ? `${Math.round(throttleAxis(raw, b) * 100)} %`
      : `${centeredAxis(raw, b) >= 0 ? '+' : '−'}${Math.abs(centeredAxis(raw, b)).toFixed(2)}`
  const issues = bindingIssues(b)
  const id = `ft-${channel}`

  // Deadzone band on the raw track, drawn where it actually bites. Throttle's
  // sits at the low end: output ≤ dz ⇔ normalised ≤ 2·dz − 1.
  const band =
    channel === 'throttle'
      ? b.invert
        ? { from: b.max - 2 * b.deadzone * (b.max - b.mid), to: b.max }
        : { from: b.min, to: b.min + 2 * b.deadzone * (b.mid - b.min) }
      : { from: b.mid - (b.mid - b.min) * b.deadzone, to: b.mid + (b.max - b.mid) * b.deadzone }

  const endpoint = (key: 'min' | 'mid' | 'max', label: string) => (
    <div className="endpoint">
      <label htmlFor={`${id}-${key}`}>{label}</label>
      <input
        id={`${id}-${key}`}
        type="number"
        step={0.01}
        min={-1.5}
        max={1.5}
        value={round(b[key])}
        onChange={(e) => {
          const v = e.currentTarget.valueAsNumber
          if (Number.isFinite(v)) onChange({ [key]: v })
        }}
      />
      <button type="button" className="set" disabled={value === undefined} onClick={() => value !== undefined && onChange({ [key]: value })} title={`Set ${label} to the stick's current position`}>
        Set
      </button>
    </div>
  )

  return (
    <section className="channel" aria-labelledby={`${id}-name`}>
      <header className="channel-head">
        <strong id={`${id}-name`}>{NAMES[channel]}</strong>
        <label className="inline">
          Axis
          <select value={b.axis} onChange={(e) => onChange({ axis: Number(e.currentTarget.value) })}>
            {Array.from({ length: Math.max(props.axisCount, b.axis + 1) }, (_, i) => (
              <option key={i} value={i}>
                {i}
              </option>
            ))}
          </select>
        </label>
        <label className="inline">
          <input type="checkbox" checked={b.invert} onChange={(e) => onChange({ invert: e.currentTarget.checked })} />
          Inversed?
        </label>
        <label className="inline" title="Widen Min / Max whenever the stick travels past them">
          <input type="checkbox" checked={b.auto} onChange={(e) => onChange({ auto: e.currentTarget.checked })} />
          Auto
        </label>
        <output className="channel-out" aria-label={`${NAMES[channel]} output`}>
          {output}
        </output>
      </header>

      <div className="track" aria-hidden>
        <div className="dead" style={{ left: pct(band.from), width: `calc(${pct(band.to)} - ${pct(band.from)})` }} />
        <span className="tick" style={{ left: pct(b.min) }} data-label="min" />
        <span className="tick mid" style={{ left: pct(b.mid) }} data-label="mid" />
        <span className="tick" style={{ left: pct(b.max) }} data-label="max" />
        <span className="marker" style={{ left: pct(live) }} />
      </div>

      <div className="channel-fields">
        {endpoint('min', 'Min')}
        {endpoint('mid', 'Mid')}
        {endpoint('max', 'Max')}
        <label className="deadzone" htmlFor={`${id}-dz`}>
          <span>Dead zone {Math.round(b.deadzone * 100)} %</span>
          <input
            id={`${id}-dz`}
            type="range"
            min={0}
            max={MAX_DEADZONE}
            step={0.005}
            value={b.deadzone}
            onChange={(e) => onChange({ deadzone: e.currentTarget.valueAsNumber })}
          />
        </label>
      </div>
      {issues.length > 0 && <p className="notice">{issues.join(' · ')}</p>}
    </section>
  )
}

function describeSwitch(s: SwitchBinding | null): string {
  if (!s) return 'not assigned'
  if (s.kind === 'button') return `button ${s.button}${s.toggle ? ' (toggle)' : ''}`
  return `axis ${s.axis} ${s.invert ? '<' : '>'} ${s.threshold.toFixed(2)}`
}

/**
 * Liftoff-style "Fine-tune": every stick channel's axis, Inversed?, Dead zone,
 * Min / Mid / Max (typed, or "Set" from the live stick) and Auto, with the
 * raw position, endpoints and deadzone drawn live on one track. Edits apply to
 * a draft; nothing reaches the flight until Save.
 */
export function FineTune(props: {
  padIndex: number
  initial: ControllerCalibration
  onRetry: () => void
  onCancel: () => void
  onSave: (calibration: ControllerCalibration) => void
}) {
  const draft = useRef<ControllerCalibration>(structuredClone(props.initial))
  const [, bump] = useState(0)
  const arm = useMemo(() => new SwitchReader(draft.current.arm), [])
  const angle = useMemo(() => new SwitchReader(draft.current.angleMode), [])

  const raw = usePadPoll(props.padIndex, (snapshot) => {
    for (const channel of STICK_CHANNELS) autoWiden(snapshot, draft.current[channel])
  })

  const patch = (channel: StickChannel, p: Partial<AxisBinding>) => {
    draft.current = { ...draft.current, [channel]: { ...draft.current[channel], ...p } }
    bump((n) => n + 1)
  }
  const valid = STICK_CHANNELS.every((c) => bindingIssues(draft.current[c]).length === 0)
  // Read once per render: toggle-button switches keep edge state.
  const armOn = arm.read(raw)
  const angleOn = angle.read(raw)

  return (
    <>
      <p className="muted">
        Move each stick and check the orange marker and the output. Nothing changes in flight until you save.
      </p>
      <div className="channels">
        {STICK_CHANNELS.map((channel) => (
          <Channel
            key={channel}
            channel={channel}
            binding={draft.current[channel]}
            raw={raw}
            axisCount={raw.axes.length}
            onChange={(p) => patch(channel, p)}
          />
        ))}
      </div>
      <div className="switches">
        <span>
          Arm: {describeSwitch(draft.current.arm)}
          {draft.current.arm && <b className={armOn ? 'ok' : 'muted'}> {armOn ? 'ON' : 'OFF'}</b>}
        </span>
        <span>
          Level: {describeSwitch(draft.current.angleMode)}
          {draft.current.angleMode && <b className={angleOn ? 'ok' : 'muted'}> {angleOn ? 'ON' : 'OFF'}</b>}
        </span>
      </div>
      <div className="dialog-actions">
        <button type="button" onClick={props.onRetry}>
          Retry
        </button>
        <span className="spacer" />
        <button type="button" onClick={props.onCancel}>
          Cancel
        </button>
        <button type="button" className="primary" disabled={!valid} onClick={() => props.onSave(draft.current)}>
          Save
        </button>
      </div>
    </>
  )
}
