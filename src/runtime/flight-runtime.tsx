import { useThree } from '@react-three/fiber'
import { useEffect, useMemo } from 'react'
import { FisheyePass } from '../camera/fisheye-pass'
import { DroneModel } from '../fx/drone-model'
import type { FlightWorld } from '../flight'
import { activeProfile, useFpv } from '../store'
import { useFlightKeys, useFlightLoop } from './flight-loop'
import { FlightSession, type Spawn } from './session'

export type FlightRuntimeProps = {
  world: FlightWorld | null
  spawn: Spawn
  /** Receives the live session (for HUDs / telemetry outside the canvas). */
  onSession?: (session: FlightSession | null) => void
  /** Hold the sim (disarmed, frozen) while e.g. a calibration dialog is open. */
  paused?: boolean
  /**
   * Render through the FPV lens (fisheye + speed blur). WebGL hosts only, and
   * only where this runtime owns the frame: a host with its own
   * post-processing (the Pascal viewer) must leave it off.
   */
  lens?: boolean
  /** Base URL for cinematic 3D model GLBs (defaults to `/models/dji-mini-4-pro`). */
  modelBaseUrl?: string
}

/**
 * Standalone flight inside an R3F canvas the page owns (the lab sandbox):
 * one session at `spawn`, keyboard shared with the page, optional FPV lens.
 * The Pascal editor uses `PascalFlight` instead, which takes the host's
 * camera, keyboard and frame loop for the duration of a flight.
 */
export function FlightRuntime({ world, spawn, onSession, paused = false, lens = false, modelBaseUrl }: FlightRuntimeProps) {
  const webgl = useThree((s) => (s.gl as { isWebGLRenderer?: boolean }).isWebGLRenderer === true)
  const session = useMemo(() => new FlightSession(activeProfile(useFpv.getState()), spawn), [spawn])

  useEffect(() => {
    onSession?.(session)
    return () => onSession?.(null)
  }, [session, onSession])

  useFlightKeys(session, { paused })
  useFlightLoop(session, world, paused)

  return (
    <>
      <DroneModel session={session} modelBaseUrl={modelBaseUrl} />
      {lens && webgl ? <FisheyePass session={session} /> : null}
    </>
  )
}
