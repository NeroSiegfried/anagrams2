'use client'

import * as React from 'react'
import clsx from 'clsx'
import { TID } from '@/lib/game/testids'
import styles from './countdown.module.css'

export interface CountdownProps {
  /** When play begins, epoch ms, in the same clock as `now()`. */
  startsAt: number
  /** Clock source (server-offset clock in multiplayer). Default Date.now. */
  now?: () => number
  /** Called once when the countdown reaches 0. */
  onDone?: () => void
  /** Caption above the number (default "Get ready"). */
  label?: string
  /** Shown at 0 until the overlay is removed (default "Go!"). */
  goLabel?: string
  /** aria-live politeness for the number (default "polite"). */
  live?: 'polite' | 'assertive' | 'off'
  className?: string
}

/**
 * 3-2-1 pre-round countdown on a brass casino chip, for BoardLayout's `overlay` slot. Self-ticking on second
 * boundaries; each number pulses in (fades only under reduced motion). Test id: countdown.
 */
export const Countdown = React.memo(function Countdown({
  startsAt,
  now = Date.now,
  onDone,
  label = 'Get ready',
  goLabel = 'Go!',
  live = 'polite',
  className,
}: CountdownProps) {
  const nowRef = React.useRef(now)
  const onDoneRef = React.useRef(onDone)
  const doneFor = React.useRef<number | null>(null)
  React.useEffect(() => {
    nowRef.current = now
    onDoneRef.current = onDone
  })
  const [left, setLeft] = React.useState(() => Math.max(0, Math.ceil((startsAt - now()) / 1000)))

  React.useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const tick = () => {
      const ms = startsAt - nowRef.current()
      const secs = Math.max(0, Math.ceil(ms / 1000))
      setLeft(secs)
      if (ms <= 0) {
        // Once per startsAt, even if the effect re-runs (Strict Mode, re-renders).
        if (doneFor.current !== startsAt) {
          doneFor.current = startsAt
          onDoneRef.current?.()
        }
        return
      }
      timer = setTimeout(tick, (ms % 1000 || 1000) + 8)
    }
    tick()
    return () => clearTimeout(timer)
  }, [startsAt])

  return (
    <div className={clsx(styles.countdown, className)} data-testid={TID.countdown} data-left={left}>
      <p className={styles.label}>{label}</p>
      <div className={styles.chip} aria-live={live} aria-atomic="true">
        <span key={left} className={styles.number} data-go={left === 0 ? 'true' : undefined} suppressHydrationWarning>
          {left > 0 ? left : goLabel}
        </span>
      </div>
    </div>
  )
})
