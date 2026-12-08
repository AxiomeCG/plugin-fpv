'use client'

import { useEffect, useMemo, useState } from 'react'
import { curveRate, RATE_PRESETS, type RateCurve, type RateProfile } from '../flight'

type Axis = keyof RateProfile

const DEFAULT_CURVES: Record<RateCurve['kind'], RateCurve> = {
  actual: { kind: 'actual', centerSensitivity: 120, maxRate: 750, expo: 0.25 },
  betaflight: { kind: 'betaflight', rcRate: 1, superRate: 0.7, expo: 0 },
  kiss: { kind: 'kiss', rcRate: 1, rate: 0.7, curve: 0.4 },
}

function cloneCurve(curve: RateCurve): RateCurve {
  return { ...curve }
}

function cloneRates(rates: RateProfile): RateProfile {
  return {
    roll: cloneCurve(rates.roll),
    pitch: cloneCurve(rates.pitch),
    yaw: cloneCurve(rates.yaw),
  }
}

function curvesEqual(a: RateCurve, b: RateCurve): boolean {
  if (a.kind !== b.kind) return false
  if (a.kind === 'actual' && b.kind === 'actual') {
    return (
      a.centerSensitivity === b.centerSensitivity &&
      a.maxRate === b.maxRate &&
      a.expo === b.expo
    )
  }
  if (a.kind === 'betaflight' && b.kind === 'betaflight') {
    return a.rcRate === b.rcRate && a.superRate === b.superRate && a.expo === b.expo
  }
  if (a.kind === 'kiss' && b.kind === 'kiss') {
    return a.rcRate === b.rcRate && a.rate === b.rate && a.curve === b.curve
  }
  return false
}

function profilesEqual(a: RateProfile, b: RateProfile): boolean {
  return curvesEqual(a.roll, b.roll) && curvesEqual(a.pitch, b.pitch) && curvesEqual(a.yaw, b.yaw)
}

function NumericSlider({
  label,
  value,
  min,
  max,
  step,
  decimals = 0,
  unit = '',
  onChange,
}: {
  label: string
  value: number
  min: number
  max: number
  step: number
  decimals?: number
  unit?: string
  onChange: (next: number) => void
}) {
  const clampVal = (v: number) => Math.min(max, Math.max(min, v))
  const displayValue = decimals > 0 ? Number(value.toFixed(decimals)) : Math.round(value)

  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center justify-between gap-2 text-[11px]">
        <span className="font-medium text-sidebar-foreground/80">
          {label}
          {unit ? <span className="text-sidebar-foreground/50"> ({unit})</span> : null}
        </span>
        <input
          type="number"
          aria-label={label}
          min={min}
          max={max}
          step={step}
          value={displayValue}
          onChange={(e) => {
            const v = e.currentTarget.valueAsNumber
            if (Number.isFinite(v)) onChange(clampVal(v))
          }}
          className="w-16 rounded-md border border-sidebar-border bg-background px-1.5 py-0.5 text-right font-mono text-[11px] text-foreground tabular-nums outline-none focus:border-[#8b5cf6]"
        />
      </div>
      <input
        type="range"
        aria-label={`${label} slider`}
        min={min}
        max={max}
        step={step}
        value={clampVal(value)}
        onChange={(e) => onChange(clampVal(e.currentTarget.valueAsNumber))}
        className="h-1.5 w-full cursor-pointer accent-[#8b5cf6]"
      />
    </div>
  )
}

function AxisCurveEditor({
  title,
  accent,
  curve,
  onChange,
}: {
  title: string
  accent: string
  curve: RateCurve
  onChange: (next: RateCurve) => void
}) {
  const max = Math.round(curveRate(1, curve))
  const mid = Math.round(curveRate(0.5, curve))

  return (
    <div className="flex flex-col gap-2 rounded-lg border border-sidebar-border/70 bg-background/40 p-2.5">
      <div className="flex items-center justify-between text-[11px]">
        <div className="flex items-center gap-1.5 font-semibold text-sidebar-foreground">
          <span className="h-2 w-2 rounded-full" style={{ background: accent }} />
          <span>{title}</span>
        </div>
        <span className="font-mono text-[10px] text-sidebar-foreground/60 tabular-nums">
          50% {mid} · Max {max} °/s
        </span>
      </div>

      {curve.kind === 'actual' && (
        <div className="flex flex-col gap-2">
          <NumericSlider
            label="Center"
            unit="°/s"
            value={curve.centerSensitivity}
            min={10}
            max={1000}
            step={10}
            onChange={(centerSensitivity) =>
              onChange({
                ...curve,
                centerSensitivity,
                maxRate: Math.max(curve.maxRate, centerSensitivity),
              })
            }
          />
          <NumericSlider
            label="Max Rate"
            unit="°/s"
            value={curve.maxRate}
            min={10}
            max={1998}
            step={10}
            onChange={(maxRate) =>
              onChange({
                ...curve,
                maxRate: Math.max(maxRate, curve.centerSensitivity),
              })
            }
          />
          <NumericSlider
            label="Expo"
            value={curve.expo}
            min={0}
            max={1}
            step={0.01}
            decimals={2}
            onChange={(expo) => onChange({ ...curve, expo })}
          />
        </div>
      )}

      {curve.kind === 'betaflight' && (
        <div className="flex flex-col gap-2">
          <NumericSlider
            label="RC Rate"
            value={curve.rcRate}
            min={0.01}
            max={2.55}
            step={0.05}
            decimals={2}
            onChange={(rcRate) => onChange({ ...curve, rcRate })}
          />
          <NumericSlider
            label="Super Rate"
            value={curve.superRate}
            min={0}
            max={0.99}
            step={0.01}
            decimals={2}
            onChange={(superRate) => onChange({ ...curve, superRate })}
          />
          <NumericSlider
            label="RC Expo"
            value={curve.expo}
            min={0}
            max={1}
            step={0.01}
            decimals={2}
            onChange={(expo) => onChange({ ...curve, expo })}
          />
        </div>
      )}

      {curve.kind === 'kiss' && (
        <div className="flex flex-col gap-2">
          <NumericSlider
            label="RC Rate"
            value={curve.rcRate}
            min={0.01}
            max={2.55}
            step={0.05}
            decimals={2}
            onChange={(rcRate) => onChange({ ...curve, rcRate })}
          />
          <NumericSlider
            label="Rate"
            value={curve.rate}
            min={0}
            max={0.99}
            step={0.01}
            decimals={2}
            onChange={(rate) => onChange({ ...curve, rate })}
          />
          <NumericSlider
            label="RC Curve"
            value={curve.curve}
            min={0}
            max={1}
            step={0.01}
            decimals={2}
            onChange={(c) => onChange({ ...curve, curve: c })}
          />
        </div>
      )}
    </div>
  )
}

function RateCurvePreview({ rates }: { rates: RateProfile }) {
  const { ceiling, rollPts, pitchPts, yawPts, linkedRP } = useMemo(() => {
    const rollMax = curveRate(1, rates.roll)
    const pitchMax = curveRate(1, rates.pitch)
    const yawMax = curveRate(1, rates.yaw)
    const peak = Math.max(800, rollMax, pitchMax, yawMax)
    const cap = Math.max(1000, Math.ceil(peak / 200) * 200)
    const trace = (curve: RateCurve) =>
      Array.from({ length: 33 }, (_, i) => {
        const s = i / 32
        const y = 44 - (Math.min(cap, curveRate(s, curve)) / cap) * 40
        return `${(s * 100).toFixed(1)},${y.toFixed(1)}`
      }).join(' ')
    return {
      ceiling: cap,
      rollPts: trace(rates.roll),
      pitchPts: trace(rates.pitch),
      yawPts: trace(rates.yaw),
      linkedRP: curvesEqual(rates.roll, rates.pitch),
    }
  }, [rates])

  return (
    <div className="flex flex-col gap-1.5 rounded-lg border border-sidebar-border/70 bg-background/50 p-2">
      <div className="flex items-center justify-between text-[10px] text-sidebar-foreground/60">
        <span>Stick Response</span>
        <span className="font-mono tabular-nums">0 – {ceiling} °/s</span>
      </div>
      <svg className="h-14 w-full overflow-visible" viewBox="0 0 100 46" preserveAspectRatio="none" role="img" aria-label="Rate curve preview">
        <line x1="25" y1="2" x2="25" y2="44" stroke="currentColor" strokeOpacity="0.1" strokeWidth="0.5" />
        <line x1="50" y1="2" x2="50" y2="44" stroke="currentColor" strokeOpacity="0.14" strokeWidth="0.5" />
        <line x1="75" y1="2" x2="75" y2="44" stroke="currentColor" strokeOpacity="0.1" strokeWidth="0.5" />
        <line x1="0" y1="24" x2="100" y2="24" stroke="currentColor" strokeOpacity="0.12" strokeWidth="0.5" />
        <polyline points={yawPts} fill="none" stroke="#f59e0b" strokeWidth="1.5" strokeLinejoin="round" />
        {!linkedRP && (
          <polyline
            points={pitchPts}
            fill="none"
            stroke="#10b981"
            strokeWidth="1.5"
            strokeDasharray="2.5 1.5"
            strokeLinejoin="round"
          />
        )}
        <polyline points={rollPts} fill="none" stroke="#8b5cf6" strokeWidth="1.8" strokeLinejoin="round" />
      </svg>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] font-mono text-sidebar-foreground/75 tabular-nums">
        <span className="inline-flex items-center gap-1">
          <span className="h-1.5 w-1.5 rounded-full bg-[#8b5cf6]" />
          {linkedRP ? 'R/P' : 'R'} {Math.round(curveRate(1, rates.roll))}
        </span>
        {!linkedRP && (
          <span className="inline-flex items-center gap-1">
            <span className="h-1.5 w-1.5 rounded-full bg-[#10b981]" />
            P {Math.round(curveRate(1, rates.pitch))}
          </span>
        )}
        <span className="inline-flex items-center gap-1">
          <span className="h-1.5 w-1.5 rounded-full bg-[#f59e0b]" />
          Y {Math.round(curveRate(1, rates.yaw))} °/s
        </span>
      </div>
    </div>
  )
}

/**
 * Custom Betaflight / Actual / KISS rates editor + preset selector for Pascal's
 * left-rail `FpvPanel`, driving `useFpv().setRates(profileId, ...)`.
 */
export function RatesEditor({
  profileId,
  defaultRates,
  rates,
  hasOverride,
  onChange,
}: {
  profileId: string
  defaultRates: RateProfile
  rates: RateProfile
  hasOverride: boolean
  onChange: (next: RateProfile | null) => void
}) {
  const matchedPreset = RATE_PRESETS.find((p) => profilesEqual(p.rates, rates))
  const matchesAirframeDefault = !hasOverride || profilesEqual(defaultRates, rates)

  const [open, setOpen] = useState(() => hasOverride && !matchedPreset)
  const [linkRP, setLinkRP] = useState(() => curvesEqual(rates.roll, rates.pitch))

  useEffect(() => {
    setLinkRP(curvesEqual(rates.roll, rates.pitch))
  }, [profileId])

  const selectValue = matchedPreset
    ? matchedPreset.id
    : matchesAirframeDefault && !hasOverride
      ? 'default'
      : 'custom'

  const kind = rates.roll.kind

  const setKind = (nextKind: RateCurve['kind']) => {
    const base = DEFAULT_CURVES[nextKind]
    onChange({
      roll: cloneCurve(base),
      pitch: cloneCurve(base),
      yaw: cloneCurve(base),
    })
    setOpen(true)
  }

  const updateAxis = (axis: Axis, nextCurve: RateCurve) => {
    const next = cloneRates(rates)
    next[axis] = nextCurve
    if (linkRP && (axis === 'roll' || axis === 'pitch')) {
      next.roll = cloneCurve(nextCurve)
      next.pitch = cloneCurve(nextCurve)
    }
    onChange(next)
  }

  return (
    <div className="flex flex-col gap-2 rounded-xl border border-sidebar-border/70 bg-sidebar-accent/30 p-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-[11px] font-medium text-sidebar-foreground/80">Rates</span>
          <span className="truncate font-mono text-[10px] text-sidebar-foreground/55 tabular-nums">
            {Math.round(curveRate(1, rates.roll))}/{Math.round(curveRate(1, rates.pitch))}/
            {Math.round(curveRate(1, rates.yaw))} °/s
          </span>
        </div>
        {hasOverride && (
          <button
            type="button"
            onClick={() => onChange(null)}
            className="rounded-md px-1.5 py-0.5 text-[10px] font-medium text-[#6d28d9] dark:text-[#c4b5fd] hover:bg-sidebar-accent"
          >
            Reset
          </button>
        )}
      </div>

      <select
        aria-label="Rates Preset"
        value={selectValue}
        onChange={(e) => {
          const val = e.currentTarget.value
          if (val === 'default') {
            onChange(null)
            return
          }
          if (val === 'custom') {
            onChange(cloneRates(rates))
            setOpen(true)
            return
          }
          const chosen = RATE_PRESETS.find((r) => r.id === val)
          if (chosen) onChange(cloneRates(chosen.rates))
        }}
        className="w-full rounded-lg border border-sidebar-border bg-background px-2.5 py-1.5 text-xs text-foreground outline-none focus:border-[#8b5cf6]"
      >
        {!matchedPreset && !hasOverride && <option value="default">Airframe Default</option>}
        <option value="custom">Custom</option>
        {RATE_PRESETS.map((r) => (
          <option key={r.id} value={r.id}>
            {r.label}
          </option>
        ))}
      </select>

      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-center justify-between rounded-lg border border-sidebar-border/60 bg-background/40 px-2.5 py-1.5 text-[11px] font-medium text-sidebar-foreground/85 transition-colors hover:bg-background/70"
      >
        <span>Custom Rates</span>
        <svg
          width="13"
          height="13"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={`transition-transform duration-150 ${open ? 'rotate-180' : ''}`}
          aria-hidden
        >
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>

      {open && (
        <div className="flex flex-col gap-2.5 pt-1">
          <RateCurvePreview rates={rates} />

          <div
            role="radiogroup"
            aria-label="Rate Curve Type"
            className="grid grid-cols-3 gap-1 rounded-lg border border-sidebar-border/70 bg-background/40 p-1"
          >
            {(
              [
                ['actual', 'Actual'],
                ['betaflight', 'Betaflight'],
                ['kiss', 'KISS'],
              ] as const
            ).map(([k, label]) => {
              const active = kind === k
              return (
                <button
                  key={k}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => setKind(k)}
                  className={`rounded-md px-1.5 py-1 text-[11px] font-medium transition-colors ${
                    active
                      ? 'bg-[#8b5cf6]/15 text-[#6d28d9] shadow-xs ring-1 ring-[#8b5cf6]/40 dark:bg-[#8b5cf6]/25 dark:text-[#c4b5fd]'
                      : 'text-sidebar-foreground/65 hover:text-sidebar-foreground'
                  }`}
                >
                  {label}
                </button>
              )
            })}
          </div>

          <label className="flex cursor-pointer items-center justify-between gap-2 px-0.5 text-[11px] text-sidebar-foreground/75">
            <span>Link Roll &amp; Pitch</span>
            <input
              type="checkbox"
              checked={linkRP}
              onChange={(e) => {
                const nextLinked = e.currentTarget.checked
                setLinkRP(nextLinked)
                if (nextLinked && !curvesEqual(rates.roll, rates.pitch)) {
                  const next = cloneRates(rates)
                  next.pitch = cloneCurve(next.roll)
                  onChange(next)
                }
              }}
              className="h-3.5 w-3.5 accent-[#8b5cf6]"
            />
          </label>

          {linkRP ? (
            <>
              <AxisCurveEditor
                title="Roll & Pitch"
                accent="#8b5cf6"
                curve={rates.roll}
                onChange={(c) => updateAxis('roll', c)}
              />
              <AxisCurveEditor
                title="Yaw"
                accent="#f59e0b"
                curve={rates.yaw}
                onChange={(c) => updateAxis('yaw', c)}
              />
            </>
          ) : (
            <>
              <AxisCurveEditor
                title="Roll"
                accent="#8b5cf6"
                curve={rates.roll}
                onChange={(c) => updateAxis('roll', c)}
              />
              <AxisCurveEditor
                title="Pitch"
                accent="#10b981"
                curve={rates.pitch}
                onChange={(c) => updateAxis('pitch', c)}
              />
              <AxisCurveEditor
                title="Yaw"
                accent="#f59e0b"
                curve={rates.yaw}
                onChange={(c) => updateAxis('yaw', c)}
              />
            </>
          )}
        </div>
      )}
    </div>
  )
}
