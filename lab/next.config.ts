import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import type { NextConfig } from 'next'

const appDirectory = path.dirname(fileURLToPath(import.meta.url))

const WORKSPACE_PACKAGE_DIRS = [
  '../../editor/packages/core',
  '../../editor/packages/editor',
  '../../editor/packages/nodes',
  '../../editor/packages/viewer',
] as const

const EXTRA_DEPENDENCY_DIRS = ['../../environment', '../../nature'] as const

const PINNED_SKIP_PACKAGES = new Set([
  '@pascal-app/core',
  '@pascal-app/editor',
  '@pascal-app/nodes',
  '@pascal-app/viewer',
  'react',
  'react-dom',
  'three',
  'zustand',
  '@react-three/fiber',
  '@react-three/drei',
  'next',
  'three-mesh-bvh',
  'react-colorful',
])

type PackageManifest = {
  name?: string
  dependencies?: Record<string, string>
  exports?: Record<string, unknown>
}

function readPackageManifest(pkgJsonPath: string): PackageManifest {
  return JSON.parse(fs.readFileSync(pkgJsonPath, 'utf8')) as PackageManifest
}

function resolveExportTarget(entry: unknown): string | undefined {
  if (typeof entry === 'string') return entry
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return undefined
  const record = entry as Record<string, unknown>
  for (const key of ['browser', 'import', 'module', 'default', 'require']) {
    if (!(key in record)) continue
    const resolved = resolveExportTarget(record[key])
    if (resolved) return resolved
  }
  return undefined
}

function isDeclarationTarget(target: string): boolean {
  return target.endsWith('.d.ts') || target.endsWith('.d.mts')
}

function workspaceExportAliases(relDir: string): Record<string, string> {
  const manifest = readPackageManifest(path.resolve(appDirectory, relDir, 'package.json'))
  if (!manifest.name || !manifest.exports) return {}

  const aliases: Record<string, string> = {}
  for (const [subpath, entry] of Object.entries(manifest.exports)) {
    if (subpath === './package.json' || subpath.includes('*')) continue
    const target = resolveExportTarget(entry)
    if (!target || isDeclarationTarget(target)) continue
    const cleanTarget = target.replace(/^\.\//, '')
    const aliasKey = subpath === '.' ? manifest.name : `${manifest.name}/${subpath.slice(2)}`
    aliases[aliasKey] = `${relDir}/${cleanTarget}`
  }
  return aliases
}

function siblingDependencyAliases(
  workspaceRelDirs: readonly string[],
  skipPackages: Set<string>,
): Record<string, string> {
  const depNames = new Set<string>()
  for (const relDir of workspaceRelDirs) {
    const pkgPath = path.resolve(appDirectory, relDir, 'package.json')
    if (!fs.existsSync(pkgPath)) continue
    const manifest = readPackageManifest(pkgPath)
    for (const dep of Object.keys(manifest.dependencies ?? {})) {
      if (skipPackages.has(dep) || dep.startsWith('@pascal-app/plugin-')) continue
      depNames.add(dep)
    }
  }

  const aliases: Record<string, string> = {}
  for (const dep of [...depNames].sort()) {
    let relPkgDir = `./node_modules/${dep}`
    let depPkgPath = path.resolve(appDirectory, 'node_modules', dep, 'package.json')

    if (!fs.existsSync(depPkgPath) && dep === '@dgreenheck/ez-tree') {
      const fallbackRelDir = '../../nature/node_modules/@dgreenheck/ez-tree'
      const fallbackPkgPath = path.resolve(appDirectory, fallbackRelDir, 'package.json')
      if (fs.existsSync(fallbackPkgPath)) {
        relPkgDir = fallbackRelDir
        depPkgPath = fallbackPkgPath
      }
    }

    if (!fs.existsSync(depPkgPath)) continue

    aliases[dep] = relPkgDir
    const depManifest = readPackageManifest(depPkgPath)
    if (depManifest.exports && typeof depManifest.exports === 'object' && !Array.isArray(depManifest.exports)) {
      for (const [subpath, entry] of Object.entries(depManifest.exports)) {
        if (!subpath.startsWith('./') || subpath === './package.json' || subpath.includes('*')) continue
        const target = resolveExportTarget(entry)
        if (!target || isDeclarationTarget(target)) continue
        aliases[`${dep}/${subpath.slice(2)}`] = `${relPkgDir}/${target.replace(/^\.\//, '')}`
      }
    } else {
      aliases[`${dep}/*`] = `${relPkgDir}/*`
    }
  }
  return aliases
}

const resolvedSiblingDeps = siblingDependencyAliases(
  [...WORKSPACE_PACKAGE_DIRS, ...EXTRA_DEPENDENCY_DIRS],
  PINNED_SKIP_PACKAGES,
)

const resolvedWorkspaceExports = Object.assign(
  {},
  ...WORKSPACE_PACKAGE_DIRS.map((dir) => workspaceExportAliases(dir)),
)

/**
 * Mirrors ../../environment/lab: the plugin's raw TypeScript and the Pascal
 * editor packages (read-only, from ../../editor) are aliased in, and every
 * shared runtime (react, three, fiber, zustand) is pinned to THIS app's
 * node_modules so the plugin, the editor and the lab never load two copies —
 * a second @pascal-app/core would mean a second node registry.
 */
const nextConfig: NextConfig = {
  // The dev badge sits where the HUD's flight timer is.
  devIndicators: false,
  logging: {
    browserToTerminal: true,
  },
  transpilePackages: [
    '@pascal-app/core',
    '@pascal-app/editor',
    '@pascal-app/nodes',
    '@pascal-app/plugin-environment',
    '@pascal-app/plugin-trees',
    '@pascal-app/viewer',
    'three',
  ],
  turbopack: {
    // ../.. = pascal/: the editor packages live beside this repo.
    root: path.resolve(appDirectory, '../..'),
    resolveAlias: {
      ...resolvedSiblingDeps,
      ...resolvedWorkspaceExports,
      '@pascal-app/plugin-environment/lab/catalog': '../../environment/src/lab/catalog.ts',
      '@pascal-app/plugin-environment/lab': '../../environment/src/lab/index.ts',
      '@pascal-app/plugin-environment': '../../environment/src/index.ts',
      '@pascal-app/plugin-trees': '../../nature/src/index.ts',
      '@pascal-app/plugin-fpv/flight': '../src/flight/index.ts',
      '@pascal-app/plugin-fpv/pascal': '../src/pascal/index.ts',
      '@pascal-app/plugin-fpv': '../src/index.ts',
      '@react-three/drei': './node_modules/@react-three/drei',
      '@react-three/drei/*': './node_modules/@react-three/drei/*',
      '@react-three/fiber': './node_modules/@react-three/fiber',
      react: './node_modules/react',
      'react-dom': './node_modules/react-dom',
      three: './node_modules/three',
      'three/webgpu': './node_modules/three/build/three.webgpu.js',
      'three/tsl': './node_modules/three/build/three.tsl.js',
      'three/addons/*': './node_modules/three/examples/jsm/*',
      'three/examples/jsm/*': './node_modules/three/examples/jsm/*',
      'three/src/*': './node_modules/three/src/*',
      'three-mesh-bvh': './node_modules/three-mesh-bvh',
      'react-colorful': './node_modules/react-colorful',
      zustand: './node_modules/zustand',
      'zustand/middleware': './node_modules/zustand/middleware',
      'zustand/shallow': './node_modules/zustand/shallow',
      'zustand/vanilla': './node_modules/zustand/vanilla',
      'zustand/vanilla/shallow': './node_modules/zustand/vanilla/shallow',
      'zustand/react/shallow': './node_modules/zustand/react/shallow',
    },
  },
  images: { unoptimized: true },
}

export default nextConfig
