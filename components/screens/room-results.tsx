'use client'

import { useEffect, useMemo, useRef } from 'react'
import { Ranking, WordGroups } from '@/components/game/results'
import { Button } from '@/components/ui/button'
import { formatPoints, pluralize } from '@/lib/game/client/copy'
import { groupByLength } from '@/lib/game/client/results'
import type { UseRoom } from '@/lib/game/client/use-room'
import type { RoundResults } from '@/lib/game/protocol'
import { TID } from '@/lib/game/testids'
import { InviteLink } from './room-lobby'

function headline(results: RoundResults, meId: string | null): string {
  const [first, second] = results.ranking
  if (!first) return 'Nobody played this round.'
  if (second && second.score === first.score) {
    const tied = results.ranking.filter((r) => r.score === first.score)
    const meTied = tied.some((r) => r.playerId === meId)
    return meTied ? `It's a tie! ${formatPoints(first.score)} points each.` : `A tie at ${formatPoints(first.score)} points!`
  }
  if (first.playerId === meId) return `You win with ${formatPoints(first.score)} points!`
  return `${first.name} wins with ${formatPoints(first.score)} points.`
}

export function RoomResults({ room, onWordSelect }: { room: UseRoom; onWordSelect(word: string): void }) {
  const snapshot = room.room!
  const results = snapshot.results
  const headingRef = useRef<HTMLHeadingElement>(null)

  // The round just ended under the player's fingers: move focus to the outcome.
  useEffect(() => {
    headingRef.current?.focus({ preventScroll: true })
  }, [results?.number])

  const myWords = useMemo(() => {
    const mine = results?.ranking.find((r) => r.playerId === snapshot.meId)
    return new Set(mine?.words ?? room.state.found.map((f) => f.word))
  }, [results, snapshot.meId, room.state.found])

  const rackLength = snapshot.round?.letters.length ?? 0
  const groups = useMemo(
    () => (results ? groupByLength(results.answers, myWords, rackLength) : []),
    [results, myWords, rackLength],
  )

  if (!results) {
    return (
      <div className="mx-auto max-w-md px-4 py-12 text-center" aria-busy="true">
        <h1>Adding up the scores…</h1>
      </div>
    )
  }

  const host = snapshot.players.find((p) => p.id === snapshot.hostId)
  const missed = results.answers.filter((w) => !myWords.has(w)).length

  return (
    <section
      data-testid={TID.results}
      aria-labelledby="room-results-title"
      className="mx-auto flex w-full max-w-2xl flex-col gap-5 px-4 py-6"
    >
      <header className="flex flex-col gap-1">
        <h1 id="room-results-title" ref={headingRef} tabIndex={-1} className="outline-none">
          Round {results.number} results
        </h1>
        <p>{headline(results, snapshot.meId)}</p>
      </header>

      <Ranking rows={results.ranking} meId={snapshot.meId ?? ''} />

      <div className="flex flex-col gap-2">
        {room.isHost ? (
          <Button
            data-testid={TID.rematch}
            variant="primary"
            size="lg"
            disabled={room.busy === 'rematch'}
            aria-busy={room.busy === 'rematch'}
            onClick={() => void room.send({ type: 'rematch' })}
          >
            {room.busy === 'rematch' ? 'Setting up…' : 'Play another round'}
          </Button>
        ) : (
          <p role="status">Waiting for {host?.name ?? 'the host'} to start another round…</p>
        )}
        <Button data-testid={TID.leaveRoom} variant="ghost" onClick={() => void room.leave()}>
          Leave room
        </Button>
      </div>

      <section aria-labelledby="room-words-title" className="flex flex-col gap-3">
        <h2 id="room-words-title">
          All {pluralize(results.totals.words, 'word')}
          {missed > 0 ? ` · you missed ${missed}` : ' · you found them all!'}
        </h2>
        <p className="text-sm opacity-80">Tap any word to see what it means.</p>
        <WordGroups groups={groups} onWordSelect={onWordSelect} />
      </section>

      <InviteLink code={snapshot.code} />
    </section>
  )
}
