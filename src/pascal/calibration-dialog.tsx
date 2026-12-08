'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useAnimationFrame } from '../hud/use-animation-frame'
import {
  type AxisBinding,
  autoWiden,
  bindingIssues,
  CalibrationWizard,
  type ControllerCalibration,
  centeredAxis,
  MAX_DEADZONE,
  pollGamepad,
  type RawPad,
  type StickChannel,
  STICK_CHANNELS,
  type SwitchBinding,
  SwitchReader,
  standardGamepadCalibration,
  throttleAxis,
} from '../input'
import { useFpv } from '../store'

export type CalibrationView = 'wizard' | 'finetune'

const STEP_LABELS: Record<string, string> = {
  extents: 'Extents',
  rest: 'Rest',
  throttle: 'Throttle',
  yaw: 'Yaw',
  pitch: 'Pitch',
  roll: 'Roll',
  arm: 'Arm',
  angleMode: 'Level',
  done: 'Done',
}

const CHANNEL_NAMES: Record<StickChannel, string> = {
  throttle: 'Throttle',
  roll: 'Roll',
  pitch: 'Pitch',
  yaw: 'Yaw',
}

function usePadPoll(padIndex: number, onSnapshot?: (raw: RawPad) => void): RawPad {
  const raw = useRef<{ axes: number[]; buttons: number[] }>({ axes: [], buttons: [] })
  const frame = useRef(0)
  const [, bump] = useState(0)
  const latestCb = useRef(onSnapshot)
  latestCb.current = onSnapshot

  useAnimationFrame(() => {
    const snap = pollGamepad(padIndex, raw.current)
    if (snap) latestCb.current?.(snap)
    if (++frame.current % 3 === 0) bump((n) => n + 1)
  })
  return raw.current
}

const pct = (v: number) => `${Math.min(100, Math.max(0, ((v + 1) / 2) * 100))}%`
const round3 = (v: number) => Math.round(v * 1000) / 1000

function describeSwitch(s: SwitchBinding | null): string {
  if (!s) return 'not assigned'
  if (s.kind === 'button') return `button ${s.button}${s.toggle ? ' (toggle)' : ''}`
  return `axis ${s.axis} ${s.invert ? '<' : '>'} ${s.threshold.toFixed(2)}`
}

function WizardView({
  padIndex,
  padId,
  standard,
  onRetry,
  onFineTune,
  onSave,
  onCancel,
}: {
  padIndex: number
  padId: string
  standard: boolean
  onRetry: () => void
  onFineTune: (c: ControllerCalibration) => void
  onSave: (c: ControllerCalibration) => void
  onCancel: () => void
}) {
  const wizard = useMemo(() => new CalibrationWizard(padId), [padId])
  const raw = usePadPoll(padIndex, (snap) => wizard.feed(snap))
  const candidate = wizard.candidate()
  const result = wizard.result()

  return (
    <div className="flex flex-col gap-4">
      <ol className="flex flex-wrap gap-1.5">
        {Object.entries(STEP_LABELS).map(([step, label]) => {
          const active = wizard.step === step
          return (
            <li
              key={step}
              aria-current={active ? 'step' : undefined}
              className={`rounded-md px-2 py-0.5 text-[11px] font-medium ${
                active
                  ? 'bg-[#8b5cf6] text-white'
                  : 'border border-border bg-muted/40 text-muted-foreground'
              }`}
            >
              {label}
            </li>
          )
        })}
      </ol>

      <p className="text-sm leading-relaxed text-foreground">{wizard.instruction}</p>

      {candidate && (
        <div className="rounded-lg border border-[#8b5cf6]/40 bg-[#8b5cf6]/10 px-3 py-1.5 text-xs font-medium text-[#6d28d9] dark:text-[#c4b5fd]">
          Detected:{' '}
          {candidate.kind === 'axis'
            ? `axis ${candidate.axis} (${candidate.deviation > 0 ? '+' : '−'})`
            : `button ${candidate.button}`}
        </div>
      )}

      <div className="flex max-h-48 flex-col gap-1.5 overflow-y-auto rounded-xl border border-border bg-muted/25 p-3">
        {raw.axes.map((v, i) => (
          <div key={i} className="flex items-center gap-2 text-xs">
            <span className="w-6 font-mono text-muted-foreground">A{i}</span>
            <div className="relative h-2 flex-1 overflow-hidden rounded-full bg-muted">
              <div
                className="absolute top-0 bottom-0 rounded-full bg-[#8b5cf6]"
                style={{
                  left: `${Math.min(50, 50 + v * 50)}%`,
                  width: `${Math.abs(v) * 50}%`,
                }}
              />
            </div>
            <span className="w-12 text-right font-mono text-[11px] tabular-nums text-muted-foreground">
              {v.toFixed(2)}
            </span>
          </div>
        ))}
        {raw.axes.length === 0 && (
          <p className="text-xs text-muted-foreground">
            Waiting for controller input — move a stick or press any button.
          </p>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        {standard && wizard.step === 'extents' ? (
          <button
            type="button"
            onClick={() => onFineTune(standardGamepadCalibration(padId))}
            className="text-xs font-medium text-[#6d28d9] underline-offset-4 hover:underline dark:text-[#c4b5fd]"
          >
            Use gamepad preset
          </button>
        ) : (
          <span />
        )}

        <div className="flex items-center gap-2">
          {result ? (
            <>
              <button
                type="button"
                onClick={onRetry}
                className="rounded-lg border border-border px-3 py-1.5 text-xs font-medium hover:bg-accent"
              >
                Retry
              </button>
              <button
                type="button"
                onClick={() => onFineTune(result)}
                className="rounded-lg border border-border px-3 py-1.5 text-xs font-medium hover:bg-accent"
              >
                Fine-tune
              </button>
              <button
                type="button"
                onClick={() => onSave(result)}
                className="rounded-lg bg-primary px-3.5 py-1.5 text-xs font-semibold text-primary-foreground hover:bg-primary/90"
              >
                Save
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={onCancel}
                className="rounded-lg border border-border px-3 py-1.5 text-xs font-medium hover:bg-accent"
              >
                Cancel
              </button>
              {wizard.canSkip && (
                <button
                  type="button"
                  onClick={() => wizard.skip()}
                  className="rounded-lg border border-border px-3 py-1.5 text-xs font-medium hover:bg-accent"
                >
                  Skip
                </button>
              )}
              <button
                type="button"
                onClick={() => wizard.next()}
                disabled={wizard.step !== 'extents' && wizard.step !== 'rest' && !candidate}
                className="rounded-lg bg-primary px-3.5 py-1.5 text-xs font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-40"
              >
                Next
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  )
}

function ChannelRow({
  channel,
  binding: b,
  raw,
  axisCount,
  onChange,
}: {
  channel: StickChannel
  binding: AxisBinding
  raw: RawPad
  axisCount: number
  onChange: (patch: Partial<AxisBinding>) => void
}) {
  const value = raw.axes[b.axis]
  const live = value ?? b.mid
  const output =
    channel === 'throttle'
      ? `${Math.round(throttleAxis(raw, b) * 100)} %`
      : `${centeredAxis(raw, b) >= 0 ? '+' : '−'}${Math.abs(centeredAxis(raw, b)).toFixed(2)}`
  const issues = bindingIssues(b)

  const band =
    channel === 'throttle'
      ? b.invert
        ? { from: b.max - 2 * b.deadzone * (b.max - b.mid), to: b.max }
        : { from: b.min, to: b.min + 2 * b.deadzone * (b.mid - b.min) }
      : { from: b.mid - (b.mid - b.min) * b.deadzone, to: b.mid + (b.max - b.mid) * b.deadzone }

  return (
    <section className="flex flex-col gap-2 rounded-xl border border-border bg-muted/20 p-3">
      <div className="flex flex-wrap items-center gap-3 text-xs">
        <strong className="min-w-16 text-foreground">{CHANNEL_NAMES[channel]}</strong>
        <label className="flex items-center gap-1.5 text-muted-foreground">
          <span>Axis</span>
          <select
            value={b.axis}
            onChange={(e) => onChange({ axis: Number(e.currentTarget.value) })}
            className="rounded-md border border-border bg-background px-1.5 py-0.5 text-xs text-foreground"
          >
            {Array.from({ length: Math.max(axisCount, b.axis + 1) }, (_, i) => (
              <option key={i} value={i}>
                {i}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-1 text-muted-foreground">
          <input
            type="checkbox"
            checked={b.invert}
            onChange={(e) => onChange({ invert: e.currentTarget.checked })}
            className="accent-[#8b5cf6]"
          />
          <span>Invert</span>
        </label>
        <label className="flex items-center gap-1 text-muted-foreground" title="Widen Min / Max automatically">
          <input
            type="checkbox"
            checked={b.auto}
            onChange={(e) => onChange({ auto: e.currentTarget.checked })}
            className="accent-[#8b5cf6]"
          />
          <span>Auto</span>
        </label>
        <output className="ml-auto font-mono text-xs font-semibold tabular-nums text-foreground">
          {output}
        </output>
      </div>

      <div className="relative h-2.5 overflow-hidden rounded-full bg-muted" aria-hidden>
        <div
          className="absolute top-0 bottom-0 bg-[#8b5cf6]/25"
          style={{ left: pct(band.from), width: `calc(${pct(band.to)} - ${pct(band.from)})` }}
        />
        <span className="absolute top-0 bottom-0 w-px bg-foreground/40" style={{ left: pct(b.min) }} />
        <span className="absolute top-0 bottom-0 w-0.5 bg-foreground/60" style={{ left: pct(b.mid) }} />
        <span className="absolute top-0 bottom-0 w-px bg-foreground/40" style={{ left: pct(b.max) }} />
        <span
          className="absolute top-0 bottom-0 w-1.5 -translate-x-1/2 rounded-full bg-[#f59e0b]"
          style={{ left: pct(live) }}
        />
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {(['min', 'mid', 'max'] as const).map((key) => (
          <div key={key} className="flex flex-col gap-1">
            <span className="text-[10px] font-medium uppercase text-muted-foreground">{key}</span>
            <div className="flex items-center gap-1">
              <input
                type="number"
                step={0.01}
                min={-1.5}
                max={1.5}
                value={round3(b[key])}
                onChange={(e) => {
                  const v = e.currentTarget.valueAsNumber
                  if (Number.isFinite(v)) onChange({ [key]: v })
                }}
                className="w-full rounded-md border border-border bg-background px-1.5 py-1 font-mono text-[11px] tabular-nums text-foreground"
              />
              <button
                type="button"
                disabled={value === undefined}
                onClick={() => value !== undefined && onChange({ [key]: value })}
                className="rounded-md border border-border px-1.5 py-1 text-[10px] font-medium hover:bg-accent disabled:opacity-40"
              >
                Set
              </button>
            </div>
          </div>
        ))}
        <label className="flex flex-col gap-1">
          <span className="text-[10px] font-medium uppercase text-muted-foreground">
            Deadzone {Math.round(b.deadzone * 100)}%
          </span>
          <input
            type="range"
            min={0}
            max={MAX_DEADZONE}
            step={0.005}
            value={b.deadzone}
            onChange={(e) => onChange({ deadzone: e.currentTarget.valueAsNumber })}
            className="mt-1.5 h-1.5 w-full cursor-pointer accent-[#8b5cf6]"
          />
        </label>
      </div>

      {issues.length > 0 && <p className="text-xs text-red-500">{issues.join(' · ')}</p>}
    </section>
  )
}

function FineTuneView({
  padIndex,
  initial,
  onRetry,
  onCancel,
  onSave,
}: {
  padIndex: number
  initial: ControllerCalibration
  onRetry: () => void
  onCancel: () => void
  onSave: (calibration: ControllerCalibration) => void
}) {
  const draft = useRef<ControllerCalibration>(structuredClone(initial))
  const [, bump] = useState(0)
  const arm = useMemo(() => new SwitchReader(draft.current.arm), [])
  const angle = useMemo(() => new SwitchReader(draft.current.angleMode), [])

  const raw = usePadPoll(padIndex, (snap) => {
    for (const ch of STICK_CHANNELS) autoWiden(snap, draft.current[ch])
  })

  const patch = (channel: StickChannel, p: Partial<AxisBinding>) => {
    draft.current = { ...draft.current, [channel]: { ...draft.current[channel], ...p } }
    bump((n) => n + 1)
  }

  const valid = STICK_CHANNELS.every((c) => bindingIssues(draft.current[c]).length === 0)
  const armOn = arm.read(raw)
  const angleOn = angle.read(raw)

  return (
    <div className="flex flex-col gap-3">
      <p className="text-xs text-muted-foreground">
        Move each stick to check the live orange marker and deadzone. Changes apply only when you save.
      </p>
      <div className="flex max-h-[52vh] flex-col gap-2.5 overflow-y-auto pr-1">
        {STICK_CHANNELS.map((channel) => (
          <ChannelRow
            key={channel}
            channel={channel}
            binding={draft.current[channel]}
            raw={raw}
            axisCount={raw.axes.length}
            onChange={(p) => patch(channel, p)}
          />
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
        <span>
          Arm: {describeSwitch(draft.current.arm)}{' '}
          {draft.current.arm && (
            <strong className={armOn ? 'text-emerald-500' : ''}>{armOn ? 'ON' : 'OFF'}</strong>
          )}
        </span>
        <span>
          Level: {describeSwitch(draft.current.angleMode)}{' '}
          {draft.current.angleMode && (
            <strong className={angleOn ? 'text-emerald-500' : ''}>{angleOn ? 'ON' : 'OFF'}</strong>
          )}
        </span>
      </div>
      <div className="flex items-center justify-between pt-1">
        <button
          type="button"
          onClick={onRetry}
          className="rounded-lg border border-border px-3 py-1.5 text-xs font-medium hover:bg-accent"
        >
          Re-run Wizard
        </button>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="rounded-lg border border-border px-3 py-1.5 text-xs font-medium hover:bg-accent"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!valid}
            onClick={() => onSave(draft.current)}
            className="rounded-lg bg-primary px-3.5 py-1.5 text-xs font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-40"
          >
            Save
          </button>
        </div>
      </div>
    </div>
  )
}

/**
 * Portal modal for radio / gamepad calibration and fine-tuning in the Pascal editor.
 */
export function CalibrationDialog({
  padIndex,
  view: initialView,
  onClose,
}: {
  padIndex: number
  view: CalibrationView
  onClose: () => void
}) {
  const pad = typeof navigator !== 'undefined' ? navigator.getGamepads()[padIndex] : null
  const padId = pad?.id ?? 'unknown'
  const stored = useFpv((s) => s.calibrations[padId])
  const saveCalibration = useFpv((s) => s.saveCalibration)

  const [view, setView] = useState<CalibrationView>(
    initialView === 'finetune' && stored ? 'finetune' : 'wizard',
  )
  const [draft, setDraft] = useState<ControllerCalibration | null>(stored ?? null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onClose()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onClose])

  if (typeof document === 'undefined') return null

  const retry = () => {
    setAttempt((n) => n + 1)
    setView('wizard')
  }

  const save = (c: ControllerCalibration) => {
    saveCalibration(c)
    onClose()
  }

  return createPortal(
    <div
      data-fpv-ui=""
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
      className="fixed inset-0 z-[2147483645] flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="fpv-calibration-title"
        className={`w-full rounded-2xl border border-border bg-background p-5 text-foreground shadow-2xl ${
          view === 'finetune' ? 'max-w-2xl' : 'max-w-lg'
        }`}
      >
        <div className="mb-3 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 id="fpv-calibration-title" className="text-base font-semibold">
              {view === 'finetune' ? 'Fine-tune Controller' : 'Calibrate Controller'}
            </h2>
            <p className="truncate text-xs text-muted-foreground">{padId}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close calibration"
            className="rounded-lg px-2 py-1 text-xs text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            ✕
          </button>
        </div>

        {view === 'wizard' || !draft ? (
          <WizardView
            key={attempt}
            padIndex={padIndex}
            padId={padId}
            standard={pad?.mapping === 'standard'}
            onRetry={retry}
            onFineTune={(c) => {
              setDraft(c)
              setView('finetune')
            }}
            onSave={save}
            onCancel={onClose}
          />
        ) : (
          <FineTuneView
            key={attempt}
            padIndex={padIndex}
            initial={draft}
            onRetry={retry}
            onCancel={onClose}
            onSave={save}
          />
        )}
      </div>
    </div>,
    document.body,
  )
}
