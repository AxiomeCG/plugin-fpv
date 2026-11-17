'use client'

import {
  activeProfile,
  activeRates,
  activeThrottle,
  activeTilt,
  actualRate,
  applyThrottleCurve,
  hoverThrottle,
  curveRate,
  listGamepads,
  type PadInfo,
  PROFILES,
  type RateCurve,
  type RateProfile,
  type ThrottleCurve,
  useFpv,
} from '@pascal-app/plugin-fpv'
import { useEffect, useState } from 'react'
import type { CalibrationView } from './calibration-dialog'

type Axis = keyof RateProfile

const DEFAULT_CURVES: Record<RateCurve['kind'], RateCurve> = {
  betaflight: { kind: 'betaflight', rcRate: 1, superRate: 0.7, expo: 0 },
  actual: { kind: 'actual', centerSensitivity: 200, maxRate: 670, expo: 0.5 },
  kiss: { kind: 'kiss', rcRate: 1, rate: 0.7, curve: 0.4 },
}

/** Actual rates is the pilot's own function (rates.ts, TODO(human)); detect whether it exists yet. */
function actualRatesReady(): boolean {
  try {
    actualRate(0.5, 200, 670, 0.5)
    return true
  } catch {
    return false
  }
}

function usePads(): PadInfo[] {
  const [pads, setPads] = useState<PadInfo[]>([])
  useEffect(() => {
    const refresh = () => setPads(listGamepads())
    refresh()
    // Chrome only reports a pad after its first button press; poll as a backstop.
    const timer = window.setInterval(refresh, 1000)
    window.addEventListener('gamepadconnected', refresh)
    window.addEventListener('gamepaddisconnected', refresh)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('gamepadconnected', refresh)
      window.removeEventListener('gamepaddisconnected', refresh)
    }
  }, [])
  return pads
}

function NumberField(props: { label: string; value: number; min: number; max: number; step: number; onChange: (v: number) => void }) {
  return (
    <label className="field">
      <span>{props.label}</span>
      <input
        type="number"
        value={props.value}
        min={props.min}
        max={props.max}
        step={props.step}
        onChange={(e) => {
          const v = e.currentTarget.valueAsNumber
          if (Number.isFinite(v)) props.onChange(Math.min(props.max, Math.max(props.min, v)))
        }}
      />
    </label>
  )
}

/** Rate vs stick (0 … full), scaled to 1000 °/s so axes compare at a glance. */
function RatePreview({ curve }: { curve: RateCurve }) {
  let points: string
  try {
    points = Array.from({ length: 33 }, (_, i) => {
      const s = i / 32
      return `${(s * 100).toFixed(1)},${(40 - (Math.min(1000, curveRate(s, curve)) / 1000) * 40).toFixed(1)}`
    }).join(' ')
  } catch {
    return null
  }
  return (
    <svg className="rate-preview" viewBox="0 0 100 40" preserveAspectRatio="none" role="img" aria-label="Rate curve">
      <line x1="0" y1="20" x2="100" y2="20" className="grid" />
      <polyline points={points} className="trace" />
    </svg>
  )
}

function CurveEditor({ axis, curve, onChange }: { axis: Axis; curve: RateCurve; onChange: (c: RateCurve) => void }) {
  let max: string
  let half: string
  try {
    max = `${Math.round(curveRate(1, curve))}`
    half = `${Math.round(curveRate(0.5, curve))}`
  } catch {
    max = '—'
    half = '—'
  }
  return (
    <div className="curve">
      <div className="curve-head">
        <strong>{axis}</strong>
        <span className="muted">
          half {half} · max {max} °/s
        </span>
      </div>
      <RatePreview curve={curve} />
      {curve.kind === 'betaflight' && (
        <div className="fields">
          <NumberField label="RC rate" value={curve.rcRate} min={0.01} max={2.55} step={0.05} onChange={(rcRate) => onChange({ ...curve, rcRate })} />
          <NumberField label="Super" value={curve.superRate} min={0} max={0.99} step={0.01} onChange={(superRate) => onChange({ ...curve, superRate })} />
          <NumberField label="Expo" value={curve.expo} min={0} max={1} step={0.01} onChange={(expo) => onChange({ ...curve, expo })} />
        </div>
      )}
      {curve.kind === 'actual' && (
        <div className="fields">
          <NumberField label="Center °/s" value={curve.centerSensitivity} min={10} max={1000} step={10} onChange={(centerSensitivity) => onChange({ ...curve, centerSensitivity })} />
          <NumberField label="Max °/s" value={curve.maxRate} min={10} max={1998} step={10} onChange={(maxRate) => onChange({ ...curve, maxRate })} />
          <NumberField label="Expo" value={curve.expo} min={0} max={1} step={0.01} onChange={(expo) => onChange({ ...curve, expo })} />
        </div>
      )}
      {curve.kind === 'kiss' && (
        <div className="fields">
          <NumberField label="RC rate" value={curve.rcRate} min={0.01} max={2.55} step={0.05} onChange={(rcRate) => onChange({ ...curve, rcRate })} />
          <NumberField label="Rate" value={curve.rate} min={0} max={0.99} step={0.01} onChange={(rate) => onChange({ ...curve, rate })} />
          <NumberField label="Curve" value={curve.curve} min={0} max={1} step={0.01} onChange={(c) => onChange({ ...curve, curve: c })} />
        </div>
      )}
    </div>
  )
}

/** Stick → output curve, with the hover point marked. */
function ThrottlePreview({ curve, hover }: { curve: ThrottleCurve; hover: number }) {
  const points = Array.from({ length: 41 }, (_, i) => {
    const s = i / 40
    return `${(s * 100).toFixed(1)},${(100 - applyThrottleCurve(s, curve) * 100).toFixed(1)}`
  }).join(' ')
  return (
    <svg className="curve-preview" viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label="Throttle curve">
      <line x1="0" y1="100" x2="100" y2="0" className="diag" />
      <line x1="0" y1={100 - hover * 100} x2="100" y2={100 - hover * 100} className="hover" />
      <polyline points={points} className="trace" />
    </svg>
  )
}

function Slider(props: { label: string; hint: string; value: number; min: number; max: number; step: number; format: (v: number) => string; onChange: (v: number) => void }) {
  return (
    <label className="field wide">
      <span>
        {props.label} <b>{props.format(props.value)}</b>
      </span>
      <input type="range" min={props.min} max={props.max} step={props.step} value={props.value} onChange={(e) => props.onChange(e.currentTarget.valueAsNumber)} />
      <small className="hint">{props.hint}</small>
    </label>
  )
}

export function SettingsPanel({ onCalibrate }: { onCalibrate: (view: CalibrationView) => void }) {
  const settings = useFpv()
  const profile = activeProfile(settings)
  const rates = activeRates(settings)
  const pads = usePads()
  const pad = pads.find((p) => p.index === settings.padIndex)
  const calibrated = pad ? Boolean(settings.calibrations[pad.id]) : false
  const kind = rates.roll.kind
  const [notice, setNotice] = useState<string | null>(null)

  const setKind = (next: RateCurve['kind']) => {
    if (next === 'actual' && !actualRatesReady()) {
      setNotice('Actual rates is yours to write: src/flight/rates.ts → actualRate(), then `bun test --todo`.')
      return
    }
    setNotice(null)
    settings.setRates(profile.id, { roll: DEFAULT_CURVES[next], pitch: DEFAULT_CURVES[next], yaw: DEFAULT_CURVES[next] })
  }
  const setAxis = (axis: Axis, curve: RateCurve) => settings.setRates(profile.id, { ...rates, [axis]: curve })
  const throttle = activeThrottle(settings)
  const hover = hoverThrottle(profile)
  const setThrottle = (patch: Partial<ThrottleCurve>) => settings.setThrottle(profile.id, { ...throttle, ...patch })

  return (
    <>
      <section className="card">
        <h2>Airframe</h2>
        <label className="field wide">
          <span>Profile</span>
          <select value={profile.id} onChange={(e) => settings.setProfile(e.currentTarget.value)}>
            {PROFILES.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        </label>
        <div className="seg" role="radiogroup" aria-label="Flight mode">
          {(['angle', 'acro'] as const).map((m) => (
            <button key={m} type="button" aria-pressed={settings.mode === m} onClick={() => settings.setMode(m)}>
              {m === 'angle' ? 'Level (self-level)' : 'Acro (rate)'}
            </button>
          ))}
        </div>
        <div className="seg" role="radiogroup" aria-label="Arming">
          <button type="button" aria-pressed={settings.armMode === 'auto'} onClick={() => settings.setArmMode('auto')}>
            Arm: throttle down
          </button>
          <button type="button" aria-pressed={settings.armMode === 'switch'} onClick={() => settings.setArmMode('switch')}>
            Arm: switch / Space
          </button>
        </div>
        <label className="inline">
          <input type="checkbox" checked={settings.invincible} onChange={(e) => settings.setInvincible(e.currentTarget.checked)} />
          Invincible — crashes never disarm
        </label>
        <label className="inline">
          <input type="checkbox" checked={settings.breakableGlass} onChange={(e) => settings.setBreakableGlass(e.currentTarget.checked)} />
          Breakable glass
        </label>
        {settings.breakableGlass && (
          <Slider
            label="Glass breaks above"
            hint={'Impact speed into the pane. A whoop tops out near 35 km/h, a 5" near 110.'}
            value={settings.glassBreakKmh}
            min={3}
            max={60}
            step={1}
            format={(v) => `${v} km/h`}
            onChange={settings.setGlassBreakKmh}
          />
        )}
      </section>

      <section className="card">
        <header className="card-head">
          <h2>Rates</h2>
          <button type="button" className="link" onClick={() => settings.setRates(profile.id, null)}>
            Reset
          </button>
        </header>
        <div className="seg" role="radiogroup" aria-label="Rate type">
          {(['betaflight', 'actual', 'kiss'] as const).map((k) => (
            <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(k)}>
              {k === 'betaflight' ? 'Betaflight' : k === 'actual' ? 'Actual' : 'KISS'}
            </button>
          ))}
        </div>
        {notice && <p className="notice">{notice}</p>}
        {(['roll', 'pitch', 'yaw'] as const).map((axis) => (
          <CurveEditor key={axis} axis={axis} curve={rates[axis]} onChange={(c) => setAxis(axis, c)} />
        ))}
      </section>

      <section className="card">
        <header className="card-head">
          <h2>Throttle</h2>
          <button type="button" className="link" onClick={() => settings.setThrottle(profile.id, null)}>
            Reset
          </button>
        </header>
        <ThrottlePreview curve={throttle} hover={hover} />
        <Slider
          label="Mid"
          hint="Stick point the expo centres on. Put it at your hover."
          value={throttle.mid}
          min={0.2}
          max={0.8}
          step={0.01}
          format={(v) => `${Math.round(v * 100)} %`}
          onChange={(mid) => setThrottle({ mid })}
        />
        <button type="button" onClick={() => setThrottle({ mid: Math.round(hover * 100) / 100 })}>
          Match hover ({Math.round(hover * 100)} %)
        </button>
        <Slider
          label="Expo"
          hint="Flattens the curve around Mid: finer altitude control, softer punch."
          value={throttle.expo}
          min={0}
          max={1}
          step={0.05}
          format={(v) => v.toFixed(2)}
          onChange={(expo) => setThrottle({ expo })}
        />
        <Slider
          label="Limit"
          hint="Caps full stick. 80 % tames a strong quad."
          value={throttle.limit}
          min={0.3}
          max={1}
          step={0.05}
          format={(v) => `${Math.round(v * 100)} %`}
          onChange={(limit) => setThrottle({ limit })}
        />
        <label className="inline">
          <input type="checkbox" checked={settings.batterySag} onChange={(e) => settings.setBatterySag(e.currentTarget.checked)} />
          Battery sag — voltage drops under load and over the pack (R = fresh pack)
        </label>
      </section>

      <section className="card">
        <h2>Camera</h2>
        <div className="seg" role="radiogroup" aria-label="View">
          <button type="button" aria-pressed={settings.view === 'fpv'} onClick={() => settings.setView('fpv')}>
            FPV
          </button>
          <button type="button" aria-pressed={settings.view === 'chase'} onClick={() => settings.setView('chase')}>
            3rd person (V)
          </button>
        </div>
        <label className="field wide">
          <span>Uptilt {Math.round(activeTilt(settings))}°</span>
          <input type="range" min={0} max={50} step={1} value={activeTilt(settings)} onChange={(e) => settings.setCameraTilt(e.currentTarget.valueAsNumber)} />
        </label>
        <label className="field wide">
          <span>FOV {settings.fov}° (horizontal)</span>
          <input type="range" min={80} max={150} step={1} value={settings.fov} onChange={(e) => settings.setFov(e.currentTarget.valueAsNumber)} />
        </label>
        <Slider
          label="Fisheye"
          hint="Barrel lens like a real FPV camera: magnified centre, squeezed racing edges, black corners."
          value={settings.fisheye}
          min={0}
          max={1}
          step={0.05}
          format={(v) => (v === 0 ? 'off' : v.toFixed(2))}
          onChange={settings.setFisheye}
        />
        <label className="inline">
          <input type="checkbox" checked={settings.motionBlur} onChange={(e) => settings.setMotionBlur(e.currentTarget.checked)} />
          Speed blur at the edges
        </label>
        <label className="inline">
          <input type="checkbox" checked={settings.sound} onChange={(e) => settings.setSound(e.currentTarget.checked)} />
          Motor sound
        </label>
        {settings.sound && (
          <Slider
            label="Volume"
            hint="Motor and prop-wash level."
            value={settings.soundVolume}
            min={0}
            max={1}
            step={0.05}
            format={(v) => `${Math.round(v * 100)} %`}
            onChange={settings.setSoundVolume}
          />
        )}
      </section>

      <section className="card">
        <h2>Controller</h2>
        <label className="field wide">
          <span>Input</span>
          <select
            value={settings.padIndex ?? ''}
            onChange={(e) => settings.setPadIndex(e.currentTarget.value === '' ? null : Number(e.currentTarget.value))}
          >
            <option value="">Keyboard</option>
            {pads.map((p) => (
              <option key={p.index} value={p.index}>
                {p.id}
              </option>
            ))}
          </select>
        </label>
        {pads.length === 0 && <p className="muted">No controller seen yet — plug in your radio (USB joystick mode) and move a stick.</p>}
        {pad && (
          <div className="row">
            <span className={calibrated ? 'ok' : 'warn'}>{calibrated ? 'Calibrated' : 'Needs calibration'}</span>
            <span className="buttons">
              {calibrated && (
                <button type="button" onClick={() => onCalibrate('finetune')}>
                  Fine-tune
                </button>
              )}
              <button type="button" onClick={() => onCalibrate('wizard')}>
                {calibrated ? 'Recalibrate' : 'Calibrate'}
              </button>
            </span>
          </div>
        )}
        <p className="keys">
          <kbd>R</kbd> reset · <kbd>T</kbd> turtle (flip over) · <kbd>Space</kbd> arm (switch mode) · <kbd>M</kbd> mode · <kbd>V</kbd> FPV / 3rd person · <kbd>W</kbd>/<kbd>S</kbd> throttle · <kbd>A</kbd>/<kbd>D</kbd> yaw · arrows pitch/roll. Keys work with a radio plugged in: the last one you touch flies.
        </p>
      </section>
    </>
  )
}
