import Link from 'next/link'
import { PointsTable } from '@/components/game/points-table'
import { Hero } from '@/components/layout'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Kbd } from '@/components/ui/kbd'
import { scoreWord } from '@/lib/game/core/scoring'
import { TID } from '@/lib/game/testids'

const SCORING = [3, 4, 5, 6, 7].map((length) => ({ length, points: scoreWord(length), orMore: length === 7 }))

const STEPS = [
  { n: 1, title: 'Make words', body: 'Three or more letters from the rack. Tap the tiles, or just type.' },
  { n: 2, title: 'Go long', body: 'Longer words score more. Use every letter for a pangram.' },
  { n: 3, title: 'Beat the clock', body: "When time's up you'll see every word you missed, with definitions." },
]

/**
 * Landing page — a Server Component: the call to action is in the first HTML, with no auth request or spinner in
 * front of it (v1 showed a spinner until /api/auth/session answered). Composition follows ui's reference.
 */
export function Landing() {
  return (
    <>
      <Hero
        title="Find every word hiding in the letters"
        lead="Spell as many words as you can before the clock runs out. Play solo, or race your friends on the same letters."
        actions={
          <>
            <Button variant="primary" size="lg" asChild>
              <Link href="/play" data-testid={TID.ctaSolo}>
                Play solo
              </Link>
            </Button>
            <Button variant="secondary" size="lg" asChild>
              <Link href="/play/multiplayer" data-testid={TID.ctaMultiplayer}>
                Play with friends
              </Link>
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
                <span
                  aria-hidden="true"
                  className="grid h-9 w-9 place-items-center rounded-sm bg-wood-face font-display text-xl text-ink-900 shadow-wood"
                >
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
            <PointsTable rows={SCORING} footnote="+400 for every extra letter" />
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
    </>
  )
}
