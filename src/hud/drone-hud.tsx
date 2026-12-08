import type { FlightSession } from '../runtime/session'
import { activeProfile, useFpv } from '../store'
import { CinematicHud } from './cinematic-hud'
import { FpvHud } from './fpv-hud'
import { TouchControls, useMobileDeckMode, useTouchEnabled } from './touch-controls'

/**
 * Unified flight HUD: renders `CinematicHud` for cinematic airframes (DJI Mini 4 Pro),
 * `FpvHud` for FPV airframes, plus on-screen overlay joysticks when touch controls are
 * active outside portrait ControllerDeck mode.
 */
export function DroneHud({ session, deckMode }: { session: FlightSession; deckMode?: boolean }) {
  const category = useFpv((s) => activeProfile(s).category)
  const touchActive = useTouchEnabled()
  const autoDeck = useMobileDeckMode(touchActive)
  const isDeck = deckMode ?? autoDeck
  return (
    <>
      {category === 'cinematic' ? (
        <CinematicHud session={session} touchActive={touchActive} deckMode={isDeck} />
      ) : (
        <FpvHud session={session} touchActive={touchActive} deckMode={isDeck} />
      )}
      <TouchControls session={session} enabled={touchActive && !isDeck} />
    </>
  )
}
