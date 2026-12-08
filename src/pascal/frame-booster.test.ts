import { describe, expect, mock, test } from 'bun:test'

mock.module('@pascal-app/viewer', () => ({}))

const { attachViewerFrameHold } = await import('./frame-booster')

describe('FrameBooster attachViewerFrameHold', () => {
  test('holds global + engine frames, raises FPS cap on GPU, and restores on release', () => {
    const calls: string[] = []
    const holdViewerFrames = (reason?: string) => {
      calls.push(`global:hold:${reason}`)
      return () => calls.push('global:release')
    }
    const engine = {
      holdFrames: (reason?: string) => {
        calls.push(`engine:hold:${reason}`)
        return () => calls.push('engine:release')
      },
      setMaxFps: (fps: number) => {
        calls.push(`fps:${fps}`)
      },
    }

    const res = attachViewerFrameHold({ engine, holdViewerFrames, softwareRenderer: false })
    expect(res.managedByViewerEngine).toBe(true)
    expect(calls).toEqual(['global:hold:fpv', 'engine:hold:fpv', 'fps:120'])

    res.release()
    res.release() // idempotent
    expect(calls).toEqual([
      'global:hold:fpv',
      'engine:hold:fpv',
      'fps:120',
      'fps:50',
      'engine:release',
      'global:release',
    ])
  })

  test('keeps software-renderer FPS cap untouched when softwareRenderer is true', () => {
    const fpsChanges: number[] = []
    const res = attachViewerFrameHold({
      engine: {
        holdFrames: () => () => {},
        setMaxFps: (fps) => fpsChanges.push(fps),
      },
      holdViewerFrames: () => () => {},
      softwareRenderer: true,
    })

    expect(res.managedByViewerEngine).toBe(true)
    expect(fpsChanges).toEqual([])
    res.release()
    expect(fpsChanges).toEqual([])
  })

  test('falls back to legacy FrameLimiter loop when ViewerEngine is absent', () => {
    const res = attachViewerFrameHold({ engine: null, holdViewerFrames: undefined })
    expect(res.managedByViewerEngine).toBe(false)
    expect(() => res.release()).not.toThrow()
  })
})
