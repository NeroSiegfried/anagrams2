/** Minimal LRU cache on top of Map's insertion order, with an optional per-entry TTL. */
export class LruCache<K, V> {
  private readonly map = new Map<K, { value: V; expires: number }>()

  constructor(
    private readonly maxEntries: number,
    private readonly ttlMs: number = Infinity,
  ) {}

  get(key: K, now: number = Date.now()): V | undefined {
    const hit = this.map.get(key)
    if (!hit) return undefined
    if (hit.expires <= now) {
      this.map.delete(key)
      return undefined
    }
    // refresh recency
    this.map.delete(key)
    this.map.set(key, hit)
    return hit.value
  }

  set(key: K, value: V, ttlMs: number = this.ttlMs, now: number = Date.now()): void {
    this.map.delete(key)
    this.map.set(key, { value, expires: now + ttlMs })
    while (this.map.size > this.maxEntries) {
      const oldest = this.map.keys().next().value as K
      this.map.delete(oldest)
    }
  }

  get size(): number {
    return this.map.size
  }

  clear(): void {
    this.map.clear()
  }
}
