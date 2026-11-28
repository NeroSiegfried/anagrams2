'use client'
/**
 * Solo game flow (AD-2, AD-9, AD-10):
 * - a random seed → GET /api/puzzle (immutable, cacheable); the whole round then runs locally;
 * - the next puzzle is prefetched during the round so "Play again" is instant;
 * - time is an `endsAt` timestamp, not a counter; the round auto-pauses when the tab is hidden;
 * - results list the missed words, and POST /api/solo/results re-scores on the server (persisted if a DB exists).
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { isValidSeed } from '../core/puzzle'
import { randomSeed } from '../core/rng'
import type { FoundWord, RackLength, SoloPuzzle } from '../types'
import { api, isAbortError } from './api'
import { NETWORK_ERROR } from './copy'
import {
  clampDuration,
  clampLength,
  DEFAULT_PREFERENCES,
  getPreferences,
  recordBest,
  setPreferences,
  type Preferences,
} from './preferences'
import { claimSoloBoot, releaseSoloBoot } from './solo-boot'
import { playSound } from './sound'
import { useRound, type UseRound } from './use-round'

export interface SoloSettings {
  length: RackLength
  durationSec: number
}

export type SoloPhase = 'loading' | 'playing' | 'results' | 'error'

export interface SoloTimer {
  /** Epoch ms (local clock) when the round ends; shifts forward on resume. */
  endsAt: number
  durationMs: number
  paused: boolean
}

export interface SoloResults {
  puzzle: SoloPuzzle
  settings: SoloSettings
  found: FoundWord[]
  score: number
  /** Answers not found, in puzzle order (length desc, then alphabetical). */
  missed: string[]
  /** Best score for this length × duration before this round (0 = none yet). */
  previousBest: number
  isNewBest: boolean
  /** Server re-validation: pending until POST /api/solo/results answers. */
  verification: 'pending' | 'verified' | 'unverified'
  /** Personal best reported by the server (only when accounts/persistence exist). */
  serverBest?: number
  /** True when the round ended early via "Finish". */
  endedEarly: boolean
}

export interface UseSoloGame extends UseRound {
  phase: SoloPhase
  puzzle: SoloPuzzle | null
  settings: SoloSettings
  timer: SoloTimer | null
  results: SoloResults | null
  error: string | null
  /** Paused because the tab was hidden (vs. the pause button). */
  autoPaused: boolean
  pause(): void
  resume(): void
  /** End the round now and show results. */
  finish(): void
  /** Start a new round; uses the prefetched puzzle when the length matches. */
  playAgain(settings?: SoloSettings): void
  /** Change settings for the next round (prefetches a matching puzzle). */
  chooseSettings(settings: SoloSettings): void
  retry(): void
}

export interface SoloInit {
  settings: SoloSettings
  /** Play this exact puzzle (shareable / reproducible): `/play?seed=…`. */
  seed?: string
  /** Today's puzzle: `/play?daily=1`. */
  daily?: boolean
}

/**
 * What the first round should be: URL parameters (`?length=5..10&duration=30..300&seed=…&daily=1`) win over the
 * remembered preferences, which win over the defaults.
 */
export function resolveSoloInit(search: string, prefs: Preferences): SoloInit {
  const q = new URLSearchParams(search)
  const length = clampLength(q.get('length') ?? prefs.length, prefs.length)
  const durationSec = clampDuration(q.get('duration') ?? prefs.durationSec, prefs.durationSec)
  const seed = q.get('seed')
  return {
    settings: { length, durationSec },
    seed: seed && isValidSeed(seed) ? seed : undefined,
    daily: q.get('daily') === '1' || undefined,
  }
}

const DEFAULT_SETTINGS: SoloSettings = {
  length: DEFAULT_PREFERENCES.length,
  durationSec: DEFAULT_PREFERENCES.durationSec,
}

const useIsomorphicLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect

interface Prefetch {
  length: number
  promise: Promise<SoloPuzzle>
  puzzle?: SoloPuzzle
}

function prefetchPuzzle(length: number): Prefetch {
  const entry: Prefetch = { length, promise: api.puzzle(length, randomSeed()) }
  entry.promise.then(
    (p) => {
      entry.puzzle = p
    },
    () => undefined,
  )
  return entry
}

/**
 * Server render and hydration use the defaults; the first round is resolved from the URL and remembered
 * preferences on mount (they live in localStorage), so markup never mismatches.
 */
export function useSoloGame(): UseSoloGame {
  const round = useRound()
  const { state, dispatch } = round

  const [phase, setPhase] = useState<SoloPhase>('loading')
  const [puzzle, setPuzzle] = useState<SoloPuzzle | null>(null)
  const [settings, setSettings] = useState<SoloSettings>(DEFAULT_SETTINGS)
  const [timer, setTimer] = useState<SoloTimer | null>(null)
  const [results, setResults] = useState<SoloResults | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [autoPaused, setAutoPaused] = useState(false)

  const next = useRef<Prefetch | null>(null)
  const loadAbort = useRef<AbortController | null>(null)
  /** Remaining ms while paused. */
  const pausedRemaining = useRef<number | null>(null)
  const endedEarly = useRef(false)
  const roundSettings = useRef<SoloSettings>(DEFAULT_SETTINGS)
  const init = useRef<SoloInit | null>(null)
  const live = useRef({ phase, status: state.status })
  live.current = { phase, status: state.status }
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  // ---------------------------------------------------------------------------------------------------------
  // Starting rounds

  const startRound = useCallback(
    (p: SoloPuzzle, s: SoloSettings) => {
      const hidden = typeof document !== 'undefined' && document.visibilityState === 'hidden'
      const durationMs = s.durationSec * 1000
      roundSettings.current = s
      endedEarly.current = false
      dispatch({
        type: 'load',
        key: p.id,
        letters: p.letters,
        check: { kind: 'set', answers: new Set(p.answers), bonus: new Set(p.bonus ?? []) },
        authority: 'local',
        status: hidden ? 'paused' : 'playing',
      })
      pausedRemaining.current = hidden ? durationMs : null
      setAutoPaused(hidden)
      setTimer({ endsAt: Date.now() + durationMs, durationMs, paused: hidden })
      setPuzzle(p)
      setResults(null)
      setError(null)
      setPhase('playing')
      // Prefetch the next puzzle once this round is on screen (keeps the first paint uncontended).
      window.setTimeout(() => {
        if (!mounted.current) return
        if (!next.current || next.current.length !== s.length || next.current.puzzle?.id === p.id) {
          next.current = prefetchPuzzle(s.length)
        }
      }, 1500)
    },
    [dispatch],
  )

  const load = useCallback(
    (s: SoloSettings, opts: { seed?: string; daily?: boolean; boot?: boolean } = {}) => {
      loadAbort.current?.abort()
      const ctrl = new AbortController()
      loadAbort.current = ctrl
      setPhase('loading')
      setError(null)

      // Instant path: a prefetched puzzle of the right length that's already here.
      const pre = !opts.seed && !opts.daily && next.current?.length === s.length ? next.current : null
      if (pre?.puzzle) {
        next.current = null
        startRound(pre.puzzle, s)
        return
      }
      // First round of a cold load: the page's inline boot script has usually fetched it already, often before
      // hydration — then the round starts synchronously, in the commit right after hydration.
      const boot = !pre && opts.boot ? claimSoloBoot({ length: s.length, seed: opts.seed, daily: opts.daily }) : null
      if (boot?.puzzle) {
        // Released after this task, so StrictMode's immediate second mount picks up the same puzzle.
        queueMicrotask(releaseSoloBoot)
        startRound(boot.puzzle, s)
        return
      }
      const request =
        pre?.promise ??
        boot?.promise ??
        (opts.daily
          ? api.dailyPuzzle(s.length, ctrl.signal)
          : api.puzzle(s.length, opts.seed ?? randomSeed(), ctrl.signal))
      if (pre) next.current = null
      request.then(
        (p) => {
          if (boot) releaseSoloBoot()
          if (ctrl.signal.aborted) return
          startRound(p, s)
        },
        (err) => {
          if (boot) releaseSoloBoot()
          if (isAbortError(err) || ctrl.signal.aborted) return
          setError(NETWORK_ERROR)
          setPhase('error')
        },
      )
    },
    [startRound],
  )

  // First round on mount. A layout effect: when the boot puzzle is already here, the playable board is committed
  // before the first post-hydration paint instead of after passive effects and another render pass.
  useIsomorphicLayoutEffect(() => {
    init.current ??= resolveSoloInit(window.location.search, getPreferences())
    const { settings: s, seed, daily } = init.current
    setSettings(s)
    load(s, { seed, daily, boot: true })
    return () => loadAbort.current?.abort()
  }, [load])

  // ---------------------------------------------------------------------------------------------------------
  // Clock: pause / resume / expire

  const pause = useCallback(
    (auto = false) => {
      if (live.current.phase !== 'playing' || live.current.status !== 'playing') return
      setTimer((t) => {
        if (!t || t.paused) return t
        pausedRemaining.current = Math.max(0, t.endsAt - Date.now())
        return { ...t, paused: true }
      })
      setAutoPaused(auto)
      dispatch({ type: 'status', status: 'paused' })
    },
    [dispatch],
  )

  const resume = useCallback(() => {
    if (live.current.phase !== 'playing' || live.current.status !== 'paused') return
    const remaining = pausedRemaining.current ?? 0
    pausedRemaining.current = null
    setTimer((t) => (t ? { ...t, endsAt: Date.now() + remaining, paused: false } : t))
    setAutoPaused(false)
    dispatch({ type: 'status', status: 'playing' })
  }, [dispatch])

  const end = useCallback(
    (early: boolean) => {
      if (live.current.phase !== 'playing') return
      if (live.current.status === 'over') return
      endedEarly.current = early
      // Time ran out mid-word: give the player the benefit of the doubt and judge what's in the entry.
      if (!early && live.current.status === 'playing') dispatch({ type: 'submit' })
      dispatch({ type: 'status', status: 'over' })
      setTimer((t) => (t ? { ...t, endsAt: early ? Date.now() : t.endsAt, paused: true } : t))
    },
    [dispatch],
  )

  const finish = useCallback(() => end(true), [end])

  // Expiry timer (the visible <RoundTimer> ticks itself; this is the authoritative local deadline).
  useEffect(() => {
    if (!timer || timer.paused || phase !== 'playing') return
    const ms = timer.endsAt - Date.now()
    const id = window.setTimeout(() => end(false), Math.max(0, ms))
    return () => window.clearTimeout(id)
  }, [timer, phase, end])

  // Auto-pause when the tab is hidden (app switch, lock screen). Resuming is explicit.
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') pause(true)
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => document.removeEventListener('visibilitychange', onVisibility)
  }, [pause])

  // ---------------------------------------------------------------------------------------------------------
  // Results

  useEffect(() => {
    if (phase !== 'playing' || state.status !== 'over' || !puzzle || state.key !== puzzle.id) return
    const s = roundSettings.current
    const foundSet = new Set(state.found.map((f) => f.word))
    const previousBest = recordBest(s.length, s.durationSec, state.score)
    const res: SoloResults = {
      puzzle,
      settings: s,
      found: state.found,
      score: state.score,
      missed: puzzle.answers.filter((w) => !foundSet.has(w)),
      previousBest,
      isNewBest: previousBest > 0 && state.score > previousBest,
      verification: 'pending',
      endedEarly: endedEarly.current,
    }
    setResults(res)
    setPhase('results')
    playSound('end')

    // Not tied to this effect's lifetime (it re-runs as soon as phase flips); replies are matched by puzzle id.
    const id = puzzle.id
    api.soloResults({ puzzleId: id, words: state.found.map((f) => f.word), durationSec: s.durationSec }).then(
      (r) =>
        setResults((cur) =>
          cur && cur.puzzle.id === id
            ? { ...cur, verification: r.score === cur.score ? 'verified' : 'unverified', serverBest: r.personalBest }
            : cur,
        ),
      () => setResults((cur) => (cur && cur.puzzle.id === id ? { ...cur, verification: 'unverified' } : cur)),
    )
  }, [phase, state.status, state.key, state.found, state.score, puzzle])

  // ---------------------------------------------------------------------------------------------------------
  // Next round

  const chooseSettings = useCallback((s: SoloSettings) => {
    setSettings(s)
    setPreferences({ length: s.length, durationSec: s.durationSec })
    if (!next.current || next.current.length !== s.length) next.current = prefetchPuzzle(s.length)
  }, [])

  const playAgain = useCallback(
    (s?: SoloSettings) => {
      const chosen = s ?? settings
      if (s) {
        setSettings(s)
        setPreferences({ length: s.length, durationSec: s.durationSec })
      }
      load(chosen)
    },
    [load, settings],
  )

  const retry = useCallback(() => {
    const first = init.current
    load(settings, puzzle || !first ? {} : { seed: first.seed, daily: first.daily })
  }, [load, settings, puzzle])

  const pauseManually = useCallback(() => pause(false), [pause])

  return {
    ...round,
    phase,
    puzzle,
    settings,
    timer,
    results,
    error,
    autoPaused,
    pause: pauseManually,
    resume,
    finish,
    playAgain,
    chooseSettings,
    retry,
  }
}
