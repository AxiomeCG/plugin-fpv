import { type AnyNode, syncAutoStairOpenings } from '@pascal-app/core'
import type { SceneGraph } from '@pascal-app/editor'
import { importEnvironmentConfiguration } from '@pascal-app/plugin-environment'
import { createEnvironmentLabFixture } from '@pascal-app/plugin-environment/lab'
import { LAB_PLUGINS, loadExternalPlugins } from '@/lib/bootstrap'
// The Environment plugin's own store: its "Environment" on/off switch is not
// exported (only the panel's checkbox sets it), and it starts off.
import { useEnvironmentStore } from '../../../../environment/src/store'
// Read-only: the furnished showcase house from Pascal's landing page.
import landingHouse from '../../../../private-editor/apps/community/public/landing/home-graph.json'
// editor.pascal.app's "Starter House" template (project_C8lUp8Hy8RI4d6bb,
// published version 2), read from the projects database on 2026-09-25.
// Library items use the catalogue's /items/<id> paths, as the landing house
// does (the viewer fetches them from editor.pascal.app); the two custom
// items (dishwasher, kitchen bar) keep their public item-bucket URLs.
import starterHouse from './starter-house.json'
// Featured community projects from editor.pascal.app whose authors allow
// duplication — published versions, read from the projects database on
// 2026-09-25 (library item paths localised as above).
import containersHouse from './community/containers-house.json'
import communityHouse from './community/house.json'
import pavilion from './community/model-inquiry-pavilion.json'
import school from './community/school.json'
import wawaHouse from './community/wawa-house.json'
import { COMMUNITY_MAPS, type CommunityMap } from './community-list'

export type CameraPose = { position: [number, number, number]; target: [number, number, number] }
/** Where the orbit camera starts: a pose, or behind the project's own spawn point. */
export type StartPose = CameraPose | 'spawn'

export type PascalMap = {
  id: string
  label: string
  description: string
  group: 'demo' | 'community'
  /** Author and source, for community projects. */
  credit?: string
  /** Airframe the map is built for; selected when the map loads. */
  profileId?: string
  load(): Promise<{ scene: SceneGraph; camera?: StartPose }>
}

/**
 * Cut every stair's opening through the floors above it — Pascal's own
 * "slab opening" option (`slabOpeningMode: 'destination'`), applied the way
 * the stair panel does. A stair left without one runs into a solid ceiling:
 * fine on a plan, a dead end for a drone. Only the lab's copy changes.
 */
function openStairwells(scene: SceneGraph): SceneGraph {
  const nodes = scene.nodes as Record<string, AnyNode>
  for (const node of Object.values(nodes)) {
    if (node.type === 'stair' && (node.slabOpeningMode ?? 'none') === 'none') node.slabOpeningMode = 'destination'
  }
  for (const { id, data } of syncAutoStairOpenings(nodes)) Object.assign(nodes[id]!, data)
  return scene
}

/**
 * A real Pascal house with the surroundings and sky of one of the
 * Environment lab cases around it (their configuration, not their scene),
 * switched on — importing a configuration leaves the environment off.
 */
function houseIn(house: unknown, surroundingsCase: string, camera?: StartPose): Promise<{ scene: SceneGraph; camera?: StartPose }> {
  return loadExternalPlugins().then(() => {
    importEnvironmentConfiguration(createEnvironmentLabFixture(surroundingsCase).configuration)
    useEnvironmentStore.getState().setEnvironmentEnabled(true)
    const scene = openStairwells(structuredClone(house) as SceneGraph)
    return { scene: { ...scene, installedPlugins: LAB_PLUGINS }, camera }
  })
}

const COMMUNITY_SCENES: Record<string, unknown> = {
  'community-house': communityHouse,
  'community-wawa-house': wawaHouse,
  'community-pavilion': pavilion,
  'community-school': school,
  'community-containers-house': containersHouse,
}

/** A featured community project, credited, starting at its spawn point when it has one. */
function community(m: CommunityMap): PascalMap {
  return {
    id: m.id,
    label: `${m.label} — ${m.author}`,
    description: m.description,
    group: 'community',
    credit: `By ${m.author} — editor.pascal.app community project ${m.projectId}`,
    profileId: m.profileId,
    load: () => houseIn(COMMUNITY_SCENES[m.id], m.surroundings, m.spawn ? 'spawn' : undefined),
  }
}

export const PASCAL_MAPS: readonly PascalMap[] = [
  {
    id: 'whoop-house',
    label: '1 · Whoop — Starter House',
    description:
      'The Starter House template from editor.pascal.app: five furnished rooms on one floor, 9 windows, 7 doors. Take off in the living room, weave through the doorways, break the glass.',
    group: 'demo',
    profileId: 'whoop-65',
    // On the living-room carpet, facing the sofa and coffee table.
    load: () => houseIn(starterHouse, 'natural-presets', { position: [2.9, 1.5, 1.2], target: [2.9, 0.3, -0.6] }),
  },
  {
    id: 'cinewhoop-neighbourhood',
    label: '2 · Cinewhoop — house in its street',
    description:
      'The furnished showcase house from the Pascal landing page (3 levels, 26 windows, 103 items) in a neighbourhood of streets and houses: the real-estate one-take, in through the door, out over the garden.',
    group: 'demo',
    profileId: 'cinewhoop-3',
    load: () => houseIn(landingHouse, 'regional-surroundings'),
  },
  {
    id: 'mini-4-pro-neighbourhood',
    label: '3 · Mini 4 Pro — Architectural aerial',
    description:
      'The three-level showcase house in its neighbourhood flown with the DJI Mini 4 Pro: stabilized 3-axis gimbal, C/N/S speed modes, omnidirectional obstacle braking, and Return to Home.',
    group: 'demo',
    profileId: 'mini-4-pro',
    // Elevated exterior vantage over the garden facing the showcase house and street.
    load: () => houseIn(landingHouse, 'regional-surroundings', { position: [14, 7.5, 16], target: [2, 2.5, 0] }),
  },
  ...COMMUNITY_MAPS.map(community),
]

export const mapById = (id: string | null): PascalMap => PASCAL_MAPS.find((m) => m.id === id) ?? PASCAL_MAPS[0]!
