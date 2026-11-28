'use client'

import * as React from 'react'
import clsx from 'clsx'
import { Check, Crown, Eye, Hourglass, WifiOff, X } from 'lucide-react'
import type { PlayerPublic, RoomPhase } from '@/lib/game/protocol'
import { TID } from '@/lib/game/testids'
import { PlayerChip } from './player-chip'
import styles from './player-list.module.css'

export interface PlayerListLabels {
  host: string
  you: string
  ready: string
  notReady: string
  disconnected: string
  /** Kick button label; "{name}" is replaced. */
  kick: string
  openSeat: string
  /** Word count; "{n}" is replaced. */
  words: string
  word: string
  /** Joined mid-round: plays from the next round. */
  watching: string
}

const DEFAULT_LABELS: PlayerListLabels = {
  host: 'Host',
  you: 'You',
  ready: 'Ready',
  notReady: 'Not ready',
  disconnected: 'Reconnecting…',
  kick: 'Remove {name}',
  openSeat: 'Open seat',
  words: '{n} words',
  word: '1 word',
  watching: 'Watching',
}

export interface PlayerListProps {
  players: readonly PlayerPublic[]
  meId: string
  phase: RoomPhase
  /** Shows a remove button next to other players (pass it only when the viewer may kick). */
  onKick?: (playerId: string) => void
  /** Lobby only: renders the remaining open seats. */
  maxPlayers?: number
  /** list = lobby/results rows; strip = compact horizontal scores for the in-round header. */
  variant?: 'list' | 'strip'
  labels?: Partial<PlayerListLabels>
  /** Accessible name of the list (default "Players"). */
  label?: string
  className?: string
}

const fmt = (n: number) => n.toLocaleString('en-US')

/**
 * Players in a room. Lobby: readiness, host crown, "you", open seats, kick. In round / results: ranked by score.
 * Each player is <li data-testid="player-row" data-player-id data-ready data-score data-connected>.
 */
export const PlayerList = React.memo(function PlayerList({
  players,
  meId,
  phase,
  onKick,
  maxPlayers,
  variant = 'list',
  labels: labelOverrides,
  label = 'Players',
  className,
}: PlayerListProps) {
  const labels = { ...DEFAULT_LABELS, ...labelOverrides }
  const ranked = phase !== 'lobby'
  // Ranked phases: by score, spectators (joined mid-round) last and unranked.
  const ordered = ranked
    ? [...players].sort(
        (a, b) =>
          Number(a.spectating) - Number(b.spectating) || b.score - a.score || a.name.localeCompare(b.name),
      )
    : players
  const leaderScore = ranked && ordered.length > 0 && !ordered[0].spectating ? ordered[0].score : 0
  const openSeats = !ranked && variant === 'list' && maxPlayers ? Math.max(0, maxPlayers - players.length) : 0
  const wordsLabel = (n: number) => (n === 1 ? labels.word : labels.words.replace('{n}', String(n)))

  if (variant === 'strip') {
    return (
      // Focusable so keyboard users can scroll it when it overflows (it scrolls sideways on narrow screens).
      <ul className={clsx(styles.strip, className)} aria-label={label} tabIndex={0}>
        {ordered.map((p) => {
          const me = p.id === meId
          const leading = ranked && !p.spectating && p.score > 0 && p.score === leaderScore
          return (
            <li
              key={p.id}
              className={styles.stripItem}
              data-spectating={p.spectating ? 'true' : undefined}
              data-testid={TID.playerRow}
              data-player-id={p.id}
              data-ready={String(p.ready)}
              data-score={p.score}
              data-connected={String(p.connected)}
              data-me={me ? 'true' : undefined}
            >
              <PlayerChip id={p.id} name={p.name} size="sm" />
              <span className={styles.stripName}>
                {leading ? (
                  <>
                    <Crown className={styles.crownSm} aria-hidden="true" />
                    <span className="sr-only">Leading: </span>
                  </>
                ) : null}
                {me ? labels.you : p.name}
              </span>
              {p.spectating ? (
                <span className={styles.stripWatching}>
                  <Eye aria-hidden="true" />
                  <span className="sr-only">{labels.watching}</span>
                </span>
              ) : (
                <span className={styles.stripScore}>{fmt(p.score)}</span>
              )}
              {!p.connected ? (
                <>
                  <WifiOff className={styles.offline} aria-hidden="true" />
                  <span className="sr-only">{labels.disconnected}</span>
                </>
              ) : null}
            </li>
          )
        })}
      </ul>
    )
  }

  return (
    <ol className={clsx(styles.list, className)} aria-label={label} data-ranked={ranked ? 'true' : undefined}>
      {ordered.map((p, index) => {
        const me = p.id === meId
        const ready = p.isHost || p.ready
        const showRank = ranked && !p.spectating
        return (
          <li
            key={p.id}
            className={styles.row}
            data-spectating={p.spectating ? 'true' : undefined}
            data-testid={TID.playerRow}
            data-player-id={p.id}
            data-ready={String(p.ready)}
            data-score={p.score}
            data-connected={String(p.connected)}
            data-me={me ? 'true' : undefined}
          >
            {ranked ? (
              showRank ? (
                <span className={styles.rank} data-rank={index + 1}>
                  {index + 1}
                </span>
              ) : (
                <span className={styles.rank} aria-hidden="true" />
              )
            ) : null}
            <PlayerChip id={p.id} name={p.name} />
            <span className={styles.identity}>
              <span className={styles.name}>
                {p.name}
                {me ? <span className={styles.you}>{labels.you}</span> : null}
              </span>
              <span className={styles.meta}>
                {p.isHost ? (
                  <span className={styles.host}>
                    <Crown aria-hidden="true" />
                    {labels.host}
                  </span>
                ) : null}
                {!p.connected ? (
                  <span className={styles.disconnected}>
                    <WifiOff aria-hidden="true" />
                    {labels.disconnected}
                  </span>
                ) : null}
                {p.spectating ? (
                  <span className={styles.watching}>
                    <Eye aria-hidden="true" />
                    {labels.watching}
                  </span>
                ) : ranked ? (
                  <span className={styles.words}>{wordsLabel(p.wordCount)}</span>
                ) : null}
              </span>
            </span>
            {ranked ? (
              p.spectating ? null : <span className={styles.score}>{fmt(p.score)}</span>
            ) : p.spectating ? null : (
              <span className={styles.status} data-ready={ready ? 'true' : 'false'}>
                {ready ? <Check aria-hidden="true" /> : <Hourglass aria-hidden="true" />}
                {ready ? labels.ready : labels.notReady}
              </span>
            )}
            {onKick && !me && phase === 'lobby' ? (
              <button
                type="button"
                className={styles.kick}
                aria-label={labels.kick.replace('{name}', p.name)}
                onClick={() => onKick(p.id)}
              >
                <X aria-hidden="true" />
              </button>
            ) : null}
          </li>
        )
      })}
      {Array.from({ length: openSeats }, (_, i) => (
        <li key={`seat-${i}`} className={clsx(styles.row, styles.seat)} aria-hidden="true">
          <span className={styles.seatChip} />
          <span className={styles.seatLabel}>{labels.openSeat}</span>
        </li>
      ))}
    </ol>
  )
})
