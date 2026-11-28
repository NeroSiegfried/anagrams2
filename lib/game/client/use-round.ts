'use client'
/**
 * The local round for one screen: `useReducer(roundReducer)` plus the input adapters (keyboard here, pointer via the
 * returned callbacks) and the feedback side effects (sound, haptics). Used by both solo and room screens (AD-10).
 */
import { useEffect, useMemo, useReducer } from 'react'
import type { Letter } from '../types'
import { initialRoundState, roundReducer, type RoundAction, type RoundState } from './round-reducer'
import { useKeyboardControls } from './use-keyboard-controls'
import { playSound } from './sound'
import { vibrate } from './haptics'

export interface RoundActions {
  /** Rack tile tapped (toggles: tapping a used tile returns its letter). */
  select(tileId: number): void
  selectLetter(letter: string): void
  /** Filled entry slot tapped. */
  unselect(index: number): void
  backspace(): void
  clear(): void
  shuffle(): void
  submit(): void
}

export interface UseRound {
  state: RoundState
  dispatch: React.Dispatch<RoundAction>
  actions: RoundActions
  /** Tile ids currently in the entry (for <Rack usedIds>). */
  usedIds: ReadonlySet<number>
  /** Letters currently in the entry (for <EntrySlots letters>). */
  entry: Letter[]
}

function randomSeed32(): number {
  return (Math.random() * 0x100000000) >>> 0
}

export function useRound(options: { keyboard?: boolean } = {}): UseRound {
  const [state, dispatch] = useReducer(roundReducer, initialRoundState)

  const actions = useMemo<RoundActions>(
    () => ({
      select: (tileId) => dispatch({ type: 'select', tileId }),
      selectLetter: (letter) => dispatch({ type: 'selectLetter', letter }),
      unselect: (index) => dispatch({ type: 'unselect', index }),
      backspace: () => dispatch({ type: 'backspace' }),
      clear: () => dispatch({ type: 'clear' }),
      shuffle: () => dispatch({ type: 'shuffle', seed: randomSeed32() }),
      submit: () => dispatch({ type: 'submit' }),
    }),
    [],
  )

  useKeyboardControls((options.keyboard ?? true) && state.status === 'playing', {
    onLetter: actions.selectLetter,
    onBackspace: actions.backspace,
    onSubmit: actions.submit,
    onClear: actions.clear,
    onShuffle: actions.shuffle,
  })

  // One sound/vibration per feedback event (the nonce changes even for identical outcomes).
  const nonce = state.feedback?.nonce
  const kind = state.feedback?.kind
  useEffect(() => {
    if (nonce === undefined || !kind) return
    if (kind === 'pangram') {
      playSound('pangram')
      vibrate('pangram')
    } else if (kind === 'valid') {
      playSound('valid')
      vibrate('valid')
    } else {
      playSound('invalid')
      vibrate('invalid')
    }
  }, [nonce, kind])

  const usedIds = useMemo(() => new Set(state.selected), [state.selected])
  const entry = useMemo(() => state.selected.map((id) => state.letters[id]), [state.selected, state.letters])

  return { state, dispatch, actions, usedIds, entry }
}
