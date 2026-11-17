import type { Metadata } from 'next'

export const metadata: Metadata = {
  title: 'Pascal FPV Lab',
  description: 'Flight-feel sandbox and Pascal editor flight for the FPV plugin.',
  robots: { index: false, follow: false },
}

/** Each route brings its own stylesheet: plain CSS for /sandbox, the editor's Tailwind theme for /pascal. */
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  )
}
