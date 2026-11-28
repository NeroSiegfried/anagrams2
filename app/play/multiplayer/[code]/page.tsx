import type { Metadata } from 'next'
import { AppShell } from '@/components/layout'
import { OG_IMAGE } from '@/components/screens/meta'
import { MAIN_NAV } from '@/components/screens/nav'
import { RoomScreen } from '@/components/screens/room-screen'
import { SoundToggle } from '@/components/screens/sound-toggle'

interface Props {
  params: { code: string }
}

function normalize(code: string): string {
  let raw = code
  try {
    raw = decodeURIComponent(code)
  } catch {
    // Malformed escape: keep the raw segment, the filter below strips it anyway.
  }
  return raw.replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 16)
}

/** Link previews read "Join room K7QMX" — the invite link is the main way people arrive here. */
export function generateMetadata({ params }: Props): Metadata {
  const code = normalize(params.code)
  const description = `You're invited to an Anagrams race in room ${code}. Open the link to join: no sign-up.`
  return {
    title: `Room ${code}`,
    description,
    robots: { index: false },
    openGraph: { title: `Join my Anagrams room ${code}`, description, images: [OG_IMAGE] },
  }
}

export default function RoomPage({ params }: Props) {
  const code = normalize(params.code)
  return (
    <AppShell nav={MAIN_NAV} actions={<SoundToggle />} variant="game">
      <RoomScreen key={code} code={code} />
    </AppShell>
  )
}
