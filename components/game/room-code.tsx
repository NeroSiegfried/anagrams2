import * as React from 'react'
import clsx from 'clsx'
import styles from './room-code.module.css'

export interface RoomCodeProps extends React.HTMLAttributes<HTMLSpanElement> {
  code: string
  size?: 'md' | 'lg'
}

/**
 * Room code as small brass-edged tiles. The element's text content is exactly the code (no separators),
 * so data-testid="room-code" can go straight on it. Every other prop is spread onto the root. Server-safe.
 */
export function RoomCode({ code, size = 'md', className, ...rest }: RoomCodeProps) {
  return (
    <span className={clsx(styles.code, className)} data-size={size} {...rest}>
      {Array.from(code).map((ch, i) => (
        <span key={i} className={styles.tile}>
          {ch}
        </span>
      ))}
    </span>
  )
}
