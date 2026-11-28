import * as React from 'react'
import clsx from 'clsx'
import styles from './field.module.css'

export interface FieldProps {
  /** Visible label, bound to the control through `htmlFor`. */
  label: React.ReactNode
  /** id of the control inside (Input, select, ...). */
  htmlFor: string
  /** Helper text under the control. Give it id `${htmlFor}-hint` via aria-describedby on the control. */
  hint?: React.ReactNode
  /** Error text (rendered with role="alert" styling cue; set `invalid` on the Input yourself). */
  error?: React.ReactNode
  className?: string
  children: React.ReactNode
}

/** Label + control + hint/error stack. Server-safe. Hint id: `${htmlFor}-hint`, error id: `${htmlFor}-error`. */
export function Field({ label, htmlFor, hint, error, className, children }: FieldProps) {
  return (
    <div className={clsx(styles.field, className)}>
      <label className={styles.label} htmlFor={htmlFor}>
        {label}
      </label>
      {children}
      {error ? (
        <p id={`${htmlFor}-error`} className={styles.error}>
          {error}
        </p>
      ) : hint ? (
        <p id={`${htmlFor}-hint`} className={styles.hint}>
          {hint}
        </p>
      ) : null}
    </div>
  )
}
