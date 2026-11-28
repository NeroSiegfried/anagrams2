/**
 * User-facing copy for the game (ux-owned). Pure functions, safe to import from server and client components.
 */
import { MIN_WORD_LENGTH, type Feedback, type FeedbackKind } from '../types'
import type { RoomError, RoomPhase } from '../protocol'

const numberFormat = new Intl.NumberFormat('en-US')

/** 1200 → "1,200" (fixed locale so server and client render the same string). */
export function formatPoints(n: number): string {
  return numberFormat.format(n)
}

/** 90 → "1:30", 120 → "2:00". */
export function formatClock(totalSeconds: number): string {
  const s = Math.max(0, Math.round(totalSeconds))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

/** 60 → "60 s", 90 → "90 s", 120 → "2 min", 150 → "2½ min". Short labels for duration pickers. */
export function formatDuration(sec: number): string {
  if (sec < 120) return `${sec} s`
  const min = sec / 60
  if (Number.isInteger(min)) return `${min} min`
  if (Number.isInteger(min * 2)) return `${Math.floor(min)}½ min`
  return formatClock(sec)
}

/** The sentence shown (and announced) for a submission outcome. */
export function feedbackText(f: Feedback): string {
  const w = f.word.toUpperCase()
  switch (f.kind) {
    case 'valid':
      return `${w} +${formatPoints(f.points ?? 0)}`
    case 'pangram':
      return `Pangram! ${w} uses every letter +${formatPoints(f.points ?? 0)}`
    case 'too-short':
      return `Too short. Words need ${MIN_WORD_LENGTH} or more letters`
    case 'not-in-rack':
      return `${w} uses letters you don't have`
    case 'not-a-word':
      return `${w} isn't in the word list`
    case 'duplicate':
      return `You already found ${w}`
    case 'round-over':
      return w ? `Time's up. ${w} didn't count` : `Time's up`
  }
}

/** Whether a feedback kind is a success (for sound/haptics and styling decisions in screens). */
export function isSuccess(kind: FeedbackKind): boolean {
  return kind === 'valid' || kind === 'pangram'
}

export function pluralize(n: number, one: string, many = `${one}s`): string {
  return `${formatPoints(n)} ${n === 1 ? one : many}`
}

/** Messages for room intent errors (shown inline near the control that failed). */
export function roomErrorText(error: RoomError | string, fallback?: string): string {
  switch (error) {
    case 'not-found':
      return 'This room no longer exists.'
    case 'not-in-room':
      return "You're not in this room any more."
    case 'not-host':
      return 'Only the host can do that.'
    case 'bad-phase':
      return "That isn't possible right now."
    case 'room-full':
      return 'This room is full.'
    case 'invalid':
      return fallback || "That didn't work. Check the values and try again."
    case 'rate-limited':
      return 'Slow down a little and try again.'
    default:
      return fallback || 'Something went wrong. Try again.'
  }
}

export function phaseLabel(phase: RoomPhase): string {
  switch (phase) {
    case 'lobby':
      return 'In lobby'
    case 'countdown':
      return 'Starting'
    case 'playing':
      return 'Playing'
    case 'results':
      return 'Results'
  }
}

export const NETWORK_ERROR = "Couldn't reach the server. Check your connection and try again."
