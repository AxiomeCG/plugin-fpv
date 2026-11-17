import type { Gate, Spawn } from '@pascal-app/plugin-fpv'
import { vec3 } from '@pascal-app/plugin-fpv/flight'

/**
 * Lab maps as box tables. One table drives both the rendered meshes and the
 * collision BVH, so what you see is exactly what you hit.
 */
export type Box = {
  size: [number, number, number]
  at: [number, number, number]
  color: string
  /** Surface texture: 1 m grid, 10 m grid with 1 m sub-lines, or grass. */
  grid?: 'fine' | 'coarse' | 'grass'
  /** A glass pane: see-through, and it breaks when hit fast enough. */
  glass?: true
  /** Rotation about +y, radians. */
  rotY?: number
}

export type LabMap = {
  id: string
  label: string
  description: string
  boxes: Box[]
  spawn: Spawn
  background: string
  /** Linear fog: [near, far], m. */
  fog?: [number, number]
  /**
   * Visual-only ground clutter (grass tufts) scattered within `radius` of the
   * origin. Small things rushing past near the ground are what the eye reads
   * as speed; they are too small to collide with.
   */
  tufts?: { count: number; radius: number; avoid: [number, number, number, number][] }
  /** Airframe the map is built for; selected when the map loads. */
  profileId?: string
  /** Race course, in order; gate 0 is start / finish. */
  gates?: Gate[]
}

/** One race gate on a course: centre of the ground under it, and height of its bottom bar. */
type CoursePoint = { x: number; z: number; bottom: number; color?: string }

const COURSE_COLORS = ['#ff6b1a', '#18c5d8', '#e0368f', '#f2c14e']

/**
 * Turn a list of course points into gate frames (boxes) and timing gates.
 * Each gate faces the bisector of its incoming and outgoing legs, so it is
 * square to the racing line.
 */
function course(points: CoursePoint[], open = 2.5): { boxes: Box[]; gates: Gate[] } {
  const bar = 0.2
  const outer = open + 2 * bar
  const boxes: Box[] = []
  const gates: Gate[] = []
  const unit = (x: number, z: number) => {
    const l = Math.hypot(x, z) || 1
    return { x: x / l, z: z / l }
  }
  points.forEach((p, i) => {
    const prev = points[(i - 1 + points.length) % points.length]!
    const next = points[(i + 1) % points.length]!
    const a = unit(p.x - prev.x, p.z - prev.z)
    const b = unit(next.x - p.x, next.z - p.z)
    const n = unit(a.x + b.x, a.z + b.z)
    const right = { x: n.z, z: -n.x }
    const rotY = Math.atan2(-right.z, right.x)
    const cy = p.bottom + outer / 2
    const color = p.color ?? COURSE_COLORS[i % COURSE_COLORS.length]!
    const off = (open + bar) / 2
    boxes.push(
      { size: [bar, outer, bar], at: [p.x - right.x * off, cy, p.z - right.z * off], color, rotY },
      { size: [bar, outer, bar], at: [p.x + right.x * off, cy, p.z + right.z * off], color, rotY },
      { size: [outer, bar, bar], at: [p.x, p.bottom + bar / 2, p.z], color, rotY },
      { size: [outer, bar, bar], at: [p.x, p.bottom + outer - bar / 2, p.z], color, rotY },
    )
    gates.push({ center: vec3(p.x, cy, p.z), normal: vec3(n.x, 0, n.z), width: open, height: open })
  })
  return { boxes, gates }
}

/** Deterministic PRNG so every visit gets the same trees. */
function seeded(seed: number): () => number {
  let a = seed
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Axis-aligned keep-out rectangles [minX, minZ, maxX, maxZ]. */
const inside = (x: number, z: number, areas: [number, number, number, number][]) =>
  areas.some(([x0, z0, x1, z1]) => x >= x0 && x <= x1 && z >= z0 && z <= z1)

/** Box trees (trunk + canopy), solid, scattered in a ring around the action. */
function trees(count: number, rMin: number, rMax: number, avoid: [number, number, number, number][]): Box[] {
  const rand = seeded(7)
  const out: Box[] = []
  while (out.length < count * 2) {
    const a = rand() * Math.PI * 2
    const r = rMin + rand() * (rMax - rMin)
    const x = Math.cos(a) * r
    const z = Math.sin(a) * r
    if (inside(x, z, avoid)) continue
    const height = 3 + rand() * 4
    const crown = 2.5 + rand() * 2.5
    out.push({ size: [0.35, height, 0.35], at: [x, height / 2, z], color: '#5a4230' })
    out.push({ size: [crown, crown * 0.9, crown], at: [x, height + crown * 0.35, z], color: rand() > 0.5 ? '#3f6b2f' : '#4d7a36' })
  }
  return out
}

/** Where the field keeps clear: the bando, launch lane, gates, containers, tower. */
const FIELD_CLEAR: [number, number, number, number][] = [
  [-16, -10, 16, 10],
  [-8, 20, 8, 70],
  [-35, -5, -25, 5],
  [25, -25, 35, -15],
  [-5, -35, 5, -25],
  [-50, 20, -30, 33],
  [35, 25, 55, 35],
  [35, -50, 45, -40],
  [-25, 38, 25, 48],
]

/** A square race gate; `spans` is the axis its width runs along. */
function gate(cx: number, bottom: number, cz: number, spans: 'x' | 'z', color: string, open = 1): Box[] {
  const bar = open * 0.08
  const outer = open + 2 * bar
  const offset = (open + bar) / 2
  const post = (d: number): Box => ({
    size: [bar, outer, bar],
    at: spans === 'x' ? [cx + d, bottom + outer / 2, cz] : [cx, bottom + outer / 2, cz + d],
    color,
  })
  const beam = (y: number): Box => ({ size: spans === 'x' ? [outer, bar, bar] : [bar, bar, outer], at: [cx, y, cz], color })
  return [post(-offset), post(offset), beam(bottom + bar / 2), beam(bottom + outer - bar / 2)]
}

function table(cx: number, cz: number): Box[] {
  const top: Box = { size: [1.6, 0.05, 0.8], at: [cx, 0.75, cz], color: '#6b4f3a' }
  const leg = (dx: number, dz: number): Box => ({ size: [0.05, 0.725, 0.05], at: [cx + dx, 0.3625, cz + dz], color: '#3d2e22' })
  return [top, leg(-0.75, -0.35), leg(0.75, -0.35), leg(-0.75, 0.35), leg(0.75, 0.35)]
}

const WALL = '#d9d4cb'
const TRIM = '#8f877b'

/**
 * 16 × 3.2 × 10 m training hall, split by a partition with a door and a
 * window — the openings a firefighting or inspection pilot has to thread —
 * plus pillars, race gates, a table to fly under and a ceiling duct.
 */
const HALL: LabMap = {
  id: 'hall',
  label: 'Training hall (whoop)',
  profileId: 'whoop-65',
  description: '16 × 10 m indoor hall: door, window, gates, a table to fly under.',
  background: '#1b1d21',
  spawn: { position: vec3(0, 0.02, 3.5), heading: 0 },
  boxes: [
    // Shell: 20 cm slabs and walls, like Pascal's.
    { size: [16.4, 0.2, 10.4], at: [0, -0.1, 0], color: '#b7b1a6', grid: 'fine' },
    { size: [16.4, 0.2, 10.4], at: [0, 3.3, 0], color: '#efece6' },
    { size: [0.2, 3.2, 10.4], at: [-8.1, 1.6, 0], color: WALL, grid: 'fine' },
    { size: [0.2, 3.2, 10.4], at: [8.1, 1.6, 0], color: WALL, grid: 'fine' },
    { size: [16.4, 3.2, 0.2], at: [0, 1.6, -5.1], color: WALL, grid: 'fine' },
    { size: [16.4, 3.2, 0.2], at: [0, 1.6, 5.1], color: WALL, grid: 'fine' },
    // Partition at x = 3 with a window (z −3.6…−2.4, y 1…2) and a door (z ±0.45, 2.1 m).
    { size: [0.15, 3.2, 1.4], at: [3, 1.6, -4.3], color: WALL },
    { size: [0.15, 1, 1.2], at: [3, 0.5, -3], color: WALL },
    { size: [0.15, 1.2, 1.2], at: [3, 2.6, -3], color: WALL },
    { size: [0.15, 3.2, 1.95], at: [3, 1.6, -1.425], color: WALL },
    { size: [0.15, 1.1, 0.9], at: [3, 2.65, 0], color: TRIM },
    { size: [0.15, 3.2, 4.55], at: [3, 1.6, 2.725], color: WALL },
    // Pillars.
    ...[-5, -1].flatMap((x) => [-2, 2].map((z): Box => ({ size: [0.4, 3.2, 0.4], at: [x, 1.6, z], color: TRIM }))),
    // Gates.
    ...gate(0, 0.5, 0.8, 'x', '#ff6b1a'),
    ...gate(-3, 1.2, -3.5, 'x', '#18c5d8'),
    ...gate(-6.5, 0.3, 0, 'z', '#e0368f'),
    // Second room: table to fly under, shelving, crates.
    ...table(5.5, 2.5),
    { size: [0.4, 2, 2], at: [7.7, 1, -3], color: '#556070' },
    { size: [0.6, 0.6, 0.6], at: [5, 0.3, -2.5], color: '#a3743f' },
    { size: [0.6, 0.6, 0.6], at: [5.2, 0.9, -2.4], color: '#b8854a' },
    // Ceiling duct across the hall — the classic inspection target.
    { size: [14, 0.35, 0.35], at: [-1, 2.9, -4], color: '#9aa3ab' },
    // Glass: the partition window, and a glazed screen between the pillars.
    { size: [0.02, 1, 1.2], at: [3, 1.5, -3], color: '#bfe3ff', glass: true },
    { size: [3.6, 2.4, 0.02], at: [-3, 1.2, -2], color: '#bfe3ff', glass: true },
  ],
}

const CONCRETE = '#a9a59d'
const RUST = '#8a5a3c'

/** A floor slab of the bando with a 6 × 6 m void at x 0…6, z −6…0 to dive through. */
function holedSlab(y: number): Box[] {
  const t = 0.25
  return [
    { size: [12, t, 12], at: [-6, y, 0], color: CONCRETE },
    { size: [6, t, 12], at: [9, y, 0], color: CONCRETE },
    { size: [6, t, 6], at: [3, y, 3], color: CONCRETE },
  ]
}

/** A stack of shipping containers (12.2 × 2.6 × 2.44 m). */
function containers(x: number, z: number, levels: number, color: string): Box[] {
  return Array.from({ length: levels }, (_, i): Box => ({ size: [12.2, 2.6, 2.44], at: [x, 1.3 + i * 2.6, z], color: i % 2 ? '#3f6f8a' : color }))
}

/**
 * 240 × 240 m open field for 5" freestyle: a three-storey concrete frame (the
 * "bando") with slab voids to dive through, big race gates, container stacks
 * and a 30 m tower to orbit.
 */
/** The field's fixed scenery: bando, containers, tower, glazing (no trees, gates or ground). */
const FIELD_SCENERY: Box[] = [
  // Launch pad.
  { size: [4, 0.04, 4], at: [0, 0.02, 55], color: '#50545a' },
  // Bando: 24 × 12 m frame, columns every 6 m, slabs at 3.5 / 7 m, roof at 10.5 m.
  ...[-12, -6, 0, 6, 12].flatMap((x) =>
    [-6, 0, 6].map((z): Box => ({ size: [0.45, 10.5, 0.45], at: [x, 5.25, z], color: CONCRETE })),
  ),
  ...holedSlab(3.5),
  ...holedSlab(7),
  { size: [24.5, 0.3, 12.5], at: [0, 10.6, 0], color: '#9c978e' },
  // A few ground-floor walls with gaps, so the frame is not just a cage.
  { size: [11.5, 3.3, 0.2], at: [-6, 1.65, -6], color: '#b9b3a8' },
  { size: [0.2, 3.3, 5.5], at: [12, 1.65, 3], color: '#b9b3a8' },
  { size: [5.5, 1.2, 0.2], at: [9, 2.9, 6], color: '#b9b3a8' },
  // Containers.
  ...containers(-40, 25, 2, RUST),
  ...containers(-40, 28.5, 3, '#5d7a3c'),
  ...containers(45, 30, 1, RUST),
  // Tower to orbit.
  { size: [1.2, 30, 1.2], at: [40, 15, -45], color: '#c9ccd1' },
  { size: [4, 0.3, 4], at: [40, 30.15, -45], color: '#d24b3c' },
  // Glazing on the bando: a shopfront under the east lintel, two upper windows.
  { size: [5.5, 2.25, 0.03], at: [9, 1.125, 6], color: '#bfe3ff', glass: true },
  { size: [5.5, 3, 0.03], at: [-9, 5.25, -6], color: '#bfe3ff', glass: true },
  { size: [5.5, 3, 0.03], at: [-3, 5.25, -6], color: '#bfe3ff', glass: true },
]

const FIELD_GROUND: Box = { size: [240, 0.2, 240], at: [0, -0.1, 0], color: '#7b8f58', grid: 'grass' }

const FIELD: LabMap = {
  id: 'field',
  label: 'Bando field (5")',
  description: '240 × 240 m outdoor field: concrete frame with dive voids, 2.5 m gates, containers, a 30 m tower.',
  background: '#a9c7de',
  fog: [90, 320],
  spawn: { position: vec3(0, 0.1, 55), heading: 0 },
  tufts: { count: 9000, radius: 110, avoid: FIELD_CLEAR.slice(0, 1) },
  profileId: 'freestyle-5',
  boxes: [
    FIELD_GROUND,
    ...trees(70, 22, 115, FIELD_CLEAR),
    ...FIELD_SCENERY,
    // Gates: 2.5 m openings around the field.
    ...gate(0, 1, 30, 'x', '#ff6b1a', 2.5),
    ...gate(-30, 3, 0, 'z', '#18c5d8', 2.5),
    ...gate(30, 0.5, -20, 'z', '#e0368f', 2.5),
    ...gate(0, 14, -30, 'x', '#f2c14e', 2.5),
    // Bollards to slalom.
    ...[-20, -10, 0, 10, 20].map((x, i): Box => ({ size: [0.4, 2, 0.4], at: [x, 1, 42 + (i % 2) * 3], color: '#e6e0d4' })),
  ],
}

/**
 * Race circuit around the bando field: 12 gates, ~400 m a lap — past the
 * containers, up high by the tower, and an indoor section: in through the
 * bando's north face, a turn under the slab, out to the west.
 */
const RACE_COURSE = course([
  { x: 0, z: 40, bottom: 0.5, color: '#f4f4f4' },
  { x: -28, z: 33, bottom: 1.2 },
  { x: -50, z: 10, bottom: 0.8 },
  { x: -42, z: -24, bottom: 3.5 },
  { x: -10, z: -34, bottom: 1.2 },
  { x: 20, z: -40, bottom: 2 },
  { x: 42, z: -26, bottom: 7 },
  { x: 54, z: 2, bottom: 1.5 },
  { x: 30, z: 20, bottom: 1 },
  { x: 3, z: 13, bottom: 0.6 },
  { x: -4, z: 3, bottom: 0.4 },
  { x: -20, z: 12, bottom: 0.6 },
])

const RACE: LabMap = {
  id: 'race',
  label: 'Race circuit (5")',
  description: '12-gate circuit through the bando field, with an indoor section. The white gate starts and ends a lap.',
  background: '#a9c7de',
  fog: [110, 360],
  spawn: { position: vec3(0, 0.1, 55), heading: 0 },
  tufts: { count: 9000, radius: 110, avoid: FIELD_CLEAR.slice(0, 1) },
  profileId: 'freestyle-5',
  gates: RACE_COURSE.gates,
  boxes: [FIELD_GROUND, ...trees(60, 66, 115, FIELD_CLEAR), ...FIELD_SCENERY, ...RACE_COURSE.boxes],
}

export const MAPS: readonly LabMap[] = [HALL, FIELD, RACE]

export const mapById = (id: string): LabMap => MAPS.find((m) => m.id === id) ?? HALL
