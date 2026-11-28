import * as React from 'react'
import clsx from 'clsx'
import styles from './button.module.css'

export type ButtonVariant = 'primary' | 'secondary' | 'wood' | 'ghost' | 'danger'
export type ButtonSize = 'sm' | 'md' | 'lg' | 'icon' | 'icon-sm'

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  /** primary = brass call to action, secondary = raised felt (default), wood = tile material, ghost = text, danger = crimson. */
  variant?: ButtonVariant
  /** sm 44px, md 48px (default), lg 56px, icon 48×48, icon-sm 44×44. */
  size?: ButtonSize
  /** Full width. */
  block?: boolean
  /**
   * Render the single child element (e.g. next/link <Link>) with the button styling instead of a <button>.
   * All other props (data-testid, aria-*, handlers) are merged onto the child.
   */
  asChild?: boolean
}

/** Class name + data attributes that style any element (e.g. a <Link>) as a button. Server-safe. */
export function buttonProps({
  variant = 'secondary',
  size = 'md',
  block,
  className,
}: Pick<ButtonProps, 'variant' | 'size' | 'block' | 'className'> = {}) {
  return {
    className: clsx(styles.btn, block && styles.block, className),
    'data-variant': variant,
    'data-size': size,
  }
}

/** Server-safe (no hooks). Spreads every other prop onto the DOM element. */
export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant, size, block, asChild, className, type, children, ...rest },
  ref,
) {
  const styling = buttonProps({ variant, size, block, className })
  if (asChild && React.isValidElement<{ className?: string }>(children)) {
    return React.cloneElement(children as React.ReactElement<Record<string, unknown>>, {
      ...rest,
      ...styling,
      className: clsx(styling.className, children.props.className),
      ref,
    })
  }
  return (
    <button ref={ref} type={type ?? 'button'} {...styling} {...rest}>
      {children}
    </button>
  )
})
