'use client'

import * as React from 'react'
import clsx from 'clsx'
import type { RackTile } from '@/lib/game/types'
import { TID } from '@/lib/game/testids'
import tiles from './tiles.module.css'
import styles from './rack.module.css'

export interface RackProps {
  /** Tiles in display order (shuffle by reordering; `id` stays stable so React keeps the same DOM nodes). */
  tiles: readonly RackTile[]
  /** Tiles currently placed in the entry. They stay in place as empty sockets (no layout shift). */
  usedIds: ReadonlySet<number>
  /** Called for any tile, used or not (the caller decides: select, or return the letter). */
  onSelect: (id: number) => void
  /** Round not running: tiles can't be pressed. */
  disabled?: boolean
  /** Accessible name of the group (default "Letters"). */
  label?: string
  /**
   * While `tiles` is empty (puzzle loading), render this many blank sockets (not buttons, no rack-tile test id)
   * so the board keeps its final size and nothing jumps when the tiles arrive.
   */
  placeholderCount?: number
  className?: string
}

interface RackTileButtonProps {
  id: number
  letter: string
  used: boolean
  disabled: boolean
  onSelect: (id: number) => void
}

/** One tile. Memoised: a tap re-renders only the tile whose state changed (needs a stable onSelect). */
const RackTileButton = React.memo(function RackTileButton({ id, letter, used, disabled, onSelect }: RackTileButtonProps) {
  return (
    <button
      type="button"
      className={clsx(tiles.cell, styles.tile)}
      data-testid={TID.rackTile}
      data-letter={letter}
      data-used={used ? 'true' : 'false'}
      aria-pressed={used}
      aria-label={`Letter ${letter.toUpperCase()}`}
      disabled={disabled}
      onClick={() => onSelect(id)}
      style={{ '--i': id } as React.CSSProperties}
    >
      <span className={tiles.socket} data-glyph={letter} aria-hidden="true" />
      <span className={clsx(tiles.face, styles.face)} data-gone={used ? 'true' : undefined} aria-hidden="true">
        <span className={tiles.glyph}>{letter}</span>
      </span>
    </button>
  )
})

/**
 * The player's letters. Pure presentation: no game rules. Sizes itself with CSS only (see tiles.module.css).
 * Test ids: rack (container), rack-tile (button) with data-letter / data-used.
 */
export const Rack = React.memo(function Rack({
  tiles: rackTiles,
  usedIds,
  onSelect,
  disabled = false,
  label = 'Letters',
  placeholderCount = 0,
  className,
}: RackProps) {
  if (rackTiles.length === 0 && placeholderCount > 0) {
    return (
      <div
        className={clsx(tiles.track, styles.rack, tiles.placeholder, className)}
        data-testid={TID.rack}
        role="group"
        aria-label={label}
        aria-busy="true"
      >
        <div className={tiles.grid} data-len={placeholderCount} style={{ '--len': placeholderCount } as React.CSSProperties}>
          {Array.from({ length: placeholderCount }, (_, i) => (
            <span key={i} className={tiles.cell} aria-hidden="true">
              <span className={tiles.socket} />
            </span>
          ))}
        </div>
      </div>
    )
  }
  const len = rackTiles.length
  return (
    <div className={clsx(tiles.track, styles.rack, className)} data-testid={TID.rack} role="group" aria-label={label}>
      <div
        className={tiles.grid}
        data-len={len}
        data-disabled={disabled ? 'true' : undefined}
        style={{ '--len': len } as React.CSSProperties}
      >
        {rackTiles.map((tile) => (
          <RackTileButton
            key={tile.id}
            id={tile.id}
            letter={tile.letter}
            used={usedIds.has(tile.id)}
            disabled={disabled}
            onSelect={onSelect}
          />
        ))}
      </div>
    </div>
  )
})
