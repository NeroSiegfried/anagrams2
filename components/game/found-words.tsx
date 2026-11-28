import * as React from 'react'
import clsx from 'clsx'
import type { FoundWord } from '@/lib/game/types'
import styles from './found-words.module.css'

export interface FoundWordsProps {
  /** In the order found (newest last). Shown newest first. */
  words: readonly FoundWord[]
  /** When set, every word is a <button> (e.g. open its definition). Pass a stable function. */
  onWordSelect?: (word: string) => void
  /** Shown when nothing has been found yet. */
  emptyHint?: React.ReactNode
  /** Accessible name of the list (default "Found words"). */
  label?: string
  className?: string
}

const format = (n: number) => n.toLocaleString('en-US')

interface ItemProps {
  word: string
  points: number
  pangram: boolean
  /** Accepted but not part of the puzzle's counted total. */
  bonus?: boolean
  isNew: boolean
  onWordSelect?: (word: string) => void
}

/** One chip. Memoised: on a new word only the new chip and the previously-newest one re-render. */
const FoundWordItem = React.memo(function FoundWordItem({ word, points, pangram, bonus, isNew, onWordSelect }: ItemProps) {
  const content = (
    <>
      <span className={styles.word}>{word}</span>
      <span className={styles.points}>+{format(points)}</span>
      {bonus ? <span className="sr-only"> (bonus word)</span> : null}
    </>
  )
  const title = bonus ? 'Bonus word: scores, but isn’t part of the puzzle’s total' : undefined
  return (
    <li className={styles.item} data-new={isNew ? 'true' : undefined}>
      {onWordSelect ? (
        <button
          type="button"
          className={styles.chip}
          data-pangram={pangram ? 'true' : undefined}
          data-bonus={bonus ? 'true' : undefined}
          title={title}
          onClick={() => onWordSelect(word)}
        >
          {content}
        </button>
      ) : (
        <span className={styles.chip} data-pangram={pangram ? 'true' : undefined} data-bonus={bonus ? 'true' : undefined} title={title}>
          {content}
        </span>
      )}
    </li>
  )
})

/** Words found this round as chips, newest first. Pangrams are brass. Scrolls inside its own box. */
export const FoundWords = React.memo(function FoundWords({
  words,
  onWordSelect,
  emptyHint = 'Words you find land here.',
  label = 'Found words',
  className,
}: FoundWordsProps) {
  if (words.length === 0) {
    return (
      <div className={clsx(styles.box, styles.empty, className)}>
        <svg className={styles.emptyArt} viewBox="0 0 120 48" aria-hidden="true">
          <rect x="4" y="10" width="30" height="30" rx="6" />
          <rect x="45" y="6" width="30" height="30" rx="6" />
          <rect x="86" y="12" width="30" height="30" rx="6" />
        </svg>
        <p className={styles.emptyText}>{emptyHint}</p>
      </div>
    )
  }
  const items: React.ReactNode[] = []
  for (let i = words.length - 1; i >= 0; i--) {
    const w = words[i]
    items.push(
      <FoundWordItem
        key={w.word}
        word={w.word}
        points={w.points}
        pangram={w.pangram}
        bonus={w.bonus}
        isNew={i === words.length - 1}
        onWordSelect={onWordSelect}
      />,
    )
  }
  return (
    // A named, focusable region: keyboard users can scroll it when the list overflows its box.
    <div className={clsx(styles.box, className)} role="region" aria-label={label} tabIndex={0}>
      <ul className={styles.list}>{items}</ul>
    </div>
  )
})
