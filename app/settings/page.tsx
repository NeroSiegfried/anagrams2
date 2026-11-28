import type { Metadata } from 'next'
import { AppShell } from '@/components/layout'
import { MAIN_NAV } from '@/components/screens/nav'
import { SettingsScreen } from '@/components/screens/settings-screen'

export const metadata: Metadata = { title: 'Settings' }

export default function SettingsPage() {
  return (
    <AppShell nav={MAIN_NAV}>
      <SettingsScreen />
    </AppShell>
  )
}
