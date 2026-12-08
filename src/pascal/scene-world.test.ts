import { describe, expect, test } from 'bun:test'
import { BoxGeometry, Group, Mesh, MeshBasicMaterial } from 'three'
import { isNonSolid, isRenderedSurface, isSolidSiteHorizon, isTreeVisible, PASS_THROUGH } from './world-filters'

describe('scene-world filtering', () => {
  test('isTreeVisible rejects objects whose ancestor is hidden even when child visible=true', () => {
    const parent = new Group()
    parent.visible = false
    const child = new Mesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial())
    child.visible = true
    parent.add(child)

    expect(isTreeVisible(child)).toBe(false)
    parent.visible = true
    expect(isTreeVisible(child)).toBe(true)
  })

  test('isRenderedSurface accepts SCENE_LAYER(0) & BATCHED_LAYER(5), rejects OVERLAY_LAYER(1), SHADOW_ONLY_LAYER(4), wallHidden, and stripped ancestors', () => {
    const root = new Group()
    const mesh = new Mesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial())
    root.add(mesh)

    // Default layer 0 (SCENE_LAYER)
    expect(isRenderedSurface(mesh)).toBe(true)

    // Batched wall mesh: disabled SCENE_LAYER, enabled BATCHED_LAYER(5)
    mesh.layers.set(5)
    expect(isRenderedSurface(mesh)).toBe(true)

    // Editor overlay (1) & shadow-only (4) are rejected
    mesh.layers.set(1)
    expect(isRenderedSurface(mesh)).toBe(false)
    mesh.layers.set(4)
    expect(isRenderedSurface(mesh)).toBe(false)

    mesh.layers.set(0)
    mesh.userData.wallHidden = true
    expect(isRenderedSurface(mesh)).toBe(false)
    mesh.userData.wallHidden = false

    root.userData.noCollide = true
    expect(isRenderedSurface(mesh)).toBe(false)
    root.userData.noCollide = false
    root.userData.pascalExport = 'strip'
    expect(isRenderedSurface(mesh)).toBe(false)
  })

  test('isNonSolid and PASS_THROUGH reject hitboxes, cutouts, occluders, distant forest, and shrubs', () => {
    for (const name of ['cutout', 'collision-mesh', 'WindowHitbox', 'proxy-geo', 'helperBox']) {
      const m = new Mesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial())
      m.name = name
      expect(isNonSolid(m)).toBe(true)
    }

    for (const sceneryName of [
      'environment-distant-forest-deciduous',
      'environment-neighborhood-shrub-instances',
      'osm-roads-water-occlusion',
      'eztree-oak-leaves',
      'environment-coastal-sea',
      'sky-dome',
    ]) {
      expect(PASS_THROUGH.test(sceneryName)).toBe(true)
    }
    expect(PASS_THROUGH.test('environment-exterior-ground')).toBe(false)
    expect(PASS_THROUGH.test('surroundings-house-neighborhood-box:paint')).toBe(false)
  })

  test('isSolidSiteHorizon keeps solid site horizon ground collidable while keeping veils/stripped strips non-solid', () => {
    const solidHorizon = new Mesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial())
    solidHorizon.userData = { pascalExport: 'strip', siteGround: 'solid', siteHorizon: true }
    expect(isSolidSiteHorizon(solidHorizon)).toBe(true)
    expect(isRenderedSurface(solidHorizon)).toBe(true)
    expect(isNonSolid(solidHorizon)).toBe(false)

    const veilHorizon = new Mesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial())
    veilHorizon.userData = { pascalExport: 'strip', siteGround: 'veil', siteHorizon: true }
    expect(isSolidSiteHorizon(veilHorizon)).toBe(false)
    expect(isRenderedSurface(veilHorizon)).toBe(false)
    expect(isNonSolid(veilHorizon)).toBe(true)

    const plainStripped = new Mesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial())
    plainStripped.userData = { pascalExport: 'strip' }
    expect(isRenderedSurface(plainStripped)).toBe(false)
    expect(isNonSolid(plainStripped)).toBe(true)
  })
})
