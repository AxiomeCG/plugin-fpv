'use client'

import { BvhWorld, breakableGlass, compositeWorld, type FlightWorld, glassBreakSpeed } from '@pascal-app/plugin-fpv'
import { useLayoutEffect, useMemo, useRef } from 'react'
import { BoxGeometry, CylinderGeometry, ExtrudeGeometry, type Group, type Mesh, Path, Shape } from 'three'
import type { Box, LabMap } from './maps'
import { GroundFoliage, MapAtmosphere, OrganicTrees } from './scenery'
import { SurfaceLibrary, tileSize } from './scene-materials'

/** Chamfer the outside shoulder while keeping the timing aperture fully clear. */
function gateRing(outer: number, inner: number, depth: number) {
  const h = outer / 2,
    r = inner / 2,
    c = (h - r) * 0.8
  const shape = new Shape()
  shape.moveTo(-h + c, -h)
  shape.lineTo(h - c, -h)
  shape.lineTo(h, -h + c)
  shape.lineTo(h, h - c)
  shape.lineTo(h - c, h)
  shape.lineTo(-h + c, h)
  shape.lineTo(-h, h - c)
  shape.lineTo(-h, -h + c)
  shape.closePath()
  const hole = new Path()
  hole.moveTo(-r, -r)
  hole.lineTo(-r, r)
  hole.lineTo(r, r)
  hole.lineTo(r, -r)
  hole.closePath()
  shape.holes.push(hole)
  return new ExtrudeGeometry(shape, { depth, bevelEnabled: false }).translate(0, 0, -depth / 2)
}

function Prop({ box, library }: { box: Box; library: SurfaceLibrary }) {
  const [w, h, d] = box.size
  const id = box.material ?? 'concrete'
  const gate = box.shape === 'airgate'
  const geometry = useMemo(() => {
    if (gate) return gateRing(w, box.opening!, d)
    if (box.shape === 'cylinder') return new CylinderGeometry(w / 2, w / 2, h, 20).scale(1, 1, d / w)
    const g = new BoxGeometry(w, h, d)
    if (id === 'helipad') return g
    const uv = g.attributes.uv!,
      cell = tileSize(id)
    for (let i = 0; i < uv.count; i++) {
      const face = Math.floor(i / 8)
      uv.setXY(i, (uv.getX(i) * (face === 0 ? d : w)) / cell, (uv.getY(i) * (face === 1 ? d : h)) / cell)
    }
    return g
  }, [box, gate, w, h, d, id])
  const led = useMemo(() => (gate ? gateRing(box.opening! + d * 0.27, box.opening!, d * 1.03) : null), [box, gate, d])
  useLayoutEffect(
    () => () => {
      geometry.dispose()
      led?.dispose()
    },
    [geometry, led],
  )
  return (
    <group position={box.at} rotation={[0, box.rotY ?? 0, box.rotZ ?? 0]}>
      <mesh
        geometry={geometry}
        castShadow={box.castShadow ?? (!box.glass && id !== 'water')}
        receiveShadow={box.receiveShadow ?? true}
        material={box.glass ? undefined : library.get(id, box.color, box.emissive)}
        userData={{ glass: box.glass, noCollide: box.noCollide }}
      >
        {box.glass && (
          <meshStandardMaterial
            color={box.color}
            transparent
            opacity={0.24}
            metalness={0.42}
            roughness={0.055}
            depthWrite={false}
          />
        )}
      </mesh>
      {led && (
        <mesh geometry={led} userData={{ noCollide: true }}>
          <meshStandardMaterial color="white" emissive={box.color} emissiveIntensity={2} />
        </mesh>
      )}
      {box.glass &&
        (() => {
          const alongX = w > d,
            span = Math.max(w, d),
            count = Math.max(1, Math.round(span / 2.5))
          return (
            <group rotation-y={alongX ? 0 : Math.PI / 2}>
              {Array.from({ length: count + 1 }, (_, i) => (
                <mesh
                  key={i}
                  position-x={span * (i / count - 0.5)}
                  material={library.get('slate', '#404850')}
                  castShadow
                >
                  <boxGeometry args={[0.044, h, 0.075]} />
                </mesh>
              ))}
              {[-1, 1].map((side) => (
                <mesh key={side} position-y={(side * h) / 2} material={library.get('slate', '#404850')} castShadow>
                  <boxGeometry args={[span, 0.048, 0.075]} />
                </mesh>
              ))}
            </group>
          )
        })()}
    </group>
  )
}

export function MapMeshes({ map, onWorld }: { map: LabMap; onWorld: (world: FlightWorld | null) => void }) {
  const group = useRef<Group>(null)
  const library = useMemo(() => new SurfaceLibrary(), [map])
  useLayoutEffect(() => () => library.dispose(), [library])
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
    <>
      <MapAtmosphere map={map} />
      <group ref={group}>
        {map.boxes.map((box, i) => (
          <Prop key={i} box={box} library={library} />
        ))}
        {map.trees && <OrganicTrees trees={map.trees} library={library} />}
        {map.tufts && <GroundFoliage map={map} />}
      </group>
    </>
  )
}
