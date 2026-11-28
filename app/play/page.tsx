import type { Metadata } from 'next'
import { SoloScreen } from '@/components/screens/solo-screen'
import { soloBootScript } from '@/lib/game/client/solo-boot'

export const metadata: Metadata = {
  title: 'Play solo',
  description: 'A fresh rack of letters and a ticking clock. How many words can you find?',
}

// Built once at module load: the page stays static (○), the string is identical on server and client.
const BOOT_SCRIPT = soloBootScript()

/**
 * Static page; the round starts on the client (seed, length and duration come from the URL or remembered prefs).
 * The inline boot script starts the first puzzle request as soon as the stylesheets are in, long before hydration;
 * useSoloGame picks that request up (lib/game/client/solo-boot.ts). React never re-runs it: on hydration the
 * <script> is matched, not executed, and on client-side navigation it isn't executed either (the hook then fetches).
 * SoloScreen renders the AppShell itself because the header actions (Pause, Finish) depend on the round.
 */
export default function PlayPage() {
  return (
    <>
      <script dangerouslySetInnerHTML={{ __html: BOOT_SCRIPT }} />
      <SoloScreen />
    </>
  )
}
