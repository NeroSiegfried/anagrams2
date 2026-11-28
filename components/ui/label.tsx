import * as React from 'react'
import clsx from 'clsx'
import styles from './field.module.css'

/** Form label. Server-safe. */
export const Label = React.forwardRef<HTMLLabelElement, React.LabelHTMLAttributes<HTMLLabelElement>>(function Label(
  { className, ...rest },
  ref,
) {
  return <label ref={ref} className={clsx(styles.label, className)} {...rest} />
})
