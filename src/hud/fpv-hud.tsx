import { type CSSProperties, type RefObject, useEffect, useMemo, useRef, useState } from 'react'
import { distortPoint } from '../camera/lens'
import { hoverThrottleForBattery, stickForThrottle } from '../flight'
import { lapClock } from '../race/race'
import type { FlightSession } from '../runtime/session'
import { activeProfile, activeThrottle, activeTilt, useFpv } from '../store'
import { useFullscreen } from './fullscreen'
import { heading, projectHorizon } from './horizon'
import { useTouchEnabled } from './touch-controls'
import { useAnimationFrame } from './use-animation-frame'

function setText(el: { textContent: string | null } | null, value: string): void {
  if (el && el.textContent !== value) el.textContent = value
}

function setStyle(el: HTMLElement | null, key: 'background' | 'color' | 'width' | 'display', value: string): void {
  if (el && el.style[key] !== value) el.style[key] = value
}

/** Betaflight's default low-battery warning, per cell under load. */
const WARN_CELL = 3.5
const LAND_CELL = 3.3

const INK = '#e4e4e7'
const MUTED = '#9f9faa'
const FAINT = 'rgba(255,255,255,0.22)'
const ACCENT = '#8b5cf6'
const EMERALD = '#34d399'
const AMBER = '#ffc857'
const RED = '#ff5d5d'
const FONT = 'Inter, "SF Pro Display", system-ui, -apple-system, "Segoe UI", sans-serif'

const ROOT: CSSProperties = {
  position: 'absolute',
  inset: 0,
  pointerEvents: 'none',
  userSelect: 'none',
  overflow: 'hidden',
  color: INK,
  fontFamily: FONT,
  fontVariantNumeric: 'tabular-nums',
  textShadow: '0 1px 4px rgba(0,0,0,0.8)',
}

/** Translucent chip with the scene blurred behind it. */
const glass = (u: number): CSSProperties => ({
  position: 'absolute',
  display: 'flex',
  alignItems: 'center',
  gap: 8 * u,
  padding: `${5 * u}px ${12 * u}px`,
  borderRadius: 999,
  background: 'rgba(13,13,15,0.72)',
  border: '1px solid rgba(255,255,255,0.10)',
  backdropFilter: 'blur(12px) saturate(140%)',
  WebkitBackdropFilter: 'blur(12px) saturate(140%)',
  boxShadow: '0 6px 24px rgba(0,0,0,0.32)',
  whiteSpace: 'nowrap',
})

/** A vertical ribbon (speed / altitude): ticks every `minor`, labels every `major`. */
function Tape(props: {
  x: number
  top: number
  height: number
  side: 'left' | 'right'
  min: number
  max: number
  minor: number
  major: number
  pxPerUnit: number
  label: string
  unit: string
  u: number
  groupRef: RefObject<SVGGElement | null>
  valueRef: RefObject<SVGTextElement | null>
  /** Mask fading the graduations out at the ribbon ends. */
  maskId: string
}) {
  const { x, top, height, side, u } = props
  const dir = side === 'left' ? -1 : 1
  const ticks = useMemo(() => {
    const out: { v: number; major: boolean }[] = []
    for (let v = props.min; v <= props.max + 1e-9; v += props.minor) out.push({ v: Math.round(v * 100) / 100, major: Math.abs(v / props.major - Math.round(v / props.major)) < 1e-6 })
    return out
  }, [props.min, props.max, props.minor, props.major])
  const mid = top + height / 2
  const boxW = 58 * u
  const boxH = 26 * u
  const boxX = side === 'left' ? x - boxW - 10 * u : x + 10 * u
  return (
    <g>
      <text x={x} y={top - 12 * u} fontSize={10 * u} fill={MUTED} textAnchor="middle" letterSpacing={1.5 * u} fontWeight={600}>
        {props.label} <tspan fontWeight={400}>{props.unit}</tspan>
      </text>
      <line x1={x} y1={top} x2={x} y2={top + height} stroke={FAINT} strokeWidth={1 * u} />
      <g mask={`url(#${props.maskId})`}>
        <g ref={props.groupRef}>
          {ticks.map((t) => (
            <g key={t.v} transform={`translate(0 ${-t.v * props.pxPerUnit})`}>
              <line x1={x} y1={0} x2={x + dir * (t.major ? 9 : 5) * u} y2={0} stroke={t.major ? INK : MUTED} strokeWidth={1.2 * u} />
              {t.major && (
                <text x={x + dir * 14 * u} y={3.5 * u} fontSize={10 * u} fill={MUTED} textAnchor={side === 'left' ? 'end' : 'start'}>
                  {t.v}
                </text>
              )}
            </g>
          ))}
        </g>
      </g>
      {/* Pointer box with the live value */}
      <g transform={`translate(0 ${mid})`}>
        <rect x={boxX} y={-boxH / 2} width={boxW} height={boxH} rx={7 * u} fill="rgba(13,13,15,0.82)" stroke={ACCENT} strokeWidth={1.2 * u} />
        <path
          d={side === 'left' ? `M${boxX + boxW} ${-5 * u}l${6 * u} ${5 * u}l${-6 * u} ${5 * u}z` : `M${boxX} ${-5 * u}l${-6 * u} ${5 * u}l${6 * u} ${5 * u}z`}
          fill={ACCENT}
        />
        <text ref={props.valueRef} x={boxX + boxW / 2} y={6 * u} fontSize={17 * u} fontWeight={600} fill={INK} textAnchor="middle" />
      </g>
    </g>
  )
}

/**
 * Flight HUD over the camera view. Information follows Liftoff's layout —
 * mode and battery top-left, compass top-centre, speed and altitude, horizon,
 * both gimbals, timer — in a quieter, modern skin: thin type, glass chips, a
 * single accent colour for everything that moves, graduated side ribbons.
 * Moving parts are written straight into the DOM each frame; React only
 * renders on resize.
 */
export function FpvHud({
  session,
  touchActive,
  deckMode = false,
}: {
  session: FlightSession
  touchActive?: boolean
  deckMode?: boolean
}) {
  const autoTouch = useTouchEnabled()
  const showTouch = touchActive ?? autoTouch
  const profile = useFpv((s) => activeProfile(s))
  const throttleCurve = useFpv((s) => activeThrottle(s))
  const batterySag = useFpv((s) => s.batterySag)
  const hoverOutput = hoverThrottleForBattery(profile, session.sim.battery.soc, batterySag)
  const hoverStick =
    profile.category === 'cinematic' || hoverOutput > throttleCurve.limit
      ? null
      : stickForThrottle(hoverOutput, throttleCurve)
  const { isFullscreen, toggleFullscreen } = useFullscreen()
  const root = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ w: 800, h: 600 })
  useEffect(() => {
    const el = root.current
    if (!el) return
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setSize({ w: entry.contentRect.width, h: entry.contentRect.height })
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  const { w, h } = size
  const narrow = w < 520
  const short = h < 450
  const u = Math.max(0.56, Math.min(w, h) / 700)
  const cx = w / 2
  const cy = h / 2

  // Compass: ±55° across the tape (narrower on portrait mobile so top chips clear it).
  const tapeW = Math.min((narrow ? 0.3 : 0.34) * w, 420 * u)
  const ppd = tapeW / 110
  const compass = useMemo(() => {
    const marks: { deg: number; x: number; kind: 'cardinal' | 'major' | 'minor'; label?: string }[] = []
    const cardinals: Record<number, string> = { 0: 'N', 90: 'E', 180: 'S', 270: 'W' }
    for (let d = -360; d <= 720; d += 5) {
      const a = ((d % 360) + 360) % 360
      const kind = cardinals[a] ? 'cardinal' : a % 15 === 0 ? 'major' : 'minor'
      marks.push({ deg: d, x: d * ppd, kind, label: cardinals[a] ?? (a % 45 === 0 ? String(a) : undefined) })
    }
    return marks
  }, [ppd])

  const tapeH = (short ? 0.30 : narrow ? 0.32 : 0.38) * h
  const tapeTop = cy - tapeH / 2
  const boxW = 58 * u
  // Guarantee pointer boxes never clip off-screen on narrow portrait phones.
  const maxTapeGap = Math.max(54 * u, cx - (boxW + 16 * u))
  const tapeGap = Math.min(0.26 * w, 300 * u, maxTapeGap)
  const spdPx = tapeH / 60 // ±30 km/h visible
  const altPx = tapeH / 16 // ±8 m visible

  const refs = {
    dot: useRef<HTMLSpanElement>(null),
    mode: useRef<HTMLSpanElement>(null),
    fuel: useRef<HTMLSpanElement>(null),
    volt: useRef<HTMLSpanElement>(null),
    timer: useRef<HTMLSpanElement>(null),
    used: useRef<HTMLSpanElement>(null),
    status: useRef<HTMLDivElement>(null),
    race: useRef<HTMLDivElement>(null),
    raceLap: useRef<HTMLSpanElement>(null),
    raceTime: useRef<HTMLSpanElement>(null),
    raceBest: useRef<HTMLSpanElement>(null),
    raceGate: useRef<HTMLSpanElement>(null),
    prompt: useRef<HTMLDivElement>(null),
    promptText: useRef<HTMLSpanElement>(null),
    compass: useRef<SVGGElement>(null),
    headingText: useRef<SVGTextElement>(null),
    horizon: useRef<SVGPathElement>(null),
    symbol: useRef<SVGGElement>(null),
    spdTape: useRef<SVGGElement>(null),
    spd: useRef<SVGTextElement>(null),
    altTape: useRef<SVGGElement>(null),
    alt: useRef<SVGTextElement>(null),
    left: useRef<SVGCircleElement>(null),
    right: useRef<SVGCircleElement>(null),
    hoverLine: useRef<SVGLineElement>(null),
  }
  const points = useRef<number[]>([])
  const armedTime = useRef(0)
  const clock = useRef(0)
  const box = 62 * u

  useAnimationFrame((dt) => {
    const sim = session.sim
    const s = sim.state
    const settings = useFpv.getState()
    clock.current += dt
    if (sim.armed && !sim.turtle) armedTime.current += dt

    // Mode chip with a status dot: mint armed, grey idle, amber turtle, red crash.
    const chaseView = settings.view === 'chase'
    const flightMode = sim.turtle ? 'TURTLE' : sim.mode === 'angle' ? 'LEVEL' : 'ACRO'
    setText(refs.mode.current, chaseView ? `${flightMode} · CHASE` : flightMode)
    setStyle(refs.dot.current, 'background', sim.crash ? RED : sim.turtle ? AMBER : sim.armed ? EMERALD : 'rgba(255,255,255,0.35)')

    // Battery chip.
    const battery = sim.battery
    const cell = battery.cellVoltage
    const tone = sim.batterySag && cell < LAND_CELL ? RED : sim.batterySag && cell < WARN_CELL ? AMBER : INK
    setText(refs.volt.current, `${battery.voltage.toFixed(battery.spec.cells > 1 ? 1 : 2)} V`)
    setStyle(refs.volt.current, 'color', tone)
    setStyle(refs.fuel.current, 'width', `${Math.max(0, Math.min(1, battery.soc)) * 100}%`)
    setStyle(refs.fuel.current, 'background', tone === INK ? EMERALD : tone)

    const t = armedTime.current
    setText(refs.timer.current, `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(Math.floor(t % 60)).padStart(2, '0')}`)
    setText(refs.used.current, `${Math.round(battery.used)} mAh`)

    // Compass.
    const hdg = heading(s.attitude)
    refs.compass.current?.setAttribute('transform', `translate(${cx - hdg * ppd} 0)`)
    setText(refs.headingText.current, `${String(Math.round(hdg) % 360).padStart(3, '0')}°`)

    // Ribbons.
    const speed = Math.hypot(s.velocity.x, s.velocity.y, s.velocity.z) * 3.6
    const alt = s.position.y
    refs.spdTape.current?.setAttribute('transform', `translate(0 ${cy + speed * spdPx})`)
    refs.altTape.current?.setAttribute('transform', `translate(0 ${cy + alt * altPx})`)
    setText(refs.spd.current, String(Math.round(speed)))
    setText(refs.alt.current, alt.toFixed(1))

    // Horizon: small dots on the lens-bent projected horizon, centre left clear.
    // It is the FPV camera's horizon: meaningless from the chase camera.
    refs.symbol.current?.setAttribute('visibility', chaseView ? 'hidden' : 'visible')
    const n = chaseView ? 0 : projectHorizon(s.attitude, activeTilt(settings), settings.fov, w, h, points.current, 80, 1.6)
    const p = points.current
    const lens = { x: 0, y: 0 }
    const r = 1.5 * u
    let d = ''
    for (let i = 0; i < n; i++) {
      lens.x = (p[2 * i]! - cx) / (w / 2)
      lens.y = (p[2 * i + 1]! - cy) / (w / 2)
      if (!distortPoint(lens, session.lensK)) continue
      const x = cx + lens.x * (w / 2)
      const y = cy + lens.y * (w / 2)
      if (Math.abs(x - cx) < 0.08 * w || x < 0 || x > w || y < 0 || y > h) continue
      d += `M${(x - r).toFixed(1)} ${y.toFixed(1)}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`
    }
    refs.horizon.current?.setAttribute('d', d)

    // Status chip.
    const status = sim.crash
      ? `Crash · ${sim.crash.speed.toFixed(1)} m/s — R reset · T flip`
      : sim.turtle
        ? 'Turtle — flipping over'
        : !sim.armed
          ? session.armMode === 'auto'
            ? 'Throttle down to arm'
            : 'Disarmed — throttle down, arm switch, or Space'
          : sim.batterySag && cell < LAND_CELL
            ? 'Battery low — land now'
            : ''
    setText(refs.status.current, status)
    setStyle(refs.status.current, 'display', status ? 'flex' : 'none')
    setStyle(refs.status.current, 'color', sim.crash || status.startsWith('Battery') ? RED : INK)

    // Race chip.
    const race = session.race
    setStyle(refs.race.current, 'display', race ? 'flex' : 'none')
    if (race) {
      setText(refs.raceLap.current, race.lapStart === null ? 'START GATE' : `LAP ${race.lap + 1}`)
      setText(refs.raceTime.current, lapClock(race.current(sim.time)))
      setText(refs.raceBest.current, race.best === null ? 'BEST —' : `BEST ${lapClock(race.best)}`)
      setText(refs.raceGate.current, `GATE ${race.next === 0 ? race.gates.length : race.next}/${race.gates.length}`)
    }

    // What E would do: "open Door 4".
    const target = session.interactable
    setStyle(refs.prompt.current, 'display', target ? 'flex' : 'none')
    if (target) setText(refs.promptText.current, `${target.verb} ${target.label}`)

    const st = session.sticks
    const reach = box / 2 - 8 * u
    refs.left.current?.setAttribute('transform', `translate(${st.yaw * reach} ${-(st.throttle * 2 - 1) * reach})`)
    refs.right.current?.setAttribute('transform', `translate(${st.roll * reach} ${-st.pitch * reach})`)
    if (refs.hoverLine.current) {
      const curve = activeThrottle(settings)
      const hoverOut = hoverThrottleForBattery(sim.profile, sim.battery.soc, settings.batterySag)
      if (sim.profile.category !== 'cinematic' && hoverOut <= curve.limit) {
        const y = box / 2 - (stickForThrottle(hoverOut, curve) * 2 - 1) * reach
        refs.hoverLine.current.setAttribute('y1', y.toFixed(1))
        refs.hoverLine.current.setAttribute('y2', y.toFixed(1))
        refs.hoverLine.current.style.display = ''
      } else {
        refs.hoverLine.current.style.display = 'none'
      }
    }
  })

  const shadow = 'drop-shadow(0 1px 2px rgba(0,0,0,0.55))'
  const compassY = deckMode ? 20 : Math.max(22, 0.055 * h)

  return (
    <div ref={root} style={ROOT}>
      <svg aria-hidden width="100%" height="100%" viewBox={`0 0 ${w} ${h}`} style={{ position: 'absolute', inset: 0, filter: shadow, fontFamily: FONT }}>
        <defs>
          <linearGradient id="fpv-fade-x" x1="0" x2="1" y1="0" y2="0">
            <stop offset="0" stopColor="#fff" stopOpacity="0" />
            <stop offset="0.2" stopColor="#fff" stopOpacity="1" />
            <stop offset="0.8" stopColor="#fff" stopOpacity="1" />
            <stop offset="1" stopColor="#fff" stopOpacity="0" />
          </linearGradient>
          <linearGradient id="fpv-fade-y" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor="#fff" stopOpacity="0" />
            <stop offset="0.18" stopColor="#fff" stopOpacity="1" />
            <stop offset="0.82" stopColor="#fff" stopOpacity="1" />
            <stop offset="1" stopColor="#fff" stopOpacity="0" />
          </linearGradient>
          <mask id="fpv-compass-mask">
            <rect x={cx - tapeW / 2} y={0} width={tapeW} height={compassY + 52 * u} fill="url(#fpv-fade-x)" />
          </mask>
          <mask id="fpv-spd-mask">
            <rect x={0} y={tapeTop} width={cx} height={tapeH} fill="url(#fpv-fade-y)" />
          </mask>
          <mask id="fpv-alt-mask">
            <rect x={cx} y={tapeTop} width={cx} height={tapeH} fill="url(#fpv-fade-y)" />
          </mask>
        </defs>

        {/* Compass */}
        <g mask="url(#fpv-compass-mask)">
          <g ref={refs.compass}>
            {compass.map((m) => (
              <g key={m.deg} transform={`translate(${m.x} ${compassY})`}>
                <line
                  x1={0}
                  y1={0}
                  x2={0}
                  y2={(m.kind === 'minor' ? 5 : 9) * u}
                  stroke={m.kind === 'minor' ? MUTED : INK}
                  strokeWidth={1.2 * u}
                />
                {m.label && (
                  <text
                    y={24 * u}
                    fontSize={(m.kind === 'cardinal' ? 14 : 10) * u}
                    fontWeight={m.kind === 'cardinal' ? 600 : 400}
                    fill={m.kind === 'cardinal' ? INK : MUTED}
                    textAnchor="middle"
                  >
                    {m.label}
                  </text>
                )}
              </g>
            ))}
          </g>
        </g>
        <path d={`M${cx - 5 * u} ${compassY - 8 * u}l${5 * u} ${6 * u}l${5 * u} ${-6 * u}z`} fill={ACCENT} />
        <text ref={refs.headingText} x={cx} y={compassY + 44 * u} fontSize={11 * u} fontWeight={500} fill={MUTED} textAnchor="middle" letterSpacing={1 * u} />

        {/* Horizon */}
        <path ref={refs.horizon} fill={ACCENT} fillOpacity={0.9} />

        {/* Aircraft symbol */}
        <g ref={refs.symbol} stroke={INK} strokeWidth={1.8 * u} fill="none" strokeLinecap="round">
          <circle cx={cx} cy={cy} r={6 * u} />
          <line x1={cx - 20 * u} y1={cy} x2={cx - 6 * u} y2={cy} />
          <line x1={cx + 6 * u} y1={cy} x2={cx + 20 * u} y2={cy} />
          <line x1={cx} y1={cy - 6 * u} x2={cx} y2={cy - 12 * u} />
        </g>

        {/* Ribbons */}
        <Tape
          x={cx - tapeGap}
          top={tapeTop}
          height={tapeH}
          side="left"
          min={0}
          max={400}
          minor={5}
          major={10}
          pxPerUnit={spdPx}
          label="SPD"
          unit="km/h"
          u={u}
          groupRef={refs.spdTape}
          valueRef={refs.spd}
          maskId="fpv-spd-mask"
        />
        <Tape
          x={cx + tapeGap}
          top={tapeTop}
          height={tapeH}
          side="right"
          min={-20}
          max={400}
          minor={0.5}
          major={2}
          pxPerUnit={altPx}
          label="ALT"
          unit="m"
          u={u}
          groupRef={refs.altTape}
          valueRef={refs.alt}
          maskId="fpv-alt-mask"
        />

        {/* Gimbals (hidden when interactive touch sticks or portrait deck are active) */}
        {!showTouch &&
          !deckMode &&
          [cx - box - 8 * u, cx + 8 * u].map((x, i) => (
            <g key={i === 0 ? 'left' : 'right'} transform={`translate(${x} ${h - box - 20 * u})`}>
              <rect width={box} height={box} rx={12 * u} fill="rgba(13,13,15,0.72)" stroke="rgba(255,255,255,0.12)" />
              <line x1={box / 2} y1={8 * u} x2={box / 2} y2={box - 8 * u} stroke={FAINT} strokeWidth={1 * u} />
              <line x1={8 * u} y1={box / 2} x2={box - 8 * u} y2={box / 2} stroke={FAINT} strokeWidth={1 * u} />
              {i === 0 && profile.category !== 'cinematic' && (
                <line
                  ref={refs.hoverLine}
                  x1={10 * u}
                  y1={hoverStick !== null ? box / 2 - (hoverStick * 2 - 1) * (box / 2 - 8 * u) : box / 2}
                  x2={box - 10 * u}
                  y2={hoverStick !== null ? box / 2 - (hoverStick * 2 - 1) * (box / 2 - 8 * u) : box / 2}
                  stroke={ACCENT}
                  strokeOpacity={0.72}
                  strokeWidth={2 * u}
                  strokeLinecap="round"
                  style={{ display: hoverStick !== null ? undefined : 'none' }}
                />
              )}
              <circle ref={i === 0 ? refs.left : refs.right} cx={box / 2} cy={box / 2} r={5 * u} fill={ACCENT} />
            </g>
          ))}
      </svg>

      {/* Top-left: mode + battery, anchored cleanly at safe-area top */}
      <div
        style={{
          position: 'absolute',
          left: 'max(12px, calc(env(safe-area-inset-left) + 4px))',
          top: 'max(10px, env(safe-area-inset-top))',
          display: 'flex',
          gap: 6 * u,
        }}
      >
        <div style={{ ...glass(u), position: 'relative', fontSize: 12 * u, fontWeight: 600, letterSpacing: '0.14em' }}>
          <span ref={refs.dot} style={{ width: 7 * u, height: 7 * u, borderRadius: 999 }} />
          <span ref={refs.mode} />
        </div>
        <div style={{ ...glass(u), position: 'relative', fontSize: 13 * u, fontWeight: 500 }}>
          {!narrow && (
            <span style={{ position: 'relative', width: 30 * u, height: 7 * u, borderRadius: 999, background: 'rgba(255,255,255,0.18)', overflow: 'hidden' }}>
              <span ref={refs.fuel} style={{ position: 'absolute', inset: 0, right: 'auto', borderRadius: 999 }} />
            </span>
          )}
          <span ref={refs.volt} />
        </div>
      </div>

      {/* Top-right: flight time + pack usage + subtle fullscreen button (clear of .panel-toggle below) */}
      <div
        style={{
          position: 'absolute',
          right: 'max(12px, calc(env(safe-area-inset-right) + 4px))',
          top: 'max(10px, env(safe-area-inset-top))',
          display: 'flex',
          alignItems: 'center',
          gap: 6,
        }}
      >
        <div style={{ ...glass(u), position: 'relative', fontSize: 13 * u, fontWeight: 500 }}>
          <span ref={refs.timer} />
          {!narrow && <span style={{ width: 1, height: 12 * u, background: FAINT }} />}
          {!narrow && <span ref={refs.used} style={{ color: MUTED }} />}
        </div>
        {!deckMode && (
          <button
            type="button"
            data-fpv-ui=""
            aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
            aria-pressed={isFullscreen}
            title={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
            onClick={toggleFullscreen}
            style={{
              ...glass(u),
              position: 'relative',
              pointerEvents: 'auto',
              touchAction: 'none',
              display: 'inline-grid',
              placeItems: 'center',
              width: 28,
              height: 28,
              padding: 0,
              color: isFullscreen ? ACCENT : INK,
              borderColor: isFullscreen ? 'rgba(139,92,246,0.58)' : 'rgba(255,255,255,0.12)',
              fontFamily: FONT,
              fontSize: 13,
              lineHeight: 1,
              cursor: 'pointer',
            }}
          >
            ⛶
          </button>
        )}
      </div>

      {/* Race: lap, lap time, best, next gate */}
      <div
        ref={refs.race}
        style={{ ...glass(u), left: '50%', top: compassY + 58 * u, transform: 'translateX(-50%)', fontSize: 13 * u, fontWeight: 500, display: 'none' }}
      >
        <span ref={refs.raceLap} style={{ letterSpacing: '0.12em', fontSize: 11 * u, color: ACCENT }} />
        <span ref={refs.raceTime} style={{ fontSize: 16 * u, fontWeight: 600 }} />
        <span style={{ width: 1, height: 12 * u, background: FAINT }} />
        <span ref={refs.raceBest} style={{ color: MUTED }} />
        <span style={{ width: 1, height: 12 * u, background: FAINT }} />
        <span ref={refs.raceGate} style={{ color: MUTED }} />
      </div>

      {/* E prompt, tappable, above the gimbals / touch controls */}
      <div
        ref={refs.prompt}
        data-fpv-ui=""
        role="button"
        tabIndex={0}
        onClick={() => session.interact()}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') session.interact()
        }}
        style={{
          ...glass(u),
          left: '50%',
          bottom: deckMode ? 14 : showTouch ? (narrow ? 210 : 72) : box + 36 * u,
          transform: 'translateX(-50%)',
          fontSize: 13 * u,
          fontWeight: 500,
          display: 'none',
          pointerEvents: 'auto',
          cursor: 'pointer',
        }}
      >
        <span
          style={{
            display: 'grid',
            placeItems: 'center',
            width: 20 * u,
            height: 20 * u,
            borderRadius: 6 * u,
            border: `1px solid ${FAINT}`,
            color: ACCENT,
            fontSize: 11 * u,
            fontWeight: 700,
          }}
        >
          E
        </span>
        <span ref={refs.promptText} style={{ textTransform: 'capitalize' }} />
      </div>

      {/* Status */}
      <div
        ref={refs.status}
        style={{ ...glass(u), left: '50%', top: 0.27 * h, transform: 'translateX(-50%)', fontSize: 14 * u, fontWeight: 500, padding: `${7 * u}px ${16 * u}px` }}
      />
    </div>
  )
}
