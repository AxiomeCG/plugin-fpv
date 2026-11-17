import { useEffect, useRef } from 'react'

/** Run `fn(dt)` every animation frame while mounted. */
export function useAnimationFrame(fn: (dt: number) => void): void {
  const latest = useRef(fn)
  latest.current = fn
  useEffect(() => {
    let raf = 0
    let last = performance.now()
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick)
      latest.current((now - last) / 1000)
      last = now
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [])
}
