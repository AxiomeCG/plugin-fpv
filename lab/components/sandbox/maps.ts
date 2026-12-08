import type { MaterialId } from './scene-materials'
import type { Gate, Spawn } from '@pascal-app/plugin-fpv'
import { vec3 } from '@pascal-app/plugin-fpv/flight'

/**
 * Static map props share their geometry with the flight collision world.
 */
export type Box = {
  size: [number, number, number]
  at: [number, number, number]
  color: string
  material?: MaterialId
  shape?: 'box' | 'cylinder' | 'airgate'
  opening?: number
  rotZ?: number
  emissive?: string
  noCollide?: boolean
  castShadow?: boolean
  receiveShadow?: boolean
  /** A glass pane: see-through, and it breaks when hit fast enough. */
  glass?: true
  /** Rotation about +y, radians. */
  rotY?: number
}

export type TreeSpec = {
  x: number
  z: number
  height: number
  crown: number
  species: 'broadleaf' | 'cypress' | 'pine'
}

export type LabMap = {
  trees?: TreeSpec[]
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
 * Turn course points into airgate frames and timing gates.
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
    boxes.push({
      shape: 'airgate',
      material: 'gate-banner',
      opening: open,
      size: [outer, outer, bar],
      at: [p.x, cy, p.z],
      color,
      rotY,
    })
    gates.push({ center: vec3(p.x, cy, p.z), normal: vec3(n.x, 0, n.z), width: open, height: open })
  })
  return { boxes, gates }
}

/** Deterministic PRNG so every visit gets the same trees. */
export function seeded(seed: number): () => number {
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

/** Place a repeatable woodland outside the flight corridors. */
function trees(count: number, rMin: number, rMax: number, avoid: [number, number, number, number][]): TreeSpec[] {
  const rand = seeded(7)
  const out: TreeSpec[] = []
  while (out.length < count) {
    const a = rand() * Math.PI * 2
    const r = rMin + rand() * (rMax - rMin)
    const x = Math.cos(a) * r
    const z = Math.sin(a) * r
    if (inside(x, z, avoid)) continue
    const height = 3 + rand() * 4
    const crown = 2.5 + rand() * 2.5
    out.push({ x, z, height, crown, species: (['broadleaf', 'cypress', 'pine'] as const)[Math.floor(rand() * 3)]! })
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
  return [
    {
      shape: 'airgate',
      material: 'gate-banner',
      opening: open,
      size: [outer, outer, bar],
      at: [cx, bottom + outer / 2, cz],
      color,
      rotY: spans === 'x' ? 0 : Math.PI / 2,
    },
  ]
}

function table(cx: number, cz: number): Box[] {
  const top: Box = { size: [1.6, 0.05, 0.8], at: [cx, 0.75, cz], material: 'timber', color: '#6b4f3a' }
  const leg = (dx: number, dz: number): Box => ({
    size: [0.05, 0.725, 0.05],
    at: [cx + dx, 0.3625, cz + dz],
    material: 'timber',
    color: '#3d2e22',
  })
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
  spawn: { position: vec3(0, 0.06, 3.5), heading: 0 },
  boxes: [
    // Shell: 20 cm slabs and walls, like Pascal's.
    { size: [16.4, 0.2, 10.4], at: [0, -0.1, 0], color: '#c4c6c3', material: 'epoxy' },
    { size: [16.4, 0.2, 10.4], at: [0, 3.3, 0], color: '#efece6', material: 'wall-panel', castShadow: false },
    { size: [0.2, 3.2, 10.4], at: [-8.1, 1.6, 0], material: 'wall-panel', color: WALL },
    { size: [0.2, 3.2, 10.4], at: [8.1, 1.6, 0], material: 'wall-panel', color: WALL },
    { size: [16.4, 3.2, 0.2], at: [0, 1.6, -5.1], material: 'wall-panel', color: WALL },
    { size: [16.4, 3.2, 0.2], at: [0, 1.6, 5.1], material: 'wall-panel', color: WALL },
    // Partition at x = 3 with a window (z −3.6…−2.4, y 1…2) and a door (z ±0.45, 2.1 m).
    { size: [0.15, 3.2, 1.4], at: [3, 1.6, -4.3], material: 'wall-panel', color: WALL },
    { size: [0.15, 1, 1.2], at: [3, 0.5, -3], material: 'wall-panel', color: WALL },
    { size: [0.15, 1.2, 1.2], at: [3, 2.6, -3], material: 'wall-panel', color: WALL },
    { size: [0.15, 3.2, 1.95], at: [3, 1.6, -1.425], material: 'wall-panel', color: WALL },
    { size: [0.15, 1.1, 0.9], at: [3, 2.65, 0], material: 'timber', color: TRIM },
    { size: [0.15, 3.2, 4.55], at: [3, 1.6, 2.725], material: 'wall-panel', color: WALL },
    // Pillars.
    ...[-5, -1].flatMap((x) =>
      [-2, 2].map((z): Box => ({
        shape: 'cylinder',
        size: [0.4, 3.2, 0.4],
        at: [x, 1.6, z],
        material: 'timber',
        color: TRIM,
      })),
    ),
    ...[-5, -1].flatMap((x) =>
      [-2, 2].map((z): Box => ({
        shape: 'cylinder',
        size: [0.53, 0.22, 0.53],
        at: [x, 0.11, z],
        color: '#585f63',
        material: 'slate',
      })),
    ),
    ...[-6, -2, 2, 5].map((x): Box => ({
      size: [0.04, 0.32, 0.05],
      at: [x, 3.04, -4],
      color: '#555b62',
      material: 'slate',
    })),
    ...[-4.92, 4.92].map((z): Box => ({
      size: [16, 0.14, 0.12],
      at: [0, 2.7, z],
      color: '#ac8059',
      material: 'timber',
    })),
    // Gates.
    ...gate(0, 0.5, 0.8, 'x', '#ff6b1a'),
    ...gate(-3, 1.2, -3.5, 'x', '#18c5d8'),
    ...gate(-6.5, 0.3, 0, 'z', '#e0368f'),
    // Second room: table to fly under, shelving, crates.
    ...table(5.5, 2.5),
    { size: [0.4, 2, 2], at: [7.7, 1, -3], color: '#556070' },
    { size: [0.6, 0.6, 0.6], at: [5, 0.3, -2.5], material: 'timber', color: '#a3743f' },
    { size: [0.6, 0.6, 0.6], at: [5.2, 0.9, -2.4], material: 'timber', color: '#b8854a' },
    ...[
      [5, 0.3, -2.5],
      [5.2, 0.9, -2.4],
    ].flatMap(([x, y, z]) =>
      [-0.23, 0.23].map((dy): Box => ({
        size: [0.62, 0.055, 0.62],
        at: [x!, y! + dy, z!],
        color: '#805e3b',
        material: 'timber',
      })),
    ),
    // Ceiling duct across the hall — the classic inspection target.
    {
      shape: 'cylinder',
      rotZ: Math.PI / 2,
      material: 'corrugated',
      size: [0.35, 14, 0.35],
      at: [-1, 2.9, -4],
      color: '#9aa3ab',
    },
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
    { size: [12, t, 12], at: [-6, y, 0], material: 'concrete', color: CONCRETE },
    { size: [6, t, 12], at: [9, y, 0], material: 'concrete', color: CONCRETE },
    { size: [6, t, 6], at: [3, y, 3], material: 'concrete', color: CONCRETE },
  ]
}

/** A stack of shipping containers (12.2 × 2.6 × 2.44 m). */
function containers(x: number, z: number, levels: number, color: string): Box[] {
  return Array.from({ length: levels }, (_, i): Box => ({
    size: [12.2, 2.6, 2.44],
    at: [x, 1.3 + i * 2.6, z],
    material: 'corrugated',
    color: i % 2 ? '#3f6f8a' : color,
  }))
}

/**
 * 240 × 240 m open field for 5" freestyle: a three-storey concrete frame (the
 * "bando") with slab voids to dive through, big race gates, container stacks
 * and a 30 m tower to orbit.
 */
/** The field's fixed scenery: bando, containers, tower, glazing (no trees, gates or ground). */
const FIELD_SCENERY: Box[] = [
  // Launch pad.
  { size: [4, 0.04, 4], at: [0, 0.02, 55], color: '#ffffff', material: 'helipad' },
  // Bando: 24 × 12 m frame, columns every 6 m, slabs at 3.5 / 7 m, roof at 10.5 m.
  ...[-12, -6, 0, 6, 12].flatMap((x) =>
    [-6, 0, 6].map((z): Box => ({ size: [0.45, 10.5, 0.45], at: [x, 5.25, z], material: 'concrete', color: CONCRETE })),
  ),
  ...holedSlab(3.5),
  ...holedSlab(7),
  { size: [24.5, 0.3, 12.5], at: [0, 10.6, 0], color: '#9c978e' },
  // A few ground-floor walls with gaps, so the frame is not just a cage.
  { size: [11.5, 3.3, 0.2], at: [-6, 1.65, -6], color: '#b9b3a8' },
  { size: [0.2, 3.3, 5.5], at: [12, 1.65, 3], color: '#b9b3a8' },
  { size: [5.5, 1.2, 0.2], at: [9, 2.9, 6], color: '#b9b3a8' },
  ...[-12, -6, 0, 6, 12].flatMap((x) =>
    [-6, 0, 6].flatMap((z) =>
      [3.3, 6.8, 10.32].map((y): Box => ({
        size: [0.7, 0.15, 0.7],
        at: [x, y, z],
        color: '#626864',
        material: 'slate',
      })),
    ),
  ),
  ...[3.5, 7, 10.6].flatMap((y) =>
    [-6.1, 6.1].map((z): Box => ({ size: [24.5, 0.16, 0.14], at: [0, y, z], color: CONCRETE, material: 'concrete' })),
  ),
  // Containers.
  ...containers(-40, 25, 2, RUST),
  ...containers(-40, 28.5, 3, '#5d7a3c'),
  ...containers(45, 30, 1, RUST),
  // Tower to orbit.
  ...[-1, 1].flatMap((dx) =>
    [-1, 1].map((dz): Box => ({
      shape: 'cylinder',
      size: [0.18, 30, 0.18],
      at: [40 + dx, 15, -45 + dz],
      material: 'slate',
      color: '#a1a7aa',
    })),
  ),
  ...Array.from({ length: 10 }, (_, i) =>
    [-1, 1].flatMap((side) =>
      [0, Math.PI / 2].map((rotY): Box => ({
        size: [0.12, Math.sqrt(13), 0.12],
        at: [40 + (rotY ? side : 0), 1.5 + 3 * i, -45 + (rotY ? 0 : side)],
        rotY,
        rotZ: (i % 2 ? 1 : -1) * Math.atan2(2, 3),
        material: 'slate',
        color: '#89959a',
      })),
    ),
  ).flat(),
  { shape: 'cylinder', size: [0.32, 0.45, 0.32], at: [40, 30.5, -45], emissive: '#ff2812', color: '#ff4737' },
  { size: [4, 0.3, 4], at: [40, 30.15, -45], color: '#d24b3c' },
  // Glazing on the bando: a shopfront under the east lintel, two upper windows.
  { size: [5.5, 2.25, 0.03], at: [9, 1.125, 6], color: '#bfe3ff', glass: true },
  { size: [5.5, 3, 0.03], at: [-9, 5.25, -6], color: '#bfe3ff', glass: true },
  { size: [5.5, 3, 0.03], at: [-3, 5.25, -6], color: '#bfe3ff', glass: true },
]

const FIELD_GROUND: Box = { size: [240, 0.2, 240], at: [0, -0.1, 0], color: '#6f8750', material: 'meadow' }

const FIELD: LabMap = {
  id: 'field',
  label: 'Bando field (5")',
  description: '240 × 240 m outdoor field: concrete frame with dive voids, 2.5 m gates, containers, a 30 m tower.',
  background: '#a9c7de',
  fog: [90, 320],
  spawn: { position: vec3(0, 0.1, 55), heading: 0 },
  tufts: { count: 9000, radius: 110, avoid: FIELD_CLEAR },
  profileId: 'freestyle-5',
  trees: trees(70, 22, 115, FIELD_CLEAR),
  boxes: [
    FIELD_GROUND,

    ...FIELD_SCENERY,
    // Gates: 2.5 m openings around the field.
    ...gate(0, 1, 30, 'x', '#ff6b1a', 2.5),
    ...gate(-30, 3, 0, 'z', '#18c5d8', 2.5),
    ...gate(30, 0.5, -20, 'z', '#e0368f', 2.5),
    ...gate(0, 14, -30, 'x', '#f2c14e', 2.5),
    ...[-20, -10, 0, 10, 20].flatMap((x, i) =>
      [0.9, 1.55].map((y): Box => ({
        shape: 'cylinder',
        size: [0.404, 0.3, 0.404],
        at: [x, y, 42 + (i % 2) * 3],
        color: '#fc792e',
      })),
    ),
    // Bollards to slalom.
    ...[-20, -10, 0, 10, 20].map((x, i): Box => ({
      shape: 'cylinder',
      size: [0.4, 2, 0.4],
      at: [x, 1, 42 + (i % 2) * 3],
      color: '#e6e0d4',
    })),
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
  tufts: { count: 9000, radius: 110, avoid: FIELD_CLEAR },
  profileId: 'freestyle-5',
  gates: RACE_COURSE.gates,
  trees: trees(60, 66, 115, FIELD_CLEAR),
  boxes: [FIELD_GROUND, ...FIELD_SCENERY, ...RACE_COURSE.boxes],
}

/** Where the courtyard estate keeps clear of perimeter trees: villa, pool deck, colonnade, terrace pad, tower. */
const ESTATE_CLEAR: [number, number, number, number][] = [
  [-28, -28, 28, 28],
  [22, -32, 38, -14],
]

const LIMESTONE = '#e3ddd2'
const TRAVERTINE = '#cfc7b8'
const TIMBER = '#8b6543'
const SLATE = '#3a4149'
const WATER = '#4a98b0'

const CINEMATIC_ESTATE: LabMap = {
  id: 'estate',
  label: 'Courtyard estate (Mini 4 Pro)',
  profileId: 'mini-4-pro',
  description:
    'Modern architectural courtyard, terrace, pool deck, colonnade and lookout tower designed for Mini 4 Pro camera pans, reveals, and obstacle-sensing practice.',
  background: '#9cc3e6',
  fog: [75, 260],
  spawn: { position: vec3(0, 0.12, 18), heading: 0 },
  tufts: { count: 4500, radius: 90, avoid: ESTATE_CLEAR },
  boxes: [
    // Meadow ground + limestone courtyard plaza & takeoff terrace.
    { size: [200, 0.2, 200], at: [0, -0.1, 0], color: '#798f5c', material: 'meadow' },
    { size: [34, 0.08, 36], at: [0, 0, 2], material: 'travertine', color: TRAVERTINE },
    { size: [4.2, 0.04, 4.2], at: [0, 0.04, 18], color: '#ffffff', material: 'helipad' },

    // Reflecting pool deck & coping in the center of the courtyard.
    { size: [12, 0.08, 7], at: [0, 0.082, 6], material: 'travertine', color: '#20605b' },
    { size: [12, 0.012, 7], at: [0, 0.146, 6], material: 'water', color: WATER },
    { size: [13, 0.18, 0.5], at: [0, 0.11, 2.25], material: 'limestone', color: LIMESTONE },
    { size: [13, 0.18, 0.5], at: [0, 0.11, 9.75], material: 'limestone', color: LIMESTONE },
    { size: [0.5, 0.18, 7], at: [-6.25, 0.11, 6], material: 'limestone', color: LIMESTONE },
    { size: [0.5, 0.18, 7], at: [6.25, 0.11, 6], material: 'limestone', color: LIMESTONE },

    // Main two-storey architectural villa massing facing the courtyard (z = -6..-18).
    { size: [20, 0.35, 11], at: [0, 0.18, -11], material: 'travertine', color: TRAVERTINE },
    // Ground-floor wings & open central gallery.
    { size: [6, 3.8, 10], at: [-7, 2.1, -11], material: 'limestone', color: LIMESTONE },
    { size: [6, 3.8, 10], at: [7, 2.1, -11], material: 'limestone', color: LIMESTONE },
    { size: [8, 3.8, 0.35], at: [0, 2.1, -15.8], material: 'limestone', color: LIMESTONE },
    // Recessed cedar screens sit inside a stone frame on each courtyard wing.
    ...[-7, 7].flatMap((x) => [
      { size: [4.8, 2.55, 0.12], at: [x, 2.05, -5.93], color: '#504b44', material: 'slate' } as Box,
      ...Array.from({ length: 18 }, (_, i): Box => ({
        size: [0.095, 2.52, 0.23],
        at: [x - 2.21 + i * 0.26, 2.05, -5.78],
        rotY: -0.28,
        color: '#a57a50',
        material: 'timber',
      })),
      { size: [5.05, 0.14, 0.56], at: [x, 0.73, -5.76], color: LIMESTONE, material: 'limestone' } as Box,
    ]),
    // Cantilevered upper storey + deep architectural eaves.
    { size: [24, 0.45, 12.5], at: [0, 4.1, -10.4], material: 'slate', color: SLATE },
    ...[-3.625, 7.625].map((x): Box => ({
      size: [4.75, 3.4, 9.5],
      at: [x, 5.95, -11.2],
      material: 'limestone',
      color: LIMESTONE,
    })),
    { size: [6.5, 3.4, 0.24], at: [2, 5.95, -15.82], material: 'timber', color: TIMBER },
    { size: [22, 0.4, 12], at: [1, 7.85, -10.6], material: 'slate', color: SLATE },
    // Rooftop terrace glass balustrade & courtyard gallery curtain walls (breakable!).
    { size: [7.8, 3.6, 0.04], at: [0, 2.1, -6.4], color: '#bfe3ff', glass: true },
    { size: [6.5, 2.8, 0.04], at: [2, 5.8, -6.5], color: '#bfe3ff', glass: true },
    { size: [11, 1.1, 0.04], at: [-5.5, 4.9, -4.4], color: '#bfe3ff', glass: true },

    // West colonnade (6 limestone columns + continuous beam) for tracking shots & obstacle-sensing.
    ...[-2, 2, 6, 10, 14].map((z): Box => ({
      shape: 'cylinder',
      size: [0.55, 4.2, 0.55],
      at: [-13.5, 2.1, z],
      material: 'limestone',
      color: LIMESTONE,
    })),
    { size: [1.4, 0.45, 18.5], at: [-13.5, 4.35, 6], material: 'slate', color: SLATE },

    // East timber pergola & garden lounge pavilion.
    ...[-1, 5, 11].flatMap((z) =>
      [11.5, 15.5].map((x): Box => ({ size: [0.32, 3.4, 0.32], at: [x, 1.7, z], material: 'timber', color: TIMBER })),
    ),
    ...Array.from({ length: 11 }, (_, i): Box => ({
      size: [4.6, 0.16, 0.24],
      at: [13.5, 3.48, -1 + i * 1.2],
      material: 'timber',
      color: TIMBER,
    })),
    { size: [0.24, 0.24, 13], at: [11.5, 3.32, 5], material: 'timber', color: TIMBER },
    { size: [0.24, 0.24, 13], at: [15.5, 3.32, 5], material: 'timber', color: TIMBER },

    // Architectural lookout tower (18 m tall) to the north-east for ascending orbits & reveals.
    { size: [4.4, 18, 4.4], at: [28, 9, -22], material: 'limestone', color: LIMESTONE },
    { size: [6.4, 0.4, 6.4], at: [28, 18.2, -22], material: 'slate', color: SLATE },
    { size: [6.4, 1.1, 0.06], at: [28, 18.95, -18.85], color: '#bfe3ff', glass: true },
    { size: [6.4, 1.1, 0.06], at: [28, 18.95, -25.15], color: '#bfe3ff', glass: true },
    { size: [0.06, 1.1, 6.4], at: [24.85, 18.95, -22], color: '#bfe3ff', glass: true },
    { size: [0.06, 1.1, 6.4], at: [31.15, 18.95, -22], color: '#bfe3ff', glass: true },

    { size: [6.8, 0.2, 6.8], at: [28, 21, -22], material: 'slate', color: SLATE },
    ...[-2.8, 2.8].flatMap((dx) =>
      [-2.8, 2.8].map((dz): Box => ({
        size: [0.12, 2.8, 0.12],
        at: [28 + dx, 19.6, -22 + dz],
        material: 'slate',
        color: SLATE,
      })),
    ),
    ...[-8, 8].map((x): Box => ({
      size: [1.4, 0.42, 8],
      at: [x, 0.25, 5.5],
      material: 'travertine',
      color: TRAVERTINE,
    })),
  ],
  trees: [
    ...trees(54, 30, 88, ESTATE_CLEAR),
    { x: -10, z: 15, height: 4, crown: 3.8, species: 'broadleaf' },
    { x: 10, z: 15, height: 5, crown: 2, species: 'cypress' },
  ],
}

export const MAPS: readonly LabMap[] = [HALL, FIELD, RACE, CINEMATIC_ESTATE]

export const mapById = (id: string): LabMap => MAPS.find((m) => m.id === id) ?? HALL
