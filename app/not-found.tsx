import Link from 'next/link'
import { AppShell } from '@/components/layout'
import { Button } from '@/components/ui/button'
import { MAIN_NAV } from '@/components/screens/nav'

export default function NotFound() {
  return (
    <AppShell nav={MAIN_NAV}>
      <div className="mx-auto flex w-full max-w-md flex-col items-center gap-4 px-4 py-16 text-center">
        <h1>Page not found</h1>
        <p>That page doesn&apos;t exist. If someone sent you a room link, check that it was copied in full.</p>
        <div className="flex flex-wrap justify-center gap-2">
          <Button asChild variant="primary">
            <Link href="/play">Play solo</Link>
          </Button>
          <Button asChild variant="secondary">
            <Link href="/">Home</Link>
          </Button>
        </div>
      </div>
    </AppShell>
  )
}
