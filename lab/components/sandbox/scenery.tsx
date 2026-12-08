import { useThree } from '@react-three/fiber'
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import {
  BackSide,
  BufferGeometry,
  CanvasTexture,
  Color,
  DoubleSide,
  EquirectangularReflectionMapping,
  Float32BufferAttribute,
  IcosahedronGeometry,
  InstancedMesh,
  Object3D,
  PMREMGenerator,
  SRGBColorSpace,
  Vector3,
} from 'three'
import { seeded, type LabMap, type TreeSpec } from './maps'
import type { SurfaceLibrary } from './scene-materials'

const visual = { noCollide: true }
const sun = new Vector3(45, 58, 32).normalize()
function panorama(map: LabMap) {
  const hall = map.id === 'hall'
  const c = document.createElement('canvas')
  c.width = 1024
  c.height = 512
  const ctx = c.getContext('2d')!
  const grad = ctx.createLinearGradient(0, 0, 0, c.height)
  grad.addColorStop(0, hall ? '#dce4ec' : map.id === 'estate' ? '#3c7bc4' : '#4c83be')
  grad.addColorStop(0.38, hall ? '#9e9c95' : '#aecde6')
  grad.addColorStop(0.5, hall ? '#787776' : '#eee9df')
  grad.addColorStop(0.57, hall ? '#78746f' : '#9aa58d')
  grad.addColorStop(1, hall ? '#69645b' : '#637052')
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, c.width, c.height)
  if (hall) {
    ctx.fillStyle = '#fff9e9'
    for (let i = 0; i < 8; i++) ctx.fillRect(i * 128 + 22, 80, 74, 25)
  } else {
    const rand = seeded(71)
    for (let i = 0; i < 250; i++) {
      const x = rand() * 1024,
        y = 85 + rand() * 152
      const w = 10 + rand() * 80,
        h = 2 + rand() * 9
      for (const offset of [-1024, 0, 1024]) {
        ctx.save()
        ctx.translate(x + offset, y)
        ctx.scale(w, h)
        const cloud = ctx.createRadialGradient(0, 0, 0, 0, 0, 1)
        cloud.addColorStop(0, 'rgba(249,249,242,.23)')
        cloud.addColorStop(1, 'rgba(249,249,242,0)')
        ctx.fillStyle = cloud
        ctx.fillRect(-1, -1, 2, 2)
        ctx.restore()
      }
    }
    const x = (0.5 + Math.atan2(sun.z, sun.x) / (2 * Math.PI)) * 1024
    const y = (0.5 - Math.asin(sun.y) / Math.PI) * 512
    const halo = ctx.createRadialGradient(x, y, 0, x, y, 76)
    halo.addColorStop(0, '#fffdeb')
    halo.addColorStop(0.045, '#fffbed')
    halo.addColorStop(0.07, 'rgba(255,244,210,.67)')
    halo.addColorStop(1, 'rgba(255,237,212,0)')
    ctx.fillStyle = halo
    ctx.fillRect(x - 76, y - 76, 152, 152)
  }
  const t = new CanvasTexture(c)
  t.colorSpace = SRGBColorSpace
  t.mapping = EquirectangularReflectionMapping
  return t
}

function Hills({ layer }: { layer: number }) {
  const geometry = useMemo(() => {
    const vertices: number[] = [],
      indices: number[] = []
    for (let i = 0; i <= 192; i++) {
      const a = (i / 192) * 2 * Math.PI,
        phase = layer * 1.72
      const height = 10 + 5 * Math.sin(3 * a + phase) + 3 * Math.cos(7 * a - phase) + 2 * Math.sin(13 * a + phase)
      for (const [r, y] of [
        [layer === 0 ? 85 : 130 + (layer - 1) * 43, -1.2],
        [125 + layer * 40, -.25],
        [153 + layer * 43, height * (1 + layer * 0.65)],
        [178 + layer * 40, 0],
      ] as const)
        vertices.push(r * Math.cos(a), y, r * Math.sin(a))
      if (i)
        for (let j = 0; j < 3; j++) {
          const v = i * 4 + j
          indices.push(v - 4, v - 3, v, v, v - 3, v + 1)
        }
    }
    const g = new BufferGeometry()
    g.setAttribute('position', new Float32BufferAttribute(vertices, 3))
    g.setIndex(indices)
    g.computeVertexNormals()
    return g
  }, [layer])
  useEffect(() => () => geometry.dispose(), [geometry])
  return (
    <mesh geometry={geometry} userData={visual}>
      <meshBasicMaterial color={['#71835f', '#71857a', '#798b89'][layer]} side={DoubleSide} />
    </mesh>
  )
}

export function MapAtmosphere({ map }: { map: LabMap }) {
  const { scene, gl } = useThree()
  const sky = useMemo(() => panorama(map), [map])
  useEffect(() => {
    const previous = scene.environment
    const generator = new PMREMGenerator(gl)
    const target = generator.fromEquirectangular(sky)
    generator.dispose()
    scene.environment = target.texture
    return () => {
      scene.environment = previous
      target.dispose()
      sky.dispose()
    }
  }, [gl, scene, sky])
  if (map.id === 'hall')
    return (
      <>
        <hemisphereLight args={['#eef4ff', '#6c6256', 1.1]} />
        <directionalLight
          position={[4, 9, 3]}
          intensity={1.7}
          castShadow
          shadow-mapSize={[2048, 2048]}
          shadow-camera-left={-11}
          shadow-camera-right={11}
          shadow-camera-top={9}
          shadow-camera-bottom={-9}
          shadow-bias={-0.0004}
          shadow-normalBias={0.025}
        />
        <pointLight position={[5, 2.7, -1]} intensity={18} color="#ffdbad" />
        {[-5, 0, 5].flatMap((x) =>
          [-2, 2].map((z) => (
            <mesh key={x + ',' + z} position={[x, 3.17, z]} userData={visual}>
              <boxGeometry args={[2.3, 0.04, 0.65]} />
              <meshStandardMaterial emissive="#f6f9ff" emissiveIntensity={1.6} />
            </mesh>
          )),
        )}
      </>
    )
  return (
    <>
      <mesh userData={visual} scale={[1, 1, -1]} renderOrder={-10}>
        <sphereGeometry args={[420, 32, 20]} />
        <meshBasicMaterial map={sky} side={BackSide} depthWrite={false} fog={false} toneMapped={false} />
      </mesh>
      <hemisphereLight args={['#b8d8ff', '#5f624c', 0.95]} />
      <directionalLight
        position={[45, 58, 32]}
        intensity={2.4}
        color="#fff4e0"
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-camera-left={-55}
        shadow-camera-right={55}
        shadow-camera-top={55}
        shadow-camera-bottom={-55}
        shadow-camera-near={5}
        shadow-camera-far={180}
        shadow-bias={-0.0004}
        shadow-normalBias={0.03}
      />
      <directionalLight position={[-30, 22, -25]} intensity={0.45} color="#c6dcff" />
      {[0, 1, 2].map((layer) => (
        <Hills key={layer} layer={layer} />
      ))}
    </>
  )
}

function lobedGeometry() {
  const g = new IcosahedronGeometry(1, 1),
    p = g.attributes.position!
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i),
      y = p.getY(i),
      z = p.getZ(i)
    const r = 1 + 0.1 * Math.sin(x * 12 + y * 9 + z * 17)
    p.setXYZ(i, x * r, y * r, z * r)
  }
  g.computeVertexNormals()
  return g
}

export function OrganicTrees({ trees, library }: { trees: TreeSpec[]; library: SurfaceLibrary }) {
  const wood = useRef<InstancedMesh>(null),
    leaves = useRef<InstancedMesh>(null)
  const geometry = useMemo(lobedGeometry, [])
  useEffect(() => () => geometry.dispose(), [geometry])
  useLayoutEffect(() => {
    const rand = seeded(67),
      o = new Object3D()
    let w = 0,
      l = 0
    for (const { x, z, height: h, crown, species } of trees) {
      for (let j = 0; j < 3; j++) {
        const lean = j === 0 ? 0 : j === 1 ? 0.59 : -0.59
        o.rotation.set(0, 0, lean)
        o.position.set(x - Math.sin(lean) * h * 0.16, j ? h * 0.56 : h * 0.32, z)
        o.scale.set(h * (j ? 0.028 : 0.062), h * (j ? 0.36 : 0.64), h * (j ? 0.028 : 0.062))
        o.updateMatrix()
        wood.current!.setMatrixAt(w++, o.matrix)
      }
      for (let j = 0; j < 7; j++) {
        const a = j * 2.4 + rand() * 0.45,
          tier = j / 6,
          broad = species === 'broadleaf'
        const radius = broad && j ? crown * 0.29 : 0
        o.position.set(
          x + Math.cos(a) * radius,
          h * (broad ? (j ? 0.65 + rand() * 0.16 : 0.93) : 0.42 + tier * 0.65),
          z + Math.sin(a) * radius,
        )
        const width = broad
          ? crown * (0.3 + rand() * 0.09)
          : crown * (species === 'pine' ? 0.52 : 0.32) * (1 - 0.78 * tier)
        o.scale.set(width, h * (broad ? 0.23 : species === 'pine' ? 0.15 : 0.21), width * (0.85 + rand() * 0.25))
        o.rotation.set(rand() * 0.18, a, rand() * 0.15)
        o.updateMatrix()
        leaves.current!.setMatrixAt(l, o.matrix)
        leaves.current!.setColorAt(
          l++,
          new Color(
            (broad ? ['#647c47', '#798856', '#596f44'] : ['#435f4a', '#526d50', '#577452'])[Math.floor(rand() * 3)],
          ),
        )
      }
    }
    for (const mesh of [wood.current!, leaves.current!]) {
      mesh.instanceMatrix.needsUpdate = true
      mesh.computeBoundingSphere()
    }
  }, [trees])
  return (
    <>
      <instancedMesh
        ref={wood}
        args={[undefined, undefined, trees.length * 3]}
        material={library.get('bark', '#755d48')}
        castShadow
        receiveShadow
      >
        <cylinderGeometry args={[0.45, 0.62, 1, 9]} />
      </instancedMesh>
      <instancedMesh
        ref={leaves}
        args={[geometry, undefined, trees.length * 7]}
        userData={visual}
        castShadow
        receiveShadow
      >
        <meshStandardMaterial roughness={1} />
      </instancedMesh>
    </>
  )
}

export function GroundFoliage({ map }: { map: LabMap }) {
  const blades = useRef<InstancedMesh>(null)
  const geometry = useMemo(() => {
    const vertices: number[] = []
    for (let j = 0; j < 3; j++) {
      const a = j * 2.094,
        c = Math.cos(a),
        s = Math.sin(a)
      const point = (w: number, h: number, b: number) => vertices.push(w * c - b * s, h, w * s + b * c)
      point(-0.035, 0, 0)
      point(0.035, 0, 0)
      point(0.018, 0.19, 0.04)
      point(-0.035, 0, 0)
      point(0.018, 0.19, 0.04)
      point(-0.018, 0.19, 0.04)
      point(-0.018, 0.19, 0.04)
      point(0.018, 0.19, 0.04)
      point(0, 0.29, 0.12)
    }
    const g = new BufferGeometry()
    g.setAttribute('position', new Float32BufferAttribute(vertices, 3))
    g.computeVertexNormals()
    return g
  }, [])
  useEffect(() => () => geometry.dispose(), [geometry])
  const spec = map.tufts!
  useLayoutEffect(() => {
    const o = new Object3D(),
      rand = seeded(13)
    for (let i = 0; i < spec.count;) {
      const a = rand() * Math.PI * 2,
        r = Math.sqrt(rand()) * spec.radius,
        x = r * Math.cos(a),
        z = r * Math.sin(a)
      if (spec.avoid.some(([x0, z0, x1, z1]) => x >= x0 && x <= x1 && z >= z0 && z <= z1)) continue
      o.position.set(x, 0, z)
      o.rotation.y = rand() * 6.28
      o.scale.setScalar(0.6 + rand())
      o.updateMatrix()
      blades.current!.setMatrixAt(i, o.matrix)
      blades.current!.setColorAt(i++, new Color().setHSL(0.19 + rand() * 0.04, 0.26, 0.27 + rand() * 0.1))
    }
    blades.current!.instanceMatrix.needsUpdate = true
    blades.current!.computeBoundingSphere()
  }, [spec])
  return (
    <>
      <instancedMesh ref={blades} args={[geometry, undefined, spec.count]} userData={visual} receiveShadow>
        <meshStandardMaterial side={DoubleSide} />
      </instancedMesh>
      {map.id === 'estate' &&
        [-8, 8].flatMap((x) =>
          Array.from({ length: 9 }, (_, i) => (
            <mesh
              key={x + ',' + i}
              position={[x, 0.78, 2 + i * 0.9]}
              rotation-y={i * 2.4}
              scale={[0.65, 0.62, 0.86]}
              userData={visual}
              castShadow
            >
              <icosahedronGeometry args={[1, 1]} />
              <meshStandardMaterial color={i % 2 ? '#697948' : '#697f50'} />
            </mesh>
          )),
        )}
    </>
  )
}
