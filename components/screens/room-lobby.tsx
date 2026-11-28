'use client'

import { Check } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { PlayerList } from '@/components/game/player-list'
import { RoomCode } from '@/components/game/room-code'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import type { UseRoom } from '@/lib/game/client/use-room'
import { MIN_PLAYERS, type PlayerPublic, type RoomSettings, type RoomSnapshot } from '@/lib/game/protocol'
import { TID } from '@/lib/game/testids'
import { NameField } from './name-field'
import { RoomSettingsFields, settingsSummary } from './settings-fields'

export function inviteUrl(code: string): string {
  return `${window.location.origin}/play/multiplayer/${code}`
}

function names(players: PlayerPublic[]): string {
  const n = players.map((p) => p.name)
  if (n.length <= 2) return n.join(' and ')
  return `${n.length} players`
}

/** Why the host can't start yet (or that they can). */
export function startHint(room: RoomSnapshot, isHost: boolean, me: PlayerPublic | null): string {
  const host = room.players.find((p) => p.id === room.hostId)
  const others = room.players.filter((p) => p.id !== room.hostId)
  const waiting = others.filter((p) => !p.ready)
  if (isHost) {
    if (room.players.length < MIN_PLAYERS) return 'Invite at least one friend to start: share the link above.'
    if (waiting.length > 0) return `Waiting for ${names(waiting)} to get ready.`
    return "Everyone's ready. Start when you like!"
  }
  if (me?.ready) return `You're ready. Waiting for ${host?.name ?? 'the host'} to start.`
  return `Tap “I'm ready” when you are. ${host?.name ?? 'The host'} starts the round.`
}

export function RoomLobby({ room }: { room: UseRoom }) {
  const snapshot = room.room!
  const { isHost, me } = room
  const headingRef = useRef<HTMLHeadingElement>(null)
  const firstRender = useRef(true)

  // Back from results (rematch): the previous phase's buttons are gone, so put focus somewhere meaningful.
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false
      return
    }
    headingRef.current?.focus()
  }, [snapshot.round?.number])

  const others = snapshot.players.filter((p) => p.id !== snapshot.hostId)
  const canStart = isHost && snapshot.players.length >= MIN_PLAYERS && others.every((p) => p.ready)
  const hint = startHint(snapshot, isHost, me)

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-5 px-4 py-6">
      <header className="flex flex-col gap-2">
        <h1 ref={headingRef} tabIndex={-1} className="outline-none">
          Room <RoomCode data-testid={TID.roomCode} code={snapshot.code} size="lg" />
        </h1>
        <p>{settingsSummary(snapshot.settings)}</p>
      </header>

      <InviteLink code={snapshot.code} />

      <Card variant="panel" className="flex flex-col gap-3 p-4">
        <h2 id="players-title">
          Players ({snapshot.players.length}/{snapshot.settings.maxPlayers})
        </h2>
        <PlayerList
          players={snapshot.players}
          meId={snapshot.meId ?? ''}
          phase={snapshot.phase}
          maxPlayers={snapshot.settings.maxPlayers}
          onKick={isHost ? (playerId) => void room.send({ type: 'kick', playerId }) : undefined}
        />
        <NameField idPrefix="lobby-name" />
      </Card>

      {isHost ? <HostSettings room={room} /> : null}

      <div className="flex flex-col gap-2">
        {/* Two lines reserved: the hint changes as others join/ready up, and must not push the buttons around. */}
        <p id="start-hint" role="status" className="min-h-[2lh]">
          {hint}
        </p>
        {isHost ? (
          <Button
            data-testid={TID.startRound}
            variant="primary"
            size="lg"
            disabled={!canStart || room.busy === 'start'}
            aria-describedby="start-hint"
            aria-busy={room.busy === 'start'}
            onClick={() => void room.send({ type: 'start' })}
          >
            {room.busy === 'start' ? 'Starting…' : 'Start round'}
          </Button>
        ) : (
          <Button
            data-testid={TID.readyToggle}
            variant={me?.ready ? 'secondary' : 'primary'}
            size="lg"
            aria-pressed={!!me?.ready}
            aria-describedby="start-hint"
            disabled={!me || room.busy === 'ready'}
            onClick={() => void room.send({ type: 'ready', ready: !me?.ready })}
          >
            {me?.ready ? <Check aria-hidden="true" /> : null}
            I&apos;m ready
          </Button>
        )}
        <Button
          data-testid={TID.leaveRoom}
          variant="ghost"
          onClick={() => void room.leave()}
          disabled={room.busy === 'leave'}
        >
          Leave room
        </Button>
      </div>
    </div>
  )
}

function HostSettings({ room }: { room: UseRoom }) {
  // Optimistic: a tap selects at once; the draft key clears when that change's reply is back (the snapshot then
  // carries the server's value — or the old one plus an error notice if it was refused).
  const [draft, setDraft] = useState<Partial<RoomSettings>>({})
  const seq = useRef<Partial<Record<keyof RoomSettings, number>>>({})
  const s: RoomSettings = { ...room.room!.settings, ...draft }

  const change = async (patch: Partial<RoomSettings>) => {
    const keys = Object.keys(patch) as Array<keyof RoomSettings>
    const mine: Partial<Record<keyof RoomSettings, number>> = {}
    for (const k of keys) mine[k] = seq.current[k] = (seq.current[k] ?? 0) + 1
    setDraft((d) => ({ ...d, ...patch }))
    await room.send({ type: 'settings', settings: patch })
    setDraft((d) => {
      const next = { ...d }
      for (const k of keys) if (seq.current[k] === mine[k]) delete next[k]
      return next
    })
  }

  return (
    <Card variant="panel" className="flex flex-col gap-3 p-4">
      <h2>Room settings</h2>
      <p className="text-sm">Only you (the host) can change these. Everyone sees the update instantly.</p>
      <RoomSettingsFields idPrefix="lobby" value={s} onChange={(patch) => void change(patch)} />
    </Card>
  )
}

/** The invite link with Copy (and the native share sheet where available). */
export function InviteLink({ code }: { code: string }) {
  const [url, setUrl] = useState('')
  const [copied, setCopied] = useState<'idle' | 'copied' | 'failed'>('idle')
  const [canShare, setCanShare] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    setUrl(inviteUrl(code))
    setCanShare(typeof navigator !== 'undefined' && typeof navigator.share === 'function')
  }, [code])

  useEffect(() => {
    if (copied === 'idle') return
    const id = window.setTimeout(() => setCopied('idle'), 2500)
    return () => window.clearTimeout(id)
  }, [copied])

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url)
      setCopied('copied')
    } catch {
      // Clipboard API blocked (permissions, insecure context): select the text so a long-press/Ctrl+C works.
      inputRef.current?.select()
      setCopied('failed')
    }
  }

  const share = async () => {
    try {
      await navigator.share({ title: 'Anagrams', text: `Join my Anagrams room ${code}`, url })
    } catch {
      // Dismissed: nothing to do.
    }
  }

  return (
    <Card variant="panel" className="flex flex-col gap-2 p-4">
      <h2 id="invite-title">Invite friends</h2>
      <p className="text-sm">Anyone with the link joins straight into this room. No account needed.</p>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:items-center">
        <Input
          ref={inputRef}
          readOnly
          value={url}
          aria-labelledby="invite-title"
          className="col-span-2 min-w-0 sm:col-span-1"
          onFocus={(e) => e.currentTarget.select()}
        />
        <Button
          data-testid={TID.copyLink}
          variant="primary"
          onClick={copy}
          disabled={!url}
          className={canShare ? undefined : 'col-span-2 sm:col-span-1'}
        >
          {copied === 'copied' ? 'Copied!' : 'Copy link'}
        </Button>
        {canShare ? (
          <Button variant="secondary" onClick={share}>
            Share…
          </Button>
        ) : null}
      </div>
      <p role="status" className="sr-only">
        {copied === 'copied' ? 'Invite link copied.' : copied === 'failed' ? 'Copy the selected link.' : ''}
      </p>
      {copied === 'failed' ? <p className="text-sm">Couldn&apos;t copy automatically. The link is selected: copy it.</p> : null}
    </Card>
  )
}
