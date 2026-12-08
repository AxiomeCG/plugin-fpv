import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo } from 'react'
import {
  BoxGeometry,
  type BufferGeometry,
  CircleGeometry,
  CylinderGeometry,
  DoubleSide,
  Group,
  type Material,
  Matrix4,
  MathUtils,
  Mesh,
  MeshStandardMaterial,
  type Object3D,
  Quaternion,
  Vector3,
} from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import type { DroneProfile } from '../flight'
import type { FlightSession } from '../runtime/session'
import { activeProfile, useFpv } from '../store'

const DEFAULT_MODEL_BASE_URL = '/models/dji-mini-4-pro'

const MINI_ROTOR_SPECS = [
  { name: 'rear_right', pos: [-0.068, -0.1105, 0.034] as const, mesh: 'propeller_cw.glb', spin: -1 as const },
  { name: 'front_right', pos: [0.078, -0.1105, 0.055] as const, mesh: 'propeller_ccw.glb', spin: 1 as const },
  { name: 'rear_left', pos: [-0.068, 0.1105, 0.034] as const, mesh: 'propeller_ccw.glb', spin: 1 as const },
  { name: 'front_left', pos: [0.078, 0.1105, 0.055] as const, mesh: 'propeller_cw.glb', spin: -1 as const },
] as const

const BODY_MESHES = ['body_shell.glb', 'body_mid.glb', 'body_dark.glb', 'body_black.glb'] as const

// Zero-allocation scratch objects for live gimbal stabilization.
const invBodyQ = new Quaternion()
const upBody = new Vector3()
const WORLD_UP = new Vector3(0, 1, 0)

type GimbalRig = {
  rollPivot: Object3D
  pitchPivot: Object3D
  verticalPivot: Object3D
  /** 'urdf' uses URDF (+X fwd, +Y left, +Z up); 'three' uses Three.js (+X right, +Y up, -Z fwd). */
  frame: 'urdf' | 'three'
}

type ModelHandle = {
  group: Group
  fallbackRoot: Group | null
  /** Rotor groups/meshes spun every frame (URDF rotors spin around Z, FPV discs spin around Z). */
  getRotors: () => Object3D[]
  getBlurDiscs: () => Mesh[]
  getGimbal: () => GimbalRig | null
  setActiveParts?: (rotors: Object3D[], blurDiscs: Mesh[], gimbal: GimbalRig) => void
  resetToFallback?: () => void
  dispose: () => void
}

function tagNoCollide(root: Object3D): void {
  root.traverse((obj) => {
    obj.userData.noCollide = true
  })
}

function disposeSceneResources(roots: Object3D[]): void {
  const geometries = new Set<BufferGeometry>()
  const materials = new Set<Material>()
  for (const root of roots) {
    root.traverse((obj) => {
      const mesh = obj as Mesh
      if (!mesh.isMesh) return
      if (mesh.geometry) geometries.add(mesh.geometry)
      const mat = mesh.material
      if (Array.isArray(mat)) {
        for (const m of mat) materials.add(m)
      } else if (mat) {
        materials.add(mat)
      }
    })
  }
  for (const g of geometries) g.dispose()
  for (const m of materials) {
    const std = m as MeshStandardMaterial
    std.map?.dispose()
    std.normalMap?.dispose()
    std.roughnessMap?.dispose()
    std.metalnessMap?.dispose()
    std.emissiveMap?.dispose()
    m.dispose()
  }
}

/**
 * Signature Armattan chassis: matte 3K dark carbon-fiber bottom & top plates,
 * swept deadcat / stretched-X arms reaching each motor hub, machined brushed
 * titanium/aluminum front camera cage (side cheek plates, upper roll-bar
 * bridge, front bumper), 4 standoffs, top-mounted LiPo + strap, stubby rear
 * VTX antenna, anodized motor bells + prop nuts, and optional action-cam
 * mount on 5" freestyle frames.
 */
function buildArmattanModel(profile: DroneProfile): ModelHandle {
  const group = new Group()
  group.name = `armattan-drone-model:${profile.id}`
  group.userData.noCollide = true

  const armReach = Math.max(...profile.motors.map((m) => Math.hypot(m.x, m.z)))
  const disc = profile.colliders[0]?.radius ?? profile.propRadius
  const s = armReach / 0.12 // 1.0 on 5" (~225 mm), ~0.55 on 3" Tadpole

  const carbon = new MeshStandardMaterial({ color: '#17191d', roughness: 0.62, metalness: 0.25 })
  const titanium = new MeshStandardMaterial({ color: profile.color, roughness: 0.24, metalness: 0.85 })
  const strapMat = new MeshStandardMaterial({ color: '#8b5cf6', roughness: 0.55, metalness: 0.1 })
  const batteryMat = new MeshStandardMaterial({ color: '#27272a', roughness: 0.5, metalness: 0.2 })
  const lensMat = new MeshStandardMaterial({ color: '#090a0d', roughness: 0.12, metalness: 0.85 })
  const propMat = new MeshStandardMaterial({
    color: '#e4e4e7',
    transparent: true,
    opacity: 0.28,
    side: DoubleSide,
    depthWrite: false,
  })

  const geometries: BufferGeometry[] = []
  const mesh = (
    geometry: BoxGeometry | CylinderGeometry | CircleGeometry,
    material: MeshStandardMaterial,
  ) => {
    geometries.push(geometry)
    const m = new Mesh(geometry, material)
    m.userData.noCollide = true
    group.add(m)
    return m
  }

  const plateW = 0.044 * s
  const plateLen = armReach * 1.38
  const deckH = 0.026 * s

  // Lower carbon main plate & upper carbon top plate.
  const bottomPlate = mesh(new BoxGeometry(plateW, 0.003 * s, plateLen), carbon)
  bottomPlate.position.set(0, -deckH * 0.35, armReach * 0.06)

  const topPlate = mesh(new BoxGeometry(plateW * 0.9, 0.0025 * s, armReach * 1.1), carbon)
  topPlate.position.set(0, deckH * 0.52, armReach * 0.12)

  // Stack core & 4 anodized titanium standoffs.
  const stack = mesh(new BoxGeometry(plateW * 0.72, deckH * 0.75, plateLen * 0.45), batteryMat)
  stack.position.set(0, 0.003 * s, armReach * 0.06)

  for (const sx of [-plateW * 0.36, plateW * 0.36]) {
    for (const sz of [-armReach * 0.34, armReach * 0.52]) {
      const standoff = mesh(new CylinderGeometry(0.0022 * s, 0.0022 * s, deckH * 0.9, 10), titanium)
      standoff.position.set(sx, deckH * 0.08, sz)
    }
  }

  // Signature machined titanium front camera cage: cheek plates, roll-bar bridge, nose bumper.
  const cageZ = -armReach * 0.52
  const cageW = plateW * 0.82
  for (const side of [-1, 1] as const) {
    const cheek = mesh(new BoxGeometry(0.003 * s, deckH * 1.05, 0.036 * s), titanium)
    cheek.position.set(side * (cageW * 0.5), deckH * 0.12, cageZ)
    cheek.rotation.x = -0.18
  }
  const bridge = mesh(new BoxGeometry(cageW + 0.005 * s, 0.004 * s, 0.022 * s), titanium)
  bridge.position.set(0, deckH * 0.62, cageZ + 0.004 * s)

  const noseBumper = mesh(new BoxGeometry(cageW + 0.006 * s, 0.005 * s, 0.008 * s), titanium)
  noseBumper.position.set(0, -deckH * 0.3, cageZ - 0.016 * s)

  // Recessed FPV camera housing + optics tilted to profile.cameraTilt.
  const camBody = mesh(new BoxGeometry(0.019 * s, 0.019 * s, 0.018 * s), batteryMat)
  camBody.position.set(0, deckH * 0.1, cageZ - 0.002 * s)
  camBody.rotation.x = MathUtils.degToRad(profile.cameraTilt)

  const camLens = mesh(new CylinderGeometry(0.0065 * s, 0.007 * s, 0.008 * s, 16), lensMat)
  camLens.position.set(0, deckH * 0.1 + 0.002 * s, cageZ - 0.012 * s)
  camLens.rotation.x = Math.PI / 2 + MathUtils.degToRad(profile.cameraTilt)

  // Top-mounted LiPo battery + violet Armattan/Pascal strap.
  const lipo = mesh(new BoxGeometry(plateW * 0.85, 0.022 * s, armReach * 0.72), batteryMat)
  lipo.position.set(0, deckH * 0.52 + 0.012 * s, armReach * 0.16)

  const strap = mesh(new BoxGeometry(plateW * 0.9, 0.024 * s, 0.012 * s), strapMat)
  strap.position.set(0, deckH * 0.52 + 0.012 * s, armReach * 0.16)

  // Action-cam block forward of LiPo on 5" freestyle rigs.
  if (profile.propRadius > 0.05) {
    const actionCam = mesh(new BoxGeometry(0.036 * s, 0.028 * s, 0.024 * s), lensMat)
    actionCam.position.set(0, deckH * 0.62 + 0.016 * s, -armReach * 0.28)
    actionCam.rotation.x = MathUtils.degToRad(profile.cameraTilt * 0.85)
  }

  // Rear stubby VTX antenna.
  const antenna = mesh(new CylinderGeometry(0.003 * s, 0.002 * s, 0.038 * s, 12), batteryMat)
  antenna.position.set(0, deckH * 0.65 + 0.014 * s, armReach * 0.72)
  antenna.rotation.x = -0.45

  // Swept carbon arms reaching exact motor positions, titanium motor bells & prop discs.
  const props: Mesh[] = []
  for (const m of profile.motors) {
    const rootX = Math.sign(m.x) * (plateW * 0.28)
    const rootZ = Math.sign(m.z) * (plateLen * 0.22)
    const dx = m.x - rootX
    const dz = m.z - rootZ
    const armLen = Math.hypot(dx, dz)

    const armMesh = mesh(new BoxGeometry(disc * 0.18, 0.005 * s, armLen + 0.01 * s), carbon)
    armMesh.position.set((rootX + m.x) / 2, -deckH * 0.34, (rootZ + m.z) / 2)
    armMesh.rotation.y = Math.atan2(dx, dz)

    const bell = mesh(new CylinderGeometry(disc * 0.2, disc * 0.2, 0.014 * s, 16), titanium)
    bell.position.set(m.x, -deckH * 0.15, m.z)

    const nut = mesh(new CylinderGeometry(disc * 0.06, disc * 0.06, 0.008 * s, 10), carbon)
    nut.position.set(m.x, -deckH * 0.15 + 0.01 * s, m.z)

    const prop = mesh(new CircleGeometry(profile.propRadius, 24), propMat)
    prop.rotation.x = -Math.PI / 2
    prop.position.set(m.x, -deckH * 0.15 + 0.008 * s, m.z)
    props.push(prop)
  }

  return {
    group,
    fallbackRoot: null,
    getRotors: () => props,
    getBlurDiscs: () => props,
    getGimbal: () => null,
    dispose: () => {
      for (const g of geometries) g.dispose()
      carbon.dispose()
      titanium.dispose()
      strapMat.dispose()
      batteryMat.dispose()
      lensMat.dispose()
      propMat.dispose()
    },
  }
}

/**
 * Build a third-person model from the airframe's own numbers — motor
 * positions, duct / prop radius, camera uptilt — so a whoop, a cinewhoop and
 * a five-inch each look like themselves without any asset: ducted frames get
 * rings around the props, open frames get X arms and bare motors.
 */
function buildFpvModel(profile: DroneProfile): ModelHandle {
  const group = new Group()
  group.name = 'fpv-drone-model'
  group.userData.noCollide = true
  const disc = profile.colliders[0]?.radius ?? profile.propRadius
  const arm = Math.max(...profile.motors.map((m) => Math.hypot(m.x, m.z)))
  const unit = disc // everything scales with the prop / duct size

  const frame = new MeshStandardMaterial({ color: '#22252a', roughness: 0.6, metalness: 0.3 })
  const accent = new MeshStandardMaterial({ color: profile.color, roughness: 0.45, metalness: 0.1 })
  const propMaterial = new MeshStandardMaterial({
    color: '#e8eef5',
    transparent: true,
    opacity: 0.35,
    side: DoubleSide,
    depthWrite: false,
  })
  const lens = new MeshStandardMaterial({ color: '#0d0f12', roughness: 0.2, metalness: 0.6 })
  const geometries: { dispose(): void }[] = []
  const mesh = (geometry: BoxGeometry | CylinderGeometry | CircleGeometry, material: MeshStandardMaterial) => {
    geometries.push(geometry)
    const m = new Mesh(geometry, material)
    m.userData.noCollide = true
    group.add(m)
    return m
  }

  // Body plate and battery.
  mesh(new BoxGeometry(arm * 0.9, unit * 0.12, arm * 1.3), frame)
  const battery = mesh(new BoxGeometry(arm * 0.55, unit * 0.35, arm * 0.95), accent)
  battery.position.set(0, unit * 0.3, arm * 0.1)

  // FPV camera at the nose, with its uptilt.
  const camera = mesh(new BoxGeometry(unit * 0.45, unit * 0.4, unit * 0.35), lens)
  camera.position.set(0, unit * 0.2, -arm * 0.75)
  camera.rotation.x = MathUtils.degToRad(profile.cameraTilt)

  const props: Mesh[] = []
  for (const m of profile.motors) {
    if (profile.style === 'ducted') {
      const duct = mesh(new CylinderGeometry(disc, disc, unit * 0.55, 28, 1, true), accent)
      duct.position.set(m.x, 0, m.z)
    } else {
      // Arm from the centre to the motor, then the motor bell.
      const length = Math.hypot(m.x, m.z)
      const armMesh = mesh(new BoxGeometry(unit * 0.22, unit * 0.08, length), accent)
      armMesh.position.set(m.x / 2, 0, m.z / 2)
      armMesh.rotation.y = Math.atan2(m.x, m.z)
      const bell = mesh(new CylinderGeometry(unit * 0.16, unit * 0.16, unit * 0.22, 16), frame)
      bell.position.set(m.x, unit * 0.12, m.z)
    }
    // Spinning prop disc: a blur, the way props read at speed.
    const prop = mesh(new CircleGeometry(profile.propRadius, 24), propMaterial)
    prop.rotation.x = -Math.PI / 2
    prop.position.set(m.x, unit * 0.18, m.z)
    props.push(prop)
  }

  return {
    group,
    fallbackRoot: null,
    getRotors: () => props,
    getBlurDiscs: () => props,
    getGimbal: () => null,
    dispose: () => {
      for (const g of geometries) g.dispose()
      frame.dispose()
      accent.dispose()
      propMaterial.dispose()
      lens.dispose()
    },
  }
}

/**
 * Procedural DJI Mini 4 Pro silhouette fallback: light-grey aerodynamic
 * fuselage, 4 swept arms, front landing legs down to y = -0.038, articulated
 * dark gimbal pod, and 4 spinning prop discs. Swapped automatically once all 9
 * Pascal-authored GLB parts finish loading.
 */
function buildCinematicFallback(profile: DroneProfile): {
  root: Group
  rotors: Mesh[]
  gimbal: GimbalRig
  dispose: () => void
} {
  const root = new Group()
  root.name = 'mini-4-pro-fallback'
  root.userData.noCollide = true

  const shell = new MeshStandardMaterial({ color: '#cfd4d9', roughness: 0.42, metalness: 0.08 })
  const mid = new MeshStandardMaterial({ color: '#787e86', roughness: 0.55, metalness: 0.15 })
  const dark = new MeshStandardMaterial({ color: '#24282e', roughness: 0.48, metalness: 0.28 })
  const lens = new MeshStandardMaterial({ color: '#0d1014', roughness: 0.15, metalness: 0.7 })
  const propMat = new MeshStandardMaterial({
    color: '#dce3ec',
    transparent: true,
    opacity: 0.3,
    side: DoubleSide,
    depthWrite: false,
  })

  const geometries: { dispose(): void }[] = []
  const addPart = (
    parent: Object3D,
    geometry: BoxGeometry | CylinderGeometry | CircleGeometry,
    material: MeshStandardMaterial,
  ) => {
    geometries.push(geometry)
    const m = new Mesh(geometry, material)
    m.userData.noCollide = true
    parent.add(m)
    return m
  }

  // Aerodynamic central fuselage + tapered nose & battery tail.
  const body = addPart(root, new BoxGeometry(0.062, 0.038, 0.138), shell)
  body.position.set(0, 0.008, 0.002)
  const canopy = addPart(root, new BoxGeometry(0.054, 0.016, 0.108), shell)
  canopy.position.set(0, 0.03, 0.006)
  const belly = addPart(root, new BoxGeometry(0.052, 0.014, 0.118), mid)
  belly.position.set(0, -0.014, 0.006)
  // Forward omnidirectional sensor brow.
  const brow = addPart(root, new BoxGeometry(0.048, 0.016, 0.022), dark)
  brow.position.set(0, 0.014, -0.064)

  // Four swept arms, motor bells, front landing legs down to y = -0.038, and prop discs.
  const rotors: Mesh[] = []
  const propHeights = [0.034, 0.055, 0.034, 0.055]
  profile.motors.forEach((m, i) => {
    const isFront = m.z < 0
    const yMotor = propHeights[i] ?? 0.042
    const rootX = Math.sign(m.x) * 0.024
    const rootY = isFront ? 0.018 : 0.004
    const rootZ = isFront ? -0.034 : 0.032
    const dx = m.x - rootX
    const dy = yMotor - 0.008 - rootY
    const dz = m.z - rootZ
    const len = Math.hypot(dx, dy, dz)

    const arm = addPart(root, new BoxGeometry(0.012, 0.01, len), shell)
    arm.position.set((rootX + m.x) / 2, (rootY + yMotor - 0.008) / 2, (rootZ + m.z) / 2)
    arm.lookAt(m.x, yMotor - 0.008, m.z)

    const bell = addPart(root, new CylinderGeometry(0.011, 0.011, 0.016, 16), dark)
    bell.position.set(m.x, yMotor - 0.006, m.z)

    if (isFront) {
      // Front landing leg extending cleanly down to y = -0.038.
      const legTop = yMotor - 0.014
      const legBottom = -0.038
      const legH = legTop - legBottom
      const leg = addPart(root, new CylinderGeometry(0.004, 0.0035, legH, 10), shell)
      leg.position.set(m.x, (legTop + legBottom) / 2, m.z - 0.006)
    }

    const prop = addPart(root, new CircleGeometry(profile.propRadius, 24), propMat)
    prop.rotation.x = -Math.PI / 2
    prop.position.set(m.x, yMotor + 0.005, m.z)
    rotors.push(prop)
  })

  // Rear skids down to y = -0.038.
  for (const sx of [-0.016, 0.016]) {
    const skid = addPart(root, new BoxGeometry(0.006, 0.018, 0.022), mid)
    skid.position.set(sx, -0.029, 0.052)
  }

  // Articulated dark gimbal pod in Three.js body frame.
  const rollPivot = new Group()
  rollPivot.position.set(0, -0.011, -0.055)
  rollPivot.userData.noCollide = true
  root.add(rollPivot)

  const pitchPivot = new Group()
  pitchPivot.position.set(0, 0, -0.016)
  pitchPivot.userData.noCollide = true
  rollPivot.add(pitchPivot)

  const verticalPivot = new Group()
  verticalPivot.userData.noCollide = true
  pitchPivot.add(verticalPivot)

  const pod = addPart(verticalPivot, new BoxGeometry(0.024, 0.02, 0.022), dark)
  pod.position.set(0, 0, 0)
  const camLens = addPart(verticalPivot, new CylinderGeometry(0.007, 0.007, 0.006, 16), lens)
  camLens.rotation.x = Math.PI / 2
  camLens.position.set(0, 0, -0.012)

  return {
    root,
    rotors,
    gimbal: { rollPivot, pitchPivot, verticalPivot, frame: 'three' },
    dispose: () => {
      for (const g of geometries) g.dispose()
      shell.dispose()
      mid.dispose()
      dark.dispose()
      lens.dispose()
      propMat.dispose()
    },
  }
}

/**
 * Synchronous DJI Mini 4 Pro handle: mounts the procedural silhouette fallback
 * immediately. The 9 Pascal-authored GLB parts are loaded in a dedicated
 * Strict-Mode-safe `useEffect` and swapped in once all 9 succeed.
 */
function buildCinematicHandle(profile: DroneProfile): ModelHandle {
  const group = new Group()
  group.name = 'cinematic-drone-model'
  group.userData.noCollide = true

  const fallback = buildCinematicFallback(profile)
  group.add(fallback.root)

  let activeRotors: Object3D[] = fallback.rotors
  let activeBlurDiscs: Mesh[] = fallback.rotors
  let activeGimbal: GimbalRig = fallback.gimbal

  return {
    group,
    fallbackRoot: fallback.root,
    getRotors: () => activeRotors,
    getBlurDiscs: () => activeBlurDiscs,
    getGimbal: () => activeGimbal,
    setActiveParts: (rotors, blurDiscs, gimbal) => {
      activeRotors = rotors
      activeBlurDiscs = blurDiscs
      activeGimbal = gimbal
      fallback.root.visible = false
    },
    resetToFallback: () => {
      activeRotors = fallback.rotors
      activeBlurDiscs = fallback.rotors
      activeGimbal = fallback.gimbal
      fallback.root.visible = true
    },
    dispose: () => {
      fallback.dispose()
    },
  }
}

const MINI_GLB_FILES = [
  ...BODY_MESHES,
  'gimbal_dark.glb',
  'camera_dark.glb',
  'camera_black.glb',
  'propeller_cw.glb',
  'propeller_ccw.glb',
] as const

/**
 * The drone as seen from the chase camera. Hidden in FPV/camera view (the
 * camera sits inside it). Props spin and blur with motor speed; cinematic
 * airframes load the real DJI Mini 4 Pro 3D model with live 3-axis gimbal
 * stabilization.
 */
export function DroneModel({
  session,
  modelBaseUrl = DEFAULT_MODEL_BASE_URL,
}: {
  session: FlightSession | null
  modelBaseUrl?: string
}) {
  // From the store, not the sim: the sim's profile is mutable and would not re-render.
  const profile = useFpv((s) => activeProfile(s))
  const model = useMemo(
    () =>
      profile.style === 'cinematic'
        ? buildCinematicHandle(profile)
        : profile.style === 'armattan'
          ? buildArmattanModel(profile)
          : buildFpvModel(profile),
    [profile],
  )
  useEffect(() => () => model.dispose(), [model])

  // Strict-Mode-safe async load of the 9 DJI Mini 4 Pro GLB meshes.
  useEffect(() => {
    if (profile.style !== 'cinematic') return
    let cancelled = false
    let mountedUrdfRoot: Group | null = null
    let blurGeometry: CircleGeometry | null = null
    let blurMaterial: MeshStandardMaterial | null = null

    const base = modelBaseUrl.replace(/\/$/, '')
    const loader = new GLTFLoader()

    Promise.allSettled(
      MINI_GLB_FILES.map(async (file) => {
        const gltf = await loader.loadAsync(`${base}/meshes/${file}`)
        return [file, gltf.scene] as const
      }),
    ).then((results) => {
      const fulfilled: Array<readonly [string, Group]> = []
      let firstError: unknown = null
      for (const r of results) {
        if (r.status === 'fulfilled') fulfilled.push(r.value)
        else if (firstError === null) firstError = r.reason
      }

      if (cancelled || fulfilled.length !== MINI_GLB_FILES.length) {
        if (fulfilled.length > 0) disposeSceneResources(fulfilled.map(([, scene]) => scene))
        if (!cancelled && firstError !== null && process.env.NODE_ENV !== 'production') {
          console.warn('[fpv] Mini 4 Pro GLB load failed, using procedural fallback:', firstError)
        }
        return
      }

      const scenes = new Map<string, Group>(fulfilled)

      // URDF (+X fwd, +Y left, +Z up) -> Three.js body (+X right, +Y up, -Z fwd).
      const urdfRoot = new Group()
      urdfRoot.name = 'mini-4-pro-urdf'
      urdfRoot.quaternion.setFromRotationMatrix(
        new Matrix4().makeBasis(new Vector3(0, 0, -1), new Vector3(-1, 0, 0), new Vector3(0, 1, 0)),
      )
      urdfRoot.position.set(0, 0, 0.005)
      urdfRoot.userData.noCollide = true

      // Base link body parts at (0, 0, 0).
      for (const file of BODY_MESHES) {
        const part = scenes.get(file)!
        tagNoCollide(part)
        urdfRoot.add(part)
      }

      // 4 rotor pivots with real propellers + subtle high-RPM blur discs.
      blurGeometry = new CircleGeometry(0.076, 24)
      blurMaterial = new MeshStandardMaterial({
        color: '#dce3ec',
        transparent: true,
        opacity: 0,
        side: DoubleSide,
        depthWrite: false,
      })

      const usedProp = new Set<string>()
      const rotors: Object3D[] = []
      const blurDiscs: Mesh[] = []
      for (const spec of MINI_ROTOR_SPECS) {
        const pivot = new Group()
        pivot.name = `rotor_${spec.name}`
        pivot.position.set(spec.pos[0], spec.pos[1], spec.pos[2])
        pivot.userData.noCollide = true

        const source = scenes.get(spec.mesh)!
        const propScene = usedProp.has(spec.mesh) ? source.clone(true) : source
        usedProp.add(spec.mesh)
        tagNoCollide(propScene)
        pivot.add(propScene)

        // Blur disc lies in URDF XY plane at z = 0.005 (CircleGeometry is XY-native).
        const disc = new Mesh(blurGeometry, blurMaterial)
        disc.position.set(0, 0, 0.005)
        disc.userData.noCollide = true
        pivot.add(disc)

        urdfRoot.add(pivot)
        rotors.push(pivot)
        blurDiscs.push(disc)
      }

      // Articulated gimbal hierarchy in URDF coordinates.
      const gimbalArm = new Group()
      gimbalArm.name = 'gimbal_arm'
      gimbalArm.position.set(0.06, 0, -0.011)
      gimbalArm.userData.noCollide = true
      const gimbalDark = scenes.get('gimbal_dark.glb')!
      tagNoCollide(gimbalDark)
      gimbalArm.add(gimbalDark)
      urdfRoot.add(gimbalArm)

      const gimbalPitchNode = new Group()
      gimbalPitchNode.name = 'gimbal_pitch'
      gimbalPitchNode.position.set(0.016, 0, 0)
      gimbalPitchNode.userData.noCollide = true
      gimbalArm.add(gimbalPitchNode)

      const cameraRollNode = new Group()
      cameraRollNode.name = 'camera_vertical_roll'
      cameraRollNode.userData.noCollide = true
      for (const file of ['camera_dark.glb', 'camera_black.glb'] as const) {
        const part = scenes.get(file)!
        tagNoCollide(part)
        cameraRollNode.add(part)
      }
      gimbalPitchNode.add(cameraRollNode)

      mountedUrdfRoot = urdfRoot
      model.group.add(urdfRoot)
      model.setActiveParts?.(rotors, blurDiscs, {
        rollPivot: gimbalArm,
        pitchPivot: gimbalPitchNode,
        verticalPivot: cameraRollNode,
        frame: 'urdf',
      })
    })

    return () => {
      cancelled = true
      model.resetToFallback?.()
      if (mountedUrdfRoot) {
        model.group.remove(mountedUrdfRoot)
        disposeSceneResources([mountedUrdfRoot])
        mountedUrdfRoot = null
      }
      blurGeometry?.dispose()
      blurGeometry = null
      blurMaterial?.dispose()
      blurMaterial = null
    }
  }, [model, profile, modelBaseUrl])

  useFrame((_, delta) => {
    if (!session) return
    const chase = useFpv.getState().view === 'chase'
    model.group.visible = chase
    if (!chase) return
    const sim = session.sim
    const s = sim.state
    model.group.position.set(s.position.x, s.position.y, s.position.z)
    model.group.quaternion.set(s.attitude.x, s.attitude.y, s.attitude.z, s.attitude.w)

    const rotors = model.getRotors()
    const blurDiscs = model.getBlurDiscs()
    const isCinematic = sim.profile.style === 'cinematic'
    let maxSpeed = 0
    for (let i = 0; i < rotors.length; i++) {
      const speed = s.motorSpeed[i] ?? 0
      if (speed > maxSpeed) maxSpeed = speed
      const spin = sim.profile.motors[i]?.spin ?? 1
      rotors[i]!.rotation.z += speed * 60 * delta * spin
    }
    if (blurDiscs.length > 0) {
      const mat = blurDiscs[0]!.material as MeshStandardMaterial
      mat.opacity = isCinematic ? (maxSpeed > 0.12 ? Math.min(0.32, (maxSpeed - 0.12) * 0.36) : 0) : 0.12 + 0.3 * maxSpeed
    }

    const gimbal = model.getGimbal()
    if (gimbal) {
      invBodyQ.set(s.attitude.x, s.attitude.y, s.attitude.z, s.attitude.w).invert()
      upBody.copy(WORLD_UP).applyQuaternion(invBodyQ)
      const bodyRoll = Math.atan2(-upBody.x, upBody.y)
      const bodyPitch = Math.atan2(upBody.z, Math.hypot(upBody.x, upBody.y))
      const rollGain = sim.gimbalMode === 'follow' ? 1 : 0.55
      const pitchTargetRad = sim.gimbalPitch * MathUtils.DEG2RAD

      if (gimbal.frame === 'urdf') {
        // URDF: +X forward, +Y left, +Z up.
        // Counter-roll about +X; pitch nose-up is negative rotation about +Y.
        gimbal.rollPivot.rotation.x = MathUtils.clamp(-bodyRoll * rollGain, -Math.PI / 3, Math.PI / 3)
        gimbal.pitchPivot.rotation.y = MathUtils.clamp(-(bodyPitch + pitchTargetRad), -Math.PI * 0.65, Math.PI * 0.65)
        gimbal.verticalPivot.rotation.x = sim.gimbalVertical ? -Math.PI / 2 : 0
      } else {
        // Three.js body frame: +X right, +Y up, -Z forward.
        gimbal.rollPivot.rotation.z = MathUtils.clamp(bodyRoll * rollGain, -Math.PI / 3, Math.PI / 3)
        gimbal.pitchPivot.rotation.x = MathUtils.clamp(bodyPitch + pitchTargetRad, -Math.PI * 0.65, Math.PI * 0.65)
        gimbal.verticalPivot.rotation.z = sim.gimbalVertical ? Math.PI / 2 : 0
      }
    }
  })

  return <primitive object={model.group} />
}
