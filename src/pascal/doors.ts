import { type AnyNodeId, type DoorNode, isOperationDoorType, useInteractive, useScene } from '@pascal-app/core'
import { Matrix4, type Mesh, type Object3D, Quaternion, Vector3 } from 'three'
import { PartsWorld } from '../collision/parts-world'
import { type FlightState, rotate, type Vec3, vec3 } from '../flight'
import type { FlightSession, Interactable } from '../runtime/session'
import { pickAhead } from '../runtime/targeting'

/**
 * The editor walkthrough's door motion (`editor/src/lib/door-interaction.ts`,
 * not exported — FPV-HOST-006): hinged leaves swing to 90°, sliding / folding /
 * garage doors run their `operationState` to 1, over 520 ms.
 */
const SWING_OPEN = Math.PI / 2
const TOGGLE_MS = 520
/**
 * Frames a door keeps being rebaked after its animation entry is gone: the
 * host marks it dirty on the last tick and draws the settled pose a frame or
 * so later.
 */
const SETTLE_FRAMES = 3
/** Only doors this close (m) are looked at for auto-opening. */
const APPROACH_RANGE = 3

/** How the drone is coming at a door, in the door's own frame. */
export type DoorApproach = {
  /** Distance from the door's plane, m (either side). */
  distance: number
  /** Sideways offset from the opening's centre line, m; compare with `halfWidth`. */
  lateral: number
  halfWidth: number
  /** Height offset from the opening's centre, m; compare with `halfHeight`. */
  rise: number
  halfHeight: number
  /** Speed toward the door's plane, m/s; negative when flying away from it. */
  closingSpeed: number
  /** Total speed, m/s. */
  speed: number
  /** 0 closed … 1 fully open. */
  openAmount: number
}

/**
 * Should this door open by itself as the drone comes at it? Called every
 * frame for each door within 3 m that is not fully open and that the pilot
 * has not opened or closed by hand (E always wins over this).
 */
export function shouldAutoOpen(approach: DoorApproach): boolean {
  // TODO(human): the auto-open policy. Returning false keeps doors manual (E).
  void approach
  return false
}

type DoorEntry = {
  id: AnyNodeId
  root: Object3D
  /** Collidable meshes as they are now (the host rebuilds a door's children as it moves). */
  meshes: () => readonly Mesh[]
}

type Door = DoorEntry & {
  /** Centre of the opening, world space. */
  centre: Vec3
  toLocal: Matrix4
  toLocalRotation: Quaternion
  settle: number
  /** Opened or closed with E: auto-open leaves it alone from then on. */
  manual: boolean
  prompt: Interactable
}

function doorNode(id: AnyNodeId): DoorNode | null {
  const node = useScene.getState().nodes[id]
  return node?.type === 'door' ? node : null
}

/** A door that opens and closes (not a bare wall opening). */
export function isOperableDoor(id: AnyNodeId): boolean {
  const node = doorNode(id)
  return node !== null && node.openingKind !== 'opening'
}

function motion(node: DoorNode): { field: 'operationState' | 'swingAngle'; full: number } {
  return isOperationDoorType(node.doorType) ? { field: 'operationState', full: 1 } : { field: 'swingAngle', full: SWING_OPEN }
}

/** The value the viewer is drawing: the live transient state, else a queued tween's start, else the node's. */
function displayed(node: DoorNode, field: 'operationState' | 'swingAngle'): number {
  const interactive = useInteractive.getState()
  return interactive.doors[node.id]?.[field] ?? interactive.doorAnimations[node.id]?.from ?? node[field] ?? 0
}

/**
 * The scene's doors during a flight: a collision world whose door leaves
 * follow what the viewer draws, E to open or close the door ahead, and an
 * optional auto-open policy. Doors move through the host's transient
 * interactive state (the walkthrough's `persist: false`), so nothing is
 * written to the project; `restore()` puts every touched door back.
 */
export class SceneDoors {
  readonly world: PartsWorld
  private readonly doors: Door[]
  private readonly centres: Vec3[]
  private readonly touched = new Set<AnyNodeId>()
  private readonly forward = vec3()
  private readonly p = new Vector3()
  private readonly v = new Vector3()

  constructor(entries: readonly DoorEntry[]) {
    this.world = new PartsWorld(entries.map((e) => [e.id, e.meshes] as const))
    this.doors = entries.map((entry) => {
      entry.root.updateWorldMatrix(true, false)
      const c = entry.root.getWorldPosition(new Vector3())
      const door: Door = {
        ...entry,
        centre: vec3(c.x, c.y, c.z),
        toLocal: entry.root.matrixWorld.clone().invert(),
        toLocalRotation: entry.root.getWorldQuaternion(new Quaternion()).invert(),
        settle: 0,
        manual: false,
        prompt: { label: 'Door', verb: 'open', interact: () => undefined },
      }
      door.prompt.interact = () => {
        door.manual = true
        this.setOpen(door, this.openAmount(door) < 0.5)
      }
      return door
    })
    this.centres = this.doors.map((d) => d.centre)
  }

  get count(): number {
    return this.doors.length
  }

  /** Once per rendered frame, before the sim steps. */
  update(session: FlightSession): void {
    const animations = useInteractive.getState().doorAnimations
    for (const door of this.doors) {
      const moving = door.id in animations
      if (moving) door.settle = SETTLE_FRAMES
      if (door.settle > 0) {
        this.world.rebuild(door.id)
        if (!moving) door.settle--
      }
    }

    const state = session.sim.state
    const ahead = pickAhead(this.centres, state.position, rotate(this.forward, state.attitude, { x: 0, y: 0, z: -1 }))
    const target = this.doors[ahead]
    if (target) {
      target.prompt.label = doorNode(target.id)?.name || 'Door'
      target.prompt.verb = this.openAmount(target) < 0.5 ? 'open' : 'close'
    }
    session.interactable = target?.prompt ?? null

    for (const door of this.doors) {
      if (door.manual || door.id in animations) continue
      const approach = this.approach(door, state)
      if (approach && approach.openAmount < 0.95 && shouldAutoOpen(approach)) this.setOpen(door, true)
    }
  }

  /** Every door the flight moved goes back to how the project has it. */
  restore(): void {
    const interactive = useInteractive.getState()
    for (const id of this.touched) {
      interactive.cancelDoorAnimation(id)
      interactive.removeDoorOpenState(id)
      useScene.getState().markDirty(id)
    }
    this.touched.clear()
  }

  dispose(): void {
    this.restore()
    this.world.dispose()
  }

  private openAmount(door: Door): number {
    const node = doorNode(door.id)
    if (!node) return 0
    const { field, full } = motion(node)
    return displayed(node, field) / full
  }

  private setOpen(door: Door, open: boolean): void {
    const node = doorNode(door.id)
    if (!node) return
    const { field, full } = motion(node)
    const from = displayed(node, field)
    const to = open ? full : 0
    if (Math.abs(to - from) < 1e-3) return
    useInteractive.getState().startDoorAnimation(door.id, { field, from, to, startedAt: null, durationMs: TOGGLE_MS, persist: false })
    this.touched.add(door.id)
  }

  private approach(door: Door, state: FlightState): DoorApproach | null {
    const s = state.position
    if (Math.hypot(s.x - door.centre.x, s.z - door.centre.z) > APPROACH_RANGE) return null
    const node = doorNode(door.id)
    if (!node) return null
    // The door's root is its hitbox box: x across the opening, y up, z through it.
    const local = this.p.set(s.x, s.y, s.z).applyMatrix4(door.toLocal)
    const vel = this.v.set(state.velocity.x, state.velocity.y, state.velocity.z).applyQuaternion(door.toLocalRotation)
    return {
      distance: Math.abs(local.z),
      lateral: Math.abs(local.x),
      halfWidth: node.width / 2,
      rise: local.y,
      halfHeight: node.height / 2,
      closingSpeed: local.z > 0 ? -vel.z : vel.z,
      speed: Math.hypot(state.velocity.x, state.velocity.y, state.velocity.z),
      openAmount: this.openAmount(door),
    }
  }
}
