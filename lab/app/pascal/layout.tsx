import localFont from 'next/font/local'
import './pascal.css'

const geistSans = localFont({ src: '../fonts/GeistVF.woff', variable: '--font-geist-sans' })
const geistMono = localFont({ src: '../fonts/GeistMonoVF.woff', variable: '--font-geist-mono' })

export default function PascalLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <div className={`${geistSans.variable} ${geistMono.variable} font-sans`}>{children}</div>
}
