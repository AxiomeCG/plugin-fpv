import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import type { PerspectiveCamera } from 'three'
import { MotorSound } from '../audio/motor-sound'
import { ChaseCamera } from '../camera/chase-camera'
import { CinematicCamera, type CinematicCameraSettings } from '../camera/cinematic-camera'
import { applyFpvCamera } from '../camera/fpv-camera'
import { EMPTY_WORLD } from '../collision/simple-worlds'
import { shatterEvents } from '../fx/events'
import { type CinematicMode, type FlightWorld, hoverThrottleForBattery, stickForThrottle } from '../flight'
import { activeProfile, activeRates, activeThrottle, activeTilt, useFpv } from '../store'
import type { FlightSession } from './session'

/**
 * Dev watchdog: the sim is bounded (a whoop tops out near 45 km/h, a 5" near
 * 120), so a reading far above that is a bug worth a full snapshot. Logged
 * once per flight; Next forwards it to the dev server terminal.
 */
function watchSpeed(session: FlightSession, reported: { current: boolean }): void {
  if (process.env.NODE_ENV === 'production' || reported.current) return
  const { sim } = session
  const v = sim.state.velocity
  const kmh = Math.hypot(v.x, v.y, v.z) * 3.6
  const ceiling = sim.profile.mass < 0.1 ? 70 : 220
  if (kmh < ceiling) return
  reported.current = true
  console.warn('[fpv] implausible speed', {
    kmh: Math.round(kmh),
    profile: sim.profile.id,
    mode: sim.mode,
    armed: sim.armed,
    turtle: sim.turtle,
    inContact: sim.inContact,
    batterySag: sim.batterySag,
    position: { ...sim.state.position },
    velocity: { ...v },
    angularVelocity: { ...sim.state.angularVelocity },
    motors: [...sim.state.motorSpeed],
    sticks: { ...session.sticks },
    source: session.source,
  })
}

/** Horizontal FOV of the chase camera, degrees: a normal lens, no fisheye. */
const CHASE_FOV = 95

/** Keys the sim owns while flying: no page scroll, no type-ahead into a focused select. */
const FLIGHT_KEYS = new Set([
  'Space',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'KeyW',
  'KeyA',
  'KeyS',
  'KeyD',
  'KeyQ',
  'KeyZ',
  'KeyC',
  'KeyH',
  'KeyR',
  'KeyT',
  'KeyM',
  'KeyV',
  'KeyE',
])

const CINEMATIC_MODES: readonly CinematicMode[] = ['cine', 'normal', 'sport']

/**
 * Only fields you type into keep their keys. A focused button, select,
 * checkbox or slider (left focused by a click in a settings panel) must not
 * swallow R / T / Space — that is what made reset look broken.
 */
function isTyping(target: EventTarget | null): boolean {
  if (target instanceof HTMLTextAreaElement) return true
  if (target instanceof HTMLElement && target.isContentEditable) return true
  return target instanceof HTMLInputElement && !['checkbox', 'radio', 'range', 'button', 'submit'].includes(target.type)
}

export type FlightKeysOptions = {
  /** Ignore every key (a dialog owns the keyboard). */
  paused?: boolean
  /**
   * Take the keyboard from the host: listen in the capture phase and stop
   * every key before it reaches anyone else — the editor's shortcuts must
   * not fire mid-flight. Escape then calls `onExit`.
   */
  exclusive?: boolean
  onExit?: () => void
}

/**
 *   Space arm / disarm (switch arming) · R reset to spawn · T turtle (flip over)
 *   M acro ↔ angle · V FPV ↔ chase camera · E open / close the door ahead
 *   W/S A/D arrows fly
 */
export function useFlightKeys(session: FlightSession, { paused = false, exclusive = false, onExit }: FlightKeysOptions = {}): void {
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (paused || (!exclusive && isTyping(e.target))) return
      if (exclusive) {
        e.stopImmediatePropagation()
        e.preventDefault()
        if (e.code === 'Escape') {
          onExit?.()
          return
        }
      } else if (FLIGHT_KEYS.has(e.code)) {
        e.preventDefault()
        // A focused control would otherwise also react (select type-ahead, button press).
        if (document.activeElement instanceof HTMLElement && document.activeElement !== document.body) document.activeElement.blur()
      }
      if (e.repeat) return
      const cinematic = activeProfile(useFpv.getState()).category === 'cinematic'
      if (e.code === 'Space') {
        if (cinematic) {
          if (!session.sim.armed) session.sim.requestTakeoff(1.2)
          else session.sim.requestLand()
        } else {
          session.toggleArm()
        }
      } else if (e.code === 'KeyR') session.reset()
      else if (e.code === 'KeyT') session.toggleTurtle()
      else if (e.code === 'KeyE') session.interact()
      else if (e.code === 'KeyC' && cinematic) {
        session.sim.setGimbalPitch(Math.abs(session.sim.gimbalTargetPitch) < 5 ? -90 : 0)
      } else if (e.code === 'KeyH' && cinematic) {
        session.sim.toggleRth()
      } else if (e.code === 'KeyM') {
        const st = useFpv.getState()
        if (cinematic) {
          const next = CINEMATIC_MODES[(CINEMATIC_MODES.indexOf(st.cinematicMode) + 1) % CINEMATIC_MODES.length]!
          st.setCinematicMode(next)
        } else {
          st.setMode(st.mode === 'acro' ? 'angle' : 'acro')
        }
      } else if (e.code === 'KeyV') {
        const { view, setView } = useFpv.getState()
        setView(view === 'fpv' ? 'chase' : 'fpv')
      } else session.keyboard.keyDown(e.code)
    }
    const up = (e: KeyboardEvent) => {
      if (exclusive) e.stopImmediatePropagation()
      session.keyboard.keyUp(e.code)
    }
    const wheel = (e: WheelEvent) => {
      if (paused) return
      if (session.sim.profile.category !== 'cinematic') return
      if (e.target instanceof Element && e.target.closest('[data-fpv-ui]')) return
      if (!e.deltaY) return
      session.sim.setGimbalPitch(session.sim.gimbalTargetPitch - Math.sign(e.deltaY) * 5)
    }
    const blur = () => session.keyboard.releaseAll()
    const options = { capture: exclusive }
    const wheelOptions = { capture: exclusive, passive: true }
    window.addEventListener('keydown', down, options)
    window.addEventListener('keyup', up, options)
    window.addEventListener('wheel', wheel, wheelOptions)
    window.addEventListener('blur', blur)
    return () => {
      window.removeEventListener('keydown', down, options)
      window.removeEventListener('keyup', up, options)
      window.removeEventListener('wheel', wheel, wheelOptions)
      window.removeEventListener('blur', blur)
    }
  }, [session, paused, exclusive, onExit])
}

/**
 * The per-frame flight loop inside an R3F canvas: apply settings, poll input,
 * step the sim, bolt the camera to the airframe, drive the motor sound — once
 * per rendered frame. Runs at useFrame priority 0: after camera-controls
 * (−1), before a host's post-processing render (1), so the host's orbit
 * controls cannot overwrite the FPV camera and the host still draws the frame.
 */
export function useFlightLoop(session: FlightSession, world: FlightWorld | null, paused = false): void {
  const camera = useThree((s) => s.camera) as PerspectiveCamera
  const speedReported = useRef(false)
  const chase = useMemo(() => new ChaseCamera(), [])
  const cinemaCam = useMemo(() => new CinematicCamera(), [])
  const cinemaSettings = useRef<CinematicCameraSettings>({
    pitchDeg: 0,
    fov: 82,
    zoom: 1,
    gimbalMode: 'follow',
  })

  // Audio may only start after a user gesture: the first key or click does it.
  const sound = useMemo(() => new MotorSound(), [])
  useEffect(() => {
    const start = () => sound.start()
    window.addEventListener('keydown', start, { capture: true })
    window.addEventListener('pointerdown', start, { capture: true })
    return () => {
      window.removeEventListener('keydown', start, { capture: true })
      window.removeEventListener('pointerdown', start, { capture: true })
      sound.dispose()
    }
  }, [sound])
  useEffect(
    () =>
      shatterEvents.on((e) => {
        const { sound: on, soundVolume } = useFpv.getState()
        if (on) sound.glass((e.energy / 3) * soundVolume)
      }),
    [sound],
  )

  useFrame((_, delta) => {
    const settings = useFpv.getState()
    const profile = activeProfile(settings)
    const rates = activeRates(settings)
    if (session.sim.profile !== profile) {
      session.sim.setProfile(profile, rates)
      session.reset() // a new airframe starts on the pad, not mid-manoeuvre
      cinemaCam.reset()
    } else if (session.sim.rates !== rates) session.sim.setProfile(profile, rates)
    const padId = settings.padIndex !== null ? navigator.getGamepads?.()[settings.padIndex]?.id : undefined
    session.setController(settings.padIndex, padId ? (settings.calibrations[padId] ?? null) : null)
    const cinematic = profile.category === 'cinematic'
    session.sim.mode = cinematic ? 'gps' : (session.switchMode ?? settings.mode)
    session.sim.cinematicMode = settings.cinematicMode
    session.sim.obstacleAvoidance = settings.obstacleAvoidance
    session.sim.gimbalMode = settings.gimbalMode
    session.sim.gimbalVertical = settings.gimbalVertical
    const throttleCurve = activeThrottle(settings)
    session.touch.setLayout(settings.stickLayout)
    if (!cinematic) {
      session.touch.throttleSpring = settings.touchThrottleSpring
      const liveHover = hoverThrottleForBattery(profile, session.sim.battery.soc, settings.batterySag)
      session.touch.centerThrottle = stickForThrottle(liveHover, throttleCurve)
    } else {
      session.touch.centerThrottle = 0.5
    }
    session.sim.invincible = settings.invincible
    session.armMode = settings.armMode
    session.sim.batterySag = settings.batterySag
    session.sim.throttleCurve = throttleCurve

    if (paused) session.hold()
    else session.frame(delta, world ?? EMPTY_WORLD)
    watchSpeed(session, speedReported)
    if (settings.view === 'chase') {
      cinemaCam.reset()
      chase.update(camera, session.sim.state, session.sim.profile, world ?? EMPTY_WORLD, delta, CHASE_FOV)
    } else if (cinematic) {
      chase.reset()
      const cs = cinemaSettings.current
      cs.pitchDeg = session.sim.gimbalPitch
      cs.fov = profile.fov
      cs.zoom = settings.cameraZoom
      cs.gimbalMode = settings.gimbalMode
      cinemaCam.update(camera, session.sim.state, cs)
    } else {
      chase.reset()
      cinemaCam.reset()
      applyFpvCamera(camera, session.sim.state, { tilt: activeTilt(settings), fov: settings.fov })
    }
    // Exclusive key capture (Pascal flight) stops the gesture listeners above;
    // the page's sticky user activation (the Fly click) is enough to start.
    if (!sound.started && navigator.userActivation?.hasBeenActive) sound.start()
    sound.update(session.sim, settings.sound && !paused ? settings.soundVolume : 0)
  })
}
