import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo } from 'react'
import {
  BufferGeometry,
  DoubleSide,
  DynamicDrawUsage,
  Float32BufferAttribute,
  InstancedMesh,
  Matrix4,
  MeshStandardMaterial,
  Quaternion,
  Vector3,
} from 'three'
import { type ShatterEvent, shatterEvents } from './events'

const LIFETIME = 1.8
const GRAVITY = 9.81

/**
 * Flying glass: flat triangular plates cut from the pane, launched along the
 * drone's velocity with a spread, falling under full gravity with a fast
 * tumble (glass drops, it never flutters). One instanced pool, no assets, and
 * a standard material so it renders under WebGL and the Pascal WebGPU viewer.
 */
export function GlassShards({ capacity = 360, perPane = 90 }: { capacity?: number; perPane?: number }) {
  const mesh = useMemo(() => {
    // A sliver triangle, ~unit sized; each shard scales it.
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new Float32BufferAttribute([-0.5, -0.4, 0, 0.55, -0.3, 0, -0.05, 0.6, 0], 3))
    geometry.computeVertexNormals()
    // A faint self-glow keeps shards reading as glass in dim interiors,
    // where a plain lit material turns them into grey flakes.
    const material = new MeshStandardMaterial({
      color: '#eef8ff',
      emissive: '#a8d8ff',
      emissiveIntensity: 0.35,
      transparent: true,
      opacity: 0.6,
      roughness: 0.05,
      metalness: 0.3,
      side: DoubleSide,
      depthWrite: false,
    })
    const instanced = new InstancedMesh(geometry, material, capacity)
    instanced.instanceMatrix.setUsage(DynamicDrawUsage)
    instanced.frustumCulled = false
    instanced.count = 0
    instanced.userData.noCollide = true
    return instanced
  }, [capacity])

  const pool = useMemo(
    () =>
      Array.from({ length: capacity }, () => ({
        life: 0,
        size: 0,
        position: new Vector3(),
        velocity: new Vector3(),
        rotation: new Quaternion(),
        spin: new Vector3(),
      })),
    [capacity],
  )

  useEffect(() => {
    let next = 0
    const spawn = (e: ShatterEvent) => {
      const v = new Vector3(e.velocity.x, e.velocity.y, e.velocity.z)
      const n = new Vector3(e.normal.x, e.normal.y, e.normal.z)
      for (let i = 0; i < perPane; i++) {
        const shard = pool[next]!
        next = (next + 1) % capacity
        shard.life = LIFETIME * (0.6 + Math.random() * 0.4)
        shard.size = 0.03 + Math.random() * 0.09
        shard.position.set(
          e.min.x + Math.random() * (e.max.x - e.min.x),
          e.min.y + Math.random() * (e.max.y - e.min.y),
          e.min.z + Math.random() * (e.max.z - e.min.z),
        )
        // Mostly carried through by the drone, some blown back toward it.
        const carry = Math.random() < 0.8 ? 0.35 + Math.random() * 0.5 : -0.15
        shard.velocity
          .copy(v)
          .multiplyScalar(carry)
          .addScaledVector(n, Math.random() * -0.8)
          .add(new Vector3(Math.random() - 0.5, Math.random() * 0.8, Math.random() - 0.5).multiplyScalar(2))
        shard.rotation.setFromAxisAngle(new Vector3(Math.random(), Math.random(), Math.random()).normalize(), Math.random() * Math.PI)
        shard.spin.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(30)
      }
    }
    return shatterEvents.on(spawn)
  }, [pool, capacity, perPane])

  useEffect(() => () => {
    mesh.geometry.dispose()
    ;(mesh.material as MeshStandardMaterial).dispose()
  }, [mesh])

  const m = useMemo(() => new Matrix4(), [])
  const scale = useMemo(() => new Vector3(), [])
  const turn = useMemo(() => new Quaternion(), [])
  const axis = useMemo(() => new Vector3(), [])

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05)
    let count = 0
    for (const shard of pool) {
      if (shard.life <= 0) continue
      shard.life -= dt
      shard.velocity.y -= GRAVITY * dt
      shard.position.addScaledVector(shard.velocity, dt)
      const angle = shard.spin.length() * dt
      if (angle > 0) shard.rotation.multiply(turn.setFromAxisAngle(axis.copy(shard.spin).normalize(), angle))
      // Shrink out over the last 0.3 s instead of popping.
      const fade = Math.min(1, shard.life / 0.3)
      m.compose(shard.position, shard.rotation, scale.setScalar(shard.size * fade))
      mesh.setMatrixAt(count++, m)
    }
    mesh.count = count
    mesh.instanceMatrix.needsUpdate = true
  })

  return <primitive object={mesh} />
}
