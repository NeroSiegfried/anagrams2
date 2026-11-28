import { AppShell } from '@/components/layout'
import { Landing } from '@/components/screens/landing'
import { MAIN_NAV } from '@/components/screens/nav'

export default function HomePage() {
  return (
    <AppShell nav={MAIN_NAV}>
      <Landing />
    </AppShell>
  )
}
