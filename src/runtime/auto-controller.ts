import { useEffect } from 'react'
import { listGamepads } from '../input'
import { useFpv } from '../store'

/**
 * Pick a calibrated controller automatically. The chosen pad index is not
 * persisted (indices change between visits), so without this a pilot who
 * calibrated in one page flies on the keyboard in the next. Chrome only
 * reports a pad after its first button press, hence the polling.
 */
export function useAutoController(): void {
  useEffect(() => {
    const pick = () => {
      const { padIndex, calibrations, setPadIndex } = useFpv.getState()
      const connected = listGamepads()
      // Keep any connected choice, calibrated or not (it may be about to be calibrated).
      if (padIndex !== null && connected.some((p) => p.index === padIndex)) return
      const next = connected.find((p) => calibrations[p.id])?.index ?? null
      if (next !== padIndex) setPadIndex(next)
    }
    pick()
    const timer = window.setInterval(pick, 1000)
    window.addEventListener('gamepadconnected', pick)
    window.addEventListener('gamepaddisconnected', pick)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('gamepadconnected', pick)
      window.removeEventListener('gamepaddisconnected', pick)
    }
  }, [])
}
