/**
 * Realtime fan-out (AD-5). The room service publishes small notifications; each open SSE stream subscribes to its
 * room channel and renders its own personalised snapshot.
 *
 * The default MemoryBus only reaches streams in this process. For multi-instance / serverless deployments implement
 * RealtimeBus over Redis pub/sub (or Pusher/Ably server events) — see docs/redesign/perf.md.
 */
import { createLogger } from './log'

const log = createLogger('realtime')

export type RoomBusMessage =
  /** Room state changed; subscribers re-read the room and push a snapshot if `version` is newer than what they sent. */
  | { type: 'changed'; version: number }
  /** A player was kicked: their streams must send `closed: kicked` and end. */
  | { type: 'kicked'; playerId: string }
  /** The room is gone (empty, idle or expired). */
  | { type: 'closed'; reason: 'room-closed' }

export type BusListener = (message: RoomBusMessage) => void

export interface RealtimeBus {
  publish(channel: string, message: RoomBusMessage): void | Promise<void>
  /** Returns an unsubscribe function. */
  subscribe(channel: string, listener: BusListener): () => void
}

export function roomChannel(code: string): string {
  return `room:${code}`
}

export class MemoryBus implements RealtimeBus {
  private readonly channels = new Map<string, Set<BusListener>>()

  publish(channel: string, message: RoomBusMessage): void {
    const listeners = this.channels.get(channel)
    if (!listeners) return
    for (const listener of Array.from(listeners)) {
      try {
        listener(message)
      } catch (err) {
        log.error('listener failed', { channel, err })
      }
    }
  }

  subscribe(channel: string, listener: BusListener): () => void {
    let listeners = this.channels.get(channel)
    if (!listeners) {
      listeners = new Set()
      this.channels.set(channel, listeners)
    }
    listeners.add(listener)
    return () => {
      const current = this.channels.get(channel)
      if (!current) return
      current.delete(listener)
      if (current.size === 0) this.channels.delete(channel)
    }
  }

  /** Number of live subscriptions (diagnostics/tests). */
  subscriberCount(channel?: string): number {
    if (channel) return this.channels.get(channel)?.size ?? 0
    let n = 0
    for (const set of Array.from(this.channels.values())) n += set.size
    return n
  }
}
