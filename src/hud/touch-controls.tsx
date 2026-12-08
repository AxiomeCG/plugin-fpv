import { type CSSProperties, type PointerEvent as ReactPointerEvent, useEffect, useRef, useState } from 'react'
import { type CinematicMode, clamp, hoverThrottleForBattery, rotate, stickForThrottle, vec3 } from '../flight'
import { mapSoftThrottlePickup } from '../input'
import type { FlightSession } from '../runtime/session'
import { activeProfile, activeThrottle, type TouchGrip, useFpv } from '../store'
import { useCinematicRecording } from './cinematic-hud'
import { useFullscreen } from './fullscreen'
import { useAnimationFrame } from './use-animation-frame'

const FONT = 'Inter, "SF Pro Display", system-ui, -apple-system, "Segoe UI", sans-serif'
const ACCENT = '#8b5cf6'
const SKY = '#67d5ff'
const AMBER = '#ffc857'
const ORANGE = '#ff8a3d'
const RED = '#ff5d5d'
const WORLD_UP = { x: 0, y: 1, z: 0 }
const upScratch = vec3()

const MODE_COLORS: Record<CinematicMode, string> = {
  cine: ACCENT,
  normal: SKY,
  sport: ORANGE,
}

function detectTouchDevice(): boolean {
  if (typeof window === 'undefined') return false
  return window.matchMedia('(pointer: coarse)').matches || (navigator.maxTouchPoints ?? 0) > 0
}

function detectPortrait(): boolean {
  if (typeof window === 'undefined') return false
  return window.innerHeight > window.innerWidth * 1.05
}

/** Whether on-screen dual virtual joysticks should be shown for the current settings and device. */
export function useTouchEnabled(): boolean {
  const pref = useFpv((s) => s.touchControls)
  const [coarse, setCoarse] = useState(detectTouchDevice)

  useEffect(() => {
    if (typeof window === 'undefined') return
    const mq = window.matchMedia('(pointer: coarse)')
    const sync = () => setCoarse(mq.matches || (navigator.maxTouchPoints ?? 0) > 0)
    sync()
    mq.addEventListener?.('change', sync)
    return () => mq.removeEventListener?.('change', sync)
  }, [])

  if (pref === 'on') return true
  if (pref === 'off') return false
  return coarse
}

/**
 * Whether the NDS / iPhone-Duo split portrait controller deck should be active:
 * true when touch controls are active AND either `mobileLayout === 'deck'`
 * or (`mobileLayout === 'auto'` in portrait orientation).
 */
export function useMobileDeckMode(touchActive: boolean): boolean {
  const mobileLayout = useFpv((s) => s.mobileLayout)
  const [portrait, setPortrait] = useState(detectPortrait)

  useEffect(() => {
    if (typeof window === 'undefined') return
    const mq = window.matchMedia('(orientation: portrait)')
    const sync = () => setPortrait(detectPortrait())
    sync()
    window.addEventListener('resize', sync)
    window.addEventListener('orientationchange', sync)
    mq.addEventListener?.('change', sync)
    return () => {
      window.removeEventListener('resize', sync)
      window.removeEventListener('orientationchange', sync)
      mq.removeEventListener?.('change', sync)
    }
  }, [])

  if (!touchActive) return false
  if (mobileLayout === 'deck') return true
  if (mobileLayout === 'overlay') return false
  return portrait
}

const pillStyle: CSSProperties = {
  pointerEvents: 'auto',
  touchAction: 'none',
  userSelect: 'none',
  WebkitUserSelect: 'none',
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  height: 30,
  padding: '0 10px',
  borderRadius: 999,
  border: '1px solid rgba(255,255,255,0.12)',
  background: 'rgba(13,13,15,0.78)',
  color: '#e4e4e7',
  fontFamily: FONT,
  fontSize: 11,
  fontWeight: 600,
  letterSpacing: '0.08em',
  backdropFilter: 'blur(12px) saturate(140%)',
  WebkitBackdropFilter: 'blur(12px) saturate(140%)',
  boxShadow: '0 4px 16px rgba(0,0,0,0.34)',
  cursor: 'pointer',
  whiteSpace: 'nowrap',
}

const deckBtnStyle: CSSProperties = {
  pointerEvents: 'auto',
  touchAction: 'none',
  userSelect: 'none',
  WebkitUserSelect: 'none',
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  height: 28,
  padding: '0 9px',
  borderRadius: 8,
  border: '1px solid rgba(255,255,255,0.10)',
  background: 'linear-gradient(180deg, #27272a 0%, #18181b 100%)',
  color: '#e4e4e7',
  fontFamily: FONT,
  fontSize: 10,
  fontWeight: 700,
  letterSpacing: '0.07em',
  boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.08), 0 2px 6px rgba(0,0,0,0.35)',
  cursor: 'pointer',
  whiteSpace: 'nowrap',
}

function setText(el: { textContent: string | null } | null, value: string): void {
  if (el && el.textContent !== value) el.textContent = value
}

function computeCentroid(pointers: Map<number, { x: number; y: number }>): { x: number; y: number } {
  let sx = 0
  let sy = 0
  for (const pt of pointers.values()) {
    sx += pt.x
    sy += pt.y
  }
  const n = Math.max(1, pointers.size)
  return { x: sx / n, y: sy / n }
}

type StickProps = {
  side: 'left' | 'right'
  size: number
  session: FlightSession
  verticalLabel: string
  horizontalLabel: string
  centerDetent: boolean
  hoverMark: number | null
  showCutThrottle: boolean
  visualStyle: 'fpv' | 'cinematic'
  grip: TouchGrip
  stickLayout: 'mode2' | 'mode1'
  positioned?: boolean
  inDeck?: boolean
}

const RADIAL_ANGLES_45 = [0, 45, 90, 135, 180, 225, 270, 315] as const
const PINCH_ANGLES = [0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330] as const

function applyAxisDeadzone(v: number, dz: number): number {
  const a = Math.abs(v)
  if (a <= dz) return 0
  return (Math.sign(v) * (a - dz)) / (1 - dz)
}

function VirtualStick({
  side,
  size,
  session,
  verticalLabel,
  horizontalLabel,
  centerDetent,
  hoverMark,
  showCutThrottle,
  visualStyle,
  grip,
  stickLayout,
  positioned = true,
  inDeck = false,
}: StickProps) {
  const isFpv = visualStyle === 'fpv'
  const isPinch = grip === 'pinch'
  const isThrottlePad = (side === 'left' && stickLayout === 'mode2') || (side === 'right' && stickLayout === 'mode1')
  const knobSize = Math.round(size * (isPinch ? 0.26 : 0.38))
  const haloSize = Math.round(size * 0.54)
  const maxR = Math.max(20, (size - knobSize) / 2 - (isFpv ? 10 : 6))

  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map())
  const pinchBiasRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 })
  const throttlePickupRef = useRef<{ startY: number; v0: number } | null>(null)
  const lastRawRef = useRef<{ x: number; y: number } | null>(null)
  const rectRef = useRef<DOMRect | null>(null)

  const padRef = useRef<HTMLDivElement>(null)
  const knobRef = useRef<HTMLDivElement>(null)
  const haloRef = useRef<HTMLDivElement>(null)
  const hoverLineRef = useRef<HTMLDivElement>(null)
  const detentRef = useRef<HTMLDivElement>(null)
  const vectorLineRef = useRef<SVGLineElement>(null)
  const pinchBadgeRef = useRef<HTMLSpanElement>(null)

  // Release stick cleanly on unmount or when side/layout/session changes.
  useEffect(() => {
    return () => {
      pointersRef.current.clear()
      pinchBiasRef.current = { x: 0, y: 0 }
      throttlePickupRef.current = null
      lastRawRef.current = null
      rectRef.current = null
      if (side === 'left') session.touch.setLeft(0, 0, false)
      else session.touch.setRight(0, 0, false)
    }
  }, [session, side, stickLayout])

  const applyEffective = (effX: number, effY: number) => {
    const rect = rectRef.current
    if (!rect) return
    const cx = rect.left + rect.width / 2
    const cy = rect.top + rect.height / 2
    let nx = (effX - cx) / maxR
    let ny: number
    const pickup = throttlePickupRef.current
    if (pickup) {
      ny = mapSoftThrottlePickup(effY, pickup.startY, pickup.v0, cy, maxR)
    } else {
      ny = (cy - effY) / maxR
    }
    if (isFpv) {
      // FPV CNC gimbal wells are square-gated so yaw never couples into throttle.
      nx = clamp(nx, -1, 1)
      ny = clamp(ny, -1, 1)
    } else {
      const mag = Math.hypot(nx, ny)
      if (mag > 1) {
        nx /= mag
        ny /= mag
      }
    }
    nx = applyAxisDeadzone(nx, isThrottlePad ? 0.08 : 0.04)
    if (!isThrottlePad) ny = applyAxisDeadzone(ny, 0.04)
    if (side === 'left') session.touch.setLeft(nx, ny, true)
    else session.touch.setRight(nx, ny, true)
  }

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.preventDefault()
    e.stopPropagation()
    const pointers = pointersRef.current
    const prevCount = pointers.size
    const rect = e.currentTarget.getBoundingClientRect()
    rectRef.current = rect
    try {
      e.currentTarget.setPointerCapture(e.pointerId)
    } catch {
      // Synthetic events in tests may not support pointer capture.
    }

    if (prevCount === 0) {
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
      pinchBiasRef.current = { x: 0, y: 0 }
      if (isFpv && isThrottlePad && !centerDetent) {
        const cy = rect.top + rect.height / 2
        const v0 = clamp(session.touch.sticks.throttle * 2 - 1, -1, 1)
        const knobY = cy - v0 * maxR
        throttlePickupRef.current =
          Math.abs(e.clientY - knobY) <= knobSize * 0.9
            ? { startY: e.clientY, v0 }
            : null
      } else {
        throttlePickupRef.current = null
      }
      const eff = { x: e.clientX, y: e.clientY }
      lastRawRef.current = eff
      applyEffective(eff.x, eff.y)
    } else {
      // 1 -> 2 fingers (pinching): lock pinch bias so adding a 2nd finger causes zero jump.
      const prevEff = lastRawRef.current ?? computeCentroid(pointers)
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
      const newCentroid = computeCentroid(pointers)
      pinchBiasRef.current = { x: prevEff.x - newCentroid.x, y: prevEff.y - newCentroid.y }
      lastRawRef.current = prevEff
    }
  }

  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const pointers = pointersRef.current
    if (!pointers.has(e.pointerId)) return
    e.preventDefault()
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
    const centroid = computeCentroid(pointers)
    const eff = {
      x: centroid.x + pinchBiasRef.current.x,
      y: centroid.y + pinchBiasRef.current.y,
    }
    lastRawRef.current = eff
    applyEffective(eff.x, eff.y)
  }

  const release = (e: ReactPointerEvent<HTMLDivElement>) => {
    const pointers = pointersRef.current
    if (!pointers.has(e.pointerId)) return
    const prevEff = lastRawRef.current ?? computeCentroid(pointers)
    pointers.delete(e.pointerId)

    if (pointers.size === 0) {
      pinchBiasRef.current = { x: 0, y: 0 }
      throttlePickupRef.current = null
      lastRawRef.current = null
      rectRef.current = null
      if (side === 'left') session.touch.setLeft(0, 0, false)
      else session.touch.setRight(0, 0, false)
    } else {
      // 2 -> 1 finger handoff: preserve current effective stick position without jerking.
      const newCentroid = computeCentroid(pointers)
      pinchBiasRef.current = { x: prevEff.x - newCentroid.x, y: prevEff.y - newCentroid.y }
      lastRawRef.current = prevEff
    }
  }

  // Update visual gimbal tip, precision halo, and DJI directional glow line directly at display rate.
  useAnimationFrame(() => {
    const touch = session.touch
    const st = touch.sticks
    const isLeft = side === 'left'
    const active = isLeft ? touch.leftActive : touch.rightActive
    const fingerCount = pointersRef.current.size
    const x = isLeft ? st.yaw : st.roll
    const isThrottle = (isLeft && touch.layout === 'mode2') || (!isLeft && touch.layout === 'mode1')
    const y = isThrottle ? st.throttle * 2 - 1 : st.pitch
    const mag = Math.hypot(x, y)
    let tx: number
    let ty: number
    if (isFpv) {
      tx = clamp(x, -1, 1) * maxR
      ty = -clamp(y, -1, 1) * maxR
    } else {
      const scale = mag > 1 ? 1 / mag : 1
      tx = x * scale * maxR
      ty = -y * scale * maxR
    }
    const transform = `translate3d(${tx.toFixed(1)}px, ${ty.toFixed(1)}px, 0)`

    if (knobRef.current) {
      knobRef.current.style.transform = transform
      if (isFpv) {
        knobRef.current.style.boxShadow = active
          ? '0 0 0 2px rgba(139,92,246,0.92), 0 6px 16px rgba(0,0,0,0.65), inset 0 1px 2px rgba(255,255,255,0.45)'
          : '0 0 0 1.5px rgba(228,228,231,0.38), 0 5px 14px rgba(0,0,0,0.58), inset 0 1px 2px rgba(255,255,255,0.35)'
      } else {
        knobRef.current.style.boxShadow = active
          ? '0 0 0 2px rgba(139,92,246,0.9), 0 0 16px rgba(139,92,246,0.3), 0 5px 14px rgba(0,0,0,0.55)'
          : '0 0 0 1.5px rgba(228,228,231,0.3), 0 4px 12px rgba(0,0,0,0.48)'
      }
    }

    if (haloRef.current) {
      haloRef.current.style.transform = transform
      haloRef.current.style.borderColor =
        fingerCount >= 2 ? AMBER : active ? 'rgba(139,92,246,0.92)' : 'rgba(139,92,246,0.45)'
      haloRef.current.style.opacity = active ? '1' : '0.68'
    }

    if (vectorLineRef.current) {
      const half = size / 2
      vectorLineRef.current.setAttribute('x2', (half + tx).toFixed(1))
      vectorLineRef.current.setAttribute('y2', (half + ty).toFixed(1))
      vectorLineRef.current.style.opacity = active && mag > 0.04 ? '0.9' : '0'
    }

    if (padRef.current) {
      padRef.current.style.borderColor = active
        ? isFpv
          ? 'rgba(139,92,246,0.65)'
          : 'rgba(139,92,246,0.6)'
        : isFpv
          ? 'rgba(255,255,255,0.12)'
          : 'rgba(255,255,255,0.14)'
    }

    if (pinchBadgeRef.current) {
      pinchBadgeRef.current.style.opacity = fingerCount >= 2 ? '1' : '0'
    }

    if (isFpv && isThrottle) {
      const settings = useFpv.getState()
      const curve = activeThrottle(settings)
      const hoverOut = hoverThrottleForBattery(session.sim.profile, session.sim.battery.soc, settings.batterySag)
      if (hoverOut <= curve.limit) {
        const stick = stickForThrottle(hoverOut, curve)
        const topPx = size / 2 - (stick * 2 - 1) * maxR
        if (hoverLineRef.current) {
          hoverLineRef.current.style.top = `${(topPx - 1).toFixed(1)}px`
          hoverLineRef.current.style.display = ''
        }
        if (detentRef.current && centerDetent) {
          detentRef.current.style.top = `${topPx.toFixed(1)}px`
        }
      } else {
        if (hoverLineRef.current) hoverLineRef.current.style.display = 'none'
        if (detentRef.current && centerDetent) detentRef.current.style.top = '50%'
      }
    }
  })

  // Hover throttle tick position inside the pad (maps 0..1 throttle onto [-maxR, +maxR]).
  const hoverTop = hoverMark !== null ? size / 2 - (hoverMark * 2 - 1) * maxR : null
  const half = size / 2

  const containerStyle: CSSProperties = positioned
    ? side === 'left'
      ? {
          position: 'absolute',
          left: 'max(14px, calc(env(safe-area-inset-left) + 10px))',
          bottom: 'max(16px, calc(env(safe-area-inset-bottom) + 10px))',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'flex-start',
          gap: 7,
          pointerEvents: 'none',
        }
      : {
          position: 'absolute',
          right: 'max(14px, calc(env(safe-area-inset-right) + 10px))',
          bottom: 'max(16px, calc(env(safe-area-inset-bottom) + 10px))',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'flex-end',
          gap: 7,
          pointerEvents: 'none',
        }
    : {
        position: 'relative',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: 5,
        pointerEvents: 'none',
      }

  const bezelStyle: CSSProperties = isFpv
    ? {
        position: 'relative',
        width: size,
        height: size,
        borderRadius: 22,
        pointerEvents: 'auto',
        touchAction: 'none',
        userSelect: 'none',
        WebkitUserSelect: 'none',
        background: inDeck
          ? 'linear-gradient(145deg, #27272a 0%, #18181b 55%, #0d0d0f 100%)'
          : 'linear-gradient(145deg, rgba(39,39,42,0.78) 0%, rgba(13,13,15,0.84) 100%)',
        border: '1.5px solid rgba(255,255,255,0.12)',
        backdropFilter: inDeck ? undefined : 'blur(10px)',
        WebkitBackdropFilter: inDeck ? undefined : 'blur(10px)',
        boxShadow: inDeck
          ? 'inset 0 1px 0 rgba(255,255,255,0.10), inset 0 -2px 6px rgba(0,0,0,0.6), 0 8px 22px rgba(0,0,0,0.5)'
          : 'inset 0 1px 0 rgba(255,255,255,0.10), 0 8px 24px rgba(0,0,0,0.38)',
      }
    : {
        position: 'relative',
        width: size,
        height: size,
        borderRadius: '50%',
        pointerEvents: 'auto',
        touchAction: 'none',
        userSelect: 'none',
        WebkitUserSelect: 'none',
        background: inDeck
          ? 'radial-gradient(circle at 50% 48%, #27272a 0%, #18181b 62%, #0d0d0f 100%)'
          : 'radial-gradient(circle at 50% 50%, rgba(24,24,27,0.52) 0%, rgba(13,13,15,0.76) 100%)',
        border: '1.5px solid rgba(255,255,255,0.14)',
        backdropFilter: inDeck ? undefined : 'blur(10px)',
        WebkitBackdropFilter: inDeck ? undefined : 'blur(10px)',
        boxShadow: inDeck
          ? 'inset 0 4px 16px rgba(0,0,0,0.68), inset 0 -1px 0 rgba(255,255,255,0.08), 0 6px 20px rgba(0,0,0,0.42)'
          : 'inset 0 0 18px rgba(0,0,0,0.34), 0 8px 24px rgba(0,0,0,0.28)',
      }

  const screwOffsets = [
    { top: 7, left: 7 },
    { top: 7, right: 7 },
    { bottom: 7, left: 7 },
    { bottom: 7, right: 7 },
  ] as const

  return (
    <div style={containerStyle}>
      {showCutThrottle && (
        <button
          type="button"
          data-fpv-ui=""
          aria-label="Cut throttle to 0%"
          onPointerDown={(e) => {
            e.preventDefault()
            e.stopPropagation()
            session.touch.cutThrottle()
          }}
          style={{
            ...(inDeck ? deckBtnStyle : pillStyle),
            height: 22,
            padding: '0 8px',
            fontSize: 9,
            color: ACCENT,
            borderColor: 'rgba(139,92,246,0.45)',
            position: inDeck ? 'absolute' : 'relative',
            top: inDeck ? -26 : undefined,
            zIndex: 2,
          }}
        >
          0% THR
        </button>
      )}
      <div
        ref={padRef}
        data-fpv-ui=""
        role="slider"
        aria-label={side === 'left' ? 'Left flight stick' : 'Right flight stick'}
        aria-valuemin={-1}
        aria-valuemax={1}
        aria-valuenow={0}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={release}
        onPointerCancel={release}
        onLostPointerCapture={release}
        style={bezelStyle}
      >
        {/* FPV CNC anodized bezel corner hex screws + machined recessed well */}
        {isFpv && (
          <>
            {screwOffsets.map((pos, idx) => (
              <span
                key={idx}
                style={{
                  position: 'absolute',
                  ...pos,
                  width: 6,
                  height: 6,
                  borderRadius: '50%',
                  background: 'radial-gradient(circle at 35% 35%, #52525b, #27272a 65%, #18181b 100%)',
                  boxShadow: 'inset 0 0 0 1.2px rgba(0,0,0,0.55)',
                  pointerEvents: 'none',
                }}
              />
            ))}
            <div
              style={{
                position: 'absolute',
                inset: 7,
                borderRadius: 16,
                background: inDeck
                  ? 'radial-gradient(circle at 50% 50%, #18181b 0%, #0d0d0f 100%)'
                  : 'radial-gradient(circle at 50% 50%, rgba(24,24,27,0.66) 0%, rgba(13,13,15,0.84) 100%)',
                border: '1px solid rgba(255,255,255,0.08)',
                boxShadow: 'inset 0 4px 16px rgba(0,0,0,0.75)',
                pointerEvents: 'none',
              }}
            />
          </>
        )}

        {/* SVG scale ticks, rail guides, radial ticks, and DJI dynamic directional glow vector */}
        <svg
          width={size}
          height={size}
          viewBox={`0 0 ${size} ${size}`}
          style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}
        >
          {isFpv ? (
            <g stroke="rgba(255,255,255,0.16)" strokeWidth={1}>
              {/* X / Y machined rail slots */}
              <line x1={half} y1={16} x2={half} y2={size - 16} />
              <line x1={16} y1={half} x2={size - 16} y2={half} />
              {/* Graduated scale ticks along X and Y */}
              {[-0.75, -0.5, -0.25, 0.25, 0.5, 0.75].map((f) => {
                const offset = f * maxR
                const major = Math.abs(f) === 0.5
                const tickLen = major ? 6 : 3.5
                return (
                  <g key={f} stroke={major ? 'rgba(255,255,255,0.28)' : 'rgba(255,255,255,0.14)'}>
                    <line x1={half - tickLen} y1={half + offset} x2={half + tickLen} y2={half + offset} />
                    <line x1={half + offset} y1={half - tickLen} x2={half + offset} y2={half + tickLen} />
                  </g>
                )
              })}
              {/* Inner machined gimbal travel ring */}
              <circle cx={half} cy={half} r={maxR} fill="none" stroke="rgba(255,255,255,0.08)" strokeDasharray="3 4" />
            </g>
          ) : (
            <g>
              {/* DJI RC-2 circular recessed ring + 45° radial bezel ticks */}
              <circle cx={half} cy={half} r={half - 7} fill="none" stroke="rgba(255,255,255,0.10)" strokeWidth={1} />
              <circle cx={half} cy={half} r={maxR * 0.55} fill="none" stroke="rgba(255,255,255,0.06)" strokeWidth={1} />
              <line x1={half} y1={14} x2={half} y2={size - 14} stroke="rgba(255,255,255,0.10)" strokeWidth={1} />
              <line x1={14} y1={half} x2={size - 14} y2={half} stroke="rgba(255,255,255,0.10)" strokeWidth={1} />
              {RADIAL_ANGLES_45.map((deg) => {
                const rad = (deg * Math.PI) / 180
                const cardinal = deg % 90 === 0
                const r0 = half - (cardinal ? 11 : 8)
                const r1 = half - 3
                return (
                  <line
                    key={deg}
                    x1={half + Math.cos(rad) * r0}
                    y1={half + Math.sin(rad) * r0}
                    x2={half + Math.cos(rad) * r1}
                    y2={half + Math.sin(rad) * r1}
                    stroke={cardinal ? 'rgba(139,92,246,0.52)' : 'rgba(255,255,255,0.20)'}
                    strokeWidth={cardinal ? 1.5 : 1}
                  />
                )
              })}
              {/* Dynamic directional vector glow line from center to stick tip */}
              <line
                ref={vectorLineRef}
                x1={half}
                y1={half}
                x2={half}
                y2={half}
                stroke={ACCENT}
                strokeWidth={2.4}
                strokeLinecap="round"
                style={{ opacity: 0, filter: 'drop-shadow(0 0 5px rgba(139,92,246,0.85))' }}
              />
            </g>
          )}

          {/* Extra outer degree ticks around perimeter in Pinch precision mode */}
          {isPinch &&
            PINCH_ANGLES.map((deg) => {
              const rad = (deg * Math.PI) / 180
              const r0 = half - 5
              const r1 = half - 1.5
              return (
                <line
                  key={`p-${deg}`}
                  x1={half + Math.cos(rad) * r0}
                  y1={half + Math.sin(rad) * r0}
                  x2={half + Math.cos(rad) * r1}
                  y2={half + Math.sin(rad) * r1}
                  stroke={deg % 90 === 0 ? 'rgba(139,92,246,0.72)' : 'rgba(255,255,255,0.22)'}
                  strokeWidth={deg % 90 === 0 ? 1.6 : 1}
                />
              )
            })}
        </svg>

        {/* Glowing center detent ring when releasing = hover / center */}
        {centerDetent && (
          <div
            ref={detentRef}
            style={{
              position: 'absolute',
              left: '50%',
              top: isFpv && hoverTop !== null ? hoverTop : '50%',
              width: isFpv ? 16 : 22,
              height: isFpv ? 16 : 22,
              marginLeft: isFpv ? -8 : -11,
              marginTop: isFpv ? -8 : -11,
              borderRadius: '50%',
              border: `1.5px solid ${isFpv ? 'rgba(139,92,246,0.5)' : 'rgba(139,92,246,0.68)'}`,
              boxShadow: isFpv ? 'none' : '0 0 10px rgba(139,92,246,0.35)',
              pointerEvents: 'none',
            }}
          />
        )}

        {/* DJI HOVER micro-caption at center bottom */}
        {!isFpv && centerDetent && (
          <span
            style={{
              position: 'absolute',
              left: '50%',
              bottom: 10,
              transform: 'translateX(-50%)',
              fontSize: 8,
              fontWeight: 700,
              letterSpacing: '0.14em',
              color: 'rgba(139,92,246,0.65)',
              pointerEvents: 'none',
            }}
          >
            HOVER
          </span>
        )}

        {/* Hover throttle reference tick for FPV */}
        {isFpv && isThrottlePad && (
          <div
            ref={hoverLineRef}
            style={{
              position: 'absolute',
              left: '22%',
              right: '22%',
              top: hoverTop !== null ? hoverTop - 1 : half - 1,
              display: hoverTop !== null ? undefined : 'none',
              height: 2,
              borderRadius: 2,
              background: 'rgba(139,92,246,0.72)',
              boxShadow: '0 0 6px rgba(139,92,246,0.5)',
              pointerEvents: 'none',
            }}
          />
        )}

        {/* Axis labels inside well (hidden inside well when deck provides external silkscreen labels below) */}
        {!inDeck && (
          <>
            <span
              style={{
                position: 'absolute',
                top: isFpv ? 10 : 7,
                left: '50%',
                transform: 'translateX(-50%)',
                fontSize: 9,
                fontWeight: 700,
                letterSpacing: '0.1em',
                color: 'rgba(255,255,255,0.48)',
                pointerEvents: 'none',
              }}
            >
              {verticalLabel}
            </span>
            <span
              style={{
                position: 'absolute',
                right: isFpv ? 11 : 8,
                top: '50%',
                transform: 'translateY(-50%)',
                fontSize: 9,
                fontWeight: 700,
                letterSpacing: '0.08em',
                color: 'rgba(255,255,255,0.48)',
                pointerEvents: 'none',
              }}
            >
              {horizontalLabel}
            </span>
          </>
        )}

        {/* Active 2-finger pinch indicator badge */}
        <span
          ref={pinchBadgeRef}
          style={{
            position: 'absolute',
            top: isFpv ? 10 : 8,
            left: isFpv ? 12 : 10,
            fontSize: 8,
            fontWeight: 800,
            letterSpacing: '0.08em',
            color: AMBER,
            opacity: 0,
            transition: 'opacity 100ms ease',
            pointerEvents: 'none',
          }}
        >
          2F
        </span>

        {/* Pinch mode: outer high-contrast precision halo ring visible outside pinching fingertips */}
        {isPinch && (
          <div
            ref={haloRef}
            style={{
              position: 'absolute',
              left: (size - haloSize) / 2,
              top: (size - haloSize) / 2,
              width: haloSize,
              height: haloSize,
              borderRadius: '50%',
              border: '1.5px solid rgba(139,92,246,0.48)',
              boxShadow: '0 0 10px rgba(139,92,246,0.24)',
              pointerEvents: 'none',
              willChange: 'transform',
            }}
          >
            {/* Cardinal precision ticks on the outer halo ring */}
            <span style={{ position: 'absolute', top: -3, left: '50%', width: 2, height: 6, marginLeft: -1, background: ACCENT }} />
            <span style={{ position: 'absolute', bottom: -3, left: '50%', width: 2, height: 6, marginLeft: -1, background: ACCENT }} />
            <span style={{ position: 'absolute', left: -3, top: '50%', width: 6, height: 2, marginTop: -1, background: ACCENT }} />
            <span style={{ position: 'absolute', right: -3, top: '50%', width: 6, height: 2, marginTop: -1, background: ACCENT }} />
          </div>
        )}

        {/* Stick tip: FPV CNC lotus/crown anodized tip OR DJI RC-2 matte cylindrical cap */}
        <div
          ref={knobRef}
          style={
            isFpv
              ? {
                  position: 'absolute',
                  left: (size - knobSize) / 2,
                  top: (size - knobSize) / 2,
                  width: knobSize,
                  height: knobSize,
                  borderRadius: '50%',
                  background:
                    'radial-gradient(circle at 36% 32%, #f1f5f9 0%, #98a3b3 32%, #4c5563 66%, #232831 100%)',
                  pointerEvents: 'none',
                  willChange: 'transform',
                  display: 'grid',
                  placeItems: 'center',
                }
              : {
                  position: 'absolute',
                  left: (size - knobSize) / 2,
                  top: (size - knobSize) / 2,
                  width: knobSize,
                  height: knobSize,
                  borderRadius: '50%',
                  background:
                    'radial-gradient(circle at 35% 30%, #4e5663 0%, #272c35 52%, #15181f 100%)',
                  pointerEvents: 'none',
                  willChange: 'transform',
                  display: 'grid',
                  placeItems: 'center',
                }
          }
        >
          {isFpv ? (
            /* CNC knurled lotus crown rings */
            <svg width={knobSize} height={knobSize} viewBox="0 0 40 40" style={{ pointerEvents: 'none' }}>
              <circle cx={20} cy={20} r={16} fill="none" stroke="rgba(255,255,255,0.42)" strokeWidth={1.2} strokeDasharray="2.5 2.5" />
              <circle cx={20} cy={20} r={10.5} fill="none" stroke="rgba(12,15,20,0.65)" strokeWidth={1.6} />
              <circle cx={20} cy={20} r={6} fill="none" stroke="rgba(255,255,255,0.5)" strokeWidth={1} strokeDasharray="2 2" />
              <circle cx={20} cy={20} r={2.2} fill="#181c22" stroke="rgba(255,255,255,0.55)" strokeWidth={0.8} />
            </svg>
          ) : (
            /* DJI matte anodized cylindrical cap with chamfered rim & concave center dish */
            <div
              style={{
                width: '66%',
                height: '66%',
                borderRadius: '50%',
                border: '1px solid rgba(255,255,255,0.18)',
                background: 'radial-gradient(circle at 60% 62%, #313742 0%, #171a21 75%)',
                boxShadow: 'inset 0 2px 5px rgba(0,0,0,0.65)',
              }}
            />
          )}
        </div>
      </div>

      {/* Silkscreen axis legend below each gimbal in ControllerDeck */}
      {inDeck && (
        <span
          style={{
            fontSize: 9,
            fontWeight: 700,
            letterSpacing: '0.14em',
            color: 'rgba(215,224,235,0.54)',
            textTransform: 'uppercase',
            whiteSpace: 'nowrap',
          }}
        >
          {verticalLabel} · {horizontalLabel}
        </span>
      )}
    </div>
  )
}

/**
 * Dedicated NDS / iPhone-Duo portrait hardware controller deck mounted in the
 * bottom half of the viewport (`46dvh` / `flex: 1`) below the 3D viewfinder.
 */
export function ControllerDeck({
  session,
  onOpenSettings,
  onExit,
}: {
  session: FlightSession
  onOpenSettings?: () => void
  onExit?: () => void
}) {
  const deckBodyRef = useRef<HTMLDivElement>(null)
  const [deckSize, setDeckSize] = useState({ w: 390, h: 240 })
  const flipBtnRef = useRef<HTMLButtonElement>(null)
  const armBtnRef = useRef<HTMLButtonElement>(null)
  const takeoffBtnRef = useRef<HTMLButtonElement>(null)
  const rthBtnRef = useRef<HTMLButtonElement>(null)
  const gimbalTrackRef = useRef<HTMLDivElement>(null)
  const gimbalThumbRef = useRef<HTMLDivElement>(null)
  const gimbalDegRef = useRef<HTMLSpanElement>(null)
  const gimbalPointerRef = useRef<number | null>(null)

  const profile = useFpv((s) => activeProfile(s))
  const throttleCurve = useFpv((s) => activeThrottle(s))
  const batterySag = useFpv((s) => s.batterySag)
  const stickLayout = useFpv((s) => s.stickLayout)
  const throttleSpring = useFpv((s) => s.touchThrottleSpring)
  const touchGrip = useFpv((s) => s.touchGrip)
  const setTouchGrip = useFpv((s) => s.setTouchGrip)
  const armMode = useFpv((s) => s.armMode)
  const mode = useFpv((s) => s.mode)
  const setMode = useFpv((s) => s.setMode)
  const view = useFpv((s) => s.view)
  const setView = useFpv((s) => s.setView)
  const cinematicMode = useFpv((s) => s.cinematicMode)
  const setCinematicMode = useFpv((s) => s.setCinematicMode)
  const gimbalVertical = useFpv((s) => s.gimbalVertical)
  const setGimbalVertical = useFpv((s) => s.setGimbalVertical)
  const cameraZoom = useFpv((s) => s.cameraZoom)
  const setCameraZoom = useFpv((s) => s.setCameraZoom)

  const [recording, toggleRecording] = useCinematicRecording()
  const { isFullscreen, toggleFullscreen } = useFullscreen()

  useEffect(() => {
    const el = deckBodyRef.current
    if (!el) return
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setDeckSize({ w: entry.contentRect.width, h: entry.contentRect.height })
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  // Live DOM updates for hardware LEDs, arm/flip/takeoff/RTH states, and gimbal wheel.
  useAnimationFrame(() => {
    const sim = session.sim
    if (flipBtnRef.current) {
      const up = rotate(upScratch, sim.state.attitude, WORLD_UP)
      const needsFlip = Boolean(sim.crash) || up.y < 0.35 || sim.turtle
      flipBtnRef.current.style.borderColor = needsFlip ? AMBER : 'rgba(255,255,255,0.14)'
      flipBtnRef.current.style.color = needsFlip ? AMBER : '#eef2f6'
    }
    if (armBtnRef.current) {
      armBtnRef.current.style.borderColor = sim.armed ? ACCENT : 'rgba(255,255,255,0.14)'
      armBtnRef.current.style.color = sim.armed ? ACCENT : '#eef2f6'
      setText(armBtnRef.current, sim.armed ? 'DISARM' : 'ARM')
    }
    if (takeoffBtnRef.current) {
      setText(takeoffBtnRef.current, sim.autoLanding ? 'LANDING' : sim.armed ? 'LAND' : 'TAKE OFF')
      takeoffBtnRef.current.style.borderColor = sim.autoLanding
        ? AMBER
        : sim.armed
          ? 'rgba(255,255,255,0.22)'
          : 'rgba(139,92,246,0.60)'
      takeoffBtnRef.current.style.color = sim.autoLanding ? AMBER : sim.armed ? '#e4e4e7' : ACCENT
    }
    if (rthBtnRef.current) {
      setText(rthBtnRef.current, sim.rthActive ? 'STOP RTH' : 'RTH')
      rthBtnRef.current.style.borderColor = sim.rthActive ? AMBER : 'rgba(255,255,255,0.14)'
      rthBtnRef.current.style.color = sim.rthActive ? AMBER : '#eef2f6'
    }
    if (gimbalThumbRef.current) {
      // Horizontal wheel: left = -90°, right = +60° (0° at 60% from left).
      const norm = clamp((sim.gimbalPitch + 90) / 150, 0, 1)
      gimbalThumbRef.current.style.left = `${(norm * 100).toFixed(1)}%`
    }
    if (gimbalDegRef.current) {
      const p = sim.gimbalPitch
      setText(gimbalDegRef.current, `${p > 0.5 ? '+' : ''}${Math.round(p)}°`)
    }
  })

  const cinematic = profile.category === 'cinematic'
  const isMode2 = stickLayout === 'mode2'
  const hoverOutput = hoverThrottleForBattery(profile, session.sim.battery.soc, batterySag)
  const hover =
    cinematic || hoverOutput > throttleCurve.limit ? null : stickForThrottle(hoverOutput, throttleCurve)

  const leftVert = cinematic ? (isMode2 ? 'ALT' : 'FWD') : isMode2 ? 'THR' : 'PITCH'
  const rightVert = cinematic ? (isMode2 ? 'FWD' : 'ALT') : isMode2 ? 'PITCH' : 'THR'
  const leftHoriz = 'YAW'
  const rightHoriz = cinematic ? 'STRAFE' : 'ROLL'

  const leftCenterDetent = cinematic || !isMode2 || throttleSpring === 'center'
  const rightCenterDetent = cinematic || isMode2 || throttleSpring === 'center'
  const leftHover = !cinematic && isMode2 ? hover : null
  const rightHover = !cinematic && !isMode2 ? hover : null
  const leftCut = !cinematic && isMode2 && throttleSpring === 'held'
  const rightCut = !cinematic && !isMode2 && throttleSpring === 'held'

  // Fit huge ergonomic gimbals side-by-side cleanly within deck width & height (no overflow).
  const maxByWidth = Math.floor((deckSize.w - 58) / 2)
  const maxByHeight = Math.floor(deckSize.h - (leftCut || rightCut ? 42 : 24))
  const padSize = Math.round(clamp(Math.min(maxByWidth, maxByHeight, deckSize.w * 0.42), 110, 176))

  const updateGimbalFromPointer = (clientX: number) => {
    const track = gimbalTrackRef.current
    if (!track) return
    const rect = track.getBoundingClientRect()
    const t = clamp((clientX - rect.left) / Math.max(1, rect.width), 0, 1)
    session.sim.setGimbalPitch(-90 + t * 150)
  }

  const onGimbalDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.preventDefault()
    e.stopPropagation()
    gimbalPointerRef.current = e.pointerId
    try {
      e.currentTarget.setPointerCapture(e.pointerId)
    } catch {
      // Ignore synthetic events.
    }
    updateGimbalFromPointer(e.clientX)
  }

  const onGimbalMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerId !== gimbalPointerRef.current) return
    e.preventDefault()
    updateGimbalFromPointer(e.clientX)
  }

  const onGimbalUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerId !== gimbalPointerRef.current) return
    gimbalPointerRef.current = null
  }

  const cycleZoom = () => setCameraZoom(cameraZoom === 1 ? 2 : cameraZoom === 2 ? 3 : 1)
  const toggleGimbalDown = () => {
    session.sim.setGimbalPitch(Math.abs(session.sim.gimbalTargetPitch) < 5 ? -90 : 0)
  }

  const chassisBackground = cinematic
    ? 'linear-gradient(180deg, #18181b 0%, #121215 55%, #0d0d0f 100%)'
    : 'repeating-linear-gradient(135deg, rgba(255,255,255,0.015) 0px, rgba(255,255,255,0.015) 3px, transparent 3px, transparent 7px), linear-gradient(180deg, #18181b 0%, #121215 65%, #0d0d0f 100%)'

  return (
    <div
      data-fpv-ui=""
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        background: chassisBackground,
        borderTop: '2px solid rgba(255,255,255,0.10)',
        boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.08), 0 -6px 24px rgba(0,0,0,0.65)',
        touchAction: 'none',
        userSelect: 'none',
        WebkitUserSelect: 'none',
        fontFamily: FONT,
        color: '#e4e4e7',
        overflow: 'hidden',
        paddingBottom: 'max(10px, env(safe-area-inset-bottom))',
        boxSizing: 'border-box',
      }}
    >
      {/* Top Hinge / Shoulder Controls Bar */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 5,
          padding: '6px 8px 5px',
          background: 'rgba(13,13,15,0.72)',
          borderBottom: '1px solid rgba(255,255,255,0.08)',
          flexShrink: 0,
        }}
      >
        {cinematic ? (
          <>
            {/* Physical 3-position C | N | S pill switch */}
            <div
              role="radiogroup"
              aria-label="Cinematic flight mode"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                height: 28,
                padding: 2,
                borderRadius: 8,
                background: '#0d0d0f',
                border: '1px solid rgba(255,255,255,0.10)',
                gap: 2,
              }}
            >
              {(['cine', 'normal', 'sport'] as const).map((m) => {
                const active = cinematicMode === m
                return (
                  <button
                    key={m}
                    type="button"
                    data-fpv-ui=""
                    aria-pressed={active}
                    onClick={() => setCinematicMode(m)}
                    style={{
                      border: 0,
                      borderRadius: 6,
                      height: 22,
                      padding: '0 8px',
                      background: active ? MODE_COLORS[m] : 'transparent',
                      color: active ? (m === 'cine' ? '#fafafa' : '#0d0d0f') : 'rgba(255,255,255,0.6)',
                      fontFamily: FONT,
                      fontSize: 10,
                      fontWeight: 800,
                      letterSpacing: '0.06em',
                      cursor: 'pointer',
                    }}
                  >
                    {m[0]!.toUpperCase()}
                  </button>
                )
              })}
            </div>

            <button
              ref={takeoffBtnRef}
              type="button"
              data-fpv-ui=""
              style={deckBtnStyle}
              onClick={() => {
                if (!session.sim.armed) session.sim.requestTakeoff(1.2)
                else session.sim.requestLand()
              }}
            >
              TAKE OFF
            </button>
            <button
              ref={rthBtnRef}
              type="button"
              data-fpv-ui=""
              style={deckBtnStyle}
              onClick={() => session.sim.toggleRth()}
            >
              RTH
            </button>
            <button
              type="button"
              data-fpv-ui=""
              aria-pressed={gimbalVertical}
              style={{
                ...deckBtnStyle,
                borderColor: gimbalVertical ? ACCENT : 'rgba(255,255,255,0.14)',
                color: gimbalVertical ? ACCENT : '#eef2f6',
              }}
              onClick={() => setGimbalVertical(!gimbalVertical)}
            >
              {gimbalVertical ? '9:16' : '16:9'}
            </button>
            <button
              type="button"
              data-fpv-ui=""
              style={{
                ...deckBtnStyle,
                borderColor: cameraZoom > 1 ? SKY : 'rgba(255,255,255,0.14)',
                color: cameraZoom > 1 ? SKY : '#eef2f6',
              }}
              onClick={cycleZoom}
            >
              {cameraZoom}×
            </button>
            <button
              type="button"
              data-fpv-ui=""
              aria-pressed={recording}
              style={{
                ...deckBtnStyle,
                borderColor: recording ? RED : 'rgba(255,255,255,0.14)',
                color: recording ? RED : '#eef2f6',
                gap: 4,
              }}
              onClick={toggleRecording}
            >
              <span
                style={{
                  width: 6,
                  height: 6,
                  borderRadius: recording ? 1.5 : 999,
                  background: RED,
                }}
              />
              REC
            </button>
          </>
        ) : (
          <>
            {armMode === 'switch' && (
              <button
                ref={armBtnRef}
                type="button"
                data-fpv-ui=""
                style={deckBtnStyle}
                onClick={() => session.toggleArm()}
              >
                ARM
              </button>
            )}
            <button
              type="button"
              data-fpv-ui=""
              style={deckBtnStyle}
              onClick={() => setMode(mode === 'acro' ? 'angle' : 'acro')}
            >
              {mode === 'acro' ? 'ACRO' : 'LVL'}
            </button>
            <button
              ref={flipBtnRef}
              type="button"
              data-fpv-ui=""
              style={deckBtnStyle}
              onClick={() => session.toggleTurtle()}
            >
              FLIP
            </button>
            <button
              type="button"
              data-fpv-ui=""
              style={deckBtnStyle}
              onClick={() => session.reset()}
            >
              RESET
            </button>
            <button
              type="button"
              data-fpv-ui=""
              style={deckBtnStyle}
              onClick={() => setView(view === 'fpv' ? 'chase' : 'fpv')}
            >
              {view === 'fpv' ? 'FPV' : '3RD'}
            </button>
          </>
        )}

        {/* Shared deck utility switches: THUMB / PINCH, Fullscreen, Settings, Land */}
        <button
          type="button"
          data-fpv-ui=""
          aria-pressed={touchGrip === 'pinch'}
          style={{
            ...deckBtnStyle,
            borderColor: touchGrip === 'pinch' ? AMBER : 'rgba(255,255,255,0.14)',
            color: touchGrip === 'pinch' ? AMBER : '#eef2f6',
          }}
          onClick={() => setTouchGrip(touchGrip === 'thumb' ? 'pinch' : 'thumb')}
        >
          {touchGrip === 'pinch' ? 'PINCH' : 'THUMB'}
        </button>

        <button
          type="button"
          data-fpv-ui=""
          aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
          aria-pressed={isFullscreen}
          style={{
            ...deckBtnStyle,
            padding: '0 8px',
            fontSize: 13,
            borderColor: isFullscreen ? ACCENT : 'rgba(255,255,255,0.14)',
            color: isFullscreen ? ACCENT : '#eef2f6',
          }}
          onClick={toggleFullscreen}
        >
          ⛶
        </button>

        {onOpenSettings && (
          <button
            type="button"
            data-fpv-ui=""
            aria-label="Open settings"
            style={{ ...deckBtnStyle, padding: '0 8px', fontSize: 13 }}
            onClick={onOpenSettings}
          >
            ⚙
          </button>
        )}

        {onExit && (
          <button
            type="button"
            data-fpv-ui=""
            style={{
              ...deckBtnStyle,
              borderColor: 'rgba(255,93,93,0.48)',
              color: '#ff9a9a',
            }}
            onClick={onExit}
          >
            Land
          </button>
        )}
      </div>

      {/* Dedicated Horizontal Gimbal Tilt Scroll-Wheel Slider (Cinematic DJI RC-2) */}
      {cinematic && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            padding: '5px 12px',
            borderBottom: '1px solid rgba(255,255,255,0.06)',
            background: 'rgba(12,15,20,0.42)',
            flexShrink: 0,
          }}
        >
          <span style={{ fontSize: 9, fontWeight: 700, letterSpacing: '0.12em', color: 'rgba(255,255,255,0.52)' }}>
            GIMBAL
          </span>
          <span
            ref={gimbalDegRef}
            style={{
              minWidth: 32,
              fontSize: 10,
              fontWeight: 700,
              color: ACCENT,
              fontVariantNumeric: 'tabular-nums',
              textAlign: 'right',
            }}
          >
            0°
          </span>
          <div
            ref={gimbalTrackRef}
            data-fpv-ui=""
            role="slider"
            aria-label="Gimbal pitch wheel"
            aria-valuemin={-90}
            aria-valuemax={60}
            aria-valuenow={0}
            onPointerDown={onGimbalDown}
            onPointerMove={onGimbalMove}
            onPointerUp={onGimbalUp}
            onPointerCancel={onGimbalUp}
            onLostPointerCapture={onGimbalUp}
            style={{
              position: 'relative',
              flex: 1,
              height: 22,
              display: 'flex',
              alignItems: 'center',
              cursor: 'ew-resize',
              touchAction: 'none',
            }}
          >
            {/* Ribbed scroll-wheel groove */}
            <div
              style={{
                position: 'relative',
                width: '100%',
                height: 8,
                borderRadius: 999,
                background:
                  'repeating-linear-gradient(90deg, rgba(255,255,255,0.12) 0px, rgba(255,255,255,0.12) 1px, rgba(8,10,14,0.85) 1px, rgba(8,10,14,0.85) 6px)',
                border: '1px solid rgba(255,255,255,0.14)',
              }}
            >
              {/* 0° level mark at 90/150 = 60% */}
              <span
                style={{
                  position: 'absolute',
                  left: '60%',
                  top: -3,
                  bottom: -3,
                  width: 1.5,
                  background: 'rgba(255,255,255,0.55)',
                  transform: 'translateX(-0.75px)',
                }}
              />
            </div>
            {/* Slider thumb */}
            <div
              ref={gimbalThumbRef}
              style={{
                position: 'absolute',
                left: '60%',
                width: 18,
                height: 14,
                borderRadius: 4,
                background: 'linear-gradient(180deg, #eef2f6 0%, #aeb8c6 100%)',
                border: `1.5px solid ${ACCENT}`,
                boxShadow: '0 2px 8px rgba(0,0,0,0.6)',
                transform: 'translateX(-50%)',
                pointerEvents: 'none',
              }}
            />
          </div>
          <button
            type="button"
            data-fpv-ui=""
            onClick={toggleGimbalDown}
            style={{
              ...deckBtnStyle,
              height: 22,
              padding: '0 7px',
              fontSize: 9,
            }}
          >
            0/-90
          </button>
        </div>
      )}

      {/* Main Dual Gimbal Bay */}
      <div
        ref={deckBodyRef}
        style={{
          flex: 1,
          minHeight: 0,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-evenly',
          gap: 4,
          padding: '6px 8px 4px',
        }}
      >
        <VirtualStick
          side="left"
          size={padSize}
          session={session}
          verticalLabel={leftVert}
          horizontalLabel={leftHoriz}
          centerDetent={leftCenterDetent}
          hoverMark={leftHover}
          showCutThrottle={leftCut}
          visualStyle={cinematic ? 'cinematic' : 'fpv'}
          grip={touchGrip}
          stickLayout={stickLayout}
          positioned={false}
          inDeck
        />

        {/* Center radio chassis badge */}
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 6,
            minWidth: 34,
            pointerEvents: 'none',
          }}
        >
          <span
            style={{
              width: 6,
              height: 6,
              borderRadius: '50%',
              background: ACCENT,
              boxShadow: '0 0 8px rgba(139,92,246,0.75)',
            }}
          />
          <span
            style={{
              writingMode: 'vertical-rl',
              transform: 'rotate(180deg)',
              fontSize: 8,
              fontWeight: 700,
              letterSpacing: '0.16em',
              color: 'rgba(255,255,255,0.34)',
              whiteSpace: 'nowrap',
            }}
          >
            {cinematic ? 'DJI RC-2 · N249G' : `FPV RADIO · ${isMode2 ? 'MODE 2' : 'MODE 1'}`}
          </span>
          <span
            style={{
              fontSize: 8,
              fontWeight: 700,
              letterSpacing: '0.1em',
              padding: '2px 5px',
              borderRadius: 4,
              border: `1px solid ${touchGrip === 'pinch' ? 'rgba(255,200,87,0.45)' : 'rgba(255,255,255,0.14)'}`,
              color: touchGrip === 'pinch' ? AMBER : 'rgba(255,255,255,0.52)',
            }}
          >
            {touchGrip === 'pinch' ? 'PINCH' : isMode2 ? 'M2' : 'M1'}
          </span>
        </div>

        <VirtualStick
          side="right"
          size={padSize}
          session={session}
          verticalLabel={rightVert}
          horizontalLabel={rightHoriz}
          centerDetent={rightCenterDetent}
          hoverMark={rightHover}
          showCutThrottle={rightCut}
          visualStyle={cinematic ? 'cinematic' : 'fpv'}
          grip={touchGrip}
          stickLayout={stickLayout}
          positioned={false}
          inDeck
        />
      </div>
    </div>
  )
}

/**
 * Multi-touch on-screen dual virtual joysticks for landscape / overlay mode
 * (uses the same FPV CNC Hall Gimbal vs DJI RC-2 joystick with thumb & pinch support).
 */
export function TouchControls({ session, enabled }: { session: FlightSession; enabled: boolean }) {
  const rootRef = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ w: 800, h: 600 })
  const flipBtnRef = useRef<HTMLButtonElement>(null)
  const armBtnRef = useRef<HTMLButtonElement>(null)

  const profile = useFpv((s) => activeProfile(s))
  const throttleCurve = useFpv((s) => activeThrottle(s))
  const batterySag = useFpv((s) => s.batterySag)
  const stickLayout = useFpv((s) => s.stickLayout)
  const throttleSpring = useFpv((s) => s.touchThrottleSpring)
  const touchGrip = useFpv((s) => s.touchGrip)
  const setTouchGrip = useFpv((s) => s.setTouchGrip)
  const armMode = useFpv((s) => s.armMode)
  const mode = useFpv((s) => s.mode)
  const view = useFpv((s) => s.view)
  const setMode = useFpv((s) => s.setMode)
  const setView = useFpv((s) => s.setView)

  useEffect(() => {
    const el = rootRef.current
    if (!el) return
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setSize({ w: entry.contentRect.width, h: entry.contentRect.height })
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [enabled])

  // Highlight FLIP (when inverted or crashed) and ARM (when armed) without React re-renders.
  useAnimationFrame(() => {
    if (!enabled) return
    const sim = session.sim
    if (flipBtnRef.current) {
      const up = rotate(upScratch, sim.state.attitude, WORLD_UP)
      const needsFlip = Boolean(sim.crash) || up.y < 0.35 || sim.turtle
      flipBtnRef.current.style.borderColor = needsFlip ? AMBER : 'rgba(255,255,255,0.18)'
      flipBtnRef.current.style.color = needsFlip ? AMBER : '#ffffff'
    }
    if (armBtnRef.current) {
      armBtnRef.current.style.borderColor = sim.armed ? ACCENT : 'rgba(255,255,255,0.18)'
      armBtnRef.current.style.color = sim.armed ? ACCENT : '#ffffff'
      setText(armBtnRef.current, sim.armed ? 'DISARM' : 'ARM')
    }
  })

  if (!enabled) return null

  const cinematic = profile.category === 'cinematic'
  const padSize = Math.round(clamp(Math.min(size.w, size.h) * 0.3, 114, 156))
  const hoverOutput = hoverThrottleForBattery(profile, session.sim.battery.soc, batterySag)
  const hover =
    cinematic || hoverOutput > throttleCurve.limit ? null : stickForThrottle(hoverOutput, throttleCurve)
  const isMode2 = stickLayout === 'mode2'

  const leftVert = cinematic ? (isMode2 ? 'ALT' : 'FWD') : isMode2 ? 'THR' : 'PITCH'
  const rightVert = cinematic ? (isMode2 ? 'FWD' : 'ALT') : isMode2 ? 'PITCH' : 'THR'
  const leftHoriz = 'YAW'
  const rightHoriz = cinematic ? 'STRAFE' : 'ROLL'

  const leftCenterDetent = cinematic || !isMode2 || throttleSpring === 'center'
  const rightCenterDetent = cinematic || isMode2 || throttleSpring === 'center'
  const leftHover = !cinematic && isMode2 ? hover : null
  const rightHover = !cinematic && !isMode2 ? hover : null
  const leftCut = !cinematic && isMode2 && throttleSpring === 'held'
  const rightCut = !cinematic && !isMode2 && throttleSpring === 'held'

  // On narrow screens, place the FPV action bar cleanly above the sticks so it never overlaps them.
  const gapBetweenSticks = size.w - 2 * padSize - 36
  const stackAboveSticks = gapBetweenSticks < 320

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
        fontFamily: FONT,
      }}
    >
      <VirtualStick
        side="left"
        size={padSize}
        session={session}
        verticalLabel={leftVert}
        horizontalLabel={leftHoriz}
        centerDetent={leftCenterDetent}
        hoverMark={leftHover}
        showCutThrottle={leftCut}
        visualStyle={cinematic ? 'cinematic' : 'fpv'}
        grip={touchGrip}
        stickLayout={stickLayout}
        positioned
      />
      <VirtualStick
        side="right"
        size={padSize}
        session={session}
        verticalLabel={rightVert}
        horizontalLabel={rightHoriz}
        centerDetent={rightCenterDetent}
        hoverMark={rightHover}
        showCutThrottle={rightCut}
        visualStyle={cinematic ? 'cinematic' : 'fpv'}
        grip={touchGrip}
        stickLayout={stickLayout}
        positioned
      />

      {!cinematic && (
        <div
          style={{
            position: 'absolute',
            left: '50%',
            transform: 'translateX(-50%)',
            bottom: stackAboveSticks
              ? `calc(max(16px, env(safe-area-inset-bottom) + 10px) + ${padSize + 14}px)`
              : 'max(18px, calc(env(safe-area-inset-bottom) + 12px))',
            display: 'flex',
            flexWrap: 'wrap',
            justifyContent: 'center',
            alignItems: 'center',
            gap: 6,
            maxWidth: 'calc(100vw - 24px)',
            pointerEvents: 'none',
          }}
        >
          <button type="button" data-fpv-ui="" style={pillStyle} onClick={() => session.reset()}>
            RESET
          </button>
          <button
            ref={flipBtnRef}
            type="button"
            data-fpv-ui=""
            style={pillStyle}
            onClick={() => session.toggleTurtle()}
          >
            FLIP
          </button>
          {armMode === 'switch' && (
            <button
              ref={armBtnRef}
              type="button"
              data-fpv-ui=""
              style={pillStyle}
              onClick={() => session.toggleArm()}
            >
              ARM
            </button>
          )}
          <button
            type="button"
            data-fpv-ui=""
            style={pillStyle}
            onClick={() => setMode(mode === 'acro' ? 'angle' : 'acro')}
          >
            {mode === 'acro' ? 'ACRO' : 'LVL'}
          </button>
          <button
            type="button"
            data-fpv-ui=""
            style={pillStyle}
            onClick={() => setView(view === 'fpv' ? 'chase' : 'fpv')}
          >
            {view === 'fpv' ? 'FPV' : '3RD'}
          </button>
          <button
            type="button"
            data-fpv-ui=""
            aria-pressed={touchGrip === 'pinch'}
            style={{
              ...pillStyle,
              borderColor: touchGrip === 'pinch' ? AMBER : 'rgba(255,255,255,0.18)',
              color: touchGrip === 'pinch' ? AMBER : '#ffffff',
            }}
            onClick={() => setTouchGrip(touchGrip === 'thumb' ? 'pinch' : 'thumb')}
          >
            {touchGrip === 'pinch' ? 'PINCH' : 'THUMB'}
          </button>
        </div>
      )}
    </div>
  )
}
