import * as React from 'react'
import clsx from 'clsx'
import tiles from './tiles.module.css'
import styles from './tile-word.module.css'

export interface TileWordProps {
  word: string
  /** sm ≤ 36px, md ≤ 52px, lg ≤ 64px per tile (they shrink to fit the width, CSS only). */
  size?: 'sm' | 'md' | 'lg'
  /** Tiles drop in one after another (CSS; skipped under reduced motion). */
  animate?: boolean
  className?: string
}

/**
 * A word spelled in wooden tiles, for the logo and hero. Decorative (aria-hidden): put the real text in a heading.
 * Server-safe.
 */
export function TileWord({ word, size = 'md', animate = false, className }: TileWordProps) {
  const letters = Array.from(word)
  return (
    <div
      className={clsx(tiles.track, styles.word, className)}
      data-size={size}
      data-animate={animate ? 'true' : undefined}
      aria-hidden="true"
    >
      <div className={clsx(tiles.grid, styles.row)} data-len={letters.length} style={{ '--len': letters.length } as React.CSSProperties}>
        {letters.map((letter, i) => (
          <span key={i} className={clsx(tiles.cell, styles.cell)} style={{ '--i': i } as React.CSSProperties}>
            <span className={clsx(tiles.face, styles.face)}>
              <span className={tiles.glyph}>{letter}</span>
            </span>
          </span>
        ))}
      </div>
    </div>
  )
}
