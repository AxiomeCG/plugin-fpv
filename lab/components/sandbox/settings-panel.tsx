'use client'

import {
  activeProfile,
  activeRates,
  activeThrottle,
  activeTilt,
  applyThrottleCurve,
  CINEMATIC_PROFILES,
  curveRate,
  type FlightSession,
  FPV_PROFILES,
  hoverThrottleForBattery,
  listGamepads,
  type PadInfo,
  RATE_PRESETS,
  type RateCurve,
  type RateProfile,
  stickForThrottle,
  type ThrottleCurve,
  useFpv,
} from '@pascal-app/plugin-fpv'
import { useEffect, useState } from 'react'
import type { CalibrationView } from './calibration-dialog'

type Axis = keyof RateProfile

const DEFAULT_CURVES: Record<RateCurve['kind'], RateCurve> = {
  betaflight: { kind: 'betaflight', rcRate: 1, superRate: 0.7, expo: 0 },
  actual: { kind: 'actual', centerSensitivity: 120, maxRate: 750, expo: 0.25 },
  kiss: { kind: 'kiss', rcRate: 1, rate: 0.7, curve: 0.4 },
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
  const points = Array.from({ length: 33 }, (_, i) => {
    const s = i / 32
    return `${(s * 100).toFixed(1)},${(40 - (Math.min(1000, curveRate(s, curve)) / 1000) * 40).toFixed(1)}`
  }).join(' ')
  return (
    <svg className="rate-preview" viewBox="0 0 100 40" preserveAspectRatio="none" role="img" aria-label="Rate curve">
      <line x1="0" y1="20" x2="100" y2="20" className="grid" />
      <polyline points={points} className="trace" />
    </svg>
  )
}

function CurveEditor({ axis, curve, onChange }: { axis: Axis; curve: RateCurve; onChange: (c: RateCurve) => void }) {
  const max = `${Math.round(curveRate(1, curve))}`
  const half = `${Math.round(curveRate(0.5, curve))}`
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
          <NumberField
            label="Center °/s"
            value={curve.centerSensitivity}
            min={10}
            max={1000}
            step={10}
            onChange={(centerSensitivity) => onChange({ ...curve, centerSensitivity, maxRate: Math.max(curve.maxRate, centerSensitivity) })}
          />
          <NumberField label="Max °/s" value={curve.maxRate} min={curve.centerSensitivity} max={1998} step={10} onChange={(maxRate) => onChange({ ...curve, maxRate })} />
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
  const hoverY = 100 - hover * 100
  const reachable = hover <= curve.limit
  const hoverX = reachable ? stickForThrottle(hover, curve) * 100 : null
  return (
    <svg className="curve-preview" viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label="Throttle curve">
      <line x1="0" y1="100" x2="100" y2="0" className="diag" />
      <line x1="0" y1={hoverY} x2="100" y2={hoverY} className="hover" />
      {hoverX !== null && (
        <line x1={hoverX} y1="0" x2={hoverX} y2="100" className="hover" strokeDasharray="3 3" />
      )}
      <polyline points={points} className="trace" />
      {hoverX !== null && <circle cx={hoverX} cy={hoverY} r="2.6" fill="#10b981" stroke="#8b5cf6" strokeWidth="1" />}
    </svg>
  )
}

function Slider(props: {
  label: string
  hint: string
  value: number
  min: number
  max: number
  step: number
  format: (v: number) => string
  onChange: (v: number) => void
}) {
  return (
    <label className="field wide">
      <span>
        {props.label} <b>{props.format(props.value)}</b>
      </span>
      <input
        type="range"
        min={props.min}
        max={props.max}
        step={props.step}
        value={props.value}
        onChange={(e) => props.onChange(e.currentTarget.valueAsNumber)}
      />
      <small className="hint">{props.hint}</small>
    </label>
  )
}

export function SettingsPanel({ session, onCalibrate }: { session?: FlightSession | null; onCalibrate: (view: CalibrationView) => void }) {
  const settings = useFpv()
  const profile = activeProfile(settings)
  const cinematic = profile.category === 'cinematic'
  const rates = activeRates(settings)
  const pads = usePads()
  const pad = pads.find((p) => p.index === settings.padIndex)
  const calibrated = pad ? Boolean(settings.calibrations[pad.id]) : false
  const kind = rates.roll.kind

  const setKind = (next: RateCurve['kind']) => {
    settings.setRates(profile.id, { roll: DEFAULT_CURVES[next], pitch: DEFAULT_CURVES[next], yaw: DEFAULT_CURVES[next] })
  }
  const setAxis = (axis: Axis, curve: RateCurve) => settings.setRates(profile.id, { ...rates, [axis]: curve })
  const throttle = activeThrottle(settings)
  // The controller poll refreshes these settings once a second during flight.
  const soc = session?.sim.profile === profile ? session.sim.battery.soc : 1
  const empty = settings.batterySag && soc <= 0
  const hover = hoverThrottleForBattery(profile, soc, settings.batterySag)
  const matchedMid = Math.round((hover / throttle.limit) * 100) / 100
  const setThrottle = (patch: Partial<ThrottleCurve>) => settings.setThrottle(profile.id, { ...throttle, ...patch })

  const activePresetId =
    RATE_PRESETS.find((p) => JSON.stringify(p.rates) === JSON.stringify(rates))?.id ?? ''

  const cineModeSpec = profile.cinematic?.modes[settings.cinematicMode]

  return (
    <>
      <section className="card">
        <h2>Airframe</h2>
        <label className="field wide">
          <span>Profile</span>
          <select value={profile.id} onChange={(e) => settings.setProfile(e.currentTarget.value)}>
            <optgroup label="Armattan (Liftoff)">
              {FPV_PROFILES.filter((p) => p.style === 'armattan').map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </optgroup>
            <optgroup label="Micro & Freestyle">
              {FPV_PROFILES.filter((p) => p.style !== 'armattan').map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </optgroup>
            <optgroup label="Cinematic Drones">
              {CINEMATIC_PROFILES.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </optgroup>
          </select>
        </label>

        {cinematic && cineModeSpec ? (
          <>
            <div className="seg" role="radiogroup" aria-label="Cinematic flight mode">
              {(['cine', 'normal', 'sport'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  aria-pressed={settings.cinematicMode === m}
                  onClick={() => settings.setCinematicMode(m)}
                >
                  {m === 'cine' ? 'Cine 6 m/s' : m === 'normal' ? 'Normal 12 m/s' : 'Sport 16 m/s'}
                </button>
              ))}
            </div>
            <div className="spec-grid">
              <span>
                Max H-speed <b>{cineModeSpec.maxHorizSpeed} m/s</b>
              </span>
              <span>
                Max V-speed <b>{cineModeSpec.maxAscent} m/s</b>
              </span>
              <span>
                Max Tilt <b>{cineModeSpec.maxTiltDeg}°</b>
              </span>
              <span>
                Max Yaw <b>{cineModeSpec.maxYawDeg} °/s</b>
              </span>
              <span>
                Obstacle Brake{' '}
                <b>{settings.obstacleAvoidance && cineModeSpec.obstacleBrake ? 'On' : 'Off'}</b>
              </span>
            </div>
            <label className="inline">
              <input
                type="checkbox"
                checked={settings.obstacleAvoidance}
                onChange={(e) => settings.setObstacleAvoidance(e.currentTarget.checked)}
              />
              Obstacle Avoidance (Brake)
            </label>
            {settings.cinematicMode === 'sport' && (
              <p className="hint">Sport mode disables obstacle braking, matching the real DJI Mini 4 Pro.</p>
            )}
          </>
        ) : (
          <>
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
          </>
        )}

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
        {cinematic && (
          <label className="inline">
            <input type="checkbox" checked={settings.batterySag} onChange={(e) => settings.setBatterySag(e.currentTarget.checked)} />
            Battery drain & voltage sag (R = fresh pack)
          </label>
        )}
      </section>

      {!cinematic && (
        <>
          <section className="card">
            <header className="card-head">
              <h2>Rates</h2>
              <button type="button" className="link" onClick={() => settings.setRates(profile.id, null)}>
                Reset
              </button>
            </header>
            <label className="field wide">
              <span>Preset</span>
              <select
                value={activePresetId}
                onChange={(e) => {
                  const p = RATE_PRESETS.find((r) => r.id === e.currentTarget.value)
                  if (p) settings.setRates(profile.id, structuredClone(p.rates))
                }}
              >
                <option value="">Custom / Airframe default</option>
                {RATE_PRESETS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
            </label>
            <div className="seg" role="radiogroup" aria-label="Rate type">
              {(['betaflight', 'actual', 'kiss'] as const).map((k) => (
                <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(k)}>
                  {k === 'betaflight' ? 'Betaflight' : k === 'actual' ? 'Actual' : 'KISS'}
                </button>
              ))}
            </div>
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
            {!empty && <ThrottlePreview curve={throttle} hover={hover} />}
            <small className="hint">
              {empty ? 'Battery empty — R reset' : hover <= throttle.limit
                ? `Hover at ${Math.round(stickForThrottle(hover, throttle) * 100)} % stick (${Math.round(hover * 100)} % thr)`
                : `Limit below hover (${Math.round(hover * 100)} % thr needed)`}
            </small>
            <Slider
              label="Mid"
              hint="Stick point the expo centres on. Put it at your hover."
              value={throttle.mid}
              min={0.1}
              max={0.8}
              step={0.01}
              format={(v) => `${Math.round(v * 100)} %`}
              onChange={(mid) => setThrottle({ mid })}
            />
            {!empty && matchedMid >= 0.1 && matchedMid <= 0.8 && (
              <button type="button" onClick={() => setThrottle({ mid: matchedMid })}>
                Match hover ({Math.round(matchedMid * 100)} % stick)
              </button>
            )}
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
        </>
      )}

      <section className="card">
        <h2>{cinematic ? 'Gimbal & Camera' : 'Camera'}</h2>
        <div className="seg" role="radiogroup" aria-label="View">
          <button type="button" aria-pressed={settings.view === 'fpv'} onClick={() => settings.setView('fpv')}>
            {cinematic ? 'Camera' : 'FPV'}
          </button>
          <button type="button" aria-pressed={settings.view === 'chase'} onClick={() => settings.setView('chase')}>
            3rd person (V)
          </button>
        </div>

        {cinematic ? (
          <>
            <div className="seg" role="radiogroup" aria-label="Gimbal mode">
              <button
                type="button"
                aria-pressed={settings.gimbalMode === 'follow'}
                onClick={() => settings.setGimbalMode('follow')}
              >
                Follow (stabilized)
              </button>
              <button
                type="button"
                aria-pressed={settings.gimbalMode === 'fpv'}
                onClick={() => settings.setGimbalMode('fpv')}
              >
                FPV (banked)
              </button>
            </div>
            <div className="seg" role="radiogroup" aria-label="Digital zoom">
              {([1, 2, 3] as const).map((z) => (
                <button key={z} type="button" aria-pressed={settings.cameraZoom === z} onClick={() => settings.setCameraZoom(z)}>
                  {z}×
                </button>
              ))}
            </div>
            <label className="inline">
              <input
                type="checkbox"
                checked={settings.gimbalVertical}
                onChange={(e) => settings.setGimbalVertical(e.currentTarget.checked)}
              />
              True Vertical 9:16 shooting
            </label>
            <label className="inline">
              <input
                type="checkbox"
                checked={settings.compositionGrid}
                onChange={(e) => settings.setCompositionGrid(e.currentTarget.checked)}
              />
              Composition grid (rule of thirds)
            </label>
          </>
        ) : (
          <>
            <label className="field wide">
              <span>Uptilt {Math.round(activeTilt(settings))}°</span>
              <input
                type="range"
                min={0}
                max={50}
                step={1}
                value={activeTilt(settings)}
                onChange={(e) => settings.setCameraTilt(e.currentTarget.valueAsNumber)}
              />
            </label>
            <label className="field wide">
              <span>FOV {settings.fov}° (horizontal)</span>
              <input
                type="range"
                min={80}
                max={150}
                step={1}
                value={settings.fov}
                onChange={(e) => settings.setFov(e.currentTarget.valueAsNumber)}
              />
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
          </>
        )}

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
        <h2>Controller & Touch</h2>
        <label className="field wide">
          <span>Input</span>
          <select
            value={settings.padIndex ?? ''}
            onChange={(e) => settings.setPadIndex(e.currentTarget.value === '' ? null : Number(e.currentTarget.value))}
          >
            <option value="">Keyboard / Touch</option>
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

        <label className="field wide">
          <span>On-screen Joysticks</span>
          <div className="seg" role="radiogroup" aria-label="On-screen joysticks">
            {(
              [
                ['auto', 'Auto'],
                ['on', 'On'],
                ['off', 'Off'],
              ] as const
            ).map(([t, label]) => (
              <button key={t} type="button" aria-pressed={settings.touchControls === t} onClick={() => settings.setTouchControls(t)}>
                {label}
              </button>
            ))}
          </div>
        </label>

        <label className="field wide">
          <span>Mobile Layout</span>
          <div className="seg" role="radiogroup" aria-label="Mobile layout">
            <button type="button" aria-pressed={settings.mobileLayout === 'auto'} onClick={() => settings.setMobileLayout('auto')}>
              Auto (NDS)
            </button>
            <button type="button" aria-pressed={settings.mobileLayout === 'deck'} onClick={() => settings.setMobileLayout('deck')}>
              Deck
            </button>
            <button type="button" aria-pressed={settings.mobileLayout === 'overlay'} onClick={() => settings.setMobileLayout('overlay')}>
              Overlay
            </button>
          </div>
        </label>

        <label className="field wide">
          <span>Stick Grip</span>
          <div className="seg" role="radiogroup" aria-label="Stick grip">
            <button type="button" aria-pressed={settings.touchGrip === 'thumb'} onClick={() => settings.setTouchGrip('thumb')}>
              Thumb
            </button>
            <button type="button" aria-pressed={settings.touchGrip === 'pinch'} onClick={() => settings.setTouchGrip('pinch')}>
              Pinch
            </button>
          </div>
        </label>

        <label className="field wide">
          <span>Stick Layout</span>
          <div className="seg" role="radiogroup" aria-label="Stick layout">
            <button type="button" aria-pressed={settings.stickLayout === 'mode2'} onClick={() => settings.setStickLayout('mode2')}>
              Mode 2
            </button>
            <button type="button" aria-pressed={settings.stickLayout === 'mode1'} onClick={() => settings.setStickLayout('mode1')}>
              Mode 1
            </button>
          </div>
        </label>

        {!cinematic && (
          <label className="field wide">
            <span>Touch Throttle</span>
            <div className="seg" role="radiogroup" aria-label="Touch throttle">
              <button
                type="button"
                aria-pressed={settings.touchThrottleSpring === 'held'}
                onClick={() => settings.setTouchThrottleSpring('held')}
              >
                Held (radio)
              </button>
              <button
                type="button"
                aria-pressed={settings.touchThrottleSpring === 'center'}
                onClick={() => settings.setTouchThrottleSpring('center')}
              >
                Centered
              </button>
            </div>
          </label>
        )}

        {cinematic ? (
          <p className="keys">
            <kbd>Space</kbd> take off / land · <kbd>W</kbd>/<kbd>S</kbd> climb / descend · <kbd>A</kbd>/<kbd>D</kbd> yaw · arrows fly ·{' '}
            <kbd>Q</kbd>/<kbd>Z</kbd> or scroll gimbal · <kbd>C</kbd> 0° / −90° · <kbd>H</kbd> RTH · <kbd>M</kbd> C/N/S ·{' '}
            <kbd>V</kbd> camera / 3rd person · <kbd>R</kbd> reset.
          </p>
        ) : (
          <p className="keys">
            <kbd>R</kbd> reset · <kbd>T</kbd> turtle (flip over) · <kbd>Space</kbd> arm (switch mode) · <kbd>M</kbd> mode · <kbd>V</kbd> FPV /
            3rd person · <kbd>W</kbd>/<kbd>S</kbd> throttle · <kbd>A</kbd>/<kbd>D</kbd> yaw · arrows pitch/roll. Radio, keyboard and touch are all
            live: the last one you touch flies.
          </p>
        )}
      </section>
    </>
  )
}
