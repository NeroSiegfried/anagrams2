'use client'

import * as React from 'react'
import clsx from 'clsx'
import { TID } from '@/lib/game/testids'
import styles from './round-timer.module.css'

export interface RoundTimerProps {
  /**
   * End of the round, epoch ms, in the same clock as `now()`. `null` before the round is known (puzzle loading):
   * renders a static, same-size placeholder ("–:––", full bar, no timer test id), safe to server-render.
   */
  endsAt: number | null
  /** Full round length (drives the bar). */
  durationMs: number
  /** Clock source; pass the server-offset clock in multiplayer. Default Date.now. */
  now?: () => number
  /** Freeze text and bar (solo auto-pause). On resume pass the new `endsAt`. */
  paused?: boolean
  /** Called once when the remaining time reaches 0 (never while paused). */
  onExpire?: () => void
  /** Remaining time at which the urgent styling starts (default 10 s). */
  urgentMs?: number
  /** Accessible prefix for the value (default "Time left"). */
  label?: string
  className?: string
}

const formatClock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`

/**
 * Self-ticking round clock (AD-9): only this component re-renders, at most once per second, on second boundaries.
 * The bar drains with one CSS animation (compositor-only transform), so there is no per-frame JavaScript.
 * Test id: timer — its text is exactly "m:ss", data-remaining-ms holds the remaining milliseconds.
 */
export const RoundTimer = React.memo(function RoundTimer({
  endsAt,
  durationMs,
  now = Date.now,
  paused = false,
  onExpire,
  urgentMs = 10_000,
  label = 'Time left',
  className,
}: RoundTimerProps) {
  const nowRef = React.useRef(now)
  const onExpireRef = React.useRef(onExpire)
  const expiredFor = React.useRef<number | null>(null)
  React.useEffect(() => {
    nowRef.current = now
    onExpireRef.current = onExpire
  })

  const [remaining, setRemaining] = React.useState(() => (endsAt == null ? durationMs : Math.max(0, endsAt - now())))

  React.useEffect(() => {
    if (endsAt == null) return
    let timer: ReturnType<typeof setTimeout> | undefined
    const tick = () => {
      clearTimeout(timer)
      const left = Math.max(0, endsAt - nowRef.current())
      // Ticks are scheduled on second boundaries, so this commits about once per second.
      setRemaining(left)
      if (left <= 0) {
        if (!paused && expiredFor.current !== endsAt) {
          expiredFor.current = endsAt
          onExpireRef.current?.()
        }
        return
      }
      if (paused) return
      // Wake just after the displayed second flips.
      timer = setTimeout(tick, (left % 1000 || 1000) + 8)
    }
    tick()
    const onVisible = () => {
      if (document.visibilityState === 'visible') tick()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [endsAt, paused])

  const pending = endsAt == null
  const seconds = Math.ceil(remaining / 1000)
  const urgent = !pending && remaining > 0 && remaining <= urgentMs
  const done = !pending && remaining <= 0

  // Bar: computed only when the round timing changes; keyed so a new endsAt restarts the animation cleanly.
  const bar = React.useMemo(() => {
    if (endsAt == null) return { key: 'pending', style: { animation: 'none' } as React.CSSProperties }
    const left = Math.max(0, Math.min(durationMs, endsAt - nowRef.current()))
    return {
      key: `${endsAt}:${durationMs}`,
      style: {
        animationDuration: `${Math.max(1, durationMs)}ms`,
        animationDelay: `${-(durationMs - left)}ms`,
      } as React.CSSProperties,
    }
  }, [endsAt, durationMs])

  return (
    <div
      className={clsx(styles.timer, className)}
      role="timer"
      data-urgent={urgent ? 'true' : undefined}
      data-done={done ? 'true' : undefined}
      data-paused={paused ? 'true' : undefined}
      data-pending={pending ? 'true' : undefined}
    >
      <div className={styles.readout}>
        <svg className={styles.icon} viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="12" cy="13" r="8" />
          <path d="M12 9v4l2.5 2.5M10 2h4M12 2v3" />
        </svg>
        <span className="sr-only">{label} </span>
        {pending ? (
          <span className={styles.value}>
            <span aria-hidden="true">–:––</span>
            <span className="sr-only">not started</span>
          </span>
        ) : (
          <span
            className={styles.value}
            data-testid={TID.timer}
            data-remaining-ms={remaining}
            suppressHydrationWarning
          >
            {urgent ? (
              <span key={seconds} className={styles.tick}>
                {formatClock(seconds)}
              </span>
            ) : (
              formatClock(seconds)
            )}
          </span>
        )}
      </div>
      <div className={styles.track} aria-hidden="true">
        <div key={bar.key} className={styles.fill} style={bar.style} suppressHydrationWarning />
      </div>
    </div>
  )
})
