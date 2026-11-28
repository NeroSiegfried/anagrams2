'use client'

import { useEffect, useMemo, useRef } from 'react'
import { FoundWords } from '@/components/game/found-words'
import { ResultsHeader, WordGroups } from '@/components/game/results'
import { Button } from '@/components/ui/button'
import { formatDuration, formatPoints, pluralize } from '@/lib/game/client/copy'
import { groupByLength } from '@/lib/game/client/results'
import type { SoloResults, SoloSettings } from '@/lib/game/client/use-solo-game'
import { TID } from '@/lib/game/testids'
import { DurationPicker, LengthPicker } from './settings-fields'

export function SoloResultsView({
  results,
  settings,
  onPlayAgain,
  onChooseSettings,
  onWordSelect,
}: {
  results: SoloResults
  settings: SoloSettings
  onPlayAgain(): void
  onChooseSettings(s: SoloSettings): void
  onWordSelect(word: string): void
}) {
  const playRef = useRef<HTMLButtonElement>(null)
  const { puzzle } = results

  // Land on the next action; its description carries the summary for screen readers.
  useEffect(() => {
    playRef.current?.focus({ preventScroll: true })
  }, [puzzle.id])

  const foundSet = useMemo(() => new Set(results.found.map((f) => f.word)), [results.found])
  const groups = useMemo(() => groupByLength(puzzle.answers, foundSet, puzzle.length), [puzzle, foundSet])
  // Bonus words score but sit outside the puzzle's counted total; their points extend the achievable maximum.
  const counted = useMemo(() => results.found.filter((f) => !f.bonus), [results.found])
  const bonusFound = useMemo(() => results.found.filter((f) => f.bonus), [results.found])
  const bonusPoints = bonusFound.reduce((n, f) => n + f.points, 0)

  const title = results.endedEarly ? 'Round finished' : "Time's up"
  const best = Math.max(results.previousBest, results.score, results.serverBest ?? 0)
  const summary =
    `${title}. You scored ${formatPoints(results.score)} points with ${counted.length} of ` +
    `${pluralize(puzzle.totals.words, 'word')}` +
    (bonusFound.length ? ` and ${pluralize(bonusFound.length, 'bonus word')}.` : '.') +
    (results.isNewBest ? ' New personal best!' : '')

  return (
    <section
      data-testid={TID.results}
      aria-labelledby="results-title"
      className="mx-auto flex w-full max-w-2xl flex-col gap-6 px-4 py-6"
    >
      <h1 id="results-title" className="sr-only">
        Results
      </h1>
      <ResultsHeader
        title={title}
        score={results.score}
        maxScore={puzzle.totals.maxScore + bonusPoints}
        found={counted.length}
        total={puzzle.totals.words}
        personalBest={best > 0 ? best : undefined}
        isNewBest={results.isNewBest}
      />
      <p id="results-summary" className="sr-only">
        {summary}
      </p>

      <div className="flex flex-col gap-3">
        <Button
          ref={playRef}
          data-testid={TID.playAgain}
          variant="primary"
          size="lg"
          aria-describedby="results-summary"
          onClick={onPlayAgain}
        >
          Play again
        </Button>
        <details className="group">
          <summary className="cursor-pointer select-none py-2">
            Next round: {settings.length} letters · {formatDuration(settings.durationSec)}
            <span className="sr-only"> (change)</span>
          </summary>
          <div className="flex flex-col gap-4 pt-3">
            <LengthPicker
              name="next-length"
              value={settings.length}
              onChange={(length) => onChooseSettings({ ...settings, length })}
            />
            <DurationPicker
              name="next-duration"
              value={settings.durationSec}
              onChange={(durationSec) => onChooseSettings({ ...settings, durationSec })}
            />
          </div>
        </details>
      </div>

      <section aria-labelledby="all-words-title" className="flex flex-col gap-3">
        <h2 id="all-words-title">
          All {pluralize(puzzle.totals.words, 'word')}
          {results.missed.length > 0 ? ` · ${results.missed.length} missed` : ' · you found them all!'}
        </h2>
        <p className="text-sm opacity-80">Tap any word to see what it means.</p>
        <WordGroups groups={groups} onWordSelect={onWordSelect} />
      </section>

      {bonusFound.length > 0 ? (
        <section aria-labelledby="bonus-words-title" className="flex flex-col gap-3">
          <h2 id="bonus-words-title">Bonus {bonusFound.length === 1 ? 'word' : 'words'} · {bonusFound.length}</h2>
          <p className="text-sm opacity-80">Real words that aren&apos;t part of this puzzle&apos;s total. They still score.</p>
          <FoundWords words={bonusFound} onWordSelect={onWordSelect} label="Bonus words" />
        </section>
      ) : null}
    </section>
  )
}
