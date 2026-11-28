'use client'
/**
 * Tiny synthesized sound effects (no audio files to download). The AudioContext is created lazily inside the first
 * user gesture — browsers only allow audio to start from one — and every call is a silent no-op until then, when the
 * player has muted sound, or when Web Audio is unavailable.
 */
import { useEffect } from 'react'
import { getPreferences } from './preferences'

export type SoundName = 'valid' | 'pangram' | 'invalid' | 'tick' | 'start' | 'end'

let ctx: AudioContext | null = null
let failed = false

type AudioContextCtor = typeof AudioContext

/** Create/resume the context. Must run inside a user-gesture handler the first time. */
export function unlockAudio(): void {
  if (failed || typeof window === 'undefined') return
  try {
    if (!ctx) {
      const Ctor: AudioContextCtor | undefined =
        window.AudioContext ?? (window as unknown as { webkitAudioContext?: AudioContextCtor }).webkitAudioContext
      if (!Ctor) {
        failed = true
        return
      }
      ctx = new Ctor()
    }
    if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined)
  } catch {
    failed = true
    ctx = null
  }
}

/** Unlock audio on the first pointer/key gesture anywhere on the page (cheap; listeners remove themselves). */
export function useAudioUnlock(): void {
  useEffect(() => {
    const onGesture = () => {
      if (!getPreferences().sound) return
      unlockAudio()
      if (ctx) remove()
    }
    const remove = () => {
      window.removeEventListener('pointerdown', onGesture, true)
      window.removeEventListener('keydown', onGesture, true)
    }
    window.addEventListener('pointerdown', onGesture, true)
    window.addEventListener('keydown', onGesture, true)
    return remove
  }, [])
}

interface Note {
  freq: number
  at: number
  dur: number
  type?: OscillatorType
  gain?: number
  /** Glide to this frequency over the note. */
  to?: number
}

const PATTERNS: Record<SoundName, Note[]> = {
  valid: [
    { freq: 784, at: 0, dur: 0.09, type: 'triangle' },
    { freq: 1047, at: 0.07, dur: 0.12, type: 'triangle' },
  ],
  pangram: [
    { freq: 523, at: 0, dur: 0.1, type: 'triangle' },
    { freq: 659, at: 0.08, dur: 0.1, type: 'triangle' },
    { freq: 784, at: 0.16, dur: 0.1, type: 'triangle' },
    { freq: 1047, at: 0.24, dur: 0.28, type: 'triangle' },
  ],
  invalid: [{ freq: 220, to: 150, at: 0, dur: 0.16, type: 'sine', gain: 0.12 }],
  tick: [{ freq: 1400, at: 0, dur: 0.03, type: 'sine', gain: 0.03 }],
  start: [{ freq: 880, at: 0, dur: 0.18, type: 'triangle' }],
  end: [
    { freq: 659, at: 0, dur: 0.14, type: 'triangle' },
    { freq: 440, at: 0.12, dur: 0.3, type: 'triangle' },
  ],
}

export function playSound(name: SoundName): void {
  if (!ctx || ctx.state !== 'running' || !getPreferences().sound) return
  try {
    const t0 = ctx.currentTime + 0.005
    for (const n of PATTERNS[name]) {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = n.type ?? 'sine'
      osc.frequency.setValueAtTime(n.freq, t0 + n.at)
      if (n.to) osc.frequency.exponentialRampToValueAtTime(n.to, t0 + n.at + n.dur)
      const peak = n.gain ?? 0.08
      gain.gain.setValueAtTime(0.0001, t0 + n.at)
      gain.gain.exponentialRampToValueAtTime(peak, t0 + n.at + 0.01)
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + n.at + n.dur)
      osc.connect(gain).connect(ctx.destination)
      osc.start(t0 + n.at)
      osc.stop(t0 + n.at + n.dur + 0.02)
    }
  } catch {
    // Audio is decoration: never let it break input handling.
  }
}
