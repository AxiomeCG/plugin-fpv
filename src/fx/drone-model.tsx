import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo } from 'react'
import {
  BoxGeometry,
  CircleGeometry,
  CylinderGeometry,
  DoubleSide,
  Group,
  MathUtils,
  Mesh,
  MeshStandardMaterial,
} from 'three'
import type { DroneProfile } from '../flight'
import type { FlightSession } from '../runtime/session'
import { activeProfile, useFpv } from '../store'

type Model = { group: Group; props: Mesh[]; dispose: () => void }

/**
 * Build a third-person model from the airframe's own numbers — motor
 * positions, duct / prop radius, camera uptilt — so a whoop, a cinewhoop and
 * a five-inch each look like themselves without any asset: ducted frames get
 * rings around the props, open frames get X arms and bare motors.
 */
function buildModel(profile: DroneProfile): Model {
  const group = new Group()
  group.name = 'fpv-drone-model'
  group.userData.noCollide = true
  const disc = profile.colliders[0]?.radius ?? profile.propRadius
  const arm = Math.max(...profile.motors.map((m) => Math.hypot(m.x, m.z)))
  const unit = disc // everything scales with the prop / duct size

  const frame = new MeshStandardMaterial({ color: '#22252a', roughness: 0.6, metalness: 0.3 })
  const accent = new MeshStandardMaterial({ color: profile.color, roughness: 0.45, metalness: 0.1 })
  const propMaterial = new MeshStandardMaterial({ color: '#e8eef5', transparent: true, opacity: 0.35, side: DoubleSide, depthWrite: false })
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
    props,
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
 * The drone as seen from the chase camera. Hidden in FPV view (the camera is
 * inside it). Props fade in with motor speed and spin; the model follows the
 * sim's pose every frame. Standard materials: WebGL and WebGPU.
 */
export function DroneModel({ session }: { session: FlightSession | null }) {
  // From the store, not the sim: the sim's profile is mutable and would not re-render.
  const profile = useFpv((s) => activeProfile(s))
  const model = useMemo(() => buildModel(profile), [profile])
  useEffect(() => () => model.dispose(), [model])

  useFrame((_, delta) => {
    if (!session) return
    const chase = useFpv.getState().view === 'chase'
    model.group.visible = chase
    if (!chase) return
    const s = session.sim.state
    model.group.position.set(s.position.x, s.position.y, s.position.z)
    model.group.quaternion.set(s.attitude.x, s.attitude.y, s.attitude.z, s.attitude.w)
    model.props.forEach((prop, i) => {
      const speed = s.motorSpeed[i] ?? 0
      prop.rotation.z += speed * 60 * delta * (session.sim.profile.motors[i]!.spin)
      ;(prop.material as MeshStandardMaterial).opacity = 0.12 + 0.3 * speed
    })
  })

  return <primitive object={model.group} />
}
