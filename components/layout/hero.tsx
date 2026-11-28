import * as React from 'react'
import clsx from 'clsx'
import { TileWord } from '@/components/game/tile-word'
import styles from './hero.module.css'

export interface HeroProps {
  /** Word spelled in wooden tiles above the title (decorative). */
  word?: string
  /** The page heading (rendered as <h1>). */
  title: React.ReactNode
  lead?: React.ReactNode
  /** Calls to action (stacked on phones, side by side from 640px). */
  actions?: React.ReactNode
  /** Small print under the actions. */
  note?: React.ReactNode
  className?: string
}

/**
 * Landing hero: the game table. Tiles drop in (CSS only, skipped with reduced motion), then the title, lead and
 * actions. Felt framed by a wooden rail from 640px; edge to edge on phones. Server-safe.
 */
export function Hero({ word = 'anagrams', title, lead, actions, note, className }: HeroProps) {
  return (
    <section className={clsx(styles.hero, className)}>
      <div className={styles.table}>
        <TileWord word={word} size="lg" animate className={styles.word} />
        <h1 className={styles.title}>{title}</h1>
        {lead ? <p className={styles.lead}>{lead}</p> : null}
        {actions ? <div className={styles.actions}>{actions}</div> : null}
        {note ? <p className={styles.note}>{note}</p> : null}
      </div>
    </section>
  )
}
