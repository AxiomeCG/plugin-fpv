import { useFrame } from '@react-three/fiber'
import { useMemo } from 'react'
import { DoubleSide, Mesh, MeshBasicMaterial, Quaternion, TorusGeometry, Vector3 } from 'three'
import type { FlightSession } from '../runtime/session'

const Z = new Vector3(0, 0, 1)

/**
 * A pulsing ring inside the opening of the gate to fly next, so the line is
 * readable at speed without memorising the course. Renders nothing when the
 * session has no race. Standard material: works under WebGL and WebGPU.
 */
export function NextGateMarker({ session }: { session: FlightSession | null }) {
  const ring = useMemo(() => {
    const mesh = new Mesh(
      new TorusGeometry(1, 0.04, 8, 48),
      new MeshBasicMaterial({ color: '#6ef2d4', transparent: true, opacity: 0.85, side: DoubleSide }),
    )
    mesh.userData.noCollide = true
    mesh.visible = false
    return mesh
  }, [])
  const q = useMemo(() => new Quaternion(), [])
  const n = useMemo(() => new Vector3(), [])

  useFrame(({ clock }) => {
    const race = session?.race
    const gate = race?.gates[race.next]
    ring.visible = Boolean(gate)
    if (!gate) return
    ring.position.set(gate.center.x, gate.center.y, gate.center.z)
    ring.quaternion.copy(q.setFromUnitVectors(Z, n.set(gate.normal.x, gate.normal.y, gate.normal.z)))
    const pulse = 1 + 0.06 * Math.sin(clock.elapsedTime * 6)
    ring.scale.setScalar((Math.min(gate.width, gate.height) / 2) * 0.82 * pulse)
  })

  return <primitive object={ring} />
}
