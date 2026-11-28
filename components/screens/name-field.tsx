'use client'

import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { ApiError } from '@/lib/game/client/api'
import { useMe } from '@/lib/game/client/use-me'

const MAX_NAME = 20

/** "Playing as Sly Fox · Change" — inline rename of the guest (or account) display name via PATCH /api/me. */
export function NameField({ idPrefix = 'name' }: { idPrefix?: string }) {
  const { me, error: loadError, rename } = useMe()
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const changeRef = useRef<HTMLButtonElement>(null)
  const returnFocus = useRef(false)

  useEffect(() => {
    if (!editing && returnFocus.current) {
      returnFocus.current = false
      changeRef.current?.focus()
    }
  }, [editing])

  const name = me?.identity.name

  const stop = () => {
    returnFocus.current = true
    setEditing(false)
    setError(null)
  }

  const save = async (e: FormEvent) => {
    e.preventDefault()
    const next = value.trim().replace(/\s+/g, ' ')
    if (!next) return setError('Enter a name.')
    if (next.length > MAX_NAME) return setError(`Use ${MAX_NAME} characters or fewer.`)
    if (next === name) return stop()
    setSaving(true)
    try {
      await rename(next)
      stop()
    } catch (err) {
      setError(err instanceof ApiError && !err.isNetwork ? err.message : "Couldn't save. Try again.")
    } finally {
      setSaving(false)
    }
  }

  if (editing) {
    const inputId = `${idPrefix}-input`
    const errorId = `${idPrefix}-error`
    return (
      <form onSubmit={save} className="flex flex-wrap items-end gap-2" noValidate>
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <Label htmlFor={inputId}>Your name</Label>
          <Input
            id={inputId}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            maxLength={MAX_NAME}
            autoComplete="nickname"
            autoFocus
            aria-invalid={!!error}
            aria-describedby={error ? errorId : undefined}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault()
                stop()
              }
            }}
          />
        </div>
        <Button type="submit" variant="primary" disabled={saving} aria-busy={saving}>
          {saving ? 'Saving…' : 'Save'}
        </Button>
        <Button type="button" variant="ghost" onClick={stop}>
          Cancel
        </Button>
        {error ? (
          <p id={errorId} role="alert" className="w-full text-sm">
            {error}
          </p>
        ) : null}
      </form>
    )
  }

  // The button is pinned to the end of the row, so it doesn't slide sideways when the name arrives (CLS).
  return (
    <p className="flex flex-wrap items-center justify-between gap-2">
      <span className="min-w-0">
        Playing as{' '}
        <strong>{name ?? (loadError ? 'Guest' : '…')}</strong>
      </span>
      <Button
        ref={changeRef}
        variant="ghost"
        size="sm"
        disabled={!me}
        onClick={() => {
          setValue(name ?? '')
          setEditing(true)
        }}
      >
        Change name
      </Button>
    </p>
  )
}
