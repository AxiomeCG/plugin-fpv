import { CanvasTexture, MeshStandardMaterial, RepeatWrapping, SRGBColorSpace } from 'three'

// Tile width in metres, roughness, metalness, relief amplitude, reflection strength.
const finishes = {
  meadow: [7, 0.98, 0, 0.045, 0.45],
  travertine: [2.4, 0.74, 0, 0.016, 0.65],
  limestone: [2, 0.86, 0, 0.008, 0.65],
  concrete: [2.8, 0.92, 0, 0.026, 0.55],
  timber: [1.8, 0.68, 0, 0.022, 0.7],
  corrugated: [1.8, 0.55, 0.35, 0.07, 1],
  helipad: [1, 0.84, 0, 0.006, 0.6],
  epoxy: [8, 0.38, 0, 0.003, 1],
  'wall-panel': [3.2, 0.72, 0, 0.008, 0.65],
  slate: [2, 0.45, 0.25, 0.006, 0.85],
  water: [3, 0.08, 0.15, 0.043, 1.5],
  'gate-banner': [0.55, 0.76, 0, 0.002, 0.6],
  bark: [1.6, 0.96, 0, 0.085, 0.45],
} as const
export type MaterialId = keyof typeof finishes
export const tileSize = (id: MaterialId) => finishes[id][0]

function surface(id: MaterialId) {
  const size = 256
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')!
  const pixels = ctx.createImageData(size, size)
  const tau = 2 * Math.PI
  let seed = 193
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) | 0
      const noise = (seed >>> 0) / 4294967296 - 0.5
      const u = (x * tau) / size,
        v = (y * tau) / size
      const cloud = Math.sin(2 * u + Math.sin(3 * v)) * Math.cos(v + Math.sin(u)) + 0.4 * Math.cos(5 * v - 3 * u)
      let grain = 235 + 5 * cloud + 9 * noise
      let warm = 0
      switch (id) {
        case 'meadow':
          grain = 213 + 6 * cloud + 30 * noise
          warm = 4 * cloud
          break
        case 'travertine':
          grain += 5 * Math.sin(10 * v + 4 * Math.sin(u) + cloud)
          if (y % 64 < 2 || (x + 64 * (Math.floor(y / 64) % 2)) % 128 < 2) grain -= 35
          break
        case 'timber':
          grain = 218 + 13 * Math.sin(46 * v + 3 * Math.sin(u) + cloud) + 19 * noise
          if (y % 48 === 0 || y === 255) grain -= 50
          warm = 4
          break
        case 'concrete':
          grain += 10 * noise + 4 * Math.sin(v) + 3 * Math.cos(v * 44 + cloud)
          if (y % 64 < 2 || x === 0) grain -= 32
          break
        case 'corrugated':
          grain = 198 + 40 * Math.tanh(2.5 * Math.sin(10 * u)) + 8 * noise
          break
        case 'bark':
          grain = 178 + 37 * Math.sin(24 * u + 2 * Math.cos(v) + cloud) + 30 * noise
          break
        case 'water':
          grain = 215 + 12 * Math.sin(18 * v + 2 * Math.sin(3 * u) + cloud) + 6 * Math.cos(9 * u + 6 * v)
          break
        case 'wall-panel':
          if (x % 128 < 1 || y < 2) grain -= 36
          if (y > 238) grain -= 45
          break
        case 'epoxy':
          if ((x > 28 && x < 31) || (x > 224 && x < 227)) grain = 255
          else grain -= 14
          break
        case 'helipad':
          grain = 67 + 13 * noise + 3 * Math.sin(37 * v)
          break
        case 'gate-banner':
          grain = (x + y) % 64 < 18 ? 51 : 251
          break
      }
      const i = 4 * (y * size + x)
      pixels.data[i] = grain + warm
      pixels.data[i + 1] = grain
      pixels.data[i + 2] = grain - warm
      pixels.data[i + 3] = 255
    }
  ctx.putImageData(pixels, 0, 0)
  if (id === 'helipad') {
    ctx.strokeStyle = ctx.fillStyle = '#efe6ca'
    ctx.lineWidth = 5
    ctx.beginPath()
    ctx.arc(128, 128, 88, 0, Math.PI * 2)
    ctx.stroke()
    ctx.fillRect(97, 87, 13, 82)
    ctx.fillRect(146, 87, 13, 82)
    ctx.fillRect(97, 122, 62, 12)
    for (const x of [18, 238])
      for (const y of [18, 238]) {
        ctx.fillRect(x, y, x < 128 ? 27 : -27, 4)
        ctx.fillRect(x, y, 4, y < 128 ? 27 : -27)
      }
  }
  const map = new CanvasTexture(canvas)
  map.wrapS = map.wrapT = RepeatWrapping
  map.colorSpace = SRGBColorSpace
  map.anisotropy = 8
  return map
}

/** One owner per mounted map. World-scaled geometry UVs let unlike props share textures. */
export class SurfaceLibrary {
  private textures = new Map<MaterialId, CanvasTexture>()
  private materials = new Map<string, MeshStandardMaterial>()
  get(id: MaterialId, color: string, emissive?: string) {
    const key = [id, color, emissive].join('/')
    const existing = this.materials.get(key)
    if (existing) return existing
    const map = this.textures.get(id) ?? surface(id)
    this.textures.set(id, map)
    const [, roughness, metalness, bumpScale, envMapIntensity] = finishes[id]
    const material = new MeshStandardMaterial({
      color,
      map,
      bumpMap: map,
      bumpScale,
      roughness,
      metalness,
      envMapIntensity,
      emissive: emissive ?? '#000',
      emissiveIntensity: 2,
      transparent: id === 'water',
      opacity: id === 'water' ? 0.79 : 1,
    })
    if (id === 'meadow') {
      // Break up the tile at pasture scale while preserving fine near-field relief.
      material.onBeforeCompile = (shader) => {
        shader.vertexShader =
          'varying vec2 vPasture;\n' +
          shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvPasture = position.xz;')
        shader.fragmentShader =
          'varying vec2 vPasture;\n' +
          shader.fragmentShader.replace(
            '#include <map_fragment>',
            `#include <map_fragment>
          vec2 field = vPasture * 0.095;
          float pastureTone = sin(field.x + 1.4 * sin(field.y)) * cos(0.83 * field.y + sin(0.61 * field.x));
          diffuseColor.rgb *= mix(vec3(0.83, 0.84, 0.75), vec3(1.13, 1.08, 0.94), 0.5 + 0.5 * pastureTone);`,
          )
      }
    }
    this.materials.set(key, material)
    return material
  }
  dispose() {
    this.materials.forEach((m) => m.dispose())
    this.textures.forEach((t) => t.dispose())
  }
}
