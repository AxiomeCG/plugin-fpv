'use client'

import dynamic from 'next/dynamic'

// Canvas, Gamepad API and localStorage settings are browser-only.
export const SandboxClient = dynamic(() => import('./sandbox'), {
  ssr: false,
  loading: () => <div className="loading">Loading sandbox…</div>,
})
