'use client'

import * as React from 'react'
import clsx from 'clsx'
import { CornerDownLeft, Delete, Shuffle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { TID } from '@/lib/game/testids'
import styles from './game-controls.module.css'

export interface GameControlsProps {
  canSubmit: boolean
  canClear: boolean
  /** Round not running: every control is disabled. */
  disabled?: boolean
  onSubmit: () => void
  onShuffle: () => void
  onClear: () => void
  /** Copy overrides (ux owns copy). */
  labels?: Partial<{ submit: string; shuffle: string; clear: string }>
  className?: string
}

/**
 * Clear · Shuffle · Submit, sized for thumbs (48–56px). Submit sits on the right, nearest the right thumb.
 * Test ids: submit, shuffle, clear. Keyboard hints (Enter / Space / Esc) show only with a fine pointer.
 */
export const GameControls = React.memo(function GameControls({
  canSubmit,
  canClear,
  disabled = false,
  onSubmit,
  onShuffle,
  onClear,
  labels,
  className,
}: GameControlsProps) {
  const submit = labels?.submit ?? 'Submit'
  const shuffle = labels?.shuffle ?? 'Shuffle'
  const clear = labels?.clear ?? 'Clear'
  return (
    <div className={clsx(styles.controls, className)}>
      <Button
        variant="secondary"
        className={styles.clear}
        data-testid={TID.clear}
        aria-keyshortcuts="Escape"
        disabled={disabled || !canClear}
        onClick={onClear}
      >
        <Delete aria-hidden="true" />
        <span>{clear}</span>
        <kbd className={styles.kbd} aria-hidden="true">
          Esc
        </kbd>
      </Button>
      <Button
        variant="wood"
        size="icon"
        className={styles.shuffle}
        data-testid={TID.shuffle}
        aria-label={shuffle}
        aria-keyshortcuts="Space"
        disabled={disabled}
        onClick={onShuffle}
      >
        <Shuffle aria-hidden="true" />
      </Button>
      <Button
        variant="primary"
        className={styles.submit}
        data-testid={TID.submit}
        aria-keyshortcuts="Enter"
        disabled={disabled || !canSubmit}
        onClick={onSubmit}
      >
        <span>{submit}</span>
        <CornerDownLeft aria-hidden="true" className={styles.enterIcon} />
      </Button>
    </div>
  )
})
