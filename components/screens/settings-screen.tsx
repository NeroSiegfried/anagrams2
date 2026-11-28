'use client'

import { useEffect, useState } from 'react'
import { AccountSection } from '@/components/auth/account-section'
import { Card } from '@/components/ui/card'
import { Switch } from '@/components/ui/switch'
import { usePreferences } from '@/lib/game/client/preferences'
import { unlockAudio } from '@/lib/game/client/sound'
import { NameField } from './name-field'
import { DurationPicker, LengthPicker } from './settings-fields'

/** /settings — every change applies immediately and is remembered on this device. */
export function SettingsScreen() {
  const [prefs, update] = usePreferences()
  const [saved, setSaved] = useState(0)
  const [canVibrate, setCanVibrate] = useState(false)

  useEffect(() => {
    setCanVibrate(typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function')
  }, [])

  useEffect(() => {
    if (!saved) return
    const id = window.setTimeout(() => setSaved(0), 2000)
    return () => window.clearTimeout(id)
  }, [saved])

  const change: typeof update = (patch) => {
    update(patch)
    setSaved((n) => n + 1)
  }

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-5 px-4 py-6">
      <header className="flex flex-col gap-1">
        <h1>Settings</h1>
        <p className="text-sm">Changes apply right away and are remembered on this device.</p>
        <p role="status" className="sr-only">
          {saved ? 'Saved.' : ''}
        </p>
      </header>

      <Card variant="panel" className="flex flex-col gap-4 p-4">
        <h2>Your name</h2>
        <NameField idPrefix="settings-name" />
      </Card>

      <Card variant="panel" className="flex flex-col gap-4 p-4">
        <h2>Sound and feel</h2>
        <Switch
          label="Sound effects"
          checked={prefs.sound}
          onCheckedChange={(sound) => {
            change({ sound })
            if (sound) unlockAudio()
          }}
        />
        <Switch
          label="Vibration"
          description={canVibrate ? 'A short buzz for found and rejected words.' : "This device doesn't support vibration."}
          checked={prefs.haptics}
          disabled={!canVibrate}
          onCheckedChange={(haptics) => change({ haptics })}
        />
      </Card>

      <Card variant="panel" className="flex flex-col gap-4 p-4">
        <h2>Solo rounds</h2>
        <LengthPicker name="pref-length" value={prefs.length} onChange={(length) => change({ length })} />
        <DurationPicker name="pref-duration" value={prefs.durationSec} onChange={(durationSec) => change({ durationSec })} />
      </Card>

      <AccountSection />
    </div>
  )
}
