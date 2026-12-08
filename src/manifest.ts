import { FPV_ICON } from './pascal/art'

/**
 * Pascal plugin registration descriptors kept structurally compatible with
 * `@pascal-app/core`, `@pascal-app/viewer`, and `@pascal-app/editor` so the
 * package root stays host-free while providing lazy entrypoints to Pascal hosts.
 */
export const fpvPlugin = {
  id: 'pascal:fpv',
  apiVersion: 1 as const,
}

export const fpvPresentation = {
  id: 'pascal:fpv:presentation',
  pluginId: fpvPlugin.id,
  component: () => import('./pascal/presentation'),
}

export const fpvHostPanel = {
  id: 'pascal:fpv:panel',
  label: 'Drones',
  icon: { kind: 'url' as const, src: FPV_ICON },
  component: () => import('./pascal/panel'),
  pluginId: fpvPlugin.id,
  description: 'Fly FPV quads (Armattan, Tiny Whoop, 5") and DJI Mini 4 Pro directly inside any Pascal scene.',
  creator: {
    name: 'Pascal',
    url: 'https://github.com/pascalorg',
  },
  pluginUrl: 'https://github.com/AxiomeCG/plugin-fpv',
  defaultInstalled: true,
}
