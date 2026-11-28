import type { Metadata } from 'next'
import { AppShell } from '@/components/layout'
import { HubScreen } from '@/components/screens/hub-screen'
import { MAIN_NAV } from '@/components/screens/nav'

export const metadata: Metadata = {
  title: 'Multiplayer',
  description: 'Create a room and share the link, or join a friend with a code. No account needed.',
}

export default function MultiplayerPage() {
  return (
    <AppShell nav={MAIN_NAV}>
      <HubScreen />
    </AppShell>
  )
}
