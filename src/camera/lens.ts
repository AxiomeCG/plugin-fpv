/**
 * FPV lens model shared by the render pass and the HUD.
 *
 * FPV cameras use wide fisheye-ish lenses: the centre is magnified, the edges
 * squeezed, and the corners fall outside the image circle (black). That
 * squeeze is a big part of why FPV footage *feels* fast — objects near the
 * edges race outward. We model it as radial barrel distortion on top of the
 * rectilinear render:
 *
 *   source radius  r_u = r_d · (1 + k·r_d²) / (1 + k)
 *
 * with radii in units of half the image width. r_d = 1 (left/right edges) maps
 * to r_u = 1, so the horizontal field of view is still the FOV setting; the
 * centre is magnified by (1 + k). k = 0 is the plain pinhole camera.
 */

/** Source (undistorted) radius scale for a displayed point at squared radius r2. */
export const sourceScale = (r2: number, k: number): number => (1 + k * r2) / (1 + k)

/**
 * Displayed position of an undistorted point: invert r_u(r_d) with Newton's
 * method (monotonic for k ≥ 0, so a few steps from r_u converge). In/out are
 * normalised by half the image width. Returns false outside the valid range.
 */
export function distortPoint(p: { x: number; y: number }, k: number): boolean {
  if (k <= 0) return true
  const ru = Math.hypot(p.x, p.y)
  if (ru < 1e-9) return true
  const target = ru * (1 + k)
  let rd = ru
  for (let i = 0; i < 6; i++) {
    const f = rd + k * rd * rd * rd - target
    rd -= f / (1 + 3 * k * rd * rd)
  }
  if (!Number.isFinite(rd) || rd <= 0) return false
  const s = rd / ru
  p.x *= s
  p.y *= s
  return true
}
