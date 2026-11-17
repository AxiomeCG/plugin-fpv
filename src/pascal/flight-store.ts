import { create } from 'zustand'
import type { FlightSession } from '../runtime/session'

export type FlightPhase = 'idle' | 'flying'

/**
 * Whether the editor is in a flight, and the live session while it is. The
 * in-canvas `PascalFlight` owns the session; host UI (HUD, a Fly button)
 * reads it from here, outside the canvas.
 */
export type FlightStore = {
  phase: FlightPhase
  session: FlightSession | null
  /** Last reason a flight could not start or ended abnormally. */
  error: string | null
  takeOff(): void
  land(): void
  setSession(session: FlightSession | null): void
  setError(error: string | null): void
}

export const useFlight = create<FlightStore>()((set) => ({
  phase: 'idle',
  session: null,
  error: null,
  takeOff: () => set({ phase: 'flying', error: null }),
  land: () => set({ phase: 'idle' }),
  setSession: (session) => {
    set({ session })
    // Dev handle for poking the live sim from the console: `__fpv.sim.state`.
    if (process.env.NODE_ENV !== 'production') (window as { __fpv?: FlightSession | null }).__fpv = session
  },
  setError: (error) => set({ error }),
}))
