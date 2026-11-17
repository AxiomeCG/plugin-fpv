/**
 * Featured community projects from editor.pascal.app whose authors allow
 * duplication, flown as lab maps. Metadata only (no scene), so the launcher
 * page can list them without loading the editor.
 */
export type CommunityMap = {
  id: string
  label: string
  author: string
  projectId: string
  description: string
  profileId: string
  /** Environment lab case whose surroundings and sky go around the project. */
  surroundings: string
  /** The project has a spawn point to start from. */
  spawn: boolean
}

export const COMMUNITY_MAPS: readonly CommunityMap[] = [
  {
    id: 'community-house',
    label: 'House',
    author: 'aymeric',
    projectId: 'project_0hrQfgRZo4uiNZSo',
    description: 'The most liked community project: three levels, 89 walls, 24 windows, 132 items.',
    profileId: 'cinewhoop-3',
    surroundings: 'regional-surroundings',
    spawn: true,
  },
  {
    id: 'community-wawa-house',
    label: 'Wawa House',
    author: 'wawasensei',
    projectId: 'project_hrY3qVVq16yo5Out',
    description: 'Two-level house in a garden of trees and grasses, with 22 doors to open (E).',
    profileId: 'whoop-65',
    surroundings: 'natural-presets',
    spawn: true,
  },
  {
    id: 'community-pavilion',
    label: 'Model inquiry pavilion',
    author: 'DuPanghu',
    projectId: 'project_JjWZbTV50nQ6eMe0',
    description: 'A glazed pavilion: 128 walls, 30 windows, 36 doors and fenced courts — a glass-breaking course.',
    profileId: 'whoop-65',
    surroundings: 'natural-presets',
    spawn: true,
  },
  {
    id: 'community-school',
    label: 'School',
    author: 'aymeric',
    projectId: 'project_m3Om1NMrbt49MExn',
    description: "A two-level school with 245 items. Its LiDAR scan lives only in the author's browser, so it does not come with it.",
    profileId: 'cinewhoop-3',
    surroundings: 'regional-surroundings',
    spawn: false,
  },
  {
    id: 'community-containers-house',
    label: "Containers House 40' HC",
    author: 'francorizzoli',
    projectId: 'project_DOJrP0JJHPZCrpPg',
    description: 'A shipping-container house, 221 items packed in tight: a whoop course.',
    profileId: 'whoop-65',
    surroundings: 'natural-presets',
    spawn: false,
  },
]
