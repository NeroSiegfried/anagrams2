import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { PointsTable } from '@/components/game/points-table'
import { AppShell, Hero } from '@/components/layout'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Kbd } from '@/components/ui/kbd'
import { scoreWord } from '@/lib/game/core/scoring'

export const metadata: Metadata = {
  title: 'Landing reference',
  robots: { index: false, follow: false },
}

const STEPS = [
  { n: 1, title: 'Make words', body: 'Three or more letters from the rack. Tap the tiles, or just type.' },
  { n: 2, title: 'Go long', body: 'Longer words score more. Use every letter for a pangram.' },
  { n: 3, title: 'Beat the clock', body: "When time's up you see every word you missed, with definitions." },
]

/**
 * Dev-only reference composition of the landing page from ui building blocks (Hero, Card, PointsTable).
 * The real page is ux's (app/page.tsx); this shows the intended look. Copy here is placeholder.
 */
export default function LandingReference() {
  if (process.env.NODE_ENV === 'production') notFound()
  return (
    <AppShell
      nav={[
        { href: '/play', label: 'Solo' },
        { href: '/play/multiplayer', label: 'Multiplayer' },
        { href: '/settings', label: 'Settings' },
      ]}
    >
      <Hero
        title="Unscramble your way to victory"
        lead="Spell as many words as you can from a handful of letters before the clock runs out. Solo, or race friends on the same letters."
        actions={
          <>
            <Button variant="primary" size="lg" asChild>
              <Link href="/play">Play solo</Link>
            </Button>
            <Button variant="secondary" size="lg" asChild>
              <Link href="/play/multiplayer">Play with friends</Link>
            </Button>
          </>
        }
        note={
          <>
            No sign-up needed. <Link href="/play?daily=1">Try today&apos;s puzzle</Link>
          </>
        }
      />
      <div className="mx-auto grid w-full max-w-[52rem] gap-6 px-gutter py-12">
        <h2 className="text-display-sm">How to play</h2>
        <ol className="grid gap-3 sm:grid-cols-3">
          {STEPS.map((s) => (
            <li key={s.n}>
              <Card padding="md" className="grid h-full gap-2">
                <span className="grid h-9 w-9 place-items-center rounded-sm bg-wood-face font-display text-xl text-ink-900 shadow-wood">
                  {s.n}
                </span>
                <h3 className="text-lg">{s.title}</h3>
                <p className="text-sm text-fg-muted">{s.body}</p>
              </Card>
            </li>
          ))}
        </ol>
        <div className="grid gap-6 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] md:items-start">
          <div className="grid gap-2">
            <h2 className="text-display-sm">Scoring</h2>
            <PointsTable
              rows={[3, 4, 5, 6, 7].map((length) => ({ length, points: scoreWord(length), orMore: length === 7 }))}
              footnote="+400 for every extra letter"
            />
          </div>
          <Card padding="md" className="grid gap-2">
            <h2 className="text-xl">On a keyboard</h2>
            <p className="text-sm text-fg-muted">
              Type the letters, <Kbd>Enter</Kbd> submits, <Kbd>Backspace</Kbd> deletes, <Kbd>Esc</Kbd> clears and{' '}
              <Kbd>Space</Kbd> shuffles.
            </p>
          </Card>
        </div>
      </div>
    </AppShell>
  )
}
