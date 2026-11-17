'use client'

import { BvhWorld, breakableGlass, compositeWorld, type FlightWorld, glassBreakSpeed } from '@pascal-app/plugin-fpv'
import { useLayoutEffect, useMemo, useRef } from 'react'
import {
  CanvasTexture,
  ConeGeometry,
  type Group,
  InstancedMesh,
  Matrix4,
  type Mesh,
  MeshStandardMaterial,
  RepeatWrapping,
  SRGBColorSpace,
  type Texture,
} from 'three'
import type { Box, LabMap } from './maps'

/**
 * Grid textures, drawn once; boxes clone them with a repeat matching their
 * size. `fine` is one 1 m cell; `coarse` is a 10 m cell with 1 m sub-lines,
 * which keeps a 240 m field readable at 5" speeds without shimmering.
 */
function gridTexture(kind: 'fine' | 'coarse'): Texture {
  const size = kind === 'fine' ? 256 : 1024
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, size, size)
  const lines = (count: number, width: number, alpha: number) => {
    ctx.strokeStyle = `rgba(0,0,0,${alpha})`
    ctx.lineWidth = width
    ctx.beginPath()
    for (let i = 1; i < count; i++) {
      const p = (i / count) * size
      ctx.moveTo(p, 0)
      ctx.lineTo(p, size)
      ctx.moveTo(0, p)
      ctx.lineTo(size, p)
    }
    ctx.stroke()
  }
  if (kind === 'fine') lines(2, 2, 0.1)
  else lines(10, 3, 0.12)
  ctx.strokeStyle = `rgba(0,0,0,${kind === 'fine' ? 0.28 : 0.35})`
  ctx.lineWidth = kind === 'fine' ? 4 : 8
  ctx.strokeRect(0, 0, size, size)
  const texture = new CanvasTexture(canvas)
  texture.wrapS = RepeatWrapping
  texture.wrapT = RepeatWrapping
  texture.colorSpace = SRGBColorSpace
  texture.anisotropy = 8
  return texture
}

/** Grass: thousands of short strokes in several greens. Tiled every 4 m. */
function grassTexture(): Texture {
  const size = 512
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, size, size)
  let seed = 11
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
  for (let i = 0; i < 9000; i++) {
    const shade = 150 + Math.floor(rand() * 105)
    ctx.strokeStyle = `rgba(${shade - 30},${shade},${shade - 60},${0.25 + rand() * 0.35})`
    ctx.lineWidth = 1 + rand() * 2
    const x = rand() * size
    const y = rand() * size
    ctx.beginPath()
    ctx.moveTo(x, y)
    ctx.lineTo(x + (rand() - 0.5) * 6, y - 3 - rand() * 8)
    ctx.stroke()
  }
  const texture = new CanvasTexture(canvas)
  texture.wrapS = RepeatWrapping
  texture.wrapT = RepeatWrapping
  texture.colorSpace = SRGBColorSpace
  texture.anisotropy = 8
  return texture
}

/** Instanced grass tufts, marked `noCollide` so the BVH skips them. */
function Tufts({ spec }: { spec: NonNullable<LabMap['tufts']> }) {
  const mesh = useMemo(() => {
    const geometry = new ConeGeometry(0.07, 0.35, 4)
    geometry.translate(0, 0.175, 0)
    const material = new MeshStandardMaterial({ color: '#4f6b33', roughness: 1 })
    const instanced = new InstancedMesh(geometry, material, spec.count)
    instanced.userData.noCollide = true
    let seed = 3
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
    const m = new Matrix4()
    let placed = 0
    while (placed < spec.count) {
      const a = rand() * Math.PI * 2
      const r = Math.sqrt(rand()) * spec.radius
      const x = Math.cos(a) * r
      const z = Math.sin(a) * r
      if (spec.avoid.some(([x0, z0, x1, z1]) => x >= x0 && x <= x1 && z >= z0 && z <= z1)) continue
      const s = 0.6 + rand() * 1.2
      m.makeScale(s, s * (0.7 + rand() * 0.8), s).setPosition(x, 0, z)
      instanced.setMatrixAt(placed++, m)
    }
    instanced.instanceMatrix.needsUpdate = true
    return instanced
  }, [spec])
  return <primitive object={mesh} />
}

function tiled(box: Box, base: Texture): Texture {
  const [w, h, d] = box.size
  const cell = box.grid === 'coarse' ? 10 : box.grid === 'grass' ? 4 : 1
  const t = base.clone()
  // Floor-like boxes tile over (w, d); walls over (long side, h).
  const flat = h < Math.min(w, d)
  t.repeat.set((flat ? w : Math.max(w, d)) / cell, (flat ? d : h) / cell)
  t.needsUpdate = true
  return t
}

export function MapMeshes({ map, onWorld }: { map: LabMap; onWorld: (world: FlightWorld | null) => void }) {
  const group = useRef<Group>(null)
  const bases = useMemo(() => ({ fine: gridTexture('fine'), coarse: gridTexture('coarse'), grass: grassTexture() }), [])
  const textures = useMemo(() => map.boxes.map((box) => (box.grid ? tiled(box, bases[box.grid]) : null)), [map, bases])

  useLayoutEffect(() => {
    if (!group.current) return
    const panes: Mesh[] = []
    group.current.traverse((o) => {
      if ((o as Mesh).isMesh && o.userData.glass) panes.push(o as Mesh)
    })
    const solid = BvhWorld.fromObjects([group.current], (mesh) => !mesh.userData.glass)
    const glass = breakableGlass(panes, () => glassBreakSpeed())
    onWorld(compositeWorld([solid, glass]))
    return () => {
      onWorld(null)
      glass.restoreAll()
      glass.dispose()
      solid.dispose()
    }
  }, [map, onWorld])

  return (
    <group ref={group}>
      {map.boxes.map((box, i) =>
        box.glass ? (
          <mesh key={i} position={box.at} rotation-y={box.rotY ?? 0} userData={{ glass: true }}>
            <boxGeometry args={box.size} />
            <meshStandardMaterial color={box.color} transparent opacity={0.28} roughness={0.05} metalness={0.3} depthWrite={false} />
          </mesh>
        ) : (
          <mesh key={i} position={box.at} rotation-y={box.rotY ?? 0}>
            <boxGeometry args={box.size} />
            <meshStandardMaterial color={box.color} map={textures[i] ?? null} roughness={0.85} />
          </mesh>
        ),
      )}
      {map.tufts && <Tufts spec={map.tufts} />}
    </group>
  )
}
