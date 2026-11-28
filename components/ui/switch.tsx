'use client'

import * as React from 'react'
import clsx from 'clsx'
import styles from './switch.module.css'

export interface SwitchProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type' | 'role' | 'checked' | 'onChange' | 'size'> {
  checked: boolean
  onCheckedChange: (checked: boolean) => void
  /** Visible label. Omit only when an external <Label htmlFor={id}> labels the switch. */
  label?: React.ReactNode
  description?: React.ReactNode
  className?: string
}

/**
 * On/off switch: a native <input type="checkbox" role="switch"> (keyboard + form semantics for free).
 * Every other prop (id, data-testid, aria-*, disabled) is spread onto the <input>.
 */
export const Switch = React.forwardRef<HTMLInputElement, SwitchProps>(function Switch(
  { checked, onCheckedChange, label, description, className, id, ...rest },
  ref,
) {
  const autoId = React.useId()
  const inputId = id ?? autoId
  const descId = description ? `${inputId}-desc` : undefined
  const control = (
    <span className={styles.control}>
      <input
        ref={ref}
        id={inputId}
        type="checkbox"
        role="switch"
        className={styles.input}
        checked={checked}
        aria-describedby={descId}
        onChange={(e) => onCheckedChange(e.currentTarget.checked)}
        {...rest}
      />
      <span className={styles.track} aria-hidden="true">
        <span className={styles.thumb} />
      </span>
    </span>
  )
  if (!label) return <span className={clsx(styles.bare, className)}>{control}</span>
  return (
    <label className={clsx(styles.row, className)} htmlFor={inputId}>
      <span className={styles.text}>
        <span className={styles.label}>{label}</span>
        {description ? (
          <span id={descId} className={styles.description}>
            {description}
          </span>
        ) : null}
      </span>
      {control}
    </label>
  )
})
