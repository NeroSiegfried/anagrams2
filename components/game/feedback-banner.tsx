'use client'

import * as React from 'react'
import clsx from 'clsx'
import { Ban, Check, Clock, CopyCheck, Ruler, Sparkles, X, type LucideIcon } from 'lucide-react'
import type { Feedback, FeedbackKind } from '@/lib/game/types'
import { TID } from '@/lib/game/testids'
import styles from './feedback-banner.module.css'

export interface FeedbackBannerProps {
  feedback: Feedback | null
  /** The text to show (ux owns copy). Falls back to a short built-in message per kind. */
  message?: string
  /** aria-live politeness of this region (default "polite"; use "off" if announcements happen elsewhere). */
  live?: 'polite' | 'assertive' | 'off'
  className?: string
}

const ICONS: Record<FeedbackKind, LucideIcon> = {
  valid: Check,
  pangram: Sparkles,
  'not-a-word': X,
  'not-in-rack': Ban,
  duplicate: CopyCheck,
  'too-short': Ruler,
  'round-over': Clock,
}

const format = (n: number) => n.toLocaleString('en-US')

/** Minimal fallback copy; pass `message` for the real copy. */
export function defaultFeedbackMessage(f: Feedback): string {
  const word = f.word.toUpperCase()
  switch (f.kind) {
    case 'valid':
      return `${word} +${format(f.points ?? 0)}`
    case 'pangram':
      return `Pangram! ${word} +${format(f.points ?? 0)}`
    case 'not-a-word':
      return `${word} isn't in the word list`
    case 'not-in-rack':
      return 'Only use letters from the rack'
    case 'duplicate':
      return `${word} is already found`
    case 'too-short':
      return 'Words need at least 3 letters'
    case 'round-over':
      return "Time's up"
  }
}

/**
 * One-line outcome message above the entry. The row keeps a fixed height (no layout shift); the pill pops in on
 * every new nonce and fades after a couple of seconds. Distinct colour + icon per outcome kind.
 * Test id: feedback (data-kind, data-nonce) — on the persistent live region.
 */
export const FeedbackBanner = React.memo(function FeedbackBanner({ feedback, message, live = 'polite', className }: FeedbackBannerProps) {
  const Icon = feedback ? ICONS[feedback.kind] : null
  const text = feedback ? message ?? defaultFeedbackMessage(feedback) : ''
  return (
    <div
      className={clsx(styles.banner, className)}
      data-testid={TID.feedback}
      data-kind={feedback?.kind}
      data-nonce={feedback?.nonce}
      aria-live={live}
      aria-atomic="true"
      role={live === 'polite' ? 'status' : live === 'assertive' ? 'alert' : undefined}
    >
      {feedback && Icon ? (
        <span key={feedback.nonce} className={styles.pill} data-kind={feedback.kind}>
          <Icon className={styles.icon} aria-hidden="true" />
          <span className={styles.text}>{text}</span>
        </span>
      ) : null}
    </div>
  )
})
