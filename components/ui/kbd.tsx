import * as React from 'react'
import clsx from 'clsx'

/** Keyboard key hint, e.g. <Kbd>Enter</Kbd>. Server-safe. Hidden on touch-only devices via `hidden-touch` if desired. */
export function Kbd({ className, ...rest }: React.HTMLAttributes<HTMLElement>) {
  return (
    <kbd
      className={clsx(
        'inline-flex min-w-[1.6em] items-center justify-center rounded-xs px-[0.4em] py-[0.1em] font-sans text-2xs font-bold leading-none',
        'bg-felt-950/60 text-cream-200 shadow-[inset_0_-1px_0_rgb(var(--line)/0.25),inset_0_0_0_1px_rgb(var(--line)/0.18)]',
        className,
      )}
      {...rest}
    />
  )
}
