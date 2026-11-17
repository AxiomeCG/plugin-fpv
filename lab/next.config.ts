import path from 'node:path'
import { fileURLToPath } from 'node:url'
import type { NextConfig } from 'next'

const appDirectory = path.dirname(fileURLToPath(import.meta.url))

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
      '@pascal-app/core': '../../editor/packages/core',
      '@pascal-app/editor': '../../editor/packages/editor/src/index.tsx',
      '@pascal-app/nodes': '../../editor/packages/nodes',
      '@pascal-app/viewer': '../../editor/packages/viewer',
      '@pascal-app/plugin-environment/lab/catalog': '../../environment/src/lab/catalog.ts',
      '@pascal-app/plugin-environment/lab': '../../environment/src/lab/index.ts',
      '@pascal-app/plugin-environment': '../../environment/src/index.ts',
      '@pascal-app/plugin-trees': '../../nature/src/index.ts',
      '@pascal-app/plugin-fpv/flight': '../src/flight/index.ts',
      '@pascal-app/plugin-fpv/pascal': '../src/pascal/index.ts',
      '@pascal-app/plugin-fpv': '../src/index.ts',
      '@react-three/drei': './node_modules/@react-three/drei',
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
      'zustand/vanilla': './node_modules/zustand/vanilla',
      'zustand/react/shallow': './node_modules/zustand/react/shallow',
    },
  },
  images: { unoptimized: true },
}

export default nextConfig
