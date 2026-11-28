'use client'
/**
 * Keyboard input adapter (contracts.md §5). Maps keys to the same commands the pointer UI uses.
 *
 * | a–z       | select the first unused tile with that letter |
 * | Backspace | remove the last letter                         |
 * | Enter     | submit                                         |
 * | Escape    | clear                                          |
 * | Space     | shuffle                                        |
 *
 * Ignored while typing in a text field, while a dialog is open, and with Ctrl/Meta/Alt held (browser shortcuts).
 * Enter/Space are left alone when focus is on a button or link, so native activation keeps working for people who
 * Tab around the board (the board itself keeps mouse clicks from moving focus onto its buttons).
 */
import { useEffect, useRef } from 'react'

export type KeyCommand =
  | { type: 'letter'; letter: string }
  | { type: 'backspace' }
  | { type: 'submit' }
  | { type: 'clear' }
  | { type: 'shuffle' }

export interface KeyLike {
  key: string
  ctrlKey?: boolean
  metaKey?: boolean
  altKey?: boolean
  repeat?: boolean
  isComposing?: boolean
}

/** Pure mapping from a key event to a command (null = not ours). */
export function interpretKey(e: KeyLike): KeyCommand | null {
  if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return null
  const { key } = e
  if (key.length === 1 && /^[a-z]$/i.test(key)) {
    return e.repeat ? null : { type: 'letter', letter: key.toLowerCase() }
  }
  switch (key) {
    case 'Backspace':
      return { type: 'backspace' } // auto-repeat is handy here
    case 'Enter':
      return e.repeat ? null : { type: 'submit' }
    case 'Escape':
    case 'Esc':
      return { type: 'clear' }
    case ' ':
    case 'Spacebar':
      return e.repeat ? null : { type: 'shuffle' }
    default:
      return null
  }
}

const TEXT_INPUT_TYPES = new Set(['text', 'search', 'email', 'password', 'tel', 'url', 'number', 'date', 'time'])

export function isTextEntry(el: Element | null): boolean {
  if (!el) return false
  if (el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) return true
  if (el instanceof HTMLInputElement) return TEXT_INPUT_TYPES.has(el.type) || el.type === ''
  return el instanceof HTMLElement && el.isContentEditable
}

const ACTIVATABLE =
  'button, a[href], input, select, textarea, summary, [role="button"], [role="link"], [role="checkbox"], [role="switch"], [role="radio"], [role="tab"], [role="menuitem"], [role="option"]'

export function isActivatable(el: Element | null): boolean {
  return !!el && el !== document.body && !!el.closest(ACTIVATABLE)
}

export function isDialogOpen(): boolean {
  return !!document.querySelector('dialog[open], [role="dialog"][aria-modal="true"], [role="alertdialog"]')
}

export interface KeyboardHandlers {
  onLetter(letter: string): void
  onBackspace(): void
  onSubmit(): void
  onClear(): void
  onShuffle(): void
}

export function useKeyboardControls(enabled: boolean, handlers: KeyboardHandlers): void {
  const ref = useRef(handlers)
  ref.current = handlers

  useEffect(() => {
    if (!enabled) return

    // Space activates a focused button on keyup; remember to swallow it when we used the keydown.
    let swallowSpaceUp = false

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return
      const cmd = interpretKey(e)
      if (!cmd) return
      const target = (e.target instanceof Element ? e.target : null) ?? document.activeElement
      if (isTextEntry(target) || isDialogOpen()) return
      if ((cmd.type === 'submit' || cmd.type === 'shuffle') && isActivatable(target)) return

      const h = ref.current
      switch (cmd.type) {
        case 'letter':
          e.preventDefault()
          h.onLetter(cmd.letter)
          break
        case 'backspace':
          e.preventDefault()
          h.onBackspace()
          break
        case 'submit':
          e.preventDefault()
          h.onSubmit()
          break
        case 'clear':
          h.onClear()
          break
        case 'shuffle':
          e.preventDefault() // no page scroll
          swallowSpaceUp = true
          h.onShuffle()
          break
      }
    }

    const onKeyUp = (e: KeyboardEvent) => {
      if (swallowSpaceUp && (e.key === ' ' || e.key === 'Spacebar')) {
        swallowSpaceUp = false
        e.preventDefault()
      }
    }

    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
    }
  }, [enabled])
}
