'use client'

import * as React from 'react'
import clsx from 'clsx'
import styles from './board-layout.module.css'

export interface BoardLayoutProps {
  /** Status row: usually <RoundTimer/> + <ScoreBadge/> (the first child stretches). */
  status: React.ReactNode
  /** <WordProgress/>. */
  progress?: React.ReactNode
  /** <FoundWords/>: fills the free space and scrolls on phones; side panel on wide screens. */
  words?: React.ReactNode
  /** Multiplayer: <PlayerList variant="strip"/>. */
  opponents?: React.ReactNode
  /** <FeedbackBanner/> (fixed height). */
  feedback: React.ReactNode
  /** <EntrySlots/>. */
  entry: React.ReactNode
  /** <Rack/>. */
  rack: React.ReactNode
  /** <GameControls/>. */
  controls: React.ReactNode
  /**
   * Covers the board (Countdown, Paused, waiting for results). While set, the board underneath is inert,
   * hidden from assistive tech, blurred, and its letters are removed, so nothing can be read.
   */
  overlay?: React.ReactNode
  className?: string
}

const useIsomorphicLayoutEffect = typeof window === 'undefined' ? React.useEffect : React.useLayoutEffect

/**
 * The responsive game board. CSS-only layout, no measurement:
 * - phones (portrait): one column filling the viewport (100dvh) — status, progress and words on top,
 *   then feedback, entry, rack and controls in the thumb zone; words scroll in the space between;
 * - phones (landscape): two columns, play area on the right;
 * - ≥ 960px: board on a railed felt table with the progress / words panel beside it.
 */
export function BoardLayout({
  status,
  progress,
  words,
  opponents,
  feedback,
  entry,
  rack,
  controls,
  overlay,
  className,
}: BoardLayoutProps) {
  const tableRef = React.useRef<HTMLDivElement>(null)
  const concealed = overlay != null && overlay !== false
  useIsomorphicLayoutEffect(() => {
    const el = tableRef.current as (HTMLDivElement & { inert?: boolean }) | null
    if (el) el.inert = concealed
  }, [concealed])

  return (
    <div className={clsx(styles.board, className)} data-concealed={concealed ? 'true' : undefined}>
      <div ref={tableRef} className={styles.table} aria-hidden={concealed || undefined}>
        <div className={styles.status}>{status}</div>
        <div className={styles.side}>
          {opponents ? <div className={styles.opponents}>{opponents}</div> : null}
          {progress ? <div className={styles.progress}>{progress}</div> : null}
          {words ? <div className={styles.words}>{words}</div> : null}
        </div>
        <div className={styles.play}>
          <div className={styles.feedback}>{feedback}</div>
          <div className={styles.entry}>{entry}</div>
          <div className={styles.rack}>{rack}</div>
          <div className={styles.controls}>{controls}</div>
        </div>
      </div>
      {concealed ? <div className={styles.overlay}>{overlay}</div> : null}
    </div>
  )
}
