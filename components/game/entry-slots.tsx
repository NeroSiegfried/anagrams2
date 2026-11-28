'use client'

import * as React from 'react'
import clsx from 'clsx'
import type { Feedback, FeedbackKind, Letter } from '@/lib/game/types'
import { TID } from '@/lib/game/testids'
import tiles from './tiles.module.css'
import styles from './entry-slots.module.css'

export interface EntrySlotsProps {
  /** Number of slots: the rack length. */
  length: number
  /** The current guess, in order. */
  letters: readonly Letter[]
  /** Called when a filled slot is pressed (return that letter to the rack). Empty slots are not interactive. */
  onSlotSelect: (index: number) => void
  /**
   * Latest submission outcome. Each new `nonce` replays the row animation: shake (rejections), glow (valid),
   * celebration (pangram). If the entry is already empty, the submitted word is shown as a fading ghost.
   */
  feedback: Feedback | null
  disabled?: boolean
  className?: string
}

type Motion = 'reject' | 'nudge' | 'valid' | 'pangram' | 'none'

const MOTION: Record<FeedbackKind, Motion> = {
  valid: 'valid',
  pangram: 'pangram',
  'not-a-word': 'reject',
  'not-in-rack': 'reject',
  duplicate: 'nudge',
  'too-short': 'nudge',
  'round-over': 'none',
}

interface EntrySlotProps {
  index: number
  letter: Letter | undefined
  isNext: boolean
  disabled: boolean
  onSlotSelect: (index: number) => void
}

/** One slot. Memoised: typing a letter re-renders only the slots that changed (needs a stable onSlotSelect). */
const EntrySlot = React.memo(function EntrySlot({ index, letter, isNext, disabled, onSlotSelect }: EntrySlotProps) {
  const filled = letter !== undefined
  return (
    <button
      type="button"
      className={clsx(tiles.cell, styles.slot)}
      data-testid={TID.entrySlot}
      data-letter={filled ? letter : undefined}
      data-next={isNext ? 'true' : undefined}
      aria-label={filled ? `Remove ${letter.toUpperCase()} from position ${index + 1}` : `Position ${index + 1}, empty`}
      disabled={disabled || !filled}
      onClick={filled ? () => onSlotSelect(index) : undefined}
      style={{ '--i': index } as React.CSSProperties}
    >
      <span className={clsx(tiles.socket, styles.socket)} aria-hidden="true" />
      {filled ? (
        <span className={clsx(tiles.face, styles.placed)} aria-hidden="true">
          <span className={tiles.glyph}>{letter}</span>
        </span>
      ) : null}
    </button>
  )
})

/**
 * The guess being built. One slot per rack letter (5–10), same CSS-only geometry as the rack.
 * Test ids: entry (container), entry-slot (button, data-letter when filled).
 */
export const EntrySlots = React.memo(function EntrySlots({
  length,
  letters,
  onSlotSelect,
  feedback,
  disabled = false,
  className,
}: EntrySlotsProps) {
  // Alternate between two identical keyframe sets so every new nonce restarts the animation
  // without remounting the slot buttons (which would drop focus).
  const [seen, setSeen] = React.useState<{ nonce: number | null; flip: number }>({ nonce: null, flip: 0 })
  if (feedback && feedback.nonce !== seen.nonce) {
    setSeen({ nonce: feedback.nonce, flip: seen.flip + 1 })
  }
  const motion: Motion = feedback ? MOTION[feedback.kind] : 'none'
  const anim = motion === 'none' || !feedback ? undefined : `${motion}-${seen.flip % 2 ? 'a' : 'b'}`

  const ghostWord = feedback && letters.length === 0 && motion !== 'none' ? feedback.word.slice(0, length) : ''
  const next = disabled ? -1 : letters.length
  const lenStyle = { '--len': length } as React.CSSProperties

  return (
    <div
      className={clsx(tiles.track, styles.entry, className)}
      data-testid={TID.entry}
      data-anim={anim}
      data-kind={feedback?.kind}
      role="group"
      aria-label="Your word"
    >
      <div className={styles.stage}>
        <div className={tiles.grid} data-len={length} style={lenStyle}>
          {Array.from({ length }, (_, i) => (
            <EntrySlot
              key={i}
              index={i}
              letter={letters[i]}
              isNext={i === next}
              disabled={disabled}
              onSlotSelect={onSlotSelect}
            />
          ))}
        </div>

        {ghostWord ? (
          <div
            key={feedback?.nonce}
            className={clsx(tiles.grid, styles.ghost)}
            data-len={length}
            data-kind={feedback?.kind}
            style={lenStyle}
            aria-hidden="true"
          >
            {/* Same number of cells as the slot row so wrapped rows line up exactly. */}
            {Array.from({ length }, (_, i) => (
              <span key={i} className={tiles.cell} style={{ '--i': i } as React.CSSProperties}>
                {i < ghostWord.length ? (
                  <span className={clsx(tiles.face, styles.ghostFace)}>
                    <span className={tiles.glyph}>{ghostWord[i]}</span>
                  </span>
                ) : null}
              </span>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  )
})
