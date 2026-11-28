import * as React from 'react'
import clsx from 'clsx'
import type { FoundWord, PuzzleTotals } from '@/lib/game/types'
import { TID } from '@/lib/game/testids'
import styles from './word-progress.module.css'

export interface WordProgressProps {
  found: readonly FoundWord[]
  /**
   * Puzzle totals. `null` while the puzzle loads: renders a same-size skeleton (no found-count test id), so the
   * board has its final geometry from the first paint and nothing shifts when the puzzle arrives.
   */
  totals: PuzzleTotals | null
  /** Skeleton chips to draw while `totals` is null, e.g. [3, 4, 5, 6] for a 6-letter rack. */
  placeholderLengths?: readonly number[]
  /** Caption (default "Words"). */
  label?: string
  className?: string
}

/**
 * Progress summary: "12 / 87 words" plus one compact chip per word length ("5 · 2/9") with a fill bar.
 * At most 8 chips (lengths 3–10) however many answers there are, so 1,000-answer racks still fit one row.
 * Fixed height in every state (chips have a fixed block size), including the loading skeleton.
 * Test id: found-count (data-count = words found).
 */
export const WordProgress = React.memo(function WordProgress({
  found,
  totals,
  placeholderLengths,
  label = 'Words',
  className,
}: WordProgressProps) {
  if (!totals) {
    const lengths = placeholderLengths && placeholderLengths.length > 0 ? placeholderLengths : [3, 4, 5, 6]
    return (
      <div className={clsx(styles.progress, className)} data-loading="true" aria-hidden="true">
        <div className={styles.summary}>
          <span className="eyebrow">{label}</span>
          {/* Keyed apart from the live elements: when the puzzle arrives these are replaced by new nodes
              (new content appearing) rather than having their text edited in place, which Chrome counts as a
              layout shift of the text. */}
          <span key="count-skeleton" className={styles.count}>
            <strong>–</strong>
            <span className={styles.of}> / –</span>
          </span>
          <span className={styles.meter} />
        </div>
        <ul className={styles.chips}>
          {lengths.map((len) => (
            <li key={len} className={styles.chip}>
              <span className={styles.len}>{len}</span>
              <span key="ratio-skeleton" className={styles.ratio}>
                –
              </span>
            </li>
          ))}
        </ul>
      </div>
    )
  }

  // Bonus words score but aren't part of the puzzle's total, so they don't advance the counter or the chips.
  const counted = found.filter((w) => !w.bonus)
  const bonusCount = found.length - counted.length
  const foundByLength: Record<number, number> = {}
  for (const w of counted) foundByLength[w.word.length] = (foundByLength[w.word.length] ?? 0) + 1
  // One chip per length from 3 to the longest answer, plus any placeholder lengths: a length with no answers
  // keeps an (empty) chip, so the chip count matches the loading skeleton and nothing re-flows.
  const answerLengths = Object.keys(totals.byLength)
    .map(Number)
    .filter((len) => (totals.byLength[len] ?? 0) > 0)
  const longest = Math.max(3, ...answerLengths)
  const lengthSet = new Set<number>(placeholderLengths ?? [])
  for (let len = 3; len <= longest; len++) lengthSet.add(len)
  const lengths = [...lengthSet].sort((a, b) => a - b)
  const pct = totals.words ? Math.min(100, (counted.length / totals.words) * 100) : 0

  return (
    <div className={clsx(styles.progress, className)}>
      <div className={styles.summary}>
        <span className="eyebrow">{label}</span>
        <span
          key="count"
          className={styles.count}
          data-testid={TID.foundCount}
          data-count={counted.length}
          data-bonus={bonusCount}
          title={bonusCount ? `${bonusCount} bonus ${bonusCount === 1 ? 'word' : 'words'} too` : undefined}
        >
          <strong>{counted.length}</strong>
          <span className={styles.of}> / {totals.words}</span>
          {bonusCount ? <span className="sr-only">, plus {bonusCount} bonus</span> : null}
        </span>
        <span className={styles.meter} aria-hidden="true">
          <span className={styles.meterFill} style={{ '--p': pct / 100 } as React.CSSProperties} />
        </span>
      </div>
      <ul className={styles.chips} aria-label="Words found by length">
        {lengths.map((len) => {
          const total = totals.byLength[len] ?? 0
          const got = Math.min(total, foundByLength[len] ?? 0)
          const complete = total > 0 && got >= total
          return (
            <li
              key={len}
              className={styles.chip}
              data-complete={complete ? 'true' : undefined}
              data-started={got > 0 ? 'true' : undefined}
              data-empty={total === 0 ? 'true' : undefined}
              style={{ '--p': total ? got / total : 0 } as React.CSSProperties}
            >
              <span className={styles.len}>
                {len}
                <span className="sr-only"> letters:</span>
              </span>
              <span key="ratio" className={styles.ratio}>
                {total === 0 ? (
                  <>
                    <span aria-hidden="true">–</span>
                    <span className="sr-only">none</span>
                  </>
                ) : (
                  `${got}/${total}`
                )}
              </span>
            </li>
          )
        })}
      </ul>
    </div>
  )
})
