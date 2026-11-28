'use client'
/**
 * A tiny observable value for sibling components that must not share a re-rendering parent — e.g. header actions
 * that follow the round's phase while the round itself re-renders on every keystroke further down the tree.
 */
import { useSyncExternalStore } from 'react'

export interface Signal<T> {
  get(): T
  set(next: T): void
  subscribe(listener: () => void): () => void
}

export function createSignal<T>(initial: T, equals: (a: T, b: T) => boolean = Object.is): Signal<T> {
  let value = initial
  const listeners = new Set<() => void>()
  return {
    get: () => value,
    set(next) {
      if (equals(value, next)) return
      value = next
      listeners.forEach((l) => l())
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}

export function useSignal<T>(signal: Signal<T>): T {
  return useSyncExternalStore(signal.subscribe, signal.get, signal.get)
}

/** Shallow equality for flat objects (signal payloads). */
export function shallowEqual<T extends object>(a: T, b: T): boolean {
  if (a === b) return true
  const ka = Object.keys(a) as Array<keyof T>
  if (ka.length !== Object.keys(b).length) return false
  return ka.every((k) => Object.is(a[k], b[k]))
}
