import { useThree } from '@react-three/fiber'
import { useEffect } from 'react'

/**
 * The viewer's FrameLimiter draws on a 20 ms grid (a new frame once 20 ms of
 * wall time have passed since its last one); a frame of ours stays short of
 * the next grid step, so the limiter's timestamps always move time forward.
 */
const LIMITER_STEP = 0.02
const BELOW_NEXT_STEP = LIMITER_STEP - 0.0005

/**
 * Display-rate frames while flying. The Pascal viewer draws through a
 * FrameLimiter capped at 50 fps (the Editor does not forward the viewer's
 * `maxFps`), which judders against 120/144 Hz screens and adds up to 20 ms of
 * lag — fine for editing, wrong for FPV.
 *
 * The limiter keeps running: this fills in the refreshes it skips, one
 * `advance` per display frame, never two. Each rAF (queued after the
 * limiter's, so it runs second in a refresh) looks at R3F's clock: if the
 * limiter just drew, it takes that frame's time as its base and stands down;
 * otherwise it draws at base + the wall time since, capped below the
 * limiter's next grid step so time never runs backwards.
 *
 * Pausing the limiter instead (the public `renderPaused` flag) would also
 * reach display rate, but plugins read `renderPaused` as "the scene is
 * frozen": the Environment's birds, water, weather and lighthouse stopped
 * for the whole flight.
 */
export function FrameBooster() {
  const advance = useThree((s) => s.advance)
  const clock = useThree((s) => s.clock)

  useEffect(() => {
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
    return () => cancelAnimationFrame(raf)
  }, [advance, clock])

  return null
}
