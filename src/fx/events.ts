import type { Vec3 } from '../flight'

/** A pane just broke. Bounds are world space, for spreading the shards over it. */
export type ShatterEvent = {
  min: Vec3
  max: Vec3
  /** Pane normal facing the drone. */
  normal: Vec3
  /** Drone velocity at the hit — shards follow it through the frame. */
  velocity: Vec3
  energy: number
}

type Listener = (event: ShatterEvent) => void
const listeners = new Set<Listener>()

/**
 * Tiny bus between the collision world (which learns about a break inside a
 * physics step) and whoever reacts — shards in the canvas, the sound engine.
 */
export const shatterEvents = {
  emit(event: ShatterEvent): void {
    for (const listener of listeners) listener(event)
  },
  on(listener: Listener): () => void {
    listeners.add(listener)
    return () => listeners.delete(listener)
  },
}
