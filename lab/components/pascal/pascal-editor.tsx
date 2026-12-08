'use client'

import '@/lib/bootstrap'
import { emitter, sceneRegistry, useScene } from '@pascal-app/core'
import { Editor, type SceneGraph } from '@pascal-app/editor'
import {
  activeProfile,
  CINEMATIC_PROFILES,
  type CinematicMode,
  ControllerDeck,
  DroneHud,
  FPV_PROFILES,
  listGamepads,
  useAutoController,
  useFpv,
  useMobileDeckMode,
  useTouchEnabled,
} from '@pascal-app/plugin-fpv'
import { FPV_UI_ATTRIBUTE, IMMERSIVE_Z, PascalFlight, useFlight } from '@pascal-app/plugin-fpv/pascal'
import { useThree } from '@react-three/fiber'
import { useCallback, useEffect, useMemo, useRef } from 'react'
import { Euler, Vector3 } from 'three'
import { type CameraPose, mapById, PASCAL_MAPS, type PascalMap, type StartPose } from './maps'

/** Which map: `?map=<id>` (a full reload per map keeps the editor's state honest). */
function currentMap(): PascalMap {
  return mapById(new URLSearchParams(window.location.search).get('map'))
}

/**
 * A pose behind the project's spawn point, looking the way it faces — read
 * from the spawn's rendered object, as the editor's walkthrough does. Null
 * until the spawn node has mounted.
 */
function spawnPose(): CameraPose | null {
  for (const id of sceneRegistry.byType.spawn ?? []) {
    const object = sceneRegistry.nodes.get(id)
    if (!object) continue
    object.updateWorldMatrix(true, false)
    const p = object.getWorldPosition(new Vector3())
    const yaw = new Euler().setFromRotationMatrix(object.matrixWorld, 'YXZ').y
    const fx = -Math.sin(yaw)
    const fz = -Math.cos(yaw)
    return { target: [p.x, p.y + 0.3, p.z], position: [p.x - fx * 3, p.y + 1.6, p.z - fz * 3] }
  }
  return null
}

/**
 * Put the orbit camera on the map's start pose once the controls exist, so
 * "Fly from here" takes off somewhere interesting (under the orbit target).
 * `'spawn'` waits (up to 10 s) for the project's spawn point to mount.
 */
function ApplyCameraPose({ pose }: { pose: { current: StartPose | null } }) {
  const controls = useThree((s) => s.controls)
  const applied = useRef(false)
  useEffect(() => {
    if (!controls || applied.current || !pose.current) return
    const start = pose.current
    const apply = (p: CameraPose) => {
      applied.current = true
      emitter.emit('camera-controls:apply-pose', { ...p, projection: 'perspective' })
    }
    if (start !== 'spawn') {
      apply(start)
      return
    }
    const until = performance.now() + 10_000
    const timer = window.setInterval(() => {
      const p = spawnPose()
      if (p) apply(p)
      if (p || performance.now() > until) window.clearInterval(timer)
    }, 200)
    return () => window.clearInterval(timer)
  }, [controls, pose])
  return null
}

/** Disposable scene: edits live until reload. */
async function discard(): Promise<void> {}

const UI = { [FPV_UI_ATTRIBUTE]: '' }

// Dev handle for inspecting the live scene from the console.
if (process.env.NODE_ENV !== 'production' && typeof window !== 'undefined') {
  Object.assign(window, { __sceneRegistry: sceneRegistry, __useScene: useScene })
}

function FlyButton({ map }: { map: PascalMap }) {
  const takeOff = useFlight((s) => s.takeOff)
  const error = useFlight((s) => s.error)
  const settings = useFpv()
  const profile = activeProfile(settings)
  const cinematic = profile.category === 'cinematic'
  const pad = settings.padIndex !== null ? listGamepads().find((p) => p.index === settings.padIndex) : undefined
  return (
    <div className="fixed bottom-5 left-1/2 z-50 flex max-w-[calc(100vw-16px)] -translate-x-1/2 flex-wrap items-center justify-center gap-2 rounded-2xl border border-border bg-sidebar/90 p-2 shadow-lg backdrop-blur">
      <select
        aria-label="Map"
        title={map.credit ? `${map.description}\n\n${map.credit}` : map.description}
        className="h-9 rounded-lg border border-border bg-background px-2 text-xs"
        value={map.id}
        onChange={(e) => {
          window.location.search = `?map=${encodeURIComponent(e.currentTarget.value)}`
        }}
      >
        {(['demo', 'community'] as const).map((group) => (
          <optgroup key={group} label={group === 'demo' ? 'Demos' : 'Community (editor.pascal.app)'}>
            {PASCAL_MAPS.filter((m) => m.group === group).map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
      <select
        aria-label="Airframe"
        className="h-9 rounded-lg border border-border bg-background px-2 text-xs"
        value={profile.id}
        onChange={(e) => settings.setProfile(e.currentTarget.value)}
      >
        <optgroup label="FPV Drones">
          {FPV_PROFILES.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label}
            </option>
          ))}
        </optgroup>
        <optgroup label="Cinematic Drones">
          {CINEMATIC_PROFILES.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label}
            </option>
          ))}
        </optgroup>
      </select>
      {cinematic ? (
        <select
          aria-label="Cinematic flight mode"
          className="h-9 rounded-lg border border-border bg-background px-2 text-xs"
          value={settings.cinematicMode}
          onChange={(e) => settings.setCinematicMode(e.currentTarget.value as CinematicMode)}
        >
          <option value="cine">Cine (6 m/s)</option>
          <option value="normal">Normal (12 m/s)</option>
          <option value="sport">Sport (16 m/s)</option>
        </select>
      ) : (
        <select
          aria-label="Flight mode"
          className="h-9 rounded-lg border border-border bg-background px-2 text-xs"
          value={settings.mode}
          onChange={(e) => settings.setMode(e.currentTarget.value as 'angle' | 'acro')}
        >
          <option value="angle">Level (self-level)</option>
          <option value="acro">Acro (rate)</option>
        </select>
      )}
      <select
        aria-label="View"
        className="h-9 rounded-lg border border-border bg-background px-2 text-xs"
        value={settings.view}
        onChange={(e) => settings.setView(e.currentTarget.value as 'fpv' | 'chase')}
      >
        <option value="fpv">{cinematic ? 'Camera view' : 'FPV view'}</option>
        <option value="chase">3rd person (V)</option>
      </select>
      <button
        type="button"
        className="h-9 rounded-lg bg-primary px-4 font-medium text-primary-foreground text-sm hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        onClick={(e) => {
          e.currentTarget.blur()
          takeOff()
        }}
      >
        Fly from here
      </button>
      <span className="max-w-40 truncate px-1 text-muted-foreground text-xs" title={pad?.id}>
        {pad ? `🎮 ${pad.id}` : 'Keyboard / Touch'}
      </span>
      <a className="px-2 text-muted-foreground text-xs underline underline-offset-2 hover:text-foreground" href="/sandbox">
        Settings & calibration
      </a>
      {error ? (
        <p role="alert" className="max-w-56 text-destructive text-xs">
          {error}
        </p>
      ) : null}
    </div>
  )
}

function FlightOverlay() {
  const session = useFlight((s) => s.session)
  const land = useFlight((s) => s.land)
  const touchActive = useTouchEnabled()
  const isDeck = useMobileDeckMode(touchActive)

  if (isDeck) {
    return (
      // Above the immersed canvas, which is raised to IMMERSIVE_Z (and sized to 54dvh in deck mode).
      <div className="pointer-events-none fixed inset-0 flex h-dvh w-screen flex-col" style={{ zIndex: IMMERSIVE_Z + 1 }}>
        <div className="relative h-[54dvh] w-full shrink-0 overflow-hidden">
          {session ? (
            <DroneHud session={session} deckMode />
          ) : (
            <p className="absolute top-1/2 w-full -translate-y-1/2 text-center text-sm text-white">Building the flight world…</p>
          )}
        </div>
        <div className="pointer-events-auto min-h-0 w-full flex-1">
          {session ? (
            <ControllerDeck session={session} onExit={land} />
          ) : (
            <div {...UI} className="flex h-full w-full items-center justify-center bg-[#111318]">
              <button
                type="button"
                {...UI}
                className="rounded-full border border-white/20 bg-black/50 px-4 py-2 text-white text-xs"
                onClick={land}
              >
                Land · Esc
              </button>
            </div>
          )}
        </div>
      </div>
    )
  }

  return (
    // Above the immersed canvas, which is raised to IMMERSIVE_Z.
    <div className="pointer-events-none fixed inset-0" style={{ zIndex: IMMERSIVE_Z + 1 }}>
      {session ? (
        <DroneHud session={session} deckMode={false} />
      ) : (
        <p className="absolute top-1/2 w-full text-center text-sm text-white">Building the flight world…</p>
      )}
      <button
        type="button"
        {...UI}
        className={
          touchActive
            ? 'pointer-events-auto absolute top-14 right-3 rounded-full border border-white/20 bg-black/45 px-3.5 py-1.5 text-white text-xs backdrop-blur hover:bg-black/65'
            : 'pointer-events-auto absolute right-4 bottom-4 rounded-full border border-white/20 bg-black/40 px-4 py-2 text-white text-xs backdrop-blur hover:bg-black/60'
        }
        onClick={land}
      >
        Land · Esc
      </button>
    </div>
  )
}

/**
 * The real Pascal editor with FPV flight: pick an airframe, press "Fly from
 * here" and the drone takes off from the floor under the point the orbit
 * camera looks at. Esc lands and gives the editor back exactly as it was.
 */
export default function PascalEditor() {
  useAutoController()
  const phase = useFlight((s) => s.phase)
  const map = useMemo(currentMap, [])
  const pose = useRef<StartPose | null>(null)
  const onLoad = useCallback(async (): Promise<SceneGraph> => {
    const { scene, camera } = await map.load()
    pose.current = camera ?? null
    if (map.profileId) useFpv.getState().setProfile(map.profileId)
    return scene
  }, [map])
  const onSave = useCallback(discard, [])
  return (
    <div className="dark relative h-dvh w-screen overflow-hidden bg-background text-foreground">
      <Editor
        layoutVersion="v2"
        projectId={`fpv-lab:${map.id}`}
        onLoad={onLoad}
        onSave={onSave}
        viewerSceneSlot={
          <>
            <ApplyCameraPose pose={pose} />
            <PascalFlight />
          </>
        }
      />
      {phase === 'flying' ? <FlightOverlay /> : <FlyButton map={map} />}
    </div>
  )
}
