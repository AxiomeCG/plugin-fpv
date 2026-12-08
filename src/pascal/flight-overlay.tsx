'use client'

import { useEffect, useRef } from 'react'
import { DroneHud } from '../hud/drone-hud'
import { ControllerDeck, useMobileDeckMode, useTouchEnabled } from '../hud/touch-controls'
import { useFlight } from './flight-store'

const OVERLAY_Z = 2147483640

const PILL_SURFACE = {
  background: 'rgba(13, 13, 15, 0.88)',
  border: '1px solid rgba(255, 255, 255, 0.10)',
  backdropFilter: 'blur(14px)',
  WebkitBackdropFilter: 'blur(14px)',
  boxShadow: '0 8px 28px rgba(0, 0, 0, 0.48)',
  color: '#e4e4e7',
} as const

/**
 * Full-screen flight overlay mounted directly by `PascalFlight` into `document.body`
 * while flying so any Pascal host (lab or community editor) gets HUD, portrait
 * ControllerDeck, Land pill, and startup error feedback without custom boilerplate.
 */
export function FlightOverlay() {
  const phase = useFlight((s) => s.phase)
  const session = useFlight((s) => s.session)
  const error = useFlight((s) => s.error)
  const land = useFlight((s) => s.land)
  const setError = useFlight((s) => s.setError)

  const touchActive = useTouchEnabled()
  const mobileDeck = useMobileDeckMode(touchActive)
  const dialogRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (phase !== 'flying') return
    const focusDialog = () => dialogRef.current?.focus({ preventScroll: true })
    focusDialog()
    const raf = requestAnimationFrame(focusDialog)
    return () => cancelAnimationFrame(raf)
  }, [phase])

  if (phase !== 'flying' && !error) return null

  return (
    <div
      ref={dialogRef}
      data-fpv-ui=""
      data-fpv-flight-dialog={phase === 'flying' ? '' : undefined}
      role={phase === 'flying' ? 'dialog' : undefined}
      aria-modal={phase === 'flying' ? true : undefined}
      aria-label={phase === 'flying' ? 'FPV Flight' : undefined}
      tabIndex={phase === 'flying' ? -1 : undefined}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: OVERLAY_Z,
        pointerEvents: 'none',
        touchAction: phase === 'flying' ? 'none' : undefined,
        overscrollBehavior: 'none',
        outline: 'none',
        display: 'flex',
        flexDirection: 'column',
        fontFamily: 'ui-sans-serif, system-ui, -apple-system, sans-serif',
        color: '#fafafa',
      }}
    >
      {phase === 'flying' && (
        <>
          <div
            style={{
              position: 'relative',
              ...(mobileDeck ? { height: '54dvh', flexShrink: 0 } : { flex: 1, minHeight: 0 }),
              pointerEvents: 'none',
            }}
          >
            {session ? (
              <DroneHud session={session} deckMode={mobileDeck} />
            ) : (
              <div
                style={{
                  ...PILL_SURFACE,
                  position: 'absolute',
                  top: 'max(14px, env(safe-area-inset-top))',
                  left: '50%',
                  transform: 'translateX(-50%)',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 8,
                  padding: '6px 14px',
                  borderRadius: 999,
                  fontSize: 12,
                  fontWeight: 500,
                }}
              >
                <span
                  style={{
                    width: 7,
                    height: 7,
                    borderRadius: 999,
                    background: '#8b5cf6',
                    boxShadow: '0 0 8px rgba(139, 92, 246, 0.85)',
                  }}
                />
                <span>Preparing flight space…</span>
              </div>
            )}

            {!mobileDeck && (
              <button
                type="button"
                data-fpv-ui=""
                onClick={land}
                aria-label="Land drone"
                style={{
                  ...PILL_SURFACE,
                  position: 'absolute',
                  pointerEvents: 'auto',
                  touchAction: 'none',
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 8,
                  height: 34,
                  padding: touchActive ? '0 12px' : '0 10px 0 13px',
                  borderRadius: 999,
                  fontSize: 12,
                  fontWeight: 600,
                  letterSpacing: '0.01em',
                  ...(touchActive
                    ? {
                        top: 'calc(max(10px, env(safe-area-inset-top)) + 42px)',
                        right: 'max(12px, env(safe-area-inset-right))',
                      }
                    : {
                        right: 16,
                        bottom: 16,
                      }),
                }}
              >
                <span>Land</span>
                {!touchActive && (
                  <kbd
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      height: 20,
                      padding: '0 6px',
                      borderRadius: 5,
                      background: '#27272a',
                      border: '1px solid rgba(255, 255, 255, 0.08)',
                      color: '#9f9faa',
                      fontSize: 10,
                      fontWeight: 600,
                      fontFamily: 'ui-monospace, SFMono-Regular, monospace',
                    }}
                  >
                    Esc
                  </kbd>
                )}
              </button>
            )}
          </div>

          {mobileDeck && (
            <div style={{ flex: 1, minHeight: 0, pointerEvents: 'auto' }}>
              {session ? (
                <ControllerDeck session={session} onExit={land} />
              ) : (
                <div
                  data-fpv-ui=""
                  style={{
                    display: 'flex',
                    height: '100%',
                    width: '100%',
                    alignItems: 'center',
                    justifyContent: 'center',
                    background: '#0d0d0f',
                    borderTop: '1px solid rgba(255,255,255,0.08)',
                  }}
                >
                  <button
                    type="button"
                    data-fpv-ui=""
                    onClick={land}
                    style={{
                      ...PILL_SURFACE,
                      cursor: 'pointer',
                      height: 36,
                      padding: '0 16px',
                      borderRadius: 999,
                      fontSize: 12,
                      fontWeight: 600,
                    }}
                  >
                    Land · Esc
                  </button>
                </div>
              )}
            </div>
          )}
        </>
      )}

      {phase !== 'flying' && error && (
        <div
          role="alert"
          data-fpv-ui=""
          style={{
            position: 'fixed',
            bottom: 20,
            left: '50%',
            transform: 'translateX(-50%)',
            pointerEvents: 'auto',
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            maxWidth: 'min(420px, calc(100vw - 32px))',
            padding: '10px 12px 10px 14px',
            borderRadius: 12,
            background: '#18181b',
            border: '1px solid rgba(255, 255, 255, 0.12)',
            boxShadow: '0 12px 32px rgba(0, 0, 0, 0.55)',
            color: '#fafafa',
            fontSize: 12.5,
            lineHeight: 1.4,
          }}
        >
          <span
            style={{
              width: 8,
              height: 8,
              borderRadius: 999,
              background: '#ef4444',
              flexShrink: 0,
            }}
          />
          <span style={{ flex: 1 }}>{error}</span>
          <button
            type="button"
            data-fpv-ui=""
            onClick={() => setError(null)}
            aria-label="Dismiss flight error"
            style={{
              border: 0,
              background: '#27272a',
              color: '#e4e4e7',
              borderRadius: 6,
              width: 22,
              height: 22,
              display: 'grid',
              placeItems: 'center',
              cursor: 'pointer',
              fontSize: 12,
              flexShrink: 0,
            }}
          >
            ✕
          </button>
        </div>
      )}
    </div>
  )
}
