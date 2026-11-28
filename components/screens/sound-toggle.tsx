'use client'

import { Volume2, VolumeX } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { usePreferences } from '@/lib/game/client/preferences'
import { unlockAudio } from '@/lib/game/client/sound'

/** Header action: mute/unmute game sounds (remembered). */
export function SoundToggle() {
  const [prefs, update] = usePreferences()
  return (
    <Button
      variant="ghost"
      size="icon"
      aria-pressed={prefs.sound}
      aria-label="Sound"
      title={prefs.sound ? 'Sound on' : 'Sound off'}
      onClick={() => {
        const sound = !prefs.sound
        update({ sound })
        if (sound) unlockAudio()
      }}
    >
      {prefs.sound ? <Volume2 aria-hidden="true" /> : <VolumeX aria-hidden="true" />}
    </Button>
  )
}
