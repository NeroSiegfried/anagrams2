/**
 * The local round as a pure reducer over the engine (AD-10).
 *
 * One reducer drives both modes:
 * - solo (`authority: 'local'`): the puzzle ships its answers, so every submission is final the moment it's judged;
 * - room (`authority: 'server'`): words are judged against the round's answer hashes for instant feedback, accepted
 *   optimistically and kept in `pending` until the server's verdict arrives (`serverOutcome`), or reconciled from the
 *   snapshot's `myWords` (`sync`).
 *
 * Keyboard and pointer are input adapters that dispatch the same actions. Every action that changes nothing returns
 * the same state object, so React skips the render.
 */
import { judge } from '../core/judge'
import { answerHash } from '../core/hash'
import { mulberry32, shuffle } from '../core/rng'
import { scoreWord } from '../core/scoring'
import type { Feedback, FoundWord, Letter, RackTile, SubmitOutcome } from '../types'

/** How the round decides whether a word is an answer. `bonus*` = accepted words that don't count toward totals. */
export type AnswerCheck =
  | { kind: 'set'; answers: ReadonlySet<string>; bonus?: ReadonlySet<string> }
  | { kind: 'hash'; salt: string; hashes: ReadonlySet<string>; bonusHashes?: ReadonlySet<string> }

/**
 * - idle: dealt but not started (loading, countdown) — input ignored
 * - playing: input accepted
 * - paused: solo only, input ignored, clock stopped
 * - over: round finished, input ignored
 */
export type RoundStatus = 'idle' | 'playing' | 'paused' | 'over'

export interface RoundState {
  /** Identity of the round (solo puzzle id, or `CODE#round`). Late server replies for another key are ignored. */
  key: string | null
  /** The rack as dealt. A tile's id is its index here and never changes. */
  letters: Letter[]
  /** Tiles in display order (shuffle reorders this). */
  rack: RackTile[]
  /** Tile ids in entry order. */
  selected: number[]
  /** Accepted words, oldest first (includes optimistic words in room mode). */
  found: FoundWord[]
  /** Room mode: optimistic words still waiting for the server's verdict. */
  pending: string[]
  score: number
  feedback: Feedback | null
  /** Last feedback nonce; increases on every feedback event so identical outcomes still animate. */
  nonce: number
  status: RoundStatus
  check: AnswerCheck | null
  authority: 'local' | 'server'
}

export type RoundAction =
  /** Deal a new round. `found` restores already-accepted words (e.g. a refreshed tab in a room). */
  | {
      type: 'load'
      key: string
      letters: readonly Letter[]
      check: AnswerCheck
      authority: 'local' | 'server'
      found?: readonly string[]
      status?: RoundStatus
    }
  | { type: 'status'; status: RoundStatus }
  /** Pointer: tap a rack tile. Selects an unused tile; tapping a used tile returns its letter to the rack. */
  | { type: 'select'; tileId: number }
  /** Keyboard: select the first unused tile (in display order) with this letter. */
  | { type: 'selectLetter'; letter: string }
  /** Pointer: tap a filled entry slot to return that letter. */
  | { type: 'unselect'; index: number }
  | { type: 'backspace' }
  | { type: 'clear' }
  /** `seed` makes the shuffle deterministic (the dispatcher supplies randomness, the reducer stays pure). */
  | { type: 'shuffle'; seed: number }
  | { type: 'submit' }
  /** Room mode: the server's verdict for a word we submitted. */
  | { type: 'serverOutcome'; key: string; word: string; outcome: SubmitOutcome }
  /** Room mode: the authoritative accepted words for this player (snapshot `myWords`). */
  | { type: 'sync'; key: string; words: readonly string[] }

export const initialRoundState: RoundState = {
  key: null,
  letters: [],
  rack: [],
  selected: [],
  found: [],
  pending: [],
  score: 0,
  feedback: null,
  nonce: 0,
  status: 'idle',
  check: null,
  authority: 'local',
}

// ---------------------------------------------------------------------------------------------------------------
// Selectors

/** Letters currently in the entry, in order. */
export function entryLetters(state: RoundState): Letter[] {
  return state.selected.map((id) => state.letters[id])
}

export function entryWord(state: RoundState): string {
  return entryLetters(state).join('')
}

/** Accepted at all: a counted answer or a bonus word. */
export function makeIsAnswer(check: AnswerCheck | null): (word: string) => boolean {
  if (!check) return () => false
  if (check.kind === 'set') return (w) => check.answers.has(w) || (check.bonus?.has(w) ?? false)
  return (w) => {
    const h = answerHash(check.salt, w)
    return check.hashes.has(h) || (check.bonusHashes?.has(h) ?? false)
  }
}

/** Accepted as a bonus word (scores, but isn't part of the counted total). */
export function makeIsBonus(check: AnswerCheck | null): (word: string) => boolean {
  if (!check) return () => false
  if (check.kind === 'set') return (w) => (check.bonus?.has(w) ?? false) && !check.answers.has(w)
  return (w) => {
    const h = answerHash(check.salt, w)
    return (check.bonusHashes?.has(h) ?? false) && !check.hashes.has(h)
  }
}

export function foundWordFor(word: string, rackLength: number, bonus = false): FoundWord {
  const fw: FoundWord = { word, points: scoreWord(word.length), pangram: word.length === rackLength }
  if (bonus) fw.bonus = true
  return fw
}

function sumPoints(found: readonly FoundWord[]): number {
  let total = 0
  for (const f of found) total += f.points
  return total
}

function withFeedback(state: RoundState, feedback: Omit<Feedback, 'nonce'>): Pick<RoundState, 'feedback' | 'nonce'> {
  const nonce = state.nonce + 1
  return { feedback: { ...feedback, nonce }, nonce }
}

// ---------------------------------------------------------------------------------------------------------------
// Reducer

export function roundReducer(state: RoundState, action: RoundAction): RoundState {
  switch (action.type) {
    case 'load': {
      const letters = action.letters.map((l) => l.toLowerCase())
      const found: FoundWord[] = []
      const seen = new Set<string>()
      const isBonus = makeIsBonus(action.check)
      for (const w of action.found ?? []) {
        if (seen.has(w)) continue
        seen.add(w)
        found.push(foundWordFor(w, letters.length, isBonus(w)))
      }
      return {
        key: action.key,
        letters,
        rack: letters.map((letter, id) => ({ id, letter })),
        selected: [],
        found,
        pending: [],
        score: sumPoints(found),
        feedback: null,
        nonce: state.nonce,
        status: action.status ?? 'playing',
        check: action.check,
        authority: action.authority,
      }
    }

    case 'status': {
      if (state.status === action.status) return state
      // Leaving play clears a half-typed entry so nothing looks submittable.
      const selected = action.status === 'playing' || action.status === 'paused' ? state.selected : []
      return { ...state, status: action.status, selected }
    }

    case 'select': {
      if (state.status !== 'playing') return state
      if (action.tileId < 0 || action.tileId >= state.letters.length) return state
      const at = state.selected.indexOf(action.tileId)
      if (at !== -1) return { ...state, selected: state.selected.filter((_, i) => i !== at) }
      return { ...state, selected: [...state.selected, action.tileId] }
    }

    case 'selectLetter': {
      if (state.status !== 'playing') return state
      const letter = action.letter.toLowerCase()
      const tile = state.rack.find((t) => t.letter === letter && !state.selected.includes(t.id))
      if (!tile) return state
      return { ...state, selected: [...state.selected, tile.id] }
    }

    case 'unselect': {
      if (state.status !== 'playing') return state
      if (action.index < 0 || action.index >= state.selected.length) return state
      return { ...state, selected: state.selected.filter((_, i) => i !== action.index) }
    }

    case 'backspace': {
      if (state.status !== 'playing' || state.selected.length === 0) return state
      return { ...state, selected: state.selected.slice(0, -1) }
    }

    case 'clear': {
      if (state.status !== 'playing' || state.selected.length === 0) return state
      return { ...state, selected: [] }
    }

    case 'shuffle': {
      if (state.status !== 'playing' || state.rack.length < 2) return state
      const rand = mulberry32(action.seed)
      const before = state.rack.map((t) => t.letter).join('')
      let rack = shuffle(state.rack, rand)
      // A shuffle that changes nothing visible feels broken; retry a few times (racks like "aaa" can't change).
      for (let i = 0; i < 6 && rack.map((t) => t.letter).join('') === before; i++) rack = shuffle(state.rack, rand)
      return { ...state, rack }
    }

    case 'submit': {
      if (state.status !== 'playing' || state.selected.length === 0) return state
      const word = entryWord(state)
      const outcome = judge(word, {
        rack: state.letters,
        isAnswer: makeIsAnswer(state.check),
        found: new Set(state.found.map((f) => f.word)),
      })
      if (!outcome.ok) {
        return { ...state, selected: [], ...withFeedback(state, { kind: outcome.reason, word: outcome.word }) }
      }
      const fw: FoundWord = { word: outcome.word, points: outcome.points, pangram: outcome.pangram }
      if (makeIsBonus(state.check)(fw.word)) fw.bonus = true
      return {
        ...state,
        selected: [],
        found: [...state.found, fw],
        pending: state.authority === 'server' ? [...state.pending, fw.word] : state.pending,
        score: state.score + fw.points,
        ...withFeedback(state, {
          kind: fw.pangram ? 'pangram' : 'valid',
          word: fw.word,
          points: fw.points,
        }),
      }
    }

    case 'serverOutcome': {
      if (action.key !== state.key) return state
      const { word, outcome } = action
      const wasPending = state.pending.includes(word)
      const pending = wasPending ? state.pending.filter((w) => w !== word) : state.pending

      // Accepted — or "duplicate", which means the server already holds it (e.g. a retried request).
      if (outcome.ok || outcome.reason === 'duplicate') {
        const existing = state.found.find((f) => f.word === word)
        const bonus = makeIsBonus(state.check)(word)
        const confirmed = (o: { points: number; pangram: boolean }): FoundWord =>
          bonus ? { word, points: o.points, pangram: o.pangram, bonus: true } : { word, points: o.points, pangram: o.pangram }
        if (outcome.ok && existing && existing.points !== outcome.points) {
          // The server owns the score: adopt its points if they ever differ.
          const found = state.found.map((f) => (f.word === word ? confirmed(outcome) : f))
          return { ...state, pending, found, score: sumPoints(found) }
        }
        if (!existing && outcome.ok) {
          const found = [...state.found, confirmed(outcome)]
          return { ...state, pending, found, score: sumPoints(found) }
        }
        return wasPending ? { ...state, pending } : state
      }

      // Rejected: roll back the optimistic word and say why.
      if (!wasPending) return state
      const found = state.found.filter((f) => f.word !== word)
      return {
        ...state,
        pending,
        found,
        score: sumPoints(found),
        ...withFeedback(state, { kind: outcome.reason, word }),
      }
    }

    case 'sync': {
      // Union only: the server never un-accepts a word within a round, and a snapshot can be serialised before a
      // submit we already saw confirmed over HTTP (SSE and the POST race). Rejections arrive via `serverOutcome`.
      if (action.key !== state.key) return state
      const server = new Set(action.words)
      const pending = state.pending.filter((w) => !server.has(w))
      const known = new Set(state.found.map((f) => f.word))
      const added: FoundWord[] = []
      const isBonus = makeIsBonus(state.check)
      for (const w of server) {
        if (!known.has(w)) added.push(foundWordFor(w, state.letters.length, isBonus(w)))
      }
      if (added.length === 0 && pending.length === state.pending.length) return state
      const found = added.length ? [...state.found, ...added] : state.found
      return { ...state, found, pending, score: sumPoints(found) }
    }
  }
}
