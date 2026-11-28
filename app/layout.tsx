import type { Metadata, Viewport } from 'next'
import type { ReactNode } from 'react'
import { OG_IMAGE } from '@/components/screens/meta'
import { fontVariables } from './fonts'
import './globals.css'

/**
 * Root layout. Deliberately provider-free (AD-10): v1 wrapped every page in Auth/Game/Theme providers, so the whole
 * app re-rendered on every timer tick. State now lives in per-screen hooks; identity is an httpOnly cookie.
 */
const description =
  'Unscramble the letters and spell as many words as you can before time runs out. Play solo, or race friends live with a link: no sign-up.'

export const metadata: Metadata = {
  // Absolute URLs for the Open Graph image (invite links are shared in chats, which render previews).
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000'),
  title: {
    default: 'Anagrams: a fast word game',
    template: '%s · Anagrams',
  },
  description,
  applicationName: 'Anagrams',
  icons: {
    icon: [
      { url: '/favicon.ico', sizes: '16x16 32x32 48x48' },
      { url: '/icon-192.png', type: 'image/png', sizes: '192x192' },
    ],
    apple: '/apple-touch-icon.png',
  },
  manifest: '/manifest.webmanifest',
  openGraph: {
    siteName: 'Anagrams',
    type: 'website',
    description,
    images: [OG_IMAGE],
  },
  twitter: { card: 'summary_large_image', images: [OG_IMAGE.url] },
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#052118', // felt-950: the header colour, so mobile browser chrome blends in
}

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={fontVariables}>
      <body>{children}</body>
    </html>
  )
}
