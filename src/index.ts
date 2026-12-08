/**
 * @pascal-app/plugin-fpv — FPV drone flight for Pascal.
 *
 * Phase 0 surface: the framework-free flight core and input layer, the
 * three.js collision world and FPV camera, and the R3F runtime the lab
 * sandbox mounts. The Pascal plugin manifest arrives in phase 1.
 */
export { fpvHostPanel, fpvPlugin, fpvPresentation } from './manifest'
export { MotorSound } from './audio/motor-sound'
export { ChaseCamera } from './camera/chase-camera'
export {
  applyCinematicCamera,
  CinematicCamera,
  type CinematicCameraSettings,
  type HeadingMemory,
} from './camera/cinematic-camera'
export { FisheyePass } from './camera/fisheye-pass'
export { applyFpvCamera, type FpvCameraSettings } from './camera/fpv-camera'
export { distortPoint, sourceScale } from './camera/lens'
export {
  BreakableWorld,
  type BreakableOptions,
  breakableGlass,
  isGlassLike,
  isMaterialInvisible,
  type Pane,
} from './collision/breakable-world'
export { BvhWorld } from './collision/bvh-world'
export { compositeWorld } from './collision/composite-world'
export { PartsWorld } from './collision/parts-world'
export { boxRoomWorld, EMPTY_WORLD, floorWorld } from './collision/simple-worlds'
export * from './flight'
export { type ShatterEvent, shatterEvents } from './fx/events'
export { NextGateMarker } from './race/next-gate-marker'
export { crosses, type Gate, lapClock, type RaceEvent, RaceTracker } from './race/race'
export { DroneModel } from './fx/drone-model'
export { GlassShards } from './fx/glass-shards'
export { CinematicHud } from './hud/cinematic-hud'
export { DroneHud } from './hud/drone-hud'
export { FpvHud } from './hud/fpv-hud'
export { type FullscreenState, useFullscreen } from './hud/fullscreen'
export { cameraAttitude, heading, projectHorizon } from './hud/horizon'
export { ControllerDeck, TouchControls, useMobileDeckMode, useTouchEnabled } from './hud/touch-controls'
export { useAnimationFrame } from './hud/use-animation-frame'
export * from './input'
export { useAutoController } from './runtime/auto-controller'
export { type FlightKeysOptions, useFlightKeys, useFlightLoop } from './runtime/flight-loop'
export { FlightRuntime, type FlightRuntimeProps } from './runtime/flight-runtime'
export { type ArmMode, FlightSession, type InputSource, type Interactable, type Spawn } from './runtime/session'
export { type AheadOptions, pickAhead } from './runtime/targeting'
export {
  activeFov,
  activeProfile,
  activeRates,
  activeThrottle,
  activeTilt,
  DEFAULT_SETTINGS,
  defaultThrottle,
  glassBreakSpeed,
  type FpvActions,
  type FpvSettings,
  type MobileLayout,
  type SpawnSource,
  type TouchGrip,
  useFpv,
} from './store'
