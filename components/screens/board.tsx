'use client'

import { forwardRef, useMemo, type MouseEvent, type ReactNode } from 'react'
import {
  BoardLayout,
  EntrySlots,
  FeedbackBanner,
  FoundWords,
  GameControls,
  Rack,
  WordProgress,
} from '@/components/game'
import { feedbackText } from '@/lib/game/client/copy'
import type { UseRound } from '@/lib/game/client/use-round'
import type { PuzzleTotals } from '@/lib/game/types'

export interface BoardProps {
  round: UseRound
  totals: PuzzleTotals | null
  /** Accessible name of the board region, e.g. "Solo board". */
  label: string
  /** Timer + score row (and any round actions). */
  status: ReactNode
  opponents?: ReactNode
  /** Covers the board (countdown, paused, waiting for results); the board becomes inert underneath. */
  overlay?: ReactNode
  /** Extra text under the board heading region, e.g. a spectator notice. */
  notice?: ReactNode
  /** Rack size to reserve while the letters are on their way (no layout jump when they arrive). */
  placeholderLength?: number
}

/**
 * Mouse clicks on board buttons must not move focus onto them: otherwise Enter would re-press the last clicked tile
 * or control instead of submitting the word. Keyboard users who Tab onto a button still get native activation.
 */
function keepFocusWhereItIs(e: MouseEvent) {
  if (e.button === 0 && (e.target as Element).closest('button')) e.preventDefault()
}

/**
 * The in-round board shared by solo and rooms: composes ui's presentational pieces and wires them to the round's
 * input adapters. Behaviour only — layout and visuals belong to <BoardLayout>.
 */
export const Board = forwardRef<HTMLDivElement, BoardProps>(function Board(
  { round, totals, label, status, opponents, overlay, notice, placeholderLength },
  ref,
) {
  const { state, actions, usedIds, entry } = round
  const playing = state.status === 'playing'
  const hasEntry = entry.length > 0
  const dealt = state.letters.length > 0
  const { found, feedback, rack, letters } = state
  const slots = dealt ? letters.length : (placeholderLength ?? 0)

  // Each slot element is memoised on exactly what it shows: React skips a slot whose element is unchanged, so a tap
  // re-renders the entry and the rack, not the word list, progress or banner (and a submit skips the rack).
  // Always rendered: while the puzzle loads it's a same-size skeleton, so nothing shifts when the letters arrive.
  const skeletonLengths = useMemo(
    () => Array.from({ length: Math.max(0, slots - 2) }, (_, i) => i + 3),
    [slots],
  )
  const progress = useMemo(
    () => <WordProgress found={found} totals={totals} placeholderLengths={skeletonLengths} />,
    [found, totals, skeletonLengths],
  )
  const words = useMemo(() => <FoundWords words={found} emptyHint="Words you find will appear here." />, [found])
  const banner = useMemo(
    () => <FeedbackBanner feedback={feedback} message={feedback ? feedbackText(feedback) : undefined} />,
    [feedback],
  )
  const entrySlots = useMemo(
    () => (
      <EntrySlots
        length={slots}
        letters={entry}
        onSlotSelect={actions.unselect}
        feedback={feedback}
        disabled={!playing}
      />
    ),
    [slots, entry, actions, feedback, playing],
  )
  const rackTiles = useMemo(
    () => (
      <Rack
        tiles={rack}
        usedIds={usedIds}
        onSelect={actions.select}
        disabled={!playing}
        placeholderCount={dealt ? undefined : placeholderLength}
      />
    ),
    [rack, usedIds, actions, playing, dealt, placeholderLength],
  )
  const controls = useMemo(
    () => (
      <GameControls
        canSubmit={playing && hasEntry}
        canClear={playing && hasEntry}
        disabled={!playing}
        onSubmit={actions.submit}
        onShuffle={actions.shuffle}
        onClear={actions.clear}
      />
    ),
    [playing, hasEntry, actions],
  )

  return (
    <div
      ref={ref}
      role="region"
      aria-label={label}
      tabIndex={-1}
      className="outline-none"
      onMouseDown={keepFocusWhereItIs}
    >
      {notice}
      <BoardLayout
        status={status}
        progress={progress}
        words={words}
        opponents={opponents}
        feedback={banner}
        entry={entrySlots}
        rack={rackTiles}
        controls={controls}
        overlay={overlay}
      />
    </div>
  )
})
