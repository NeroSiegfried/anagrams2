'use client'

import * as React from 'react'
import clsx from 'clsx'
import styles from './segmented-control.module.css'

export interface SegmentedOption<T extends string | number> {
  value: T
  label: React.ReactNode
  /** Small second line, e.g. "quick". */
  hint?: React.ReactNode
}

export interface SegmentedControlProps<T extends string | number>
  extends Omit<React.FieldsetHTMLAttributes<HTMLFieldSetElement>, 'onChange'> {
  /** Visible group label (rendered as the <legend>). */
  label: React.ReactNode
  options: ReadonlyArray<SegmentedOption<T>>
  value: T
  onChange: (value: T) => void
  /** Radio group name (auto-generated when omitted). */
  name?: string
  disabled?: boolean
  /** Keep the legend for assistive tech only. */
  hideLabel?: boolean
  className?: string
}

/**
 * Single choice from a few options (rack length, round duration, players). A fieldset of native radios:
 * arrow keys move the selection, Tab enters/leaves the group. Each radio has data-value={String(value)}.
 * Every other prop (data-testid, ...) is spread onto the <fieldset>.
 */
export function SegmentedControl<T extends string | number>({
  label,
  options,
  value,
  onChange,
  name,
  disabled,
  hideLabel,
  className,
  ...rest
}: SegmentedControlProps<T>) {
  const autoName = React.useId()
  const groupName = name ?? autoName
  return (
    <fieldset className={clsx(styles.fieldset, className)} disabled={disabled} {...rest}>
      <legend className={clsx(styles.legend, hideLabel && 'sr-only')}>{label}</legend>
      <div className={styles.track} style={{ '--count': options.length } as React.CSSProperties}>
        {options.map((option) => {
          const id = `${groupName}-${String(option.value)}`
          return (
            <span key={String(option.value)} className={styles.item}>
              <input
                id={id}
                className={styles.input}
                type="radio"
                name={groupName}
                value={String(option.value)}
                data-value={String(option.value)}
                checked={option.value === value}
                onChange={() => onChange(option.value)}
              />
              <label className={styles.segment} htmlFor={id}>
                <span className={styles.segmentLabel}>{option.label}</span>
                {option.hint ? <span className={styles.segmentHint}>{option.hint}</span> : null}
              </label>
            </span>
          )
        })}
      </div>
    </fieldset>
  )
}
