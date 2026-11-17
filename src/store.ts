import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'
import {
  type DroneProfile,
  type FlightMode,
  LINEAR_THROTTLE,
  PROFILES,
  profileById,
  type RateProfile,
  type ThrottleCurve,
  WHOOP_65,
} from './flight'
import { type ControllerCalibration, type LegacyCalibration, migrateCalibration } from './input'
import type { ArmMode } from './runtime/session'

/**
 * Pilot settings — UI state only. The flight state itself never goes through
 * the store: it changes 1 000 times a second and lives in the `FlightSim`;
 * the runtime reads these settings with `getState()` inside its frame loop.
 */
export type FpvSettings = {
  profileId: string
  mode: FlightMode
  /** Per-profile rate overrides; missing = the profile's shipped rates. */
  rates: Record<string, RateProfile>
  /** Uptilt override, degrees; null = the profile's default. */
  cameraTilt: number | null
  /** Horizontal FOV, degrees. */
  fov: number
  /** Pilot's-eye FPV camera, or a third-person chase camera behind the drone. */
  view: 'fpv' | 'chase'
  /** FPV lens barrel distortion, 0 (pinhole) … 1. */
  fisheye: number
  /** Radial speed blur through the lens. */
  motionBlur: boolean
  /** Motor sound. */
  sound: boolean
  /** Motor sound volume, 0 … 1. */
  soundVolume: number
  /** Window glass breaks when hit fast enough. */
  breakableGlass: boolean
  /** Impact speed into a pane that breaks it, km/h. */
  glassBreakKmh: number
  /** Crashes never disarm (the frame still bounces). */
  invincible: boolean
  /** 'auto' arms with throttle down (Liftoff); 'switch' needs the arm switch or Space. */
  armMode: ArmMode
  /** Battery voltage sags under load and over the pack. */
  batterySag: boolean
  /** Per-profile throttle shaping; missing = linear. */
  throttle: Record<string, ThrottleCurve>
  /** `navigator.getGamepads()` index in use; null = keyboard. */
  padIndex: number | null
  /** Calibrations keyed by `Gamepad.id`, so each radio is set up once. */
  calibrations: Record<string, ControllerCalibration>
}

export type FpvActions = {
  setProfile(id: string): void
  setMode(mode: FlightMode): void
  setRates(profileId: string, rates: RateProfile | null): void
  setCameraTilt(tilt: number | null): void
  setFov(fov: number): void
  setView(view: 'fpv' | 'chase'): void
  setFisheye(fisheye: number): void
  setMotionBlur(motionBlur: boolean): void
  setSound(sound: boolean): void
  setSoundVolume(soundVolume: number): void
  setBreakableGlass(breakableGlass: boolean): void
  setGlassBreakKmh(glassBreakKmh: number): void
  setInvincible(invincible: boolean): void
  setArmMode(armMode: ArmMode): void
  setBatterySag(batterySag: boolean): void
  setThrottle(profileId: string, curve: ThrottleCurve | null): void
  setPadIndex(index: number | null): void
  saveCalibration(calibration: ControllerCalibration): void
  forgetCalibration(id: string): void
}

export const DEFAULT_SETTINGS: FpvSettings = {
  profileId: WHOOP_65.id,
  mode: 'angle',
  rates: {},
  cameraTilt: null,
  fov: 120,
  view: 'fpv',
  fisheye: 0.45,
  motionBlur: true,
  sound: true,
  soundVolume: 0.6,
  breakableGlass: true,
  glassBreakKmh: 15,
  invincible: false,
  armMode: 'auto',
  batterySag: true,
  throttle: {},
  padIndex: null,
  calibrations: {},
}

export const useFpv = create<FpvSettings & FpvActions>()(
  persist(
    (set) => ({
      ...DEFAULT_SETTINGS,
      setProfile: (profileId) => set({ profileId }),
      setMode: (mode) => set({ mode }),
      setRates: (profileId, rates) =>
        set((s) => {
          const next = { ...s.rates }
          if (rates) next[profileId] = rates
          else delete next[profileId]
          return { rates: next }
        }),
      setCameraTilt: (cameraTilt) => set({ cameraTilt }),
      setFov: (fov) => set({ fov }),
      setView: (view) => set({ view }),
      setFisheye: (fisheye) => set({ fisheye }),
      setMotionBlur: (motionBlur) => set({ motionBlur }),
      setSound: (sound) => set({ sound }),
      setSoundVolume: (soundVolume) => set({ soundVolume }),
      setBreakableGlass: (breakableGlass) => set({ breakableGlass }),
      setGlassBreakKmh: (glassBreakKmh) => set({ glassBreakKmh }),
      setInvincible: (invincible) => set({ invincible }),
      setArmMode: (armMode) => set({ armMode }),
      setBatterySag: (batterySag) => set({ batterySag }),
      setThrottle: (profileId, curve) =>
        set((s) => {
          const next = { ...s.throttle }
          if (curve) next[profileId] = curve
          else delete next[profileId]
          return { throttle: next }
        }),
      setPadIndex: (padIndex) => set({ padIndex }),
      saveCalibration: (c) => set((s) => ({ calibrations: { ...s.calibrations, [c.id]: c } })),
      forgetCalibration: (id) =>
        set((s) => {
          const next = { ...s.calibrations }
          delete next[id]
          return { calibrations: next }
        }),
    }),
    {
      name: 'pascal-fpv-settings',
      version: 2,
      storage: createJSONStorage(() => localStorage),
      migrate: (persisted, version) => {
        const state = persisted as FpvSettings
        if (version < 2 && state.calibrations) {
          const calibrations: Record<string, ControllerCalibration> = {}
          // Deserialisation boundary: v1 JSON has the legacy shape by definition.
          for (const [id, c] of Object.entries(state.calibrations)) {
            calibrations[id] = migrateCalibration(c as unknown as LegacyCalibration)
          }
          return { ...state, calibrations }
        }
        return state
      },
      // Gamepad indices are per-session; re-pick the controller on each visit.
      partialize: ({ padIndex: _padIndex, ...rest }) => rest,
    },
  ),
)

export function activeProfile(s: FpvSettings): DroneProfile {
  return profileById(s.profileId) ?? PROFILES[0]!
}

export function activeRates(s: FpvSettings): RateProfile {
  const profile = activeProfile(s)
  return s.rates[profile.id] ?? profile.rates
}

export function activeThrottle(s: FpvSettings): ThrottleCurve {
  return s.throttle[activeProfile(s).id] ?? LINEAR_THROTTLE
}

/** Impact speed that breaks glass, m/s, from the settings (Infinity when glass is unbreakable). */
export function glassBreakSpeed(s: FpvSettings = useFpv.getState()): number {
  return s.breakableGlass ? s.glassBreakKmh / 3.6 : Number.POSITIVE_INFINITY
}

export function activeTilt(s: FpvSettings): number {
  return s.cameraTilt ?? activeProfile(s).cameraTilt
}
