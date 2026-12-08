import type { Metadata, Viewport } from 'next'

export const metadata: Metadata = {
  title: 'Pascal Drone Lab',
  description: 'FPV and cinematic drone flight simulator and Pascal editor flight.',
  robots: { index: false, follow: false },
  appleWebApp: {
    capable: true,
    statusBarStyle: 'black-translucent',
    title: 'Pascal Drones',
  },
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: 'cover',
}

/** Each route brings its own stylesheet: plain CSS for /sandbox, the editor's Tailwind theme for /pascal. */
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  )
}
