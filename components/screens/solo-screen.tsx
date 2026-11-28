'use client'

import { useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react'
import { Pause } from 'lucide-react'
import { RoundTimer, ScoreBadge } from '@/components/game'
import { AppShell } from '@/components/layout'
import { Button } from '@/components/ui/button'
import { NETWORK_ERROR } from '@/lib/game/client/copy'
import { createSignal, shallowEqual, useSignal, type Signal } from '@/lib/game/client/signal'
import { useAudioUnlock } from '@/lib/game/client/sound'
import { useSoloGame, type SoloPhase, type UseSoloGame } from '@/lib/game/client/use-solo-game'
import type { RoundStatus } from '@/lib/game/client/round-reducer'
import { TID } from '@/lib/game/testids'
import { Board } from './board'
import { DefinitionSheet } from './definition-sheet'
import { MAIN_NAV } from './nav'
import { SoloResultsView } from './solo-results'
import { SoundToggle } from './sound-toggle'

interface HeaderState {
  phase: SoloPhase
  status: RoundStatus
}
interface HeaderControls {
  pause(): void
  finish(): void
}

/**
 * /play — one tap from the landing page to a running round; results with missed words; instant "Play again".
 *
 * The round re-renders on every keystroke, so its state lives *below* the AppShell: the shell renders once, and the
 * header's Pause/Finish follow the round through a signal that only changes with the phase or status.
 */
export function SoloScreen() {
  const header = useMemo(() => createSignal<HeaderState>({ phase: 'loading', status: 'idle' }, shallowEqual), [])
  const controls = useRef<HeaderControls>({ pause() {}, finish() {} })
  return (
    <AppShell
      nav={MAIN_NAV}
      variant="game"
      actions={
        <>
          <RoundActions header={header} controls={controls} />
          <SoundToggle />
        </>
      }
    >
      <SoloContent header={header} controls={controls} />
    </AppShell>
  )
}

/** Header actions during a round: Pause and Finish (kept out of the board's status row so the timer bar spans it). */
function RoundActions({ header, controls }: { header: Signal<HeaderState>; controls: MutableRefObject<HeaderControls> }) {
  const { phase, status } = useSignal(header)
  if (phase !== 'loading' && phase !== 'playing') return null
  return (
    <>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Pause"
        title="Pause"
        onClick={() => controls.current.pause()}
        disabled={status !== 'playing'}
      >
        <Pause aria-hidden="true" />
      </Button>
      <Button
        variant="ghost"
        size="sm"
        data-testid={TID.endRound}
        onClick={() => controls.current.finish()}
        disabled={phase !== 'playing' || status === 'over'}
      >
        Finish
      </Button>
    </>
  )
}

function SoloContent({ header, controls }: { header: Signal<HeaderState>; controls: MutableRefObject<HeaderControls> }) {
  const game = useSoloGame()
  const [defining, setDefining] = useState<string | null>(null)
  useAudioUnlock()

  controls.current = { pause: game.pause, finish: game.finish }
  const status = game.state.status
  useEffect(() => {
    header.set({ phase: game.phase, status })
  }, [header, game.phase, status])

  if (game.phase === 'error') {
    return (
      <div className="mx-auto flex max-w-md flex-col items-center gap-4 px-4 py-12 text-center">
        <h1>Couldn&apos;t start a round</h1>
        <p role="alert">{game.error ?? NETWORK_ERROR}</p>
        <Button variant="primary" size="lg" onClick={game.retry} autoFocus>
          Try again
        </Button>
      </div>
    )
  }

  if (game.phase === 'results' && game.results) {
    return (
      <>
        <SoloResultsView
          results={game.results}
          settings={game.settings}
          onPlayAgain={() => game.playAgain()}
          onChooseSettings={game.chooseSettings}
          onWordSelect={setDefining}
        />
        <DefinitionSheet word={defining} onClose={() => setDefining(null)} />
      </>
    )
  }

  return <SoloRound game={game} />
}

function SoloRound({ game }: { game: UseSoloGame }) {
  const boardRef = useRef<HTMLDivElement>(null)
  const { state, timer, puzzle } = game
  const paused = state.status === 'paused'
  const length = puzzle?.length ?? game.settings.length
  const durationMs = game.settings.durationSec * 1000
  const slowLoad = useDelayedFlag(game.phase === 'loading', 400)

  // Starting or resuming a round puts focus on the board: typing works at once, screen readers hear where they
  // are, and focus never falls back to <body> when the Resume button unmounts.
  // null on mount: "Play again" remounts this view with the round already playing, which must count as a start.
  const prevStatus = useRef<typeof state.status | null>(null)
  useEffect(() => {
    const prev = prevStatus.current
    prevStatus.current = state.status
    if (state.status === 'playing' && prev !== 'playing') boardRef.current?.focus({ preventScroll: true })
  }, [state.status, puzzle?.id])

  // Slot elements are memoised so a keystroke only re-renders the slots it changes.
  const status = useMemo(
    () => (
      <>
        {timer ? (
          <RoundTimer endsAt={timer.endsAt} durationMs={timer.durationMs} paused={timer.paused} />
        ) : (
          // Same box while the puzzle loads: static, SSR-safe, so the status row never changes size.
          <RoundTimer endsAt={null} durationMs={durationMs} />
        )}
        <ScoreBadge score={state.score} />
      </>
    ),
    [timer, state.score, durationMs],
  )
  const { resume, finish, autoPaused } = game
  const overlay = useMemo(
    () =>
      slowLoad ? (
        <p role="status" className="text-center">
          Dealing letters…
        </p>
      ) : paused ? (
        <PausedPanel auto={autoPaused} onResume={resume} onFinish={finish} />
      ) : undefined,
    [slowLoad, paused, autoPaused, resume, finish],
  )

  return (
    <>
      <h1 className="sr-only">Solo round, {length} letters</h1>
      <Board
        ref={boardRef}
        round={game}
        totals={puzzle?.totals ?? null}
        label="Game board"
        placeholderLength={length}
        status={status}
        overlay={overlay}
      />
    </>
  )
}

/** True once `on` has stayed true for `ms` (avoids flashing a loading message for fast loads). */
function useDelayedFlag(on: boolean, ms: number): boolean {
  const [flag, setFlag] = useState(false)
  useEffect(() => {
    if (!on) {
      setFlag(false)
      return
    }
    const id = window.setTimeout(() => setFlag(true), ms)
    return () => window.clearTimeout(id)
  }, [on, ms])
  return flag
}

function PausedPanel({ auto, onResume, onFinish }: { auto: boolean; onResume(): void; onFinish(): void }) {
  const resumeRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    resumeRef.current?.focus()
  }, [])
  return (
    <div role="group" aria-labelledby="paused-title" className="flex flex-col items-center gap-3 text-center">
      <h2 id="paused-title">Paused</h2>
      <p>{auto ? 'We stopped the clock while you were away.' : 'The clock is stopped and the letters are hidden.'}</p>
      <Button ref={resumeRef} variant="primary" size="lg" onClick={onResume}>
        Resume
      </Button>
      <Button variant="ghost" onClick={onFinish}>
        End round
      </Button>
    </div>
  )
}
