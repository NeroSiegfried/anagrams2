import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { AppShell } from '@/components/layout'
import { Gallery } from './gallery'

export const metadata: Metadata = {
  title: 'Component gallery',
  robots: { index: false, follow: false },
}

/** Dev-only component gallery (ui workstream). Not available in production builds. */
export default function GalleryPage() {
  if (process.env.NODE_ENV === 'production') notFound()
  return (
    <AppShell
      nav={[
        { href: '/play', label: 'Solo' },
        { href: '/play/multiplayer', label: 'Multiplayer' },
        { href: '/dev/gallery', label: 'Gallery' },
      ]}
    >
      <Gallery />
    </AppShell>
  )
}
