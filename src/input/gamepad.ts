import type { RawPad } from './types'

export type PadInfo = { index: number; id: string; mapping: string; axes: number; buttons: number }

/** Connected controllers, for a picker. Empty outside a browser. */
export function listGamepads(): PadInfo[] {
  if (typeof navigator === 'undefined' || !navigator.getGamepads) return []
  const pads: PadInfo[] = []
  for (const pad of navigator.getGamepads()) {
    if (!pad?.connected) continue
    pads.push({ index: pad.index, id: pad.id, mapping: pad.mapping, axes: pad.axes.length, buttons: pad.buttons.length })
  }
  return pads
}

/**
 * Snapshot one controller. The Gamepad API is poll-only — the browser does not
 * push stick changes — so the flight loop calls this once per rendered frame,
 * right before stepping the sim. Writes into `out` to avoid per-frame garbage.
 */
export function pollGamepad(index: number, out: { axes: number[]; buttons: number[] }): RawPad | null {
  if (typeof navigator === 'undefined' || !navigator.getGamepads) return null
  const pad = navigator.getGamepads()[index]
  if (!pad?.connected) return null
  out.axes.length = pad.axes.length
  for (let i = 0; i < pad.axes.length; i++) out.axes[i] = pad.axes[i]!
  out.buttons.length = pad.buttons.length
  for (let i = 0; i < pad.buttons.length; i++) out.buttons[i] = pad.buttons[i]!.value
  return out
}
