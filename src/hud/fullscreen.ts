import { type RefObject, useCallback, useEffect, useState } from 'react'

type FullscreenDocument = Document & {
  webkitFullscreenElement?: Element | null
  webkitExitFullscreen?: () => Promise<void> | void
  webkitFullscreenEnabled?: boolean
}

type FullscreenElement = HTMLElement & {
  webkitRequestFullscreen?: () => Promise<void> | void
}

const IMMERSIVE_ATTR = 'data-fpv-fullscreen'
const IMMERSIVE_EVENT = 'fpv-fullscreen-change'

function getNativeFullscreenElement(): Element | null {
  if (typeof document === 'undefined') return null
  const doc = document as FullscreenDocument
  return doc.fullscreenElement ?? doc.webkitFullscreenElement ?? null
}

function getImmersiveAttr(): boolean {
  if (typeof document === 'undefined') return false
  return document.documentElement.getAttribute(IMMERSIVE_ATTR) === 'true'
}

function setImmersiveAttr(active: boolean, target?: HTMLElement | null): void {
  if (typeof document === 'undefined') return
  const targets = [document.documentElement, target].filter((el): el is HTMLElement => Boolean(el))
  for (const el of targets) {
    if (active) el.setAttribute(IMMERSIVE_ATTR, 'true')
    else el.removeAttribute(IMMERSIVE_ATTR)
  }
  window.dispatchEvent(new Event(IMMERSIVE_EVENT))
}

function isFullscreenActive(): boolean {
  return getNativeFullscreenElement() !== null || getImmersiveAttr()
}

export type FullscreenState = {
  isFullscreen: boolean
  toggleFullscreen: () => void
  supported: boolean
}

/**
 * Fullscreen toggle with automatic CSS immersive fallback.
 * Uses the native Fullscreen API when available and allowed, falling back
 * cleanly to `data-fpv-fullscreen="true"` on `<html>` (and `targetRef`) on
 * iOS Safari or restricted environments so the fullscreen button always works.
 */
export function useFullscreen(targetRef?: RefObject<HTMLElement | null>): FullscreenState {
  const [isFullscreen, setIsFullscreen] = useState<boolean>(isFullscreenActive)
  const supported = typeof document !== 'undefined'

  useEffect(() => {
    if (typeof document === 'undefined') return
    const sync = () => {
      const nativeActive = getNativeFullscreenElement() !== null
      const active = nativeActive || getImmersiveAttr()
      const target = targetRef?.current
      if (target && target !== document.documentElement) {
        if (active) target.setAttribute(IMMERSIVE_ATTR, 'true')
        else target.removeAttribute(IMMERSIVE_ATTR)
      }
      setIsFullscreen(active)
    }
    sync()
    document.addEventListener('fullscreenchange', sync)
    document.addEventListener('webkitfullscreenchange', sync)
    window.addEventListener(IMMERSIVE_EVENT, sync)
    return () => {
      document.removeEventListener('fullscreenchange', sync)
      document.removeEventListener('webkitfullscreenchange', sync)
      window.removeEventListener(IMMERSIVE_EVENT, sync)
    }
  }, [targetRef])

  const toggleFullscreen = useCallback(() => {
    if (typeof document === 'undefined') return
    const doc = document as FullscreenDocument
    const target = (targetRef?.current ?? document.documentElement) as FullscreenElement

    if (isFullscreenActive()) {
      setImmersiveAttr(false, target)
      if (getNativeFullscreenElement() !== null) {
        try {
          const res = doc.exitFullscreen ? doc.exitFullscreen() : doc.webkitExitFullscreen?.()
          if (res && typeof res.catch === 'function') {
            res.catch(() => {
              // Already cleared immersive attribute above.
            })
          }
        } catch {
          // Ignore exit errors.
        }
      }
      return
    }

    const enterImmersive = () => setImmersiveAttr(true, target)
    const request = target.requestFullscreen
      ? () => target.requestFullscreen()
      : target.webkitRequestFullscreen
        ? () => target.webkitRequestFullscreen?.()
        : null

    if (!request) {
      enterImmersive()
      return
    }

    try {
      const result = request()
      if (result && typeof result.then === 'function') {
        result
          .then(() => {
            if (getNativeFullscreenElement() === null) enterImmersive()
          })
          .catch(() => {
            enterImmersive()
          })
      } else {
        // Legacy webkitRequestFullscreen returns void; confirm shortly after.
        window.setTimeout(() => {
          if (getNativeFullscreenElement() === null) enterImmersive()
        }, 120)
      }
    } catch {
      enterImmersive()
    }
  }, [targetRef])

  return { isFullscreen, toggleFullscreen, supported }
}
