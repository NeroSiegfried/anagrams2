'use client'
/**
 * Who this browser is (guest or account) and what the server supports (`features`).
 *
 * One shared request per page load. Requests that may mint the guest cookie must not run in parallel on a first
 * visit (each would create a different guest), so screens that call cookie-issuing endpoints `await ensureMe()` first.
 */
import { useCallback, useEffect, useSyncExternalStore } from 'react'
import type { MeResponse } from '../types'
import { api, ApiError } from './api'

let value: MeResponse | null = null
let failed: ApiError | null = null
let inflight: Promise<MeResponse> | null = null
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())

export function ensureMe(): Promise<MeResponse> {
  if (value) return Promise.resolve(value)
  if (!inflight) {
    inflight = api.me().then(
      (me) => {
        value = me
        failed = null
        inflight = null
        emit()
        return me
      },
      (err: unknown) => {
        failed = err instanceof ApiError ? err : new ApiError(0, 'network', 'Network error')
        inflight = null
        emit()
        throw err
      },
    )
  }
  return inflight
}

/** Adopt an identity returned by another endpoint (e.g. login/signup/rename). */
export function setMe(me: MeResponse): void {
  value = me
  failed = null
  emit()
}

function subscribe(l: () => void) {
  listeners.add(l)
  return () => {
    listeners.delete(l)
  }
}

const getSnapshot = () => value
const getFailed = () => failed
const getServerSnapshot = () => null

export interface UseMe {
  me: MeResponse | null
  error: ApiError | null
  /** Rename the current guest/user (1–20 chars). Throws ApiError on failure. */
  rename(name: string): Promise<MeResponse>
  reload(): void
}

export function useMe(): UseMe {
  const me = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)
  const error = useSyncExternalStore(subscribe, getFailed, getServerSnapshot)

  useEffect(() => {
    if (!value) void ensureMe().catch(() => undefined)
  }, [])

  const rename = useCallback(async (name: string) => {
    await ensureMe().catch(() => undefined)
    const next = await api.rename(name)
    setMe(next)
    return next
  }, [])

  const reload = useCallback(() => {
    value = null
    void ensureMe().catch(() => undefined)
  }, [])

  return { me, error, rename, reload }
}
