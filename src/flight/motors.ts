import type { DroneProfile } from './types'

/**
 * First-order motor + ESC response. Rotor speed chases the command with a
 * time constant that is shorter spooling up than spooling down (a spinning
 * prop is only braked by drag). Uses the exact discrete step
 * w += (u − w)(1 − e^(−dt/τ)) so behaviour does not depend on the substep.
 *
 * Thrust ∝ ω², so a motor at speed w (0 … 1) makes maxThrust · w².
 * `speedScale` is the pack voltage over full voltage: motor rpm ∝ volts × KV,
 * so a sagging battery lowers every target speed.
 */
export function stepMotors(
  profile: DroneProfile,
  commands: readonly number[],
  armed: boolean,
  speeds: [number, number, number, number],
  dt: number,
  speedScale = 1,
): void {
  const idle = profile.motorIdle
  const kUp = 1 - Math.exp(-dt / profile.motorTauUp)
  const kDown = 1 - Math.exp(-dt / profile.motorTauDown)
  for (let i = 0; i < 4; i++) {
    const target = armed ? (idle + (1 - idle) * commands[i]!) * speedScale : 0
    const w = speeds[i]!
    speeds[i] = w + (target - w) * (target > w ? kUp : kDown)
  }
}

export const motorThrust = (profile: DroneProfile, speed: number): number =>
  profile.maxThrustPerMotor * speed * speed

/** Throttle command that hovers in free air (ignores drag and ground effect). */
export function hoverThrottle(profile: DroneProfile, gravity = 9.81): number {
  const speed = Math.sqrt((profile.mass * gravity) / (4 * profile.maxThrustPerMotor))
  return (speed - profile.motorIdle) / (1 - profile.motorIdle)
}
