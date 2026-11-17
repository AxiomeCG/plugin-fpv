'use client'

import { pollGamepad, type RawPad, useAnimationFrame } from '@pascal-app/plugin-fpv'
import { useRef, useState } from 'react'

/**
 * Poll one controller every frame and re-render at ~20 Hz — enough for live
 * bars, cheap enough to ignore. `onSnapshot` runs every frame with the fresh
 * values (for work that must not miss samples, like range capture).
 */
export function usePadPoll(padIndex: number, onSnapshot?: (raw: RawPad) => void): RawPad {
  const raw = useRef({ axes: [] as number[], buttons: [] as number[] })
  const frame = useRef(0)
  const [, force] = useState(0)
  useAnimationFrame(() => {
    const snapshot = pollGamepad(padIndex, raw.current)
    if (snapshot) onSnapshot?.(snapshot)
    if (++frame.current % 3 === 0) force((n) => n + 1)
  })
  return raw.current
}
