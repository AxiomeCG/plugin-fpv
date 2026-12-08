// Ambient host declarations used only during standalone `drones/` type-checking
// (excluded from `package.json#files`; host apps supply the real packages).

declare module '@pascal-app/core' {
  import type { Object3D } from 'three'

  export type AnyNodeId = string
  export type DoorNode = {
    id: AnyNodeId
    type: 'door'
    name?: string
    width: number
    height: number
    doorType?: string
    openingKind?: string
    operationState?: number
    swingAngle?: number
    position?: [number, number, number]
    rotation?: [number, number, number]
  }
  export type AnyNode =
    | DoorNode
    | {
        id: AnyNodeId
        type: 'wall' | 'window' | 'item' | 'roof' | 'stair' | 'slab' | 'ceiling' | 'level' | 'building' | 'site' | 'zone'
        name?: string
        [key: string]: unknown
      }
  export type Plugin = {
    id: string
    apiVersion: 1
    nodes?: readonly unknown[]
  }
  export const sceneRegistry: {
    nodes: Map<AnyNodeId, Object3D>
    byType: Record<string, Set<AnyNodeId> | undefined>
  }
  export function isOperationDoorType(doorType?: string): boolean
  export const useScene: {
    (): unknown
    getState: () => {
      nodes: Record<string, AnyNode>
      dirtyNodes?: Set<AnyNodeId>
      markDirty: (id: AnyNodeId) => void
    }
    subscribe: (listener: () => void) => () => void
  }
  export const useInteractive: {
    (): unknown
    getState: () => {
      doors: Record<AnyNodeId, { operationState?: number; swingAngle?: number } | undefined>
      doorAnimations: Record<AnyNodeId, { from?: number; to?: number } | undefined>
      cancelDoorAnimation: (id: AnyNodeId) => void
      removeDoorOpenState: (id: AnyNodeId) => void
      startDoorAnimation: (
        id: AnyNodeId,
        opts: {
          field: 'operationState' | 'swingAngle'
          from: number
          to: number
          startedAt: number | null
          durationMs: number
          persist: boolean
        },
      ) => void
    }
  }
}

declare module '@pascal-app/editor' {
  import type { ComponentType } from 'react'

  export type EditorHostPanel = {
    id: string
    label: string
    icon: { kind: 'url'; src: string } | Record<string, unknown>
    component: () => Promise<{ default: ComponentType }>
    kinds?: readonly string[]
    workspaces?: readonly string[]
    pluginId?: string
    description?: string
    creator?: { name: string; url?: string }
    pluginUrl?: string
    defaultInstalled?: boolean
  }
  export const useEditor: {
    (): unknown
    getState: () => {
      viewMode: string
      setViewMode: (mode: string) => void
    }
  }
}

declare module '@pascal-app/viewer' {
  import type { ComponentType } from 'react'

  export type ViewerPresentationContribution = {
    id: string
    pluginId: string
    component: () => Promise<{ default: ComponentType }>
  }
  export const useViewer: {
    (): unknown
    getState: () => {
      selection: {
        buildingId: string | null
        levelId: string | null
        zoneId: string | null
        selectedIds: string[]
      }
      setSelection: (selection: {
        buildingId?: string | null
        levelId?: string | null
        zoneId?: string | null
        selectedIds?: string[]
      }) => void
      setHoveredId: (id: string | null) => void
      cameraMode: string
      setCameraMode: (mode: string) => void
      levelMode: string
      setLevelMode: (mode: string) => void
      wallMode: string
      setWallMode: (mode: string) => void
      showZones: boolean
      setShowZones: (show: boolean) => void
      showGrid: boolean
      setShowGrid: (show: boolean) => void
      showGuides: boolean
      setShowGuides: (show: boolean) => void
      showMeasurements: boolean
      setShowMeasurements: (show: boolean) => void
      walkthroughMode: boolean
      setWalkthroughMode: (mode: boolean) => void
    }
    setState: (partial: Record<string, unknown>) => void
    subscribe: (listener: (state: unknown) => void) => () => void
  }
  export function isIsolationActive(): boolean
  export function clearIsolation(): void
  export function holdViewerFrames(reason?: string): () => void
  export function requestViewerFrame(reason?: string): void
  export function useViewerEngine(): {
    holdFrames?: (reason?: string) => () => void
    requestFrame?: (reason?: string) => void
    setMaxFps?: (fps: number) => void
  } | null
}

declare module 'react-dom' {
  import type { Key, ReactNode, ReactPortal } from 'react'

  export function createPortal(
    children: ReactNode,
    container: Element | DocumentFragment,
    key?: Key | null,
  ): ReactPortal
}

declare module 'react-dom/client' {
  import type { ReactNode } from 'react'

  export type Root = {
    render(children: ReactNode): void
    unmount(): void
  }
  export function createRoot(container: Element | DocumentFragment): Root
}
