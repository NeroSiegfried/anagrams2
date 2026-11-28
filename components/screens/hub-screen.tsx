'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { api, ApiError, isAbortError, normalizeRoomCode } from '@/lib/game/client/api'
import { formatDuration, NETWORK_ERROR, phaseLabel, roomErrorText } from '@/lib/game/client/copy'
import { ensureMe } from '@/lib/game/client/use-me'
import { primeRoom } from '@/lib/game/client/use-room'
import {
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
  type PublicRoomSummary,
  type RoomSettings,
} from '@/lib/game/protocol'
import { TID } from '@/lib/game/testids'
import { NameField } from './name-field'
import { RoomSettingsFields, settingsSummary } from './settings-fields'

/** Defaults match the server's (contracts.md §2). */
const DEFAULT_ROOM: RoomSettings = { length: 6, durationSec: 120, maxPlayers: 4, isPublic: false }
const LIST_REFRESH_MS = 10_000

function isRoomCode(code: string): boolean {
  return code.length === ROOM_CODE_LENGTH && [...code].every((ch) => ROOM_CODE_ALPHABET.includes(ch))
}

/** /play/multiplayer — create a room in one tap, join by code, or pick an open room. No account needed. */
export function HubScreen() {
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-6 px-4 py-6">
      <header className="flex flex-col gap-2">
        <h1>Multiplayer</h1>
        <p>Race friends on the same letters. Share a link and they&apos;re in: no sign-up.</p>
        <NameField idPrefix="hub-name" />
      </header>
      <CreateRoom />
      <JoinByCode />
      <OpenRooms />
    </div>
  )
}

function CreateRoom() {
  const router = useRouter()
  const [settings, setSettings] = useState<RoomSettings>(DEFAULT_ROOM)
  const [creating, setCreating] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const create = async () => {
    setCreating(true)
    setError(null)
    try {
      // On a first visit the guest cookie must exist before another cookie-issuing request (no duplicate guests).
      await ensureMe().catch(() => undefined)
      const snapshot = await api.createRoom(settings)
      primeRoom(snapshot)
      router.push(`/play/multiplayer/${snapshot.code}`)
    } catch (err) {
      setError(err instanceof ApiError && !err.isNetwork ? roomErrorText(err.code, err.message) : NETWORK_ERROR)
      setCreating(false)
    }
  }

  return (
    <Card variant="panel" aria-labelledby="create-title" className="flex flex-col gap-3 p-4">
      <h2 id="create-title">Create a room</h2>
      <details>
        <summary className="cursor-pointer select-none py-1">
          {settingsSummary(settings)}
          <span className="sr-only"> (change settings)</span>
        </summary>
        <div className="pt-3">
          <RoomSettingsFields
            idPrefix="create"
            value={settings}
            onChange={(patch) => setSettings((s) => ({ ...s, ...patch }))}
            disabled={creating}
          />
        </div>
      </details>
      <Button
        data-testid={TID.createRoom}
        variant="primary"
        size="lg"
        onClick={create}
        disabled={creating}
        aria-busy={creating}
      >
        {creating ? 'Creating…' : 'Create room'}
      </Button>
      {error ? <p role="alert">{error}</p> : null}
    </Card>
  )
}

function JoinByCode() {
  const router = useRouter()
  const [code, setCode] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [joining, setJoining] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const c = normalizeRoomCode(code)
    if (!isRoomCode(c)) {
      setError(`Room codes are ${ROOM_CODE_LENGTH} letters and numbers, like K7QMX.`)
      inputRef.current?.focus()
      return
    }
    setJoining(true)
    setError(null)
    try {
      await api.room(c) // readable without joining: tells "no such room" apart before we navigate
      router.push(`/play/multiplayer/${c}`)
    } catch (err) {
      setJoining(false)
      if (err instanceof ApiError && err.status === 404) {
        setError(`There's no room ${c}. Check the code with whoever invited you.`)
        inputRef.current?.focus()
      } else if (err instanceof ApiError && !err.isNetwork) {
        // Let the room page explain (full, etc.).
        router.push(`/play/multiplayer/${c}`)
      } else {
        setError(NETWORK_ERROR)
      }
    }
  }

  return (
    <Card variant="panel" className="flex flex-col gap-3 p-4">
      <h2 id="join-title">Join with a code</h2>
      <form onSubmit={submit} className="flex flex-wrap items-end gap-2" noValidate aria-labelledby="join-title">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <Label htmlFor="join-code">Room code</Label>
          <Input
            ref={inputRef}
            id="join-code"
            variant="code"
            data-testid={TID.joinCodeInput}
            value={code}
            onChange={(e) => {
              setCode(normalizeRoomCode(e.target.value))
              if (error) setError(null)
            }}
            onPaste={(e) => {
              // A pasted invite link (or "Join my room K7QMX") still yields the code despite maxLength.
              const raw = e.clipboardData.getData('text').trim()
              const match = /[A-Z0-9]{5}$/.exec(normalizeRoomCode(raw))
              if (raw.length > ROOM_CODE_LENGTH && match) {
                e.preventDefault()
                setCode(match[0])
                if (error) setError(null)
              }
            }}
            placeholder="K7QMX"
            inputMode="text"
            autoCapitalize="characters"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            maxLength={ROOM_CODE_LENGTH}
            aria-invalid={!!error}
            aria-describedby={error ? 'join-error' : undefined}
          />
        </div>
        <Button
          type="submit"
          data-testid={TID.joinCodeSubmit}
          variant="secondary"
          disabled={joining || code.trim() === ''}
          aria-busy={joining}
        >
          {joining ? 'Joining…' : 'Join'}
        </Button>
        {error ? (
          <p id="join-error" role="alert" className="w-full text-sm">
            {error}
          </p>
        ) : null}
      </form>
    </Card>
  )
}

function usePublicRooms() {
  const [rooms, setRooms] = useState<PublicRoomSummary[] | null>(null)
  const [error, setError] = useState(false)
  const [loading, setLoading] = useState(false)
  const lastFetch = useRef(0)
  const ctrl = useRef<AbortController | null>(null)

  const refresh = useCallback(() => {
    ctrl.current?.abort()
    const c = new AbortController()
    ctrl.current = c
    lastFetch.current = Date.now()
    setLoading(true)
    api.publicRooms(c.signal).then(
      (r) => {
        setRooms(r.rooms)
        setError(false)
        setLoading(false)
      },
      (err) => {
        if (isAbortError(err)) return
        setError(true)
        setLoading(false)
      },
    )
  }, [])

  useEffect(() => {
    refresh()
    // At most every 10 s, and only while the page is visible.
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible' && Date.now() - lastFetch.current >= LIST_REFRESH_MS) refresh()
    }, LIST_REFRESH_MS)
    const onVisible = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastFetch.current >= LIST_REFRESH_MS) refresh()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.clearInterval(id)
      document.removeEventListener('visibilitychange', onVisible)
      ctrl.current?.abort()
    }
  }, [refresh])

  return { rooms, error, loading, refresh }
}

function OpenRooms() {
  const { rooms, error, loading, refresh } = usePublicRooms()

  return (
    <Card variant="panel" className="flex flex-col gap-3 p-4" aria-labelledby="open-title" aria-busy={loading}>
      <div className="flex items-center justify-between gap-2">
        <h2 id="open-title">Open rooms</h2>
        {/* Constant label: the automatic refreshes (on mount, then every 10 s) must not resize the button (CLS). */}
        <Button variant="ghost" size="sm" onClick={refresh} disabled={loading} aria-busy={loading}>
          Refresh
        </Button>
      </div>
      {rooms === null && !error ? (
        <p role="status">Looking for open rooms…</p>
      ) : error && rooms === null ? (
        <p role="alert">Couldn&apos;t load open rooms. Try Refresh.</p>
      ) : rooms && rooms.length === 0 ? (
        <p>No open rooms right now. Create one and share the link, or tick “List in open rooms” so others can find it.</p>
      ) : (
        <ul className="flex flex-col gap-2" aria-label="Open rooms">
          {rooms?.map((r) => {
            const full = r.players >= r.maxPlayers
            const midRound = r.phase === 'countdown' || r.phase === 'playing'
            return (
              <li key={r.code} className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex min-w-0 flex-col">
                  <span>
                    <strong>{r.hostName}</strong>&apos;s room
                  </span>
                  <span className="text-sm opacity-80">
                    {r.length} letters · {formatDuration(r.durationSec)} · {r.players}/{r.maxPlayers} players ·{' '}
                    {phaseLabel(r.phase)}
                  </span>
                </div>
                {full ? (
                  <Button variant="secondary" size="sm" disabled aria-label={`${r.hostName}'s room is full`}>
                    Full
                  </Button>
                ) : (
                  <Button asChild variant="secondary" size="sm">
                    <Link
                      href={`/play/multiplayer/${r.code}`}
                      aria-label={`Join ${r.hostName}'s room${midRound ? ' (round in progress, you play from the next one)' : ''}`}
                    >
                      {midRound ? 'Watch & join' : 'Join'}
                    </Link>
                  </Button>
                )}
              </li>
            )
          })}
        </ul>
      )}
      {error && rooms !== null ? <p role="status">Couldn&apos;t refresh the list.</p> : null}
    </Card>
  )
}
