'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Countdown, PlayerList, RoundTimer, ScoreBadge } from '@/components/game'
import { Button } from '@/components/ui/button'
import { useAudioUnlock, playSound } from '@/lib/game/client/sound'
import { useRoom, type UseRoom } from '@/lib/game/client/use-room'
import { Board } from './board'
import { DefinitionSheet } from './definition-sheet'
import { RoomLobby } from './room-lobby'
import { RoomResults } from './room-results'

/**
 * /play/multiplayer/[code] — one page for the whole room lifecycle. Opening an invite link joins automatically
 * (no account, no extra step); every failure mode has an explicit, actionable state.
 */
export function RoomScreen({ code }: { code: string }) {
  const room = useRoom(code)
  const router = useRouter()
  useAudioUnlock()

  useEffect(() => {
    if (room.status === 'left') router.replace('/play/multiplayer')
  }, [room.status, router])

  switch (room.status) {
    case 'joining':
      return (
        <StateMessage title={`Joining room ${code}…`} busy>
          <p>Hang on, getting you a seat.</p>
        </StateMessage>
      )
    case 'error':
      return (
        <StateMessage title={`Can't reach room ${code}`}>
          <p>Check your connection. We&apos;ll keep trying.</p>
          <Button variant="primary" onClick={room.retry}>
            Try again now
          </Button>
        </StateMessage>
      )
    case 'not-found':
      return (
        <StateMessage title="Room not found">
          <p>
            There&apos;s no room <strong>{code}</strong>. It may have closed: rooms close when everyone leaves. Check the
            link, or start your own.
          </p>
          <BackActions />
        </StateMessage>
      )
    case 'full':
      return (
        <StateMessage title="This room is full">
          <p>
            Room <strong>{code}</strong> has no free seats. Ask the host to allow more players, or start your own room.
          </p>
          <BackActions />
        </StateMessage>
      )
    case 'kicked':
      return (
        <StateMessage title="You were removed from the room">
          <p>The host removed you from room {code}.</p>
          <BackActions />
        </StateMessage>
      )
    case 'closed':
      return (
        <StateMessage title="This room has closed">
          <p>Everyone left, or the server restarted. Start a new room to keep playing.</p>
          <BackActions />
        </StateMessage>
      )
    case 'left':
      return <StateMessage title="Leaving room…" busy />
    case 'live':
      return <LiveRoom room={room} />
  }
}

function LiveRoom({ room }: { room: UseRoom }) {
  const [defining, setDefining] = useState<string | null>(null)
  const snapshot = room.room
  if (!snapshot) return null

  return (
    <>
      <ConnectionBanner connection={room.connection} onRetry={room.retry} />
      {room.notice ? (
        <div role="alert" className="mx-auto flex w-full max-w-2xl items-center justify-between gap-2 px-4 pt-3">
          <span>{room.notice.text}</span>
          <Button variant="ghost" size="sm" onClick={room.dismissNotice}>
            Dismiss
          </Button>
        </div>
      ) : null}
      {room.phase === 'lobby' ? (
        <RoomLobby room={room} />
      ) : room.phase === 'results' ? (
        <RoomResults room={room} onWordSelect={setDefining} />
      ) : (
        <RoomRound room={room} />
      )}
      <DefinitionSheet word={defining} onClose={() => setDefining(null)} />
    </>
  )
}

function RoomRound({ room }: { room: UseRoom }) {
  const snapshot = room.room!
  const round = snapshot.round
  const boardRef = useRef<HTMLDivElement>(null)
  const spectating = !!room.me?.spectating
  const counting = room.phase === 'countdown'

  // Countdown and the start of play put focus on the board (the lobby buttons just unmounted).
  useEffect(() => {
    boardRef.current?.focus({ preventScroll: true })
  }, [room.phase])

  // 3-2-1 ticks and a start chime, scheduled on the server clock.
  const startsAt = round?.startsAt
  const serverNow = room.now
  useEffect(() => {
    if (startsAt === undefined || !counting) return
    const ids: number[] = []
    const now = serverNow()
    for (const at of [startsAt - 3000, startsAt - 2000, startsAt - 1000]) {
      if (at > now) ids.push(window.setTimeout(() => playSound('tick'), at - now))
    }
    if (startsAt > now) ids.push(window.setTimeout(() => playSound('start'), startsAt - now))
    return () => ids.forEach((id) => window.clearTimeout(id))
  }, [startsAt, counting, serverNow])

  // Slot elements are memoised so keystrokes don't re-render the timer, scores or overlay.
  const endsAt = round?.endsAt
  const number = round?.number
  const score = room.state.score
  const timeUp = room.timeUp
  const status = useMemo(
    () =>
      startsAt !== undefined && endsAt !== undefined ? (
        <>
          <RoundTimer endsAt={endsAt} durationMs={endsAt - startsAt} now={serverNow} paused={counting} />
          <ScoreBadge score={score} label={spectating ? 'Watching' : 'Score'} />
        </>
      ) : null,
    [startsAt, endsAt, serverNow, counting, score, spectating],
  )
  const opponents = useMemo(
    () => <PlayerList players={snapshot.players} meId={snapshot.meId ?? ''} phase={snapshot.phase} variant="strip" />,
    [snapshot.players, snapshot.meId, snapshot.phase],
  )
  const overlay = useMemo(
    () =>
      counting && startsAt !== undefined ? (
        <Countdown startsAt={startsAt} now={serverNow} label={`Round ${number}`} />
      ) : timeUp ? (
        <p role="status" className="text-center">
          Time&apos;s up! Adding up the scores…
        </p>
      ) : undefined,
    [counting, startsAt, serverNow, number, timeUp],
  )
  // Totals never change within a round, but every snapshot is a fresh object: pin them per round number.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const totals = useMemo(() => round?.totals ?? null, [round?.number])
  const notice = useMemo(
    () =>
      spectating ? (
        <p role="status" className="px-4 py-2 text-center">
          You joined mid-round. Watch the live scores: you&apos;ll play from the next round.
        </p>
      ) : undefined,
    [spectating],
  )

  if (!round) return null

  return (
    <>
      <h1 className="sr-only">
        Room {snapshot.code}, round {round.number}
      </h1>
      <Board
        ref={boardRef}
        round={room}
        totals={totals}
        label="Game board"
        notice={notice}
        status={status}
        opponents={opponents}
        overlay={overlay}
      />
    </>
  )
}

function ConnectionBanner({ connection, onRetry }: { connection: UseRoom['connection']; onRetry(): void }) {
  if (connection === 'open' || connection === 'connecting') return null
  return (
    <div role="status" className="mx-auto flex w-full max-w-2xl items-center justify-between gap-2 px-4 pt-3">
      <span>
        {connection === 'offline'
          ? "You're offline. Keep playing: your words will be sent when you're back."
          : 'Connection lost. Reconnecting…'}
      </span>
      {connection === 'reconnecting' ? (
        <Button variant="ghost" size="sm" onClick={onRetry}>
          Retry now
        </Button>
      ) : null}
    </div>
  )
}

function StateMessage({ title, busy, children }: { title: string; busy?: boolean; children?: React.ReactNode }) {
  return (
    <div
      className="mx-auto flex w-full max-w-md flex-col items-center gap-4 px-4 py-12 text-center"
      aria-busy={busy || undefined}
    >
      <h1>{title}</h1>
      {children}
    </div>
  )
}

function BackActions() {
  return (
    <div className="flex flex-wrap justify-center gap-2">
      <Button asChild variant="primary">
        <Link href="/play/multiplayer">Multiplayer</Link>
      </Button>
      <Button asChild variant="secondary">
        <Link href="/play">Play solo</Link>
      </Button>
    </div>
  )
}
