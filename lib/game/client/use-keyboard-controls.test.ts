import { describe, expect, it } from 'vitest'
import { interpretKey } from './use-keyboard-controls'

describe('interpretKey (contracts.md §5 keyboard map)', () => {
  it('maps letters case-insensitively', () => {
    expect(interpretKey({ key: 'a' })).toEqual({ type: 'letter', letter: 'a' })
    expect(interpretKey({ key: 'Q' })).toEqual({ type: 'letter', letter: 'q' })
  })

  it('maps the command keys', () => {
    expect(interpretKey({ key: 'Backspace' })).toEqual({ type: 'backspace' })
    expect(interpretKey({ key: 'Enter' })).toEqual({ type: 'submit' })
    expect(interpretKey({ key: 'Escape' })).toEqual({ type: 'clear' })
    expect(interpretKey({ key: ' ' })).toEqual({ type: 'shuffle' })
  })

  it('ignores other keys, non-ASCII letters and digits', () => {
    for (const key of ['1', 'é', 'Tab', 'ArrowLeft', 'Shift', 'F5', 'Dead']) expect(interpretKey({ key })).toBeNull()
  })

  it('leaves browser shortcuts alone', () => {
    expect(interpretKey({ key: 'r', ctrlKey: true })).toBeNull()
    expect(interpretKey({ key: 'c', metaKey: true })).toBeNull()
    expect(interpretKey({ key: 'Enter', altKey: true })).toBeNull()
    expect(interpretKey({ key: 'a', isComposing: true })).toBeNull()
  })

  it('ignores auto-repeat except for Backspace', () => {
    expect(interpretKey({ key: 'a', repeat: true })).toBeNull()
    expect(interpretKey({ key: 'Enter', repeat: true })).toBeNull()
    expect(interpretKey({ key: ' ', repeat: true })).toBeNull()
    expect(interpretKey({ key: 'Backspace', repeat: true })).toEqual({ type: 'backspace' })
  })
})
