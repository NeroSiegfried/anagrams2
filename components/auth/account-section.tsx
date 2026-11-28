'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { api } from '@/lib/game/client/api'
import { setMe, useMe } from '@/lib/game/client/use-me'
import { LoginForm, SignupForm } from './auth-forms'

/**
 * Optional accounts. Rendered only when the server reports `features.accounts` (no database ⇒ nothing here, and
 * guests can still do everything except appear on a persistent leaderboard).
 */
export function AccountSection() {
  const { me } = useMe()
  const [mode, setMode] = useState<'login' | 'signup'>('login')
  const [busy, setBusy] = useState(false)

  if (!me?.features.accounts) return null

  if (me.identity.kind === 'user') {
    return (
      <Card variant="panel" className="flex flex-col gap-3 p-4">
        <h2>Account</h2>
        <p>
          Signed in as <strong>{me.identity.name}</strong>.
        </p>
        <Button
          variant="secondary"
          disabled={busy}
          onClick={async () => {
            setBusy(true)
            try {
              setMe(await api.logout())
            } finally {
              setBusy(false)
            }
          }}
        >
          Sign out
        </Button>
      </Card>
    )
  }

  return (
    <Card variant="panel" className="flex flex-col gap-4 p-4">
      <h2>Account (optional)</h2>
      <p className="text-sm">You&apos;re playing as a guest. Sign in to keep your scores across devices.</p>
      <SegmentedControl<'login' | 'signup'>
        label="Account"
        hideLabel
        name="account-mode"
        options={[
          { value: 'login', label: 'Sign in' },
          { value: 'signup', label: 'Create account' },
        ]}
        value={mode}
        onChange={setMode}
      />
      {mode === 'login' ? <LoginForm /> : <SignupForm />}
    </Card>
  )
}
