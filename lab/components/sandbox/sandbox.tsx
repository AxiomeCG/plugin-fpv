'use client'

import {
  ControllerDeck,
  DroneHud,
  type FlightSession,
  FlightRuntime,
  type FlightWorld,
  GlassShards,
  NextGateMarker,
  RaceTracker,
  useAutoController,
  useFpv,
  useFullscreen,
  useMobileDeckMode,
  useTouchEnabled,
} from '@pascal-app/plugin-fpv'
import { Canvas } from '@react-three/fiber'
import { useCallback, useEffect, useRef, useState } from 'react'
import { ACESFilmicToneMapping } from 'three'
import { CalibrationDialog, type CalibrationView } from './calibration-dialog'
import { MAPS, mapById } from './maps'
import { MapMeshes } from './room'
import { SettingsPanel } from './settings-panel'
import { TelemetryGraph } from './telemetry-graph'

const MAP_KEY = 'pascal-fpv-lab-map'

/** `?map=` first (demo links), else the last map this browser flew, else the hall. */
function initialMap(): string {
  const fromUrl = new URLSearchParams(window.location.search).get('map')
  if (fromUrl && MAPS.some((m) => m.id === fromUrl)) return fromUrl
  try {
    return localStorage.getItem(MAP_KEY) ?? MAPS[0]!.id
  } catch {
    return MAPS[0]!.id
  }
}

function defaultPanelOpen(): boolean {
  if (typeof window === 'undefined') return true
  return !(window.innerWidth <= 800 || window.matchMedia('(pointer: coarse)').matches)
}

export default function Sandbox() {
  useAutoController()
  const labRef = useRef<HTMLElement>(null)
  const [world, setWorld] = useState<FlightWorld | null>(null)
  const [session, setSession] = useState<FlightSession | null>(null)
  const [panelOpen, setPanelOpen] = useState(defaultPanelOpen)
  const [calibrating, setCalibrating] = useState<CalibrationView | null>(null)
  const [mapId, setMapId] = useState(initialMap)
  const padIndex = useFpv((s) => s.padIndex)
  const touchActive = useTouchEnabled()
  const deckMode = useMobileDeckMode(touchActive)
  useFullscreen(labRef)
  const map = mapById(mapId)

  const onSession = useCallback((next: FlightSession | null) => {
    setSession(next)
    // Dev handle for poking the live sim from the console: `__fpv.sim.state`.
    if (process.env.NODE_ENV !== 'production') (window as { __fpv?: FlightSession | null }).__fpv = next
  }, [])

  // Each map flies with its airframe; a course gets lap timing.
  useEffect(() => {
    if (map.profileId) useFpv.getState().setProfile(map.profileId)
  }, [map])
  useEffect(() => {
    if (!session) return
    session.race = map.gates ? new RaceTracker(map.gates) : null
    return () => {
      session.race = null
    }
  }, [session, map])

  const chooseMap = (id: string) => {
    setMapId(id)
    try {
      localStorage.setItem(MAP_KEY, id)
    } catch {
      // Not remembered; still switches.
    }
  }

  return (
    <main ref={labRef} className="lab" data-panel={panelOpen ? 'open' : 'closed'}>
      <div className={deckMode ? 'viewport deck' : 'viewport'}>
        <div className="canvas-stage">
          <Canvas
            shadows
            dpr={[1, 2]}
            gl={{
              antialias: true,
              powerPreference: 'high-performance',
              toneMapping: ACESFilmicToneMapping,
              toneMappingExposure: 1.05,
            }}
            camera={{ near: 0.01, far: 600 }}
          >
            <color attach="background" args={[map.background]} />
            {map.fog && <fog attach="fog" args={[map.background, ...map.fog]} />}
            <MapMeshes key={map.id} map={map} onWorld={setWorld} />
            <GlassShards />
            <NextGateMarker session={session} />
            {/* Sticks and switches move during calibration: never with the motors live. */}
            <FlightRuntime world={world} spawn={map.spawn} onSession={onSession} paused={calibrating !== null} lens />
          </Canvas>
          {session && <DroneHud session={session} deckMode={deckMode} />}
          <button
            type="button"
            data-fpv-ui=""
            className="panel-toggle"
            onClick={() => setPanelOpen((o) => !o)}
            aria-expanded={panelOpen}
          >
            {panelOpen ? 'Hide' : 'Settings'}
          </button>
        </div>
        {deckMode && session && (
          <div className="deck-slot">
            <ControllerDeck session={session} onOpenSettings={() => setPanelOpen(true)} />
          </div>
        )}
      </div>
      {panelOpen && (
        <aside className="panel" data-fpv-ui="" aria-label="Flight settings">
          <div className="panel-head">
            <h1>Drone Lab</h1>
            <button type="button" className="panel-close" onClick={() => setPanelOpen(false)} aria-label="Close settings">
              ✕
            </button>
          </div>
          <section className="card">
            <h2>Map</h2>
            <div className="map-grid" role="radiogroup" aria-label="Map">
              {MAPS.map((m) => (
                <button key={m.id} type="button" aria-pressed={m.id === map.id} onClick={() => chooseMap(m.id)}>
                  {m.label}
                </button>
              ))}
            </div>
            <p className="muted">{map.description}</p>
          </section>
          <SettingsPanel session={session} onCalibrate={setCalibrating} />
          {session && <TelemetryGraph session={session} />}
        </aside>
      )}
      {calibrating && padIndex !== null && (
        <CalibrationDialog padIndex={padIndex} view={calibrating} onClose={() => setCalibrating(null)} />
      )}
    </main>
  )
}
