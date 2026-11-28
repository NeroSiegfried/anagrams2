'use client'

import * as React from 'react'
import clsx from 'clsx'
import { TID } from '@/lib/game/testids'
import styles from './score-badge.module.css'

export interface ScoreBadgeProps {
  score: number
  /** Caption above the number (default "Score"). */
  label?: string
  /** Visual alignment inside the status row. */
  align?: 'start' | 'end'
  className?: string
}

const format = (n: number) => n.toLocaleString('en-US')

/**
 * Current score. When it goes up, the number bumps and a "+N" chip floats away (CSS only; the number itself
 * updates immediately, so tests and screen readers never see an intermediate value).
 * Test id: score — text is the formatted score ("12,400"), data-score the raw integer.
 */
export const ScoreBadge = React.memo(function ScoreBadge({ score, label = 'Score', align = 'end', className }: ScoreBadgeProps) {
  // Derive the increment during render (no effect, no extra commit).
  const [prev, setPrev] = React.useState(score)
  const [gain, setGain] = React.useState({ amount: 0, count: 0 })
  if (score !== prev) {
    setPrev(score)
    if (score > prev) setGain({ amount: score - prev, count: gain.count + 1 })
  }
  const flip = gain.count % 2 ? 'a' : 'b'

  return (
    <div className={clsx(styles.badge, className)} data-align={align}>
      <span className="eyebrow">{label}</span>
      <span className={styles.row}>
        {gain.count > 0 ? (
          <span key={gain.count} className={styles.gain} aria-hidden="true">
            +{format(gain.amount)}
          </span>
        ) : null}
        <span
          className={styles.value}
          data-bump={gain.count > 0 ? flip : undefined}
          data-testid={TID.score}
          data-score={score}
        >
          {format(score)}
        </span>
      </span>
    </div>
  )
})
