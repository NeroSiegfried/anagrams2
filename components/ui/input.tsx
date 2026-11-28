import * as React from 'react'
import clsx from 'clsx'
import styles from './field.module.css'

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  /** default = text field; code = large, centred, letter-spaced (room codes). */
  variant?: 'default' | 'code'
  /** Marks the field invalid (sets aria-invalid and the danger styling). */
  invalid?: boolean
}

/** Text input on felt. 48px tall (56px for `code`). Spreads every other prop onto the <input>. */
export const Input = React.forwardRef<HTMLInputElement, InputProps>(function Input(
  { variant = 'default', invalid, className, type, ...rest },
  ref,
) {
  return (
    <input
      ref={ref}
      type={type ?? 'text'}
      className={clsx(styles.input, className)}
      data-variant={variant}
      aria-invalid={invalid || rest['aria-invalid'] || undefined}
      {...rest}
    />
  )
})
