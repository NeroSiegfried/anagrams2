'use client'

import * as React from 'react'
import clsx from 'clsx'
import { X } from 'lucide-react'
import styles from './modal.module.css'

export interface ModalProps extends Omit<React.DialogHTMLAttributes<HTMLDialogElement>, 'open' | 'title'> {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Dialog heading (also its accessible name). */
  title: React.ReactNode
  description?: React.ReactNode
  /** Action row pinned under the scrollable body. */
  footer?: React.ReactNode
  /** center = classic dialog; sheet = bottom sheet on phones, centred dialog from 640px. */
  variant?: 'center' | 'sheet'
  /** Escape / backdrop click / close button close it (default true). */
  dismissible?: boolean
  /** Accessible label of the close button (default "Close"). */
  closeLabel?: string
  /** Element to focus when the dialog opens (default: the first focusable element). */
  initialFocusRef?: React.RefObject<HTMLElement>
  children?: React.ReactNode
}

/**
 * Accessible modal on the native <dialog> element (showModal): the rest of the page is inert, focus is trapped,
 * Escape closes, and focus returns to the element that opened it. No Radix, no portal.
 * Every other prop (data-testid, aria-*) is spread onto the <dialog>.
 */
export function Modal({
  open,
  onOpenChange,
  title,
  description,
  footer,
  variant = 'center',
  dismissible = true,
  closeLabel = 'Close',
  initialFocusRef,
  className,
  children,
  ...rest
}: ModalProps) {
  const ref = React.useRef<HTMLDialogElement>(null)
  const returnFocus = React.useRef<HTMLElement | null>(null)
  const titleId = React.useId()
  const descId = React.useId()
  const onOpenChangeRef = React.useRef(onOpenChange)
  const dismissibleRef = React.useRef(dismissible)
  React.useEffect(() => {
    onOpenChangeRef.current = onOpenChange
    dismissibleRef.current = dismissible
  })

  React.useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    if (open && !dialog.open) {
      returnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
      dialog.showModal()
      initialFocusRef?.current?.focus()
    } else if (!open && dialog.open) {
      dialog.close()
    }
  }, [open, initialFocusRef])

  React.useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    const onCancel = (event: Event) => {
      event.preventDefault() // we close through state so React stays the source of truth
      if (dismissibleRef.current) onOpenChangeRef.current(false)
    }
    const onClose = () => {
      const target = returnFocus.current
      returnFocus.current = null
      if (target && target.isConnected) target.focus()
    }
    dialog.addEventListener('cancel', onCancel)
    dialog.addEventListener('close', onClose)
    return () => {
      dialog.removeEventListener('cancel', onCancel)
      dialog.removeEventListener('close', onClose)
      if (dialog.open) dialog.close()
    }
  }, [])

  const onBackdropClick = (event: React.MouseEvent<HTMLDialogElement>) => {
    // Clicks on the ::backdrop target the <dialog> itself; the visible panel is a child element.
    if (event.target === event.currentTarget && dismissible) onOpenChange(false)
  }

  return (
    <dialog
      ref={ref}
      className={clsx(styles.dialog, className)}
      data-variant={variant}
      aria-labelledby={titleId}
      aria-describedby={description ? descId : undefined}
      onClick={onBackdropClick}
      {...rest}
    >
      <div className={styles.panel}>
        <header className={styles.header}>
          <div className={styles.headings}>
            <h2 id={titleId} className={styles.title}>
              {title}
            </h2>
            {description ? (
              <p id={descId} className={styles.description}>
                {description}
              </p>
            ) : null}
          </div>
          {dismissible ? (
            <button type="button" className={styles.close} aria-label={closeLabel} onClick={() => onOpenChange(false)}>
              <X aria-hidden="true" />
            </button>
          ) : null}
        </header>
        {children ? <div className={styles.body}>{children}</div> : null}
        {footer ? <div className={styles.footer}>{footer}</div> : null}
      </div>
    </dialog>
  )
}
