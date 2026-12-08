import {
  type AnyNodeDefinition,
  discoverPlugins,
  extendPluginDiscovery,
  loadPlugin,
  nodeRegistry,
  registerNode,
} from '@pascal-app/core'
import { registerEditorHostPanel } from '@pascal-app/editor'
import { builtinPlugin } from '@pascal-app/nodes'
import { environmentHostPanel, environmentPlugin, environmentPresentation } from '@pascal-app/plugin-environment'
import { fpvHostPanel, fpvPlugin, fpvPresentation } from '@pascal-app/plugin-fpv'
import { treesHostPanel, treesPlugin } from '@pascal-app/plugin-trees'
import { registerViewerPresentation } from '@pascal-app/viewer'

/**
 * Host wiring for the lab's Pascal editor, the same way
 * ../../environment/lab/lib/bootstrap.ts does it: built-in node kinds
 * registered synchronously, the Environment plugin (terrain surfaces, ground
 * cover, ponds, rivers, sky and surroundings) and the Nature plugin (trees,
 * flowers, grasses — community projects use them) discovered and loaded
 * before a scene is handed to the editor. FPV itself is mounted through the Editor's
 * `viewerSceneSlot`, so it needs no registration here.
 */
let builtinsLoaded = false
let externalPluginsPromise: Promise<void> | undefined

function loadBuiltinsSync(): void {
  if (builtinsLoaded) return
  builtinsLoaded = true
  for (const definition of builtinPlugin.nodes ?? []) {
    const kind = (definition as AnyNodeDefinition).kind
    if (nodeRegistry.has(kind) && process.env.NODE_ENV === 'production') continue
    registerNode(definition as AnyNodeDefinition)
  }
}

async function loadDiscoveredPlugins(): Promise<void> {
  for (const plugin of await discoverPlugins()) await loadPlugin(plugin)
}

/** Resolve once every external plugin's node kinds are registered. */
export async function loadExternalPlugins(): Promise<void> {
  externalPluginsPromise ??= loadDiscoveredPlugins()
  await externalPluginsPromise
  const missing = [...(environmentPlugin.nodes ?? []), ...(treesPlugin.nodes ?? [])]
    .map((d) => d.kind)
    .filter((kind) => !nodeRegistry.has(kind))
  if (missing.length > 0) throw new Error(`Lab plugins did not load: ${missing.join(', ')}`)
}

/** Plugins a lab scene installs (the viewer only mounts presentations of installed plugins). */
export const LAB_PLUGINS = [environmentPlugin.id, treesPlugin.id, fpvPlugin.id]

extendPluginDiscovery(async () => [environmentPlugin, treesPlugin, fpvPlugin])
registerEditorHostPanel(environmentHostPanel)
registerEditorHostPanel(treesHostPanel)
registerEditorHostPanel(fpvHostPanel)
registerViewerPresentation(environmentPresentation)
registerViewerPresentation(fpvPresentation)
loadBuiltinsSync()
