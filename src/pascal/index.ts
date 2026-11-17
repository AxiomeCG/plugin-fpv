/**
 * Pascal editor integration. Separate entry (`@pascal-app/plugin-fpv/pascal`)
 * because it imports the editor packages; the flight core stays host-free.
 *
 * Two ways in:
 *  - a host app renders `<PascalFlight />` in the Editor's `viewerSceneSlot`
 *    and its own Fly button / HUD (what the lab does);
 *  - a plugin host registers `fpvPresentation` (viewer presentation, gated on
 *    `fpvPlugin` being installed in the project).
 */
import type { Plugin } from '@pascal-app/core'
import type { ViewerPresentationContribution } from '@pascal-app/viewer'

export { type FlightPhase, type FlightStore, useFlight } from './flight-store'
export { FrameBooster } from './frame-booster'
export { FPV_UI_ATTRIBUTE, IMMERSIVE_Z, PascalFlight } from './pascal-flight'
export { buildSceneWorld, itemsSettled, SOLID_KINDS, type SceneWorld, type SolidRoot, solidRoots } from './scene-world'

export const fpvPlugin: Plugin = {
  id: 'pascal:fpv',
  apiVersion: 1,
}

export const fpvPresentation: ViewerPresentationContribution = {
  id: 'pascal:fpv:presentation',
  pluginId: fpvPlugin.id,
  component: () => import('./presentation'),
}
