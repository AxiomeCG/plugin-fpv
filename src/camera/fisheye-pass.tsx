import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo } from 'react'
import {
  BufferGeometry,
  Float32BufferAttribute,
  HalfFloatType,
  Mesh,
  OrthographicCamera,
  Scene,
  ShaderMaterial,
  Vector2,
  WebGLRenderTarget,
} from 'three'
import type { FlightSession } from '../runtime/session'
import { useFpv } from '../store'

const VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = position.xy * 0.5 + 0.5;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`

// Same model as lens.ts: r_u = r_d (1 + k r_d²) / (1 + k), radii in half-widths.
const FRAGMENT = /* glsl */ `
uniform sampler2D tScene;
uniform float k;
uniform float aspect;
uniform float blur;
uniform float chroma;
uniform float vignetteStrength;
uniform vec2 texel;
varying vec2 vUv;

void main() {
  vec2 p = (vUv * 2.0 - 1.0) * vec2(1.0, 1.0 / aspect);
  float r2 = dot(p, p);
  vec2 src = p * (1.0 + k * r2) / (1.0 + k) * vec2(1.0, aspect) * 0.5 + 0.5;

  // Outside the sensor: the black corners of a real FPV image, softly edged.
  vec2 over = max(-src, src - 1.0) / texel;
  float inside = 1.0 - clamp(max(over.x, over.y) / 3.0, 0.0, 1.0);

  // Radial speed blur toward the centre, growing with radius — the edge
  // streaking that sells speed — plus a touch of lateral colour.
  vec2 dir = src - 0.5;
  float amount = blur * r2;
  vec3 col = vec3(0.0);
  for (int i = 0; i < 8; i++) {
    vec2 uv = src - dir * amount * (float(i) / 7.0);
    col.r += texture2D(tScene, uv + dir * chroma * r2).r;
    col.g += texture2D(tScene, uv).g;
    col.b += texture2D(tScene, uv - dir * chroma * r2).b;
  }
  col /= 8.0;

  float vignette = mix(1.0, mix(0.6, 1.0, smoothstep(1.3, 0.5, sqrt(r2))), vignetteStrength);
  gl_FragColor = vec4(col * vignette * inside, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`

/**
 * FPV lens for the WebGL renderer: renders the scene to an HDR target, then
 * draws it through a barrel-distortion + speed-blur shader. Runs as a
 * priority-1 frame callback, which makes R3F hand rendering over to it.
 * Sets `session.lensK` so the HUD bends its horizon to match.
 *
 * WebGPU hosts (the Pascal viewer) need a TSL port of FRAGMENT; this pass
 * refuses to run there and leaves the plain render.
 */
export function FisheyePass({ session }: { session: FlightSession }) {
  const gl = useThree((s) => s.gl)
  const size = useThree((s) => s.size)
  const dpr = useThree((s) => s.viewport.dpr)

  const target = useMemo(() => new WebGLRenderTarget(1, 1, { type: HalfFloatType, samples: 4 }), [])
  const { quad, quadScene, quadCamera, material } = useMemo(() => {
    const material = new ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      uniforms: {
        tScene: { value: target.texture },
        k: { value: 0 },
        aspect: { value: 1 },
        blur: { value: 0 },
        chroma: { value: 0.004 },
        vignetteStrength: { value: 1 },
        texel: { value: new Vector2(1, 1) },
      },
      depthTest: false,
      depthWrite: false,
      toneMapped: true,
    })
    // One triangle covering the screen.
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3))
    const quad = new Mesh(geometry, material)
    quad.frustumCulled = false
    const quadScene = new Scene()
    quadScene.add(quad)
    return { quad, quadScene, quadCamera: new OrthographicCamera(-1, 1, 1, -1, 0, 1), material }
  }, [target])

  useEffect(() => {
    const w = Math.max(1, Math.floor(size.width * dpr))
    const h = Math.max(1, Math.floor(size.height * dpr))
    target.setSize(w, h)
    material.uniforms.aspect!.value = size.width / size.height
    ;(material.uniforms.texel!.value as Vector2).set(1 / w, 1 / h)
  }, [size, dpr, target, material])

  useEffect(
    () => () => {
      session.lensK = 0
      target.dispose()
      material.dispose()
      quad.geometry.dispose()
    },
    [session, target, material, quad],
  )

  useFrame(({ scene, camera }) => {
    const { fisheye, motionBlur, view } = useFpv.getState()
    const isFpv = session.sim.profile.category === 'fpv'
    const activeLens = view === 'fpv' && isFpv
    const v = session.sim.state.velocity
    const speed = Math.hypot(v.x, v.y, v.z)
    // The barrel lens belongs to FPV cameras only; chase and cinematic cameras are rectilinear.
    const k = activeLens ? fisheye : 0
    session.lensK = k
    material.uniforms.k!.value = k
    material.uniforms.blur!.value = activeLens && motionBlur ? Math.min(1, Math.max(0, (speed - 4) / 30)) * 0.07 : 0
    material.uniforms.chroma!.value = activeLens ? 0.004 : 0
    material.uniforms.vignetteStrength!.value = activeLens ? 1 : 0
    gl.setRenderTarget(target)
    gl.render(scene, camera)
    gl.setRenderTarget(null)
    gl.render(quadScene, quadCamera)
  }, 1)

  return null
}
