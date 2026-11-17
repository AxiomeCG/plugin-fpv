import { describe, expect, test } from 'bun:test'
import { BoxGeometry, Mesh, MeshBasicMaterial } from 'three'
import { FlightSim, hoverThrottle, vec3, WHOOP_65 } from '../flight'
import { BreakableWorld, isGlassLike, isMaterialInvisible } from './breakable-world'
import { compositeWorld } from './composite-world'
import { floorWorld } from './simple-worlds'

/** A 1 × 1 m pane of 1 cm glass across the x axis at x = 2, centred at 1.2 m high. */
function pane(): Mesh {
  const mesh = new Mesh(new BoxGeometry(0.01, 1, 1), new MeshBasicMaterial({ transparent: true, opacity: 0.3 }))
  mesh.position.set(2, 1.2, 0)
  return mesh
}

function flyAt(speed: number, breakSpeed: number) {
  const glass = pane()
  const shattered: number[] = []
  const breakable = new BreakableWorld([glass], { breakSpeed: () => breakSpeed, onShatter: (p) => shattered.push(p.id) })
  const world = compositeWorld([breakable, floorWorld(0)])
  const sim = new FlightSim(WHOOP_65)
  sim.reset(vec3(0, 1.2, 0))
  sim.setArmed(true)
  sim.setSticks({ throttle: hoverThrottle(WHOOP_65), roll: 0, pitch: 0, yaw: 0 })
  sim.state.velocity.x = speed
  for (let i = 0; i < 90; i++) sim.step(1 / 120, world)
  return { sim, shattered, intact: breakable.panes[0]!.intact }
}

describe('breakable glass', () => {
  test('detects glass and invisible hitboxes', () => {
    expect(isGlassLike(pane())).toBe(true)
    expect(isGlassLike(new Mesh(new BoxGeometry(), new MeshBasicMaterial()))).toBe(false)
    expect(isMaterialInvisible(new Mesh(new BoxGeometry(), new MeshBasicMaterial({ visible: false })))).toBe(true)
  })

  test('slow: the pane holds and the drone bounces back', () => {
    const { sim, shattered, intact } = flyAt(2, 4)
    expect(shattered).toEqual([])
    expect(intact).toBe(true)
    expect(sim.state.position.x).toBeLessThan(2)
  })

  test('fast: the pane breaks, the drone flies through slowed, no crash', () => {
    const { sim, shattered, intact } = flyAt(10, 4)
    expect(shattered).toEqual([0])
    expect(intact).toBe(false)
    expect(sim.state.position.x).toBeGreaterThan(2.1)
    expect(sim.crash).toBeNull()
    expect(sim.armed).toBe(true)
  })

  test('restoreAll puts broken panes back', () => {
    const glass = pane()
    const breakable = new BreakableWorld([glass], { breakSpeed: () => 1, onShatter: () => {} })
    breakable.shatter(0, { speed: 5, energy: 1, normal: vec3(-1, 0, 0), position: vec3(), velocity: vec3(5, 0, 0) })
    expect(breakable.panes[0]!.intact).toBe(false)
    const restored: number[] = []
    breakable.restoreAll((p) => restored.push(p.id))
    expect(restored).toEqual([0])
    expect(breakable.panes[0]!.intact).toBe(true)
  })
})
