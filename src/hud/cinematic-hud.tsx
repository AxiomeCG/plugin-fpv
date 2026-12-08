import { type CSSProperties, type PointerEvent as ReactPointerEvent, useEffect, useRef, useState } from 'react'
import { type CinematicMode, clamp } from '../flight'
import type { FlightSession } from '../runtime/session'
import { useFpv } from '../store'
import { useFullscreen } from './fullscreen'
import { heading } from './horizon'
import { useAnimationFrame } from './use-animation-frame'

const recListeners = new Set<() => void>()
let sharedRecording = false

export function toggleCinematicRecording(): void {
  sharedRecording = !sharedRecording
  for (const listener of recListeners) listener()
}

export function useCinematicRecording(): [boolean, () => void] {
  const [recording, setRecording] = useState(sharedRecording)
  useEffect(() => {
    const sync = () => setRecording(sharedRecording)
    recListeners.add(sync)
    sync()
    return () => {
      recListeners.delete(sync)
    }
  }, [])
  return [recording, toggleCinematicRecording]
}

function setText(el: { textContent: string | null } | null, val: string): void {
  if (el && el.textContent !== val) el.textContent = val
}

const FONT = 'Inter, "SF Pro Display", system-ui, -apple-system, "Segoe UI", sans-serif'
const INK = '#e4e4e7'
const MUTED = '#9f9faa'
const FAINT = 'rgba(255,255,255,0.18)'
const MINT = '#8b5cf6'
const EMERALD = '#34d399'
const SKY = '#67d5ff'
const AMBER = '#ffc857'
const ORANGE = '#ff8a3d'
const RED = '#ff5d5d'

const MODE_COLORS: Record<CinematicMode, string> = {
  cine: MINT,
  normal: SKY,
  sport: ORANGE,
}

const glass: CSSProperties = {
  background: 'rgba(13,13,15,0.74)',
  border: '1px solid rgba(255,255,255,0.10)',
  backdropFilter: 'blur(14px) saturate(145%)',
  WebkitBackdropFilter: 'blur(14px) saturate(145%)',
  boxShadow: '0 6px 22px rgba(0,0,0,0.36)',
}

const railBtn = (compact: boolean): CSSProperties => ({
  ...glass,
  pointerEvents: 'auto',
  touchAction: 'none',
  userSelect: 'none',
  WebkitUserSelect: 'none',
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  gap: 5,
  minWidth: compact ? 52 : 68,
  height: compact ? 30 : 34,
  padding: compact ? '0 8px' : '0 11px',
  borderRadius: 10,
  color: INK,
  fontFamily: FONT,
  fontSize: compact ? 10 : 11,
  fontWeight: 600,
  letterSpacing: '0.06em',
  cursor: 'pointer',
  whiteSpace: 'nowrap',
})

function formatClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec))
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
}

/** SVG arc path centered at (cx, cy) with radius r from angle a0 to a1 (degrees, 0 = right, 90 = down). */
function arcPath(cx: number, cy: number, r: number, a0Deg: number, a1Deg: number): string {
  const a0 = (a0Deg * Math.PI) / 180
  const a1 = (a1Deg * Math.PI) / 180
  const x0 = cx + Math.cos(a0) * r
  const y0 = cy + Math.sin(a0) * r
  const x1 = cx + Math.cos(a1) * r
  const y1 = cy + Math.sin(a1) * r
  return `M ${x0.toFixed(1)} ${y0.toFixed(1)} A ${r.toFixed(1)} ${r.toFixed(1)} 0 0 1 ${x1.toFixed(1)} ${y1.toFixed(1)}`
}

/**
 * Dedicated DJI Fly-inspired HUD for cinematic drones (DJI Mini 4 Pro).
 * Interactive controls are tagged with `data-fpv-ui=""`; live telemetry,
 * obstacle proximity arcs, radar, and gimbal readout update directly via DOM
 * refs in `useAnimationFrame` with zero per-frame React re-renders.
 */
export function CinematicHud({
  session,
  touchActive = false,
  deckMode = false,
}: {
  session: FlightSession
  touchActive?: boolean
  deckMode?: boolean
}) {
  const rootRef = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ w: 1280, h: 800 })
  const [recording, toggleRecording] = useCinematicRecording()
  const { isFullscreen, toggleFullscreen } = useFullscreen()
  const recTimeRef = useRef(0)

  const cinematicMode = useFpv((s) => s.cinematicMode)
  const setCinematicMode = useFpv((s) => s.setCinematicMode)
  const gimbalVertical = useFpv((s) => s.gimbalVertical)
  const setGimbalVertical = useFpv((s) => s.setGimbalVertical)
  const cameraZoom = useFpv((s) => s.cameraZoom)
  const setCameraZoom = useFpv((s) => s.setCameraZoom)
  const compositionGrid = useFpv((s) => s.compositionGrid)
  const setCompositionGrid = useFpv((s) => s.setCompositionGrid)
  const view = useFpv((s) => s.view)
  const setView = useFpv((s) => s.setView)

  useEffect(() => {
    const el = rootRef.current
    if (!el) return
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setSize({ w: entry.contentRect.width, h: entry.contentRect.height })
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    if (!recording) recTimeRef.current = 0
  }, [recording])

  const { w, h } = size
  const narrow = w < 640
  const short = h < 480
  const compact = narrow || short
  const cx = w / 2
  const cy = h / 2

  // Gimbal slider pointer capture state.
  const sliderTrackRef = useRef<HTMLDivElement>(null)
  const sliderPointerRef = useRef<number | null>(null)
  const sliderHeight = touchActive && short ? 86 : compact ? 108 : 136

  const updateGimbalFromPointer = (clientY: number) => {
    const track = sliderTrackRef.current
    if (!track) return
    const rect = track.getBoundingClientRect()
    const t = clamp((clientY - rect.top) / Math.max(1, rect.height), 0, 1)
    // Top = +60°, Bottom = -90°.
    session.sim.setGimbalPitch(60 - t * 150)
  }

  const onSliderDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.preventDefault()
    e.stopPropagation()
    sliderPointerRef.current = e.pointerId
    try {
      e.currentTarget.setPointerCapture(e.pointerId)
    } catch {
      // Ignore synthetic events without pointer capture.
    }
    updateGimbalFromPointer(e.clientY)
  }

  const onSliderMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerId !== sliderPointerRef.current) return
    e.preventDefault()
    updateGimbalFromPointer(e.clientY)
  }

  const onSliderUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerId !== sliderPointerRef.current) return
    sliderPointerRef.current = null
  }

  // Live DOM refs updated every frame.
  const refs = {
    statusDot: useRef<HTMLSpanElement>(null),
    statusText: useRef<HTMLSpanElement>(null),
    recTime: useRef<HTMLSpanElement>(null),
    oasBadge: useRef<HTMLDivElement>(null),
    oasText: useRef<HTMLSpanElement>(null),
    battFill: useRef<HTMLSpanElement>(null),
    battText: useRef<HTMLSpanElement>(null),
    takeoffBtn: useRef<HTMLButtonElement>(null),
    rthBtn: useRef<HTMLButtonElement>(null),
    gimbalThumb: useRef<HTMLDivElement>(null),
    gimbalDeg: useRef<HTMLSpanElement>(null),
    // Telemetry (desktop 2x2 + mobile compact)
    telH: useRef<HTMLSpanElement>(null),
    telD: useRef<HTMLSpanElement>(null),
    telHS: useRef<HTMLSpanElement>(null),
    telVS: useRef<HTMLSpanElement>(null),
    telMobile: useRef<HTMLSpanElement>(null),
    // Radar
    radarCraft: useRef<SVGGElement>(null),
    radarHome: useRef<SVGGElement>(null),
    // Obstacle proximity arcs (top, bottom, left, right)
    arcTop: useRef<SVGPathElement>(null),
    arcBottom: useRef<SVGPathElement>(null),
    arcLeft: useRef<SVGPathElement>(null),
    arcRight: useRef<SVGPathElement>(null),
    distTop: useRef<SVGTextElement>(null),
    distBottom: useRef<SVGTextElement>(null),
    distLeft: useRef<SVGTextElement>(null),
    distRight: useRef<SVGTextElement>(null),
    // Interactable door prompt
    prompt: useRef<HTMLButtonElement>(null),
    promptText: useRef<HTMLSpanElement>(null),
  }

  const recordingRef = useRef(recording)
  recordingRef.current = recording

  useAnimationFrame((dt) => {
    const sim = session.sim
    const s = sim.state
    const settings = useFpv.getState()
    const spec = sim.profile.cinematic
    const modeSpec = spec?.modes[sim.cinematicMode]
    const warnDist = spec?.obstacleWarnDist ?? 5
    const stopDist = spec?.obstacleStopDist ?? 1.2

    // Obstacle distances (exclude downward ground sensor from horizontal/overhead APAS warning).
    const obs = sim.obstacles
    const minWarnObs = Math.min(obs.front, obs.back, obs.left, obs.right, obs.up)
    const oasOn = Boolean(sim.obstacleAvoidance && modeSpec?.obstacleBrake)
    const braking = sim.obstacleBraking

    // Status pill.
    const statusLabel = sim.crash
      ? 'CRASH'
      : sim.rthActive
        ? 'RTH'
        : sim.autoLanding
          ? 'LANDING'
          : sim.autoTakeoffTarget !== null
            ? 'TAKEOFF'
            : braking && sim.armed
              ? 'BRAKING'
              : sim.armed
                ? 'IN FLIGHT'
                : 'READY'
    const statusColor = sim.crash
      ? RED
      : sim.rthActive || braking
        ? AMBER
        : sim.armed
          ? EMERALD
          : 'rgba(255,255,255,0.55)'
    setText(refs.statusText.current, settings.view === 'chase' ? `${statusLabel} · 3RD` : statusLabel)
    if (refs.statusDot.current && refs.statusDot.current.style.background !== statusColor) {
      refs.statusDot.current.style.background = statusColor
    }

    // Recording clock.
    if (recordingRef.current) {
      recTimeRef.current += dt
      setText(refs.recTime.current, `REC ${formatClock(recTimeRef.current)}`)
    }

    // Obstacle sensing badge.
    const oasTone = !oasOn ? MUTED : minWarnObs < stopDist * 1.4 ? RED : minWarnObs < warnDist ? AMBER : EMERALD
    if (refs.oasBadge.current) {
      refs.oasBadge.current.style.color = oasTone
      refs.oasBadge.current.style.borderColor = oasOn && minWarnObs < warnDist ? oasTone : 'rgba(255,255,255,0.15)'
    }
    setText(refs.oasText.current, oasOn ? (minWarnObs < warnDist ? `${minWarnObs.toFixed(1)}m` : 'APAS') : 'OAS OFF')

    // Battery % + estimated minutes remaining (only when batterySag is enabled).
    const soc = clamp(sim.battery.soc, 0, 1)
    const pct = Math.round(soc * 100)
    const mins = Math.max(0, Math.round(soc * 34))
    const battColor = soc < 0.15 ? RED : soc < 0.3 ? AMBER : EMERALD
    setText(refs.battText.current, !sim.batterySag || narrow || deckMode ? `${pct}%` : `${pct}% · ${mins}m`)
    if (refs.battFill.current) {
      refs.battFill.current.style.width = `${pct}%`
      refs.battFill.current.style.background = battColor
    }

    // Left rail live states (Take Off / Land, RTH).
    if (refs.takeoffBtn.current) {
      const label = sim.autoLanding ? 'Landing…' : sim.armed ? 'Land' : 'Take Off'
      setText(refs.takeoffBtn.current, label)
      refs.takeoffBtn.current.style.borderColor = sim.autoLanding
        ? AMBER
        : sim.armed
          ? 'rgba(255,255,255,0.22)'
          : 'rgba(139,92,246,0.60)'
      refs.takeoffBtn.current.style.color = sim.autoLanding ? AMBER : sim.armed ? INK : MINT
    }
    if (refs.rthBtn.current) {
      setText(refs.rthBtn.current, sim.rthActive ? 'Stop RTH' : 'RTH')
      refs.rthBtn.current.style.borderColor = sim.rthActive ? AMBER : 'rgba(255,255,255,0.15)'
      refs.rthBtn.current.style.color = sim.rthActive ? AMBER : INK
    }

    // Gimbal pitch slider thumb & degree badge (+60° top .. -90° bottom).
    const pitch = sim.gimbalPitch
    const norm = clamp((60 - pitch) / 150, 0, 1)
    if (refs.gimbalThumb.current) {
      refs.gimbalThumb.current.style.top = `${(norm * 100).toFixed(1)}%`
    }
    setText(refs.gimbalDeg.current, `${pitch > 0.5 ? '+' : ''}${Math.round(pitch)}°`)

    // Telemetry: height above home, horizontal distance from home, H.S, V.S.
    const hRel = s.position.y - sim.homePosition.y
    const dx = s.position.x - sim.homePosition.x
    const dz = s.position.z - sim.homePosition.z
    const dist = Math.hypot(dx, dz)
    const hs = Math.hypot(s.velocity.x, s.velocity.z)
    const vs = s.velocity.y
    setText(refs.telH.current, `${hRel.toFixed(1)} m`)
    setText(refs.telD.current, `${dist.toFixed(1)} m`)
    setText(refs.telHS.current, `${hs.toFixed(1)} m/s`)
    setText(refs.telVS.current, `${vs >= 0 ? '+' : ''}${vs.toFixed(1)} m/s`)
    setText(
      refs.telMobile.current,
      `H ${hRel.toFixed(1)}m · D ${dist.toFixed(0)}m · ${hs.toFixed(1)}m/s · ${vs >= 0 ? '+' : ''}${vs.toFixed(1)}v`,
    )

    // Attitude / Home radar (north-up dial).
    if (refs.radarCraft.current) {
      const hdg = heading(s.attitude)
      refs.radarCraft.current.setAttribute('transform', `translate(38 38) rotate(${hdg.toFixed(1)})`)
    }
    if (refs.radarHome.current) {
      // Position of home relative to aircraft in world XZ (+x = east/right, -z = north/up).
      const hdx = sim.homePosition.x - s.position.x
      const hdz = sim.homePosition.z - s.position.z
      const hDist = Math.hypot(hdx, hdz)
      const radarR = Math.min(28, (hDist / 60) * 28)
      const rx = hDist > 0.05 ? (hdx / hDist) * radarR : 0
      const ry = hDist > 0.05 ? (hdz / hDist) * radarR : 0
      refs.radarHome.current.setAttribute('transform', `translate(${(38 + rx).toFixed(1)} ${(38 + ry).toFixed(1)})`)
    }

    // Omnidirectional obstacle proximity arcs.
    const updateArc = (
      pathEl: SVGPathElement | null,
      textEl: SVGTextElement | null,
      d: number,
    ) => {
      const show = Number.isFinite(d) && d < warnDist
      if (pathEl) {
        if (!show) {
          pathEl.style.opacity = '0'
        } else {
          const proximity = clamp(1 - (d - stopDist) / Math.max(0.1, warnDist - stopDist), 0, 1)
          const color = d <= stopDist * 1.35 ? RED : d <= warnDist * 0.55 ? AMBER : MINT
          pathEl.style.opacity = (0.35 + proximity * 0.65).toFixed(2)
          pathEl.style.stroke = color
        }
      }
      if (textEl) {
        textEl.style.opacity = show ? '0.95' : '0'
        if (show) {
          textEl.style.fill = d <= stopDist * 1.35 ? RED : d <= warnDist * 0.55 ? AMBER : INK
          setText(textEl, `${d.toFixed(1)} m`)
        }
      }
    }
    updateArc(refs.arcTop.current, refs.distTop.current, Math.min(obs.front, obs.up))
    updateArc(
      refs.arcBottom.current,
      refs.distBottom.current,
      Math.min(obs.back, !sim.inContact && s.velocity.y < -0.2 ? obs.down : Infinity),
    )
    updateArc(refs.arcLeft.current, refs.distLeft.current, obs.left)
    updateArc(refs.arcRight.current, refs.distRight.current, obs.right)

    // Door interaction prompt.
    const target = session.interactable
    if (refs.prompt.current) {
      refs.prompt.current.style.display = target ? 'inline-flex' : 'none'
    }
    if (target) setText(refs.promptText.current, `${target.verb} ${target.label}`)
  })

  // Viewfinder geometry (9:16 frame when gimbalVertical is active).
  const inCameraView = view === 'fpv'
  const verticalW = Math.min(w, h * (9 / 16))
  const curtainW = gimbalVertical && inCameraView ? Math.max(0, (w - verticalW) / 2) : 0
  const frameLeft = curtainW
  const frameWidth = w - curtainW * 2

  // Obstacle arc radius.
  const arcR = Math.min(w, h) * (compact ? 0.27 : 0.23)

  // Responsive rail vertical positioning: anchor under top bar on short landscape mobile screens so rails stay above touch sticks.
  const railPosStyle: CSSProperties =
    touchActive && short
      ? { top: 'calc(max(10px, env(safe-area-inset-top)) + 44px)' }
      : { top: '50%', transform: 'translateY(-50%)' }

  // Mobile telemetry placement: bottom-center between sticks on landscape, or top-center under top bar on narrow portrait.
  const padSize = Math.round(clamp(Math.min(w, h) * 0.3, 112, 152))
  const fitsBetweenSticks = w - 2 * padSize - 36 >= 220

  const cycleZoom = () => setCameraZoom(cameraZoom === 1 ? 2 : cameraZoom === 2 ? 3 : 1)
  const toggleGimbalDown = () => {
    session.sim.setGimbalPitch(Math.abs(session.sim.gimbalTargetPitch) < 5 ? -90 : 0)
  }

  return (
    <div
      ref={rootRef}
      style={{
        position: 'absolute',
        inset: 0,
        pointerEvents: 'none',
        userSelect: 'none',
        WebkitUserSelect: 'none',
        overflow: 'hidden',
        color: INK,
        fontFamily: FONT,
        fontVariantNumeric: 'tabular-nums',
      }}
    >
      {/* 9:16 Vertical Shooting Side Curtains */}
      {gimbalVertical && inCameraView && curtainW > 1 && (
        <>
          <div
            style={{
              position: 'absolute',
              left: 0,
              top: 0,
              bottom: 0,
              width: curtainW,
              background: 'rgba(6,8,12,0.58)',
              borderRight: '1px solid rgba(255,255,255,0.34)',
            }}
          />
          <div
            style={{
              position: 'absolute',
              right: 0,
              top: 0,
              bottom: 0,
              width: curtainW,
              background: 'rgba(6,8,12,0.58)',
              borderLeft: '1px solid rgba(255,255,255,0.34)',
            }}
          />
        </>
      )}

      {/* Viewfinder SVG: rule-of-thirds grid, center reticle, 9:16 corner ticks, obstacle arcs */}
      <svg
        width="100%"
        height="100%"
        viewBox={`0 0 ${w} ${h}`}
        style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}
      >
        {inCameraView && compositionGrid && (
          <g stroke="rgba(255,255,255,0.16)" strokeWidth={1}>
            <line x1={frameLeft + frameWidth / 3} y1={0} x2={frameLeft + frameWidth / 3} y2={h} />
            <line x1={frameLeft + (frameWidth * 2) / 3} y1={0} x2={frameLeft + (frameWidth * 2) / 3} y2={h} />
            <line x1={frameLeft} y1={h / 3} x2={frameLeft + frameWidth} y2={h / 3} />
            <line x1={frameLeft} y1={(h * 2) / 3} x2={frameLeft + frameWidth} y2={(h * 2) / 3} />
          </g>
        )}

        {inCameraView && (
          <g stroke="rgba(255,255,255,0.58)" strokeWidth={1.3} strokeLinecap="round">
            <line x1={cx - 8} y1={cy} x2={cx - 2.5} y2={cy} />
            <line x1={cx + 2.5} y1={cy} x2={cx + 8} y2={cy} />
            <line x1={cx} y1={cy - 8} x2={cx} y2={cy - 2.5} />
            <line x1={cx} y1={cy + 2.5} x2={cx} y2={cy + 8} />
          </g>
        )}

        {/* 9:16 corner ticks */}
        {gimbalVertical && inCameraView && curtainW > 1 && (
          <g stroke="rgba(255,255,255,0.85)" strokeWidth={2} fill="none">
            <path d={`M ${frameLeft + 14} 18 H ${frameLeft + 4} V 32`} />
            <path d={`M ${frameLeft + frameWidth - 14} 18 H ${frameLeft + frameWidth - 4} V 32`} />
            <path d={`M ${frameLeft + 14} ${h - 18} H ${frameLeft + 4} V ${h - 32}`} />
            <path d={`M ${frameLeft + frameWidth - 14} ${h - 18} H ${frameLeft + frameWidth - 4} V ${h - 32}`} />
          </g>
        )}

        {/* Omnidirectional Obstacle Proximity Arcs */}
        <g fill="none" strokeWidth={4} strokeLinecap="round" style={{ filter: 'drop-shadow(0 1px 4px rgba(0,0,0,0.6))' }}>
          <path ref={refs.arcTop} d={arcPath(cx, cy, arcR, -125, -55)} style={{ opacity: 0, transition: 'opacity 90ms linear' }} />
          <path ref={refs.arcBottom} d={arcPath(cx, cy, arcR, 55, 125)} style={{ opacity: 0, transition: 'opacity 90ms linear' }} />
          <path ref={refs.arcLeft} d={arcPath(cx, cy, arcR, 145, 215)} style={{ opacity: 0, transition: 'opacity 90ms linear' }} />
          <path ref={refs.arcRight} d={arcPath(cx, cy, arcR, -35, 35)} style={{ opacity: 0, transition: 'opacity 90ms linear' }} />
        </g>
        <g
          fontSize={11}
          fontWeight={600}
          textAnchor="middle"
          style={{ fontFamily: FONT, filter: 'drop-shadow(0 1px 2px rgba(0,0,0,0.85))' }}
        >
          <text ref={refs.distTop} x={cx} y={cy - arcR - 9} style={{ opacity: 0 }} />
          <text ref={refs.distBottom} x={cx} y={cy + arcR + 17} style={{ opacity: 0 }} />
          <text ref={refs.distLeft} x={cx - arcR - 22} y={cy + 4} style={{ opacity: 0 }} />
          <text ref={refs.distRight} x={cx + arcR + 22} y={cy + 4} style={{ opacity: 0 }} />
        </g>
      </svg>

      {/* Top Status Bar */}
      <div
        style={{
          position: 'absolute',
          top: 'max(10px, env(safe-area-inset-top))',
          left: 'max(12px, calc(env(safe-area-inset-left) + 4px))',
          right: 'max(12px, calc(env(safe-area-inset-right) + 4px))',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
          pointerEvents: 'none',
        }}
      >
        {/* Top-left: C · N · S selector (or compact badge in deck mode) + flight status pill */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, pointerEvents: 'none' }}>
          {deckMode ? (
            <div
              style={{
                ...glass,
                display: 'inline-flex',
                alignItems: 'center',
                padding: '4px 9px',
                borderRadius: 999,
                borderColor: MODE_COLORS[cinematicMode],
                color: MODE_COLORS[cinematicMode],
                fontSize: 11,
                fontWeight: 700,
                letterSpacing: '0.1em',
                whiteSpace: 'nowrap',
              }}
            >
              {cinematicMode[0]!.toUpperCase()}
            </div>
          ) : (
            <div
              data-fpv-ui=""
              role="radiogroup"
              aria-label="Cinematic flight mode"
              style={{
                ...glass,
                pointerEvents: 'auto',
                display: 'inline-flex',
                alignItems: 'center',
                padding: 2,
                borderRadius: 999,
                gap: 2,
              }}
            >
              {(['cine', 'normal', 'sport'] as const).map((m) => {
                const active = cinematicMode === m
                const label = narrow ? m[0]!.toUpperCase() : m.toUpperCase()
                return (
                  <button
                    key={m}
                    type="button"
                    data-fpv-ui=""
                    aria-pressed={active}
                    onClick={() => setCinematicMode(m)}
                    style={{
                      border: 0,
                      borderRadius: 999,
                      padding: narrow ? '4px 8px' : '4px 10px',
                      background: active ? MODE_COLORS[m] : 'transparent',
                      color: active ? (m === 'cine' ? '#fafafa' : '#0d0d0f') : MUTED,
                      fontFamily: FONT,
                      fontSize: 11,
                      fontWeight: 700,
                      letterSpacing: '0.08em',
                      cursor: 'pointer',
                    }}
                  >
                    {label}
                  </button>
                )
              })}
            </div>
          )}

          <div
            style={{
              ...glass,
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              padding: narrow ? '5px 9px' : '5px 11px',
              borderRadius: 999,
              fontSize: 11,
              fontWeight: 600,
              letterSpacing: '0.1em',
              whiteSpace: 'nowrap',
            }}
          >
            <span ref={refs.statusDot} style={{ width: 7, height: 7, borderRadius: 999, background: EMERALD }} />
            <span ref={refs.statusText}>READY</span>
          </div>
        </div>

        {/* Top-center: REC timer pill */}
        {recording && (
          <div
            style={{
              ...glass,
              position: 'absolute',
              left: '50%',
              transform: 'translateX(-50%)',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              padding: '4px 10px',
              borderRadius: 999,
              borderColor: 'rgba(255,93,93,0.45)',
              fontSize: 11,
              fontWeight: 700,
              letterSpacing: '0.08em',
            }}
          >
            <span
              style={{
                width: 7,
                height: 7,
                borderRadius: 999,
                background: RED,
                boxShadow: '0 0 8px rgba(255,93,93,0.9)',
              }}
            />
            <span ref={refs.recTime}>REC 00:00</span>
          </div>
        )}

        {/* Top-right: Obstacle Sensing + GPS + Battery */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, pointerEvents: 'none' }}>
          <div
            ref={refs.oasBadge}
            style={{
              ...glass,
              display: 'inline-flex',
              alignItems: 'center',
              gap: 5,
              padding: narrow ? '5px 8px' : '5px 10px',
              borderRadius: 999,
              fontSize: 11,
              fontWeight: 600,
              letterSpacing: '0.06em',
              color: EMERALD,
              whiteSpace: 'nowrap',
            }}
          >
            <svg width={12} height={12} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={1.6}>
              <path d="M8 1.5L13.5 3.8V8.2C13.5 11.4 11.1 13.8 8 14.8C4.9 13.8 2.5 11.4 2.5 8.2V3.8L8 1.5Z" />
            </svg>
            <span ref={refs.oasText}>APAS</span>
          </div>

          {!narrow && (
            <div
              style={{
                ...glass,
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                padding: '5px 10px',
                borderRadius: 999,
                fontSize: 11,
                fontWeight: 600,
                color: INK,
                whiteSpace: 'nowrap',
              }}
            >
              <span style={{ color: EMERALD, fontSize: 10 }}>GPS</span>
              <span>24</span>
            </div>
          )}

          <div
            style={{
              ...glass,
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              padding: narrow ? '5px 8px' : '5px 11px',
              borderRadius: 999,
              fontSize: 11,
              fontWeight: 600,
              whiteSpace: 'nowrap',
            }}
          >
            <span
              style={{
                position: 'relative',
                width: narrow ? 20 : 26,
                height: 8,
                borderRadius: 999,
                background: 'rgba(255,255,255,0.18)',
                overflow: 'hidden',
              }}
            >
              <span
                ref={refs.battFill}
                style={{ position: 'absolute', inset: 0, right: 'auto', width: '100%', borderRadius: 999, background: EMERALD }}
              />
            </span>
            <span ref={refs.battText}>100%</span>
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
                ...glass,
                pointerEvents: 'auto',
                touchAction: 'none',
                display: 'inline-grid',
                placeItems: 'center',
                width: 28,
                height: 28,
                padding: 0,
                borderRadius: 999,
                color: isFullscreen ? MINT : INK,
                borderColor: isFullscreen ? 'rgba(139,92,246,0.60)' : 'rgba(255,255,255,0.15)',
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
      </div>

      {/* Left Action Rail (hidden in deckMode; controls live on the ControllerDeck) */}
      {!deckMode && (
      <div
        style={{
          position: 'absolute',
          left: 'max(12px, calc(env(safe-area-inset-left) + 6px))',
          ...railPosStyle,
          display: 'flex',
          flexDirection: 'column',
          gap: compact ? 6 : 8,
          pointerEvents: 'none',
        }}
      >
        <button
          ref={refs.takeoffBtn}
          type="button"
          data-fpv-ui=""
          style={railBtn(compact)}
          onClick={() => {
            if (!session.sim.armed) session.sim.requestTakeoff(1.2)
            else session.sim.requestLand()
          }}
        >
          Take Off
        </button>
        <button
          ref={refs.rthBtn}
          type="button"
          data-fpv-ui=""
          style={railBtn(compact)}
          onClick={() => session.sim.toggleRth()}
        >
          RTH
        </button>
        <button
          type="button"
          data-fpv-ui=""
          style={railBtn(compact)}
          onClick={() => setView(view === 'fpv' ? 'chase' : 'fpv')}
        >
          {view === 'fpv' ? 'CAM' : '3RD'}
        </button>
        <button
          type="button"
          data-fpv-ui=""
          style={railBtn(compact)}
          onClick={() => session.reset()}
        >
          Reset
        </button>
      </div>
      )}

      {/* Right Camera & Gimbal Rail (hidden in deckMode; controls live on the ControllerDeck) */}
      {!deckMode && (
      <div
        style={{
          position: 'absolute',
          right: 'max(12px, calc(env(safe-area-inset-right) + 6px))',
          ...railPosStyle,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: compact ? 6 : 8,
          pointerEvents: 'none',
        }}
      >
        {/* Interactive Gimbal Pitch Slider (+60° to -90°) */}
        <div
          data-fpv-ui=""
          style={{
            ...glass,
            pointerEvents: 'auto',
            touchAction: 'none',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 5,
            padding: compact ? '6px 7px' : '8px 9px',
            borderRadius: 14,
          }}
        >
          <span ref={refs.gimbalDeg} style={{ fontSize: 10, fontWeight: 700, color: MINT, minWidth: 28, textAlign: 'center' }}>
            0°
          </span>
          <div
            ref={sliderTrackRef}
            data-fpv-ui=""
            role="slider"
            aria-label="Gimbal pitch"
            aria-valuemin={-90}
            aria-valuemax={60}
            aria-valuenow={0}
            onPointerDown={onSliderDown}
            onPointerMove={onSliderMove}
            onPointerUp={onSliderUp}
            onPointerCancel={onSliderUp}
            onLostPointerCapture={onSliderUp}
            style={{
              position: 'relative',
              width: 24,
              height: sliderHeight,
              cursor: 'ns-resize',
              touchAction: 'none',
              display: 'flex',
              justifyContent: 'center',
            }}
          >
            {/* Track line */}
            <div
              style={{
                position: 'absolute',
                top: 0,
                bottom: 0,
                width: 3,
                borderRadius: 999,
                background: 'rgba(255,255,255,0.22)',
              }}
            />
            {/* 0° level tick (60 / 150 = 40% from top) */}
            <div
              style={{
                position: 'absolute',
                top: '40%',
                width: 12,
                height: 1.5,
                background: 'rgba(255,255,255,0.55)',
                transform: 'translateY(-0.75px)',
              }}
            />
            {/* Thumb */}
            <div
              ref={refs.gimbalThumb}
              style={{
                position: 'absolute',
                top: '40%',
                width: 14,
                height: 14,
                borderRadius: '50%',
                background: INK,
                border: `2px solid ${MINT}`,
                boxShadow: '0 2px 8px rgba(0,0,0,0.45)',
                transform: 'translateY(-50%)',
                pointerEvents: 'none',
              }}
            />
          </div>
          <button
            type="button"
            data-fpv-ui=""
            onClick={toggleGimbalDown}
            title="Toggle 0° / -90° gimbal pitch (C)"
            style={{
              border: '1px solid rgba(255,255,255,0.18)',
              borderRadius: 6,
              background: 'rgba(255,255,255,0.08)',
              color: INK,
              fontFamily: FONT,
              fontSize: 9,
              fontWeight: 700,
              padding: '2px 5px',
              cursor: 'pointer',
            }}
          >
            0/-90
          </button>
        </div>

        {/* 9:16 + Zoom + REC row/column */}
        <div
          style={{
            display: 'flex',
            flexDirection: touchActive && short ? 'row' : 'column',
            alignItems: 'center',
            gap: compact ? 5 : 7,
          }}
        >
          <button
            type="button"
            data-fpv-ui=""
            aria-pressed={gimbalVertical}
            onClick={() => setGimbalVertical(!gimbalVertical)}
            style={{
              ...railBtn(compact),
              minWidth: compact ? 42 : 52,
              borderColor: gimbalVertical ? MINT : 'rgba(255,255,255,0.15)',
              color: gimbalVertical ? MINT : INK,
            }}
          >
            {gimbalVertical ? '9:16' : '16:9'}
          </button>

          <button
            type="button"
            data-fpv-ui=""
            onClick={cycleZoom}
            style={{
              ...railBtn(compact),
              minWidth: compact ? 38 : 52,
              borderColor: cameraZoom > 1 ? SKY : 'rgba(255,255,255,0.15)',
              color: cameraZoom > 1 ? SKY : INK,
            }}
          >
            {cameraZoom}×
          </button>

          {/* REC Shutter Button */}
          <button
            type="button"
            data-fpv-ui=""
            aria-label={recording ? 'Stop recording' : 'Start recording'}
            aria-pressed={recording}
            onClick={toggleRecording}
            style={{
              pointerEvents: 'auto',
              touchAction: 'none',
              width: compact ? 38 : 46,
              height: compact ? 38 : 46,
              borderRadius: '50%',
              border: '2.5px solid rgba(255,255,255,0.9)',
              background: 'rgba(13,13,15,0.74)',
              display: 'grid',
              placeItems: 'center',
              cursor: 'pointer',
              boxShadow: '0 4px 16px rgba(0,0,0,0.35)',
              padding: 0,
            }}
          >
            <span
              style={{
                width: recording ? (compact ? 14 : 16) : compact ? 24 : 30,
                height: recording ? (compact ? 14 : 16) : compact ? 24 : 30,
                borderRadius: recording ? 4 : 999,
                background: RED,
                transition: 'all 140ms ease',
              }}
            />
          </button>
        </div>
      </div>
      )}

      {/* Bottom Telemetry: Desktop Radar + 2x2 Readout & Camera Strip */}
      {!touchActive && !deckMode && (
        <>
          <div
            style={{
              position: 'absolute',
              left: 16,
              bottom: 16,
              display: 'flex',
              alignItems: 'center',
              gap: 12,
              pointerEvents: 'none',
            }}
          >
            {/* Attitude / Home Radar */}
            <div
              style={{
                ...glass,
                width: 76,
                height: 76,
                borderRadius: '50%',
                display: 'grid',
                placeItems: 'center',
                flexShrink: 0,
              }}
            >
              <svg width={76} height={76} viewBox="0 0 76 76">
                <circle cx={38} cy={38} r={34} fill="none" stroke="rgba(255,255,255,0.14)" strokeWidth={1} />
                <circle cx={38} cy={38} r={18} fill="none" stroke="rgba(255,255,255,0.10)" strokeWidth={1} />
                <text x={38} y={11} fontSize={8} fontWeight={700} fill={MUTED} textAnchor="middle" style={{ fontFamily: FONT }}>
                  N
                </text>
                <g ref={refs.radarHome} transform="translate(38 38)">
                  <circle r={6} fill="rgba(255,200,87,0.22)" stroke={AMBER} strokeWidth={1.2} />
                  <text y={3} fontSize={8} fontWeight={700} fill={AMBER} textAnchor="middle" style={{ fontFamily: FONT }}>
                    H
                  </text>
                </g>
                <g ref={refs.radarCraft} transform="translate(38 38)">
                  <polygon points="0,-8 5.5,6 0,3 -5.5,6" fill={MINT} />
                </g>
              </svg>
            </div>

            {/* 2x2 Tabular Telemetry */}
            <div
              style={{
                ...glass,
                borderRadius: 14,
                padding: '9px 14px',
                display: 'grid',
                gridTemplateColumns: 'auto auto',
                gap: '5px 18px',
                fontSize: 12,
              }}
            >
              <div>
                <span style={{ color: MUTED, fontSize: 10, marginRight: 6 }}>H</span>
                <strong ref={refs.telH}>0.0 m</strong>
              </div>
              <div>
                <span style={{ color: MUTED, fontSize: 10, marginRight: 6 }}>H.S</span>
                <strong ref={refs.telHS}>0.0 m/s</strong>
              </div>
              <div>
                <span style={{ color: MUTED, fontSize: 10, marginRight: 6 }}>D</span>
                <strong ref={refs.telD}>0.0 m</strong>
              </div>
              <div>
                <span style={{ color: MUTED, fontSize: 10, marginRight: 6 }}>V.S</span>
                <strong ref={refs.telVS}>+0.0 m/s</strong>
              </div>
            </div>
          </div>

          {/* Camera spec strip (bottom-center so bottom-right stays clear for Pascal's Land button) */}
          <div
            style={{
              ...glass,
              position: 'absolute',
              left: '50%',
              bottom: 16,
              transform: 'translateX(-50%)',
              borderRadius: 999,
              padding: '6px 12px',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 10,
              fontSize: 11,
              fontWeight: 600,
              color: MUTED,
              pointerEvents: 'none',
            }}
          >
            <span style={{ color: INK }}>4K 60</span>
            <span style={{ width: 1, height: 11, background: FAINT }} />
            <span>{Math.round(24 * cameraZoom)}mm</span>
            <span style={{ width: 1, height: 11, background: FAINT }} />
            <span>f/1.7</span>
            <span style={{ width: 1, height: 11, background: FAINT }} />
            <button
              type="button"
              data-fpv-ui=""
              aria-pressed={compositionGrid}
              onClick={() => setCompositionGrid(!compositionGrid)}
              style={{
                pointerEvents: 'auto',
                border: 0,
                background: 'transparent',
                color: compositionGrid ? MINT : MUTED,
                fontFamily: FONT,
                fontSize: 11,
                fontWeight: 700,
                letterSpacing: '0.06em',
                cursor: 'pointer',
                padding: 0,
              }}
            >
              GRID
            </button>
          </div>
        </>
      )}

      {/* Mobile / Deck Compact Telemetry (zero overlap with virtual joysticks) */}
      {(touchActive || deckMode) && (
        <div
          style={{
            ...glass,
            position: 'absolute',
            left: '50%',
            transform: 'translateX(-50%)',
            ...(deckMode
              ? { bottom: 10 }
              : fitsBetweenSticks
                ? { bottom: 'max(18px, calc(env(safe-area-inset-bottom) + 12px))' }
                : { top: 'calc(max(10px, env(safe-area-inset-top)) + 42px)' }),
            borderRadius: 999,
            padding: '5px 12px',
            fontSize: 11,
            fontWeight: 600,
            letterSpacing: '0.02em',
            whiteSpace: 'nowrap',
            pointerEvents: 'none',
          }}
        >
          <span ref={refs.telMobile}>H 0.0m · D 0m · 0.0m/s · +0.0v</span>
        </div>
      )}

      {/* Tappable Door Interaction Prompt */}
      <button
        ref={refs.prompt}
        type="button"
        data-fpv-ui=""
        onClick={() => session.interact()}
        style={{
          ...glass,
          position: 'absolute',
          left: '50%',
          bottom: deckMode ? 44 : touchActive ? `calc(max(16px, env(safe-area-inset-bottom) + 10px) + ${padSize + 18}px)` : 64,
          transform: 'translateX(-50%)',
          display: 'none',
          alignItems: 'center',
          gap: 8,
          padding: '6px 14px',
          borderRadius: 999,
          color: INK,
          fontFamily: FONT,
          fontSize: 12,
          fontWeight: 600,
          pointerEvents: 'auto',
          cursor: 'pointer',
        }}
      >
        <span
          style={{
            display: 'grid',
            placeItems: 'center',
            width: 20,
            height: 20,
            borderRadius: 6,
            border: `1px solid ${FAINT}`,
            color: MINT,
            fontSize: 11,
            fontWeight: 700,
          }}
        >
          E
        </span>
        <span ref={refs.promptText} style={{ textTransform: 'capitalize' }} />
      </button>
    </div>
  )
}
