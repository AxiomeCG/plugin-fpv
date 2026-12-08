'use client'

import '@/lib/bootstrap'
import { emitter, sceneRegistry, useScene } from '@pascal-app/core'
import { Editor, type SceneGraph } from '@pascal-app/editor'
import { useFpv } from '@pascal-app/plugin-fpv'
import { useFlight } from '@pascal-app/plugin-fpv/pascal'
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

// Dev handle for inspecting the live scene from the console.
if (process.env.NODE_ENV !== 'production' && typeof window !== 'undefined') {
  Object.assign(window, { __sceneRegistry: sceneRegistry, __useScene: useScene })
}

function MapSwitcherPill({ map }: { map: PascalMap }) {
  return (
    <div className="fixed top-3 left-1/2 z-40 flex max-w-[calc(100vw-24px)] -translate-x-1/2 items-center gap-2 rounded-full border border-white/15 bg-[#18181b]/95 px-2.5 py-1.5 text-[#fafafa] shadow-xl backdrop-blur-md sm:left-auto sm:right-3 sm:translate-x-0 sm:px-3">
      <label className="flex min-w-0 items-center gap-1.5 text-xs text-[#9f9faa]">
        <span className="hidden font-medium sm:inline">Scene</span>
        <select
          aria-label="Map"
          title={map.credit ? `${map.description}\n\n${map.credit}` : map.description}
          className="h-7 min-w-0 max-w-[220px] truncate rounded-full border border-white/12 bg-[#0d0d0f] px-2.5 text-xs font-medium text-[#fafafa] outline-none focus:border-[#8b5cf6] sm:max-w-none"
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
      </label>
      <span className="h-3.5 w-px shrink-0 bg-white/15" aria-hidden />
      <a
        className="shrink-0 whitespace-nowrap px-1.5 text-xs font-medium text-[#d4d4d8] transition-colors hover:text-white"
        href="/sandbox"
      >
        Sandbox<span className="hidden sm:inline"> &amp; Calibration</span>
      </a>
    </div>
  )
}

/**
 * The real Pascal editor with native `@pascal-app/plugin-fpv` host panel &
 * viewer presentation: open the left-rail Drones panel and press "Fly from
 * here" to launch directly from the current orbit view.
 */
export default function PascalEditor() {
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
        viewerSceneSlot={<ApplyCameraPose pose={pose} />}
      />
      {phase !== 'flying' && <MapSwitcherPill map={map} />}
    </div>
  )
}
