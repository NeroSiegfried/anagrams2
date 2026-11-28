import * as React from 'react'
import clsx from 'clsx'
import styles from './player-chip.module.css'

/** Casino-chip colours; white initials on each are ≥ 4.5:1. */
const CHIP_COLOURS = ['#b3261e', '#1d4ed8', '#6d28d9', '#1f2937', '#0f766e', '#b45309', '#be185d', '#475569']

function hash(input: string) {
  let h = 2166136261
  for (let i = 0; i < input.length; i++) h = Math.imul(h ^ input.charCodeAt(i), 16777619)
  return h >>> 0
}

export function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return '?'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
}

export interface PlayerChipProps {
  /** Stable id: picks the chip colour. */
  id: string
  name: string
  size?: 'sm' | 'md' | 'lg'
  className?: string
}

/** Poker-chip avatar with the player's initials (decorative: aria-hidden, the name is always shown next to it). */
export function PlayerChip({ id, name, size = 'md', className }: PlayerChipProps) {
  const colour = CHIP_COLOURS[hash(id) % CHIP_COLOURS.length]
  return (
    <span
      className={clsx(styles.chip, className)}
      data-size={size}
      style={{ '--chip': colour } as React.CSSProperties}
      aria-hidden="true"
    >
      <span className={styles.initials}>{initials(name)}</span>
    </span>
  )
}
