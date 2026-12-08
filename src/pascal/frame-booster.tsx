import * as viewerPkg from '@pascal-app/viewer'
import { useFrame, useThree } from '@react-three/fiber'
import { useEffect } from 'react'

/**
 * The viewer's FrameLimiter draws on a 20 ms grid (a new frame once 20 ms of
 * wall time have passed since its last one); a frame of ours stays short of
 * the next grid step, so the limiter's timestamps always move time forward.
 */
const LIMITER_STEP = 0.02
const BELOW_NEXT_STEP = LIMITER_STEP - 0.0005
const FLIGHT_MAX_FPS = 120
const DEFAULT_HOST_MAX_FPS = 50

export type ViewerEngineFrameHandle = {
  holdFrames?: (reason?: string) => () => void
  requestFrame?: (reason?: string) => void
  setMaxFps?: (fps: number) => void
}

type ViewerExtras = {
  holdViewerFrames?: (reason?: string) => () => void
  useViewerEngine?: () => ViewerEngineFrameHandle | null
  useViewer?: {
    getState?: () => { softwareRenderer?: boolean }
  }
}

/**
 * Keep Pascal's on-demand `ViewerEngine` drawing continuously for flight while
 * unlocking its 50 fps cap on hardware GPUs. Returns `managedByViewerEngine: false`
 * on legacy `FrameLimiter`-only hosts that do not expose `ViewerEngine` or
 * `holdViewerFrames`.
 */
export function attachViewerFrameHold({
  engine,
  holdViewerFrames,
  softwareRenderer = false,
}: {
  engine: ViewerEngineFrameHandle | null | undefined
  holdViewerFrames?: ((reason?: string) => () => void) | undefined
  softwareRenderer?: boolean
}): { managedByViewerEngine: boolean; release: () => void } {
  const cleanups: Array<() => void> = []
  let managedByViewerEngine = false

  if (typeof holdViewerFrames === 'function') {
    cleanups.push(holdViewerFrames('fpv'))
    managedByViewerEngine = true
  }
  if (typeof engine?.holdFrames === 'function') {
    cleanups.push(engine.holdFrames('fpv'))
    managedByViewerEngine = true
  }
  if (engine) {
    managedByViewerEngine = true
    if (!softwareRenderer && typeof engine.setMaxFps === 'function') {
      engine.setMaxFps(FLIGHT_MAX_FPS)
      cleanups.push(() => engine.setMaxFps?.(DEFAULT_HOST_MAX_FPS))
    }
  }

  let released = false
  return {
    managedByViewerEngine,
    release: () => {
      if (released) return
      released = true
      for (const cleanup of cleanups.reverse()) cleanup()
    },
  }
}

/**
 * Display-rate frames while flying:
 * - On `ViewerEngine` hosts (current Pascal editor & mobile), acquires a global
 *   frame hold (`holdViewerFrames` + `engine.holdFrames`) and raises the engine
 *   cap to 120 fps on hardware GPUs so on-demand rest never freezes physics or
 *   rendering when virtual sticks are touched outside the canvas element.
 * - On legacy R3F `FrameLimiter` hosts, fills in refreshes between 50 fps steps
 *   with `advance(next)` without pausing `renderPaused`.
 */
export function FrameBooster() {
  const advance = useThree((s) => s.advance)
  const clock = useThree((s) => s.clock)
  const viewerExtras = viewerPkg as unknown as ViewerExtras
  const engine = viewerExtras.useViewerEngine?.() ?? null

  useFrame(({ invalidate }) => {
    invalidate()
  })

  useEffect(() => {
    const softwareRenderer = Boolean(viewerExtras.useViewer?.getState?.()?.softwareRenderer)
    const { managedByViewerEngine, release } = attachViewerFrameHold({
      engine,
      holdViewerFrames: viewerExtras.holdViewerFrames,
      softwareRenderer,
    })

    if (managedByViewerEngine) {
      return release
    }

    let base = { time: clock.elapsedTime, wall: performance.now() }
    let lastDrawn = clock.elapsedTime
    let raf = 0
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick)
      const time = clock.elapsedTime
      if (time !== lastDrawn) {
        // The limiter drew this refresh: follow its clock, draw nothing more.
        base = { time, wall: now }
        lastDrawn = time
        return
      }
      const next = base.time + Math.min((now - base.wall) / 1000, BELOW_NEXT_STEP)
      if (next <= time) return
      advance(next)
      lastDrawn = clock.elapsedTime
    }
    raf = requestAnimationFrame(tick)
    return () => {
      cancelAnimationFrame(raf)
      release()
    }
  }, [advance, clock, engine, viewerExtras])

  return null
}
