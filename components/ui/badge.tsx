import * as React from 'react'
import clsx from 'clsx'
import styles from './badge.module.css'

export type BadgeTone = 'neutral' | 'brass' | 'success' | 'danger' | 'warning' | 'info' | 'outline'

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  tone?: BadgeTone
  size?: 'sm' | 'md'
}

/** Small status pill ("Host", "Ready", "New best"). Server-safe. */
export function Badge({ tone = 'neutral', size = 'sm', className, ...rest }: BadgeProps) {
  return <span className={clsx(styles.badge, className)} data-tone={tone} data-size={size} {...rest} />
}
