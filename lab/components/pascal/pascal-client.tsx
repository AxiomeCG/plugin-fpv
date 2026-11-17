'use client'

import dynamic from 'next/dynamic'

// The editor, WebGPU canvas, Gamepad API and localStorage settings are browser-only.
export const PascalClient = dynamic(() => import('./pascal-editor'), {
  ssr: false,
  loading: () => (
    <div className="dark flex h-screen w-screen items-center justify-center bg-background text-muted-foreground text-sm">
      Loading the Pascal editor…
    </div>
  ),
})
