import { useScene } from '@pascal-app/core'
import { useEditor } from '@pascal-app/editor'
import { clearIsolation, isIsolationActive, useViewer } from '@pascal-app/viewer'
import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Box3, type Mesh, type PerspectiveCamera, Vector3 } from 'three'
import { type Vec3, vec3 } from '../flight'
import { DroneModel } from '../fx/drone-model'
import { GlassShards } from '../fx/glass-shards'
import { useMobileDeckMode, useTouchEnabled } from '../hud/touch-controls'
import { useAutoController } from '../runtime/auto-controller'
import { useFlightKeys, useFlightLoop } from '../runtime/flight-loop'
import { FlightSession } from '../runtime/session'
import { FlightOverlay } from './flight-overlay'
import { activeProfile, glassBreakSpeed, useFpv } from '../store'
import { useFlight } from './flight-store'
import { FrameBooster } from './frame-booster'
import { buildSceneWorld, itemsSettled, type SceneWorld, solidRoots } from './scene-world'

/** Elements marked with this attribute keep pointer input during a flight (the host's Exit button). */
export const FPV_UI_ATTRIBUTE = 'data-fpv-ui'

type Ready = { session: FlightSession; scene: SceneWorld }

/**
 * FPV flight inside the Pascal editor's viewer canvas. Mount it in the
 * viewer scene (a host's `viewerSceneSlot`, or the plugin's viewer
 * presentation); it renders nothing until `useFlight().takeOff()`.
 */
export function PascalFlight({
  modelBaseUrl,
  renderOverlay = true,
}: {
  modelBaseUrl?: string
  renderOverlay?: boolean
} = {}) {
  const phase = useFlight((s) => s.phase)
  const hasError = useFlight((s) => s.error !== null)

  useAutoController()

  useEffect(() => {
    if (!renderOverlay || (phase !== 'flying' && !hasError)) return
    const host = document.createElement('div')
    host.setAttribute('data-fpv-overlay-root', '')
    host.className = 'dark'
    document.body.appendChild(host)
    const root = createRoot(host)
    root.render(<FlightOverlay />)
    return () => {
      queueMicrotask(() => {
        root.unmount()
        host.remove()
      })
    }
  }, [renderOverlay, phase, hasError])

  return phase === 'flying' ? <ActiveFlight modelBaseUrl={modelBaseUrl} /> : null
}

/** Record-and-undo list for every host setting a flight changes. */
type Restore = Array<() => void>

/**
 * Put the editor in the state a pilot's-eye view needs, remembering how to
 * undo it: 3D perspective, all levels stacked in place, walls full height
 * (collide with what you see), nothing selected (no gizmos in the view).
 * Everything goes through the host's typed store actions.
 */
function prepareHost(restore: Restore): void {
  const editor = useEditor.getState()
  if (editor.viewMode !== '3d') {
    const previous = editor.viewMode
    editor.setViewMode('3d')
    restore.push(() => useEditor.getState().setViewMode(previous))
  }
  const viewer = useViewer.getState()
  if (viewer.cameraMode !== 'perspective') {
    const previous = viewer.cameraMode
    viewer.setCameraMode('perspective')
    restore.push(() => useViewer.getState().setCameraMode(previous))
  }
  if (viewer.levelMode === 'solo' || viewer.levelMode === 'exploded') {
    const previous = viewer.levelMode
    viewer.setLevelMode('stacked')
    restore.push(() => useViewer.getState().setLevelMode(previous))
  }
  if (isIsolationActive()) {
    clearIsolation()
  }
  if (viewer.wallMode !== 'up') {
    const previous = viewer.wallMode
    viewer.setWallMode('up')
    restore.push(() => useViewer.getState().setWallMode(previous))
  }
  viewer.setSelection({ selectedIds: [] })
}

/**
 * While flying the pointer belongs to nobody: stop it in the capture phase
 * before the editor's orbit controls or tools see it, except on the host's
 * own flight UI.
 */
function starvePointer(restore: Restore): void {
  const swallow = (e: Event) => {
    if (e.target instanceof Element && e.target.closest(`[${FPV_UI_ATTRIBUTE}]`)) return
    // Allow our own window-capture wheel listener (gimbal pitch) while still stopping canvas/editor below window.
    if (e.type === 'wheel') e.stopPropagation()
    else e.stopImmediatePropagation()
    if (e.cancelable) e.preventDefault()
  }
  const types = [
    'pointerdown',
    'pointermove',
    'pointerup',
    'touchstart',
    'touchmove',
    'touchend',
    'touchcancel',
    'click',
    'dblclick',
    'contextmenu',
    'wheel',
  ] as const
  for (const type of types) window.addEventListener(type, swallow, { capture: true, passive: false })
  restore.push(() => {
    for (const type of types) window.removeEventListener(type, swallow, { capture: true })
  })
}

/** Stacking level of the immersed canvas; a host's flight UI (the HUD) goes above it. */
export const IMMERSIVE_Z = 2147483000

/**
 * Fill the window with the viewer canvas for the flight ("fake fullscreen":
 * no permission prompt). R3F's own wrapper div is pinned, so R3F re-measures
 * and resizes the canvas itself. Pinning alone is not enough: the editor
 * nests the viewer in stacking contexts (`isolation: isolate`), which would
 * keep the canvas under the sidebar and toolbars, and clips it with a
 * rounded-corner `clip-path` — so every ancestor is raised and unclipped for
 * the flight too, and all of it is restored on landing.
 */
function immerse(canvas: HTMLCanvasElement, restore: Restore): void {
  const wrapper = canvas.parentElement?.parentElement
  if (!wrapper) return
  const touched: Array<[HTMLElement, string]> = []
  const raise = (el: HTMLElement) => {
    touched.push([el, el.getAttribute('style') ?? ''])
    el.style.zIndex = String(IMMERSIVE_Z)
    // A clip-path (the viewer column's rounded corner) clips even fixed descendants.
    el.style.clipPath = 'none'
  }
  raise(wrapper)
  Object.assign(wrapper.style, { position: 'fixed', inset: '0', width: '100vw', height: '100vh' })
  for (let el = wrapper.parentElement; el && el !== document.body; el = el.parentElement) raise(el)
  restore.push(() => {
    for (const [el, style] of touched.reverse()) el.setAttribute('style', style)
  })
}

function ActiveFlight({ modelBaseUrl }: { modelBaseUrl?: string }) {
  // Read through `get()`: going fullscreen resizes the viewer, which can hand
  // R3F a new camera or controls object. Depending on them would tear the
  // flight down and set it up again on every resize.
  const get = useThree((s) => s.get)
  const [ready, setReady] = useState<Ready | null>(null)
  const touchActive = useTouchEnabled()
  const deckMode = useMobileDeckMode(touchActive)

  useLayoutEffect(() => {
    const trace = (msg: string) => process.env.NODE_ENV !== 'production' && console.info(`[fpv] ${msg}`)
    trace('take-off: setting up')
    const restore: Restore = []
    const { gl } = get()
    const startCamera = get().camera as PerspectiveCamera
    prepareHost(restore)
    const saved = {
      position: startCamera.position.clone(),
      quaternion: startCamera.quaternion.clone(),
      fov: startCamera.fov,
      near: startCamera.near,
    }
    restore.push(() => {
      const camera = get().camera as PerspectiveCamera
      camera.position.copy(saved.position)
      camera.quaternion.copy(saved.quaternion)
      camera.fov = saved.fov
      camera.near = saved.near
      camera.updateProjectionMatrix()
    })
    starvePointer(restore)
    immerse(gl.domElement, restore)

    // Let the host re-render in the modes set above (full-height walls,
    // stacked levels) and finish loading item models before baking its
    // geometry into the flight world — at most ~5 s, then fly with what is there.
    let scene: SceneWorld | null = null
    let frames = 0
    const started = performance.now()
    let raf = requestAnimationFrame(function wait() {
      const elapsed = performance.now() - started
      const dirtySize = useScene.getState().dirtyNodes?.size ?? 0
      if (
        ++frames < 6 ||
        (dirtySize > 0 && elapsed < 2000) ||
        (!itemsSettled() && elapsed < 4500)
      ) {
        raf = requestAnimationFrame(wait)
        return
      }
      trace('take-off: building the flight world')
      try {
        scene = buildSceneWorld(() => glassBreakSpeed(), get().scene)
        if (process.env.NODE_ENV !== 'production') {
          const triangles = Math.round(scene.bvh.bvh.geometry.getAttribute('position').count / 3)
          console.info(
            `[fpv] flight world ready: ${triangles} solid triangles, ${scene.scenery} surroundings mesh(es), ` +
              `${scene.glass.panes.length} breakable glass pane(s), ${scene.doors.count} door(s) — ` +
              `${Math.round(performance.now() - started)} ms after take-off`,
          )
          Object.assign(window, { __fpvWorld: scene })
        }
        const camera = get().camera as PerspectiveCamera
        const controls = get().controls as { getTarget?: (out: Vector3) => Vector3 } | null
        const target = controls?.getTarget?.(new Vector3()) ?? saved.position.clone()
        const ground = scene.clearGroundNear(vec3(target.x, target.y, target.z))
        const forward = new Vector3(0, 0, -1).applyQuaternion(saved.quaternion)
        const session = new FlightSession(activeProfile(useFpv.getState()), {
          position: vec3(ground.x, ground.y + 0.05, ground.z),
          heading: Math.atan2(-forward.x, -forward.z),
        })
        // A whoop's lens is centimetres from the walls it skims.
        camera.near = 0.01
        camera.updateProjectionMatrix()
        useFlight.getState().setSession(session)
        setReady({ session, scene })
      } catch (error) {
        useFlight.getState().setError(error instanceof Error ? error.message : String(error))
        useFlight.getState().land()
      }
    })

    return () => {
      trace(`landing: tearing down (after ${frames} frame(s))`)
      cancelAnimationFrame(raf)
      useFlight.getState().setSession(null)
      scene?.dispose()
      for (const undo of restore.reverse()) undo()
    }
  }, [get])

  // Split viewport cleanly into top 54dvh monitor when portrait NDS ControllerDeck is active.
  useLayoutEffect(() => {
    const wrapper = get().gl.domElement.parentElement?.parentElement
    if (!wrapper) return
    if (deckMode) {
      Object.assign(wrapper.style, {
        position: 'fixed',
        top: '0',
        left: '0',
        right: '0',
        bottom: 'auto',
        width: '100vw',
        height: '54dvh',
      })
    } else {
      Object.assign(wrapper.style, {
        position: 'fixed',
        top: '0',
        left: '0',
        right: '0',
        bottom: '0',
        width: '100vw',
        height: '100vh',
      })
    }
    window.dispatchEvent(new Event('resize'))
  }, [get, deckMode])

  return ready ? <FlightLoop ready={ready} modelBaseUrl={modelBaseUrl} /> : null
}

function FlightLoop({ ready, modelBaseUrl }: { ready: Ready; modelBaseUrl?: string }) {
  const land = useFlight((s) => s.land)
  useFlightKeys(ready.session, { exclusive: true, onExit: land })
  // Doors first: the sim then steps against leaves where the viewer draws them.
  useFrame(() => ready.scene.doors.update(ready.session))
  useEffect(() => () => void (ready.session.interactable = null), [ready])
  useFlightLoop(ready.session, ready.scene.world)
  useTunnelWatch(ready)
  // Keyboard focus may still sit on the editor's Fly button; take it back.
  useEffect(() => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
  }, [])
  return (
    <>
      <FrameBooster />
      <GlassShards />
      <DroneModel session={ready.session} modelBaseUrl={modelBaseUrl} />
    </>
  )
}

/** The solid node whose visible geometry is at `point` — for the tunnel report. */
function ownerAt(point: Vector3): string {
  const box = new Box3()
  const nodes = useScene.getState().nodes
  const owners: string[] = []
  for (const { id, object, kind } of solidRoots()) {
    let inside = false
    object.traverseVisible((o) => {
      const mesh = o as Mesh
      if (inside || !mesh.isMesh) return
      if (box.setFromObject(mesh).expandByScalar(0.05).containsPoint(point)) inside = true
    })
    if (inside) owners.push(`${kind} "${nodes[id]?.name ?? ''}" (${id})`)
  }
  return owners.join(', ') || 'unknown'
}

/**
 * Dev only: report when the drone's centre crosses a solid surface between
 * two frames — a wall it should have bounced off. The lab forwards the
 * browser console to the dev-server terminal, so a pass-through shows up
 * there with where, how fast, the frame time and which node owns the wall.
 */
function useTunnelWatch({ session, scene }: Ready): void {
  const last = useRef<Vec3 | null>(null)
  const quietUntil = useRef(0)
  useFrame((_, delta) => {
    if (process.env.NODE_ENV === 'production') return
    const p = session.sim.state.position
    const prev = last.current
    last.current = { x: p.x, y: p.y, z: p.z }
    if (!prev) return
    const dx = p.x - prev.x
    const dy = p.y - prev.y
    const dz = p.z - prev.z
    const length = Math.hypot(dx, dy, dz)
    const v = session.sim.state.velocity
    const speed = Math.hypot(v.x, v.y, v.z)
    // Parked, or a teleport (reset to spawn) rather than flight.
    if (length < 1e-5 || length > speed * delta * 2 + 0.3) return
    const dir = { x: dx / length, y: dy / length, z: dz / length }
    const hit = Math.min(scene.bvh.raycast(prev, dir, length), scene.doors.world.raycast(prev, dir, length))
    if (hit >= length || performance.now() < quietUntil.current) return
    quietUntil.current = performance.now() + 500
    const at = new Vector3(prev.x + dir.x * hit, prev.y + dir.y * hit, prev.z + dir.z * hit)
    const f = (n: number) => n.toFixed(2)
    console.warn(
      `[fpv] went THROUGH a surface at (${f(at.x)}, ${f(at.y)}, ${f(at.z)}): ${(speed * 3.6).toFixed(0)} km/h, ` +
        `frame ${(delta * 1000).toFixed(0)} ms, ${session.sim.profile.id}, view ${useFpv.getState().view}, ` +
        `invincible ${session.sim.invincible}, crash ${session.sim.crash ? 'yes' : 'no'} — owner: ${ownerAt(at)}`,
    )
  })
}
