'use client'

import { useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { api, ApiError } from '@/lib/game/client/api'
import { NETWORK_ERROR } from '@/lib/game/client/copy'
import { setMe } from '@/lib/game/client/use-me'
import type { MeResponse } from '@/lib/game/types'

function errorText(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.isNetwork) return NETWORK_ERROR
    if (err.code === 'accounts-disabled') return "Accounts aren't available on this server."
    return err.message || 'That didn’t work. Check your details and try again.'
  }
  return NETWORK_ERROR
}

function useSubmit(action: () => Promise<MeResponse>, onDone?: () => void) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      setMe(await action())
      onDone?.()
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }
  return { busy, error, submit }
}

export function LoginForm({ onDone }: { onDone?: () => void }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const { busy, error, submit } = useSubmit(() => api.login(email.trim(), password), onDone)
  return (
    <form onSubmit={submit} className="flex flex-col gap-3" aria-labelledby="login-title">
      <h3 id="login-title">Sign in</h3>
      <div className="flex flex-col gap-1">
        <Label htmlFor="login-email">Email</Label>
        <Input
          id="login-email"
          type="email"
          autoComplete="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
      </div>
      <div className="flex flex-col gap-1">
        <Label htmlFor="login-password">Password</Label>
        <Input
          id="login-password"
          type="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
      </div>
      {error ? <p role="alert">{error}</p> : null}
      <Button type="submit" variant="primary" disabled={busy} aria-busy={busy}>
        {busy ? 'Signing in…' : 'Sign in'}
      </Button>
    </form>
  )
}

export function SignupForm({ onDone }: { onDone?: () => void }) {
  const [username, setUsername] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const { busy, error, submit } = useSubmit(
    () => api.signup({ username: username.trim(), email: email.trim(), password, displayName: username.trim() }),
    onDone,
  )
  return (
    <form onSubmit={submit} className="flex flex-col gap-3" aria-labelledby="signup-title">
      <h3 id="signup-title">Create an account</h3>
      <p className="text-sm">Keeps your scores on the leaderboard and your name on every device.</p>
      <div className="flex flex-col gap-1">
        <Label htmlFor="signup-username">Display name</Label>
        <Input
          id="signup-username"
          autoComplete="nickname"
          required
          maxLength={20}
          value={username}
          onChange={(e) => setUsername(e.target.value)}
        />
      </div>
      <div className="flex flex-col gap-1">
        <Label htmlFor="signup-email">Email</Label>
        <Input
          id="signup-email"
          type="email"
          autoComplete="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
      </div>
      <div className="flex flex-col gap-1">
        <Label htmlFor="signup-password">Password</Label>
        <Input
          id="signup-password"
          type="password"
          autoComplete="new-password"
          required
          minLength={8}
          aria-describedby="signup-password-hint"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        <p id="signup-password-hint" className="text-sm">
          At least 8 characters.
        </p>
      </div>
      {error ? <p role="alert">{error}</p> : null}
      <Button type="submit" variant="primary" disabled={busy} aria-busy={busy}>
        {busy ? 'Creating account…' : 'Create account'}
      </Button>
    </form>
  )
}
