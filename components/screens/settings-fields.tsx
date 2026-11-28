'use client'

import { SegmentedControl } from '@/components/ui/segmented-control'
import { Switch } from '@/components/ui/switch'
import { formatDuration } from '@/lib/game/client/copy'
import { DURATION_CHOICES } from '@/lib/game/client/preferences'
import { MAX_PLAYERS, MIN_PLAYERS, type RoomSettings } from '@/lib/game/protocol'
import { RACK_LENGTHS, type RackLength } from '@/lib/game/types'

const LENGTH_OPTIONS = RACK_LENGTHS.map((n) => ({ value: n, label: String(n) }))

function durationOptions(current: number) {
  const values: number[] = [...DURATION_CHOICES]
  // A room created elsewhere may use a duration we don't offer: keep it selectable.
  if (!values.includes(current)) values.push(current)
  return values.sort((a, b) => a - b).map((s) => ({ value: s, label: formatDuration(s) }))
}

const PLAYER_OPTIONS = Array.from({ length: MAX_PLAYERS - MIN_PLAYERS + 1 }, (_, i) => ({
  value: MIN_PLAYERS + i,
  label: String(MIN_PLAYERS + i),
}))

export function LengthPicker(props: {
  value: number
  onChange(value: RackLength): void
  disabled?: boolean
  name?: string
}) {
  return (
    <SegmentedControl<number>
      label="Letters"
      name={props.name ?? 'length'}
      options={LENGTH_OPTIONS}
      value={props.value}
      onChange={(v) => props.onChange(v as RackLength)}
      disabled={props.disabled}
    />
  )
}

export function DurationPicker(props: {
  value: number
  onChange(value: number): void
  disabled?: boolean
  name?: string
}) {
  return (
    <SegmentedControl<number>
      label="Time"
      name={props.name ?? 'duration'}
      options={durationOptions(props.value)}
      value={props.value}
      onChange={props.onChange}
      disabled={props.disabled}
    />
  )
}

/** All room settings (create form and the host's lobby panel). */
export function RoomSettingsFields(props: {
  value: RoomSettings
  onChange(patch: Partial<RoomSettings>): void
  disabled?: boolean
  idPrefix: string
}) {
  const { value, onChange, disabled, idPrefix } = props
  return (
    <div className="flex flex-col gap-4">
      <LengthPicker
        name={`${idPrefix}-length`}
        value={value.length}
        onChange={(length) => onChange({ length })}
        disabled={disabled}
      />
      <DurationPicker
        name={`${idPrefix}-duration`}
        value={value.durationSec}
        onChange={(durationSec) => onChange({ durationSec })}
        disabled={disabled}
      />
      <SegmentedControl<number>
        label="Players"
        name={`${idPrefix}-players`}
        options={PLAYER_OPTIONS}
        value={value.maxPlayers}
        onChange={(maxPlayers) => onChange({ maxPlayers })}
        disabled={disabled}
      />
      <Switch
        label="List in open rooms"
        description="Anyone can find and join it from the multiplayer page."
        checked={value.isPublic}
        onCheckedChange={(isPublic) => onChange({ isPublic })}
        disabled={disabled}
      />
    </div>
  )
}

export function settingsSummary(s: Pick<RoomSettings, 'length' | 'durationSec' | 'maxPlayers' | 'isPublic'>): string {
  return `${s.length} letters · ${formatDuration(s.durationSec)} · up to ${s.maxPlayers} players · ${s.isPublic ? 'open' : 'invite only'}`
}
